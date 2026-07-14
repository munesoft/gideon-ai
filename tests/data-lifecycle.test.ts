import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { GideonDatabase } from "../src/main/data/database";
import { ConversationRepository, MessageRepository } from "../src/main/data/repositories";
import { cleanupInterruptedAtomicWrites, LifecycleService } from "../src/main/data/lifecycle-service";

let database: GideonDatabase | null = null;
const open = (): GideonDatabase => { database = new GideonDatabase(":memory:"); return database; };
afterEach(() => { database?.close(); database = null; });

function seed(db: GideonDatabase): { conversationId: string } {
  const conversations = new ConversationRepository(db.connection);
  const messages = new MessageRepository(db.connection);
  const conversation = conversations.create("Quarterly report");
  messages.create({ conversationId: conversation.id, role: "user", content: "Draft the report", status: "complete" });
  messages.create({ conversationId: conversation.id, role: "assistant", content: "Here is the draft.", status: "complete" });
  db.connection.prepare("INSERT INTO provider_configurations (id, provider, model, credential_ref, is_active, created_at, updated_at) VALUES (?,?,?,?,1,?,?)")
    .run(crypto.randomUUID(), "openai", "gpt-4.1-mini", "provider:secret-ref", new Date().toISOString(), new Date().toISOString());
  return { conversationId: conversation.id };
}

describe("documented data export", () => {
  it("exports every table without exposing credential references", () => {
    const lifecycle = new LifecycleService(open().connection);
    seed(database!);
    const exported = lifecycle.exportAll();
    expect(exported.format).toBe("gideon-data-export");
    expect(exported.tables.conversations).toHaveLength(1);
    expect(exported.tables.messages).toHaveLength(2);
    expect(JSON.stringify(exported)).not.toContain("provider:secret-ref");
    expect(exported.tables.provider_configurations?.[0]?.credential_ref).toBe("[ENCRYPTED-REFERENCE-NOT-EXPORTED]");
  });
});

describe("encrypted backup and restore", () => {
  it("round-trips a backup and restores it transactionally", () => {
    const lifecycle = new LifecycleService(open().connection);
    seed(database!);
    const backup = lifecycle.createEncryptedBackup("backup-passphrase-1");
    expect(backup).not.toContain("Quarterly report");
    lifecycle.selectiveDelete("conversations");
    expect(new ConversationRepository(database!.connection).list()).toHaveLength(0);
    const result = lifecycle.restore(lifecycle.decryptBackup(backup, "backup-passphrase-1"));
    expect(result.restoredRows).toBeGreaterThan(0);
    expect(new ConversationRepository(database!.connection).list()[0]?.title).toBe("Quarterly report");
  });
  it("rejects wrong passphrases, tampered files, and short passphrases", () => {
    const lifecycle = new LifecycleService(open().connection);
    seed(database!);
    const backup = lifecycle.createEncryptedBackup("backup-passphrase-1");
    expect(() => lifecycle.decryptBackup(backup, "wrong-passphrase-22")).toThrow(/authentication/i);
    const tampered = JSON.stringify({ ...JSON.parse(backup) as object, ciphertext: Buffer.from("nope").toString("base64") });
    expect(() => lifecycle.decryptBackup(tampered, "backup-passphrase-1")).toThrow(/authentication/i);
    expect(() => lifecycle.createEncryptedBackup("short")).toThrow(/10 characters/i);
    expect(() => lifecycle.decryptBackup("{\"format\":\"other\"}", "backup-passphrase-1")).toThrow(/not a gideon/i);
  });
  it("rolls back a restore that does not match the schema", () => {
    const lifecycle = new LifecycleService(open().connection);
    seed(database!);
    const exported = lifecycle.exportAll();
    exported.tables.conversations = [{ id: "x", bogus_column: "boom" }];
    expect(() => lifecycle.restore(exported)).toThrow(/rolled back/i);
    expect(new ConversationRepository(database!.connection).list()[0]?.title).toBe("Quarterly report");
  });
});

describe("selective and complete deletion", () => {
  it("deletes exactly one category at a time", () => {
    const lifecycle = new LifecycleService(open().connection);
    seed(database!);
    expect(lifecycle.selectiveDelete("providers")).toBe(1);
    expect(new ConversationRepository(database!.connection).list()).toHaveLength(1);
    expect(lifecycle.selectiveDelete("conversations")).toBeGreaterThan(0);
    expect(new ConversationRepository(database!.connection).list()).toHaveLength(0);
  });
  it("lists credential references for vault purging and wipes everything on delete-all", () => {
    const lifecycle = new LifecycleService(open().connection);
    seed(database!);
    expect(lifecycle.credentialReferences()).toEqual(["provider:secret-ref"]);
    expect(lifecycle.deleteAllLocalData()).toBeGreaterThan(0);
    for (const rows of Object.values(lifecycle.exportAll().tables)) expect(rows).toHaveLength(0);
  });
});

describe("interrupted atomic write recovery", () => {
  it("removes stale .tmp files and preserves fresh and unrelated files", () => {
    const root = mkdtempSync(join(tmpdir(), "gideon-lifecycle-"));
    try {
      mkdirSync(join(root, "nested"));
      const stale = join(root, "nested", "secrets.vault.json.tmp");
      const fresh = join(root, "in-progress.json.tmp");
      const unrelated = join(root, "data.json");
      writeFileSync(stale, "{}"); writeFileSync(fresh, "{}"); writeFileSync(unrelated, "{}");
      const old = new Date(Date.now() - 60 * 60_000);
      utimesSync(stale, old, old);
      const removed = cleanupInterruptedAtomicWrites([root]);
      expect(removed).toEqual([stale]);
      expect(existsSync(fresh)).toBe(true);
      expect(existsSync(unrelated)).toBe(true);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

describe("scoped sync imports", () => {
  it("merges conversation envelopes additively with fresh identifiers", () => {
    const lifecycle = new LifecycleService(open().connection);
    const { conversationId } = seed(database!);
    const exported = lifecycle.exportAll();
    const imported = lifecycle.importConversations(exported);
    expect(imported).toBe(3);
    const conversations = new ConversationRepository(database!.connection).list();
    expect(conversations).toHaveLength(2);
    expect(conversations.every((conversation) => conversation.title === "Quarterly report")).toBe(true);
    expect(conversations.filter((conversation) => conversation.id === conversationId)).toHaveLength(1);
  });
});
