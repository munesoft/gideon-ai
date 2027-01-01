import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scryptSync } from "node:crypto";
import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { SelectiveDeleteInput } from "@shared/team-contracts";

/**
 * Tables included in export, backup, and restore, in dependency order for re-insertion.
 * `schema_migrations` is intentionally excluded (schema identity belongs to the app version) and
 * the credential vault never enters an export: `credential_ref` values are opaque references
 * whose secrets stay inside Electron `safeStorage`.
 */
const dataTables = [
  "provider_configurations", "conversations", "messages", "message_attachments", "action_receipts", "workspace_scopes",
  "missions", "mission_steps", "mission_checkpoints", "workflows", "workflow_runs", "task_conversations", "memories",
  "mcp_servers", "plugins", "plugin_keys", "trace_events", "app_settings",
  "accounts", "org_policy", "shared_workspaces", "shared_workspace_members", "remote_approvals", "audit_log", "quota_usage",
] as const;

export const dataExportSchema = z.object({
  format: z.literal("gideon-data-export"),
  version: z.literal(1),
  exportedAt: z.iso.datetime(),
  tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
});

export const encryptedBackupSchema = z.object({
  format: z.literal("gideon-backup"),
  version: z.literal(1),
  kdf: z.literal("scrypt"),
  salt: z.string().min(1).max(200),
  iv: z.string().min(1).max(100),
  authTag: z.string().min(1).max(100),
  ciphertext: z.string().min(1),
  createdAt: z.iso.datetime(),
});

export type DataExport = z.infer<typeof dataExportSchema>;

/**
 * User-controlled data lifecycle: documented plain export, passphrase-encrypted backup and
 * restore, selective per-category deletion, and complete local deletion. Everything operates on
 * the local SQLite database and Electron `userData`; no cloud is involved.
 */
export class LifecycleService {
  constructor(private readonly db: DatabaseSync) {}

  /** Full data export in the documented `gideon-data-export` JSON format, without secrets. */
  exportAll(): DataExport {
    const tables: Record<string, Array<Record<string, unknown>>> = {};
    for (const table of dataTables) {
      const rows = this.db.prepare(`SELECT * FROM ${table}`).all() as Array<Record<string, unknown>>;
      tables[table] = table === "provider_configurations"
        ? rows.map((row) => ({ ...row, credential_ref: "[ENCRYPTED-REFERENCE-NOT-EXPORTED]" }))
        : rows;
    }
    return dataExportSchema.parse({ format: "gideon-data-export", version: 1, exportedAt: new Date().toISOString(), tables });
  }

