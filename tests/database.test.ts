import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { GideonDatabase } from "../src/main/data/database";
import { ActionReceiptRepository, ConversationRepository, MessageRepository, ProviderRepository, WorkspaceScopeRepository } from "../src/main/data/repositories";

let database: GideonDatabase | null = null;

afterEach(() => {
  database?.close();
  database = null;
});

describe("Gideon database", () => {
  it("applies migrations exactly once", () => {
    database = new GideonDatabase(":memory:");
    const rows = database.connection.prepare("SELECT version FROM schema_migrations").all();
    expect(rows).toEqual([{ version: 1 }, { version: 2 }, { version: 3 }, { version: 4 }, { version: 5 }, { version: 6 }, { version: 7 }, { version: 8 }, { version: 9 }, { version: 10 }]);
  });

  it("persists conversations and ordered messages", () => {
    database = new GideonDatabase(":memory:");
    const conversations = new ConversationRepository(database.connection);
    const messages = new MessageRepository(database.connection);
    const conversation = conversations.create("First mission");
    messages.create({ conversationId: conversation.id, role: "user", content: "Hello", status: "complete" });
    messages.create({ conversationId: conversation.id, role: "assistant", content: "Ready", status: "complete" });
    expect(conversations.list()[0]?.title).toBe("First mission");
    expect(messages.list(conversation.id).map((message) => message.role)).toEqual(["user", "assistant"]);
  });

  it("searches, renames, archives, branches, and deletes conversations", () => {
    database = new GideonDatabase(":memory:");
    const conversations = new ConversationRepository(database.connection);
    const original = conversations.create("Research launch");
    const branch = conversations.create("Research launch branch", original.id);
    expect(conversations.search("launch").map((item) => item.id).sort()).toEqual([branch.id, original.id].sort());
    expect(conversations.rename(original.id, "Launch research").title).toBe("Launch research");
    expect(conversations.archive(original.id)).toBe(true);
    expect(conversations.list().map((item) => item.id)).toEqual([branch.id]);
    expect(conversations.delete(branch.id)).toBe(true);
    expect(conversations.list()).toEqual([]);
  });

  it("enforces conversation foreign keys", () => {
    database = new GideonDatabase(":memory:");
    const messages = new MessageRepository(database.connection);
    expect(() => messages.create({
      conversationId: crypto.randomUUID(), role: "user", content: "orphan", status: "complete",
    })).toThrow();
  });

  it("stores only an opaque credential reference with provider metadata", () => {
    database = new GideonDatabase(":memory:");
    const providers = new ProviderRepository(database.connection);
    providers.save(providerInput("openai", "gpt-4.1-mini"), "provider:opaque-id");
    const provider = providers.getActive();
    expect(provider?.credentialRef).toBe("provider:opaque-id");
    expect(provider).not.toHaveProperty("apiKey");
  });

  it("stores multiple providers and activates an explicit default", () => {
    database = new GideonDatabase(":memory:");
    const providers = new ProviderRepository(database.connection);
    const openai = providers.save(providerInput("openai", "gpt-4.1-mini"), "provider:openai");
    const local = providers.save(providerInput("ollama", "llama3.2", true), "provider:ollama");
    expect(providers.list().map((item) => item.id)).toEqual([local.id, openai.id]);
    expect(providers.getActive()?.id).toBe(local.id);
    providers.activate(openai.id);
    expect(providers.getActive()?.id).toBe(openai.id);
    expect(() => providers.activate(crypto.randomUUID())).toThrow("Provider configuration not found");
  });

  it("persists durable action receipts", () => {
    database = new GideonDatabase(":memory:");
    const conversations = new ConversationRepository(database.connection);
    const receipts = new ActionReceiptRepository(database.connection);
    const conversation = conversations.create("Act safely");
    receipts.create({
      conversationId: conversation.id, requestId: crypto.randomUUID(), toolName: "run_workspace_command",
      risk: "medium", status: "completed", summary: "Ran test preset", exitCode: 0, durationMs: 123,
      changedFiles: ["coverage/result.json"], outputTruncated: false,
    });
    expect(receipts.list(conversation.id)[0]).toMatchObject({
      summary: "Ran test preset", exitCode: 0, durationMs: 123, changedFiles: ["coverage/result.json"], outputTruncated: false,
    });
  });

  it("persists, reuses, and revokes workspace scopes", () => {
    database = new GideonDatabase(":memory:");
    const scopes = new WorkspaceScopeRepository(database.connection);
    const first = scopes.grant("D:\\projects\\gideon", "gideon");
    const repeated = scopes.grant("D:\\projects\\gideon", "Gideon");
    expect(repeated.id).toBe(first.id);
    expect(scopes.list()).toHaveLength(1);
    expect(scopes.touch(first.id).name).toBe("Gideon");
    expect(scopes.revoke(first.id)).toBe(true);
    expect(scopes.list()).toEqual([]);
  });

  it("creates a checkpointed backup before pending migrations", () => {
    const root = mkdtempSync(join(tmpdir(), "gideon-database-test-"));
    try {
      const path = join(root, "gideon.sqlite");
      database = new GideonDatabase(path);
      database.connection.prepare("DELETE FROM schema_migrations WHERE version = 3").run();
      database.close(); database = null;
      database = new GideonDatabase(path);
      expect(database.startupStatus.state).toBe("migrated");
      expect(database.startupStatus.backupPath).not.toBeNull();
      expect(existsSync(database.startupStatus.backupPath ?? "")).toBe(true);
    } finally {
      database?.close(); database = null;
      rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it("quarantines a corrupt database and starts cleanly with a recovery notice", () => {
    const root = mkdtempSync(join(tmpdir(), "gideon-database-test-"));
    try {
      const path = join(root, "gideon.sqlite");
      writeFileSync(path, "not a sqlite database");
      database = new GideonDatabase(path);
      expect(database.startupStatus.state).toBe("recovered");
      expect(database.startupStatus.notice).toMatch(/damaged database/);
      expect(existsSync(database.startupStatus.quarantinedPath ?? "")).toBe(true);
      expect(database.connection.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
    } finally {
      database?.close(); database = null;
      rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });
});

function providerInput(provider: "openai" | "ollama", model: string, localOnly = false) {
  return { provider, model, temperature: 0.25, maxTokens: 2048, timeoutMs: 60000, localOnly };
}