  createEncryptedBackup(passphrase: string): string {
    if (passphrase.length < 10) throw new Error("Backup passphrases need at least 10 characters.");
    const salt = randomBytes(16);
    const key = scryptSync(passphrase, salt, 32);
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const ciphertext = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(this.exportAll()), "utf8")), cipher.final()]);
    return JSON.stringify(encryptedBackupSchema.parse({
      format: "gideon-backup", version: 1, kdf: "scrypt",
      salt: salt.toString("base64"), iv: iv.toString("base64"), authTag: cipher.getAuthTag().toString("base64"),
      ciphertext: ciphertext.toString("base64"), createdAt: new Date().toISOString(),
    }));
  }

  decryptBackup(value: string, passphrase: string): DataExport {
    let parsed: z.infer<typeof encryptedBackupSchema>;
    try { parsed = encryptedBackupSchema.parse(JSON.parse(value) as unknown); }
    catch { throw new Error("This file is not a Gideon encrypted backup."); }
    const key = scryptSync(passphrase, Buffer.from(parsed.salt, "base64"), 32);
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(parsed.iv, "base64"));
    decipher.setAuthTag(Buffer.from(parsed.authTag, "base64"));
    let plaintext: Buffer;
    try { plaintext = Buffer.concat([decipher.update(Buffer.from(parsed.ciphertext, "base64")), decipher.final()]); }
    catch { throw new Error("The backup failed authentication. The passphrase is wrong or the file was altered."); }
    return dataExportSchema.parse(JSON.parse(plaintext.toString("utf8")) as unknown);
  }

  /** Transactional restore: existing data is replaced only if the entire backup applies cleanly. */
  restore(data: DataExport, tables: ReadonlyArray<(typeof dataTables)[number]> = dataTables): { restoredTables: number; restoredRows: number } {
    let restoredRows = 0;
    this.db.exec("PRAGMA foreign_keys = OFF");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const table of tables) this.db.prepare(`DELETE FROM ${table}`).run();
      for (const table of tables) {
        for (const row of data.tables[table] ?? []) {
          const columns = Object.keys(row);
          if (!columns.length) continue;
          if (columns.some((column) => !/^[a-z_]+$/.test(column))) throw new Error("the backup contains an invalid column name.");
          this.db.prepare(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`)
            .run(...columns.map((column) => row[column] as never));
          restoredRows += 1;
        }
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw new Error(`Restore was rolled back: ${error instanceof Error ? error.message : "the backup did not match this Gideon version."}`, { cause: error });
    } finally {
      this.db.exec("PRAGMA foreign_keys = ON");
    }
    return { restoredTables: tables.length, restoredRows };
  }

  /** Deletes one category of local data; conversations cascade to their messages and receipts. */
  selectiveDelete(category: SelectiveDeleteInput["category"]): number {
    const statements: Record<SelectiveDeleteInput["category"], string[]> = {
      conversations: ["DELETE FROM conversations"],
      missions: ["DELETE FROM missions"],
      workflows: ["DELETE FROM workflows"],
      memories: ["DELETE FROM memories"],
      receipts: ["DELETE FROM action_receipts"],
      traces: ["DELETE FROM trace_events"],
      providers: ["DELETE FROM provider_configurations"],
      extensions: ["DELETE FROM mcp_servers", "DELETE FROM plugins"],
    };
    let deleted = 0;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const statement of statements[category]) deleted += Number(this.db.prepare(statement).run().changes);
      this.db.exec("COMMIT");
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
    return deleted;
  }

  /** Merges a conversations export additively with regenerated identifiers. */
  importConversations(data: DataExport): number {
    const idMap = new Map<string, string>();
    let rows = 0;
    this.db.exec("BEGIN IMMEDIATE");
    try {
      for (const row of data.tables.conversations ?? []) {
        const next = randomUUID();
        idMap.set(String(row.id), next);
        this.db.prepare("INSERT INTO conversations (id, title, archived, parent_id, created_at, updated_at) VALUES (?,?,?,NULL,?,?)")
          .run(next, String(row.title ?? "Imported conversation"), Number(row.archived ?? 0), String(row.created_at ?? new Date().toISOString()), String(row.updated_at ?? new Date().toISOString()));
        rows += 1;
      }
      const messageIds = new Map<string, string>();
      for (const row of data.tables.messages ?? []) {
        const conversationId = idMap.get(String(row.conversation_id));
        if (!conversationId) continue;
        const messageId = randomUUID();
        messageIds.set(String(row.id), messageId);
        this.db.prepare("INSERT INTO messages (id, conversation_id, role, content, status, created_at) VALUES (?,?,?,?,?,?)")
          .run(messageId, conversationId, String(row.role), String(row.content ?? ""), String(row.status ?? "complete"), String(row.created_at ?? new Date().toISOString()));
        rows += 1;
      }
      for (const row of data.tables.message_attachments ?? []) {
        const messageId = messageIds.get(String(row.message_id));
        if (!messageId) continue;
        this.db.prepare("INSERT INTO message_attachments (id, message_id, position, name, mime_type, data_base64) VALUES (?,?,?,?,?,?)")
          .run(randomUUID(), messageId, Number(row.position ?? 0), String(row.name), String(row.mime_type), String(row.data_base64));
        rows += 1;
      }
      this.db.exec("COMMIT");
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
    return rows;
  }

  /** Replaces the settings tables from a settings export while keeping every other table. */
  importSettings(data: DataExport): number {
    // Only these two tables are touched. Round-tripping every table through an export would replace
    // provider credential references with their export placeholder.
    return this.restore(data, ["app_settings", "org_policy"]).restoredRows;
  }

  /** Lists the opaque credential references so callers can purge the matching vault entries. */
  credentialReferences(): string[] {
    return (this.db.prepare("SELECT credential_ref FROM provider_configurations").all() as Array<{ credential_ref: string }>)
      .map((row) => row.credential_ref);
  }

  /** Wipes every data table. The caller clears the vault and removes recovery directories. */
  deleteAllLocalData(): number {
    this.db.exec("PRAGMA foreign_keys = OFF");
    this.db.exec("BEGIN IMMEDIATE");
    let deleted = 0;
    try {
      for (const table of dataTables) deleted += Number(this.db.prepare(`DELETE FROM ${table}`).run().changes);
      this.db.exec("COMMIT");
    } catch (error) { this.db.exec("ROLLBACK"); throw error; }
    finally { this.db.exec("PRAGMA foreign_keys = ON"); }
    return deleted;
  }
}

/**
 * Startup recovery for interrupted atomic file operations: every Gideon atomic write goes through
 * a sibling `*.tmp` followed by rename, so an orphaned `.tmp` older than the grace period is a
 * crashed half-write and is safe to remove. Returns the removed paths for diagnostics.
 */
export function cleanupInterruptedAtomicWrites(roots: string[], graceMs = 15 * 60_000): string[] {
  const removed: string[] = [];
  const cutoff = Date.now() - graceMs;
  const visit = (directory: string, depth: number): void => {
    if (depth > 4 || !existsSync(directory)) return;
    let entries: string[];
    try { entries = readdirSync(directory); } catch { return; }
    for (const entry of entries) {
      const path = join(directory, entry);
      let stats;
      try { stats = statSync(path); } catch { continue; }
      if (stats.isDirectory()) visit(path, depth + 1);
      else if (entry.endsWith(".tmp") && stats.mtimeMs < cutoff) {
        try { rmSync(path, { force: true }); removed.push(path); } catch { /* Leave undeletable files for the next startup. */ }
      }
    }
  };
  for (const root of roots) visit(root, 0);
  return removed;
}
