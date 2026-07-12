import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  conversationSchema, messageSchema, providerConfigurationSchema, workspaceSchema,
  actionReceiptSchema,
  type ActionReceipt, type Conversation, type Message, type ProviderConfiguration, type SaveProviderInput, type Workspace,
} from "@shared/contracts";
import { redactSensitiveText } from "../security/trace-redaction";

type ProviderRow = {
  id: string; provider: string; model: string; credential_ref: string; temperature: number; max_tokens: number; timeout_ms: number;
  local_only: number; failure_count: number; circuit_open_until: string | null; updated_at: string;
};
type ConversationRow = { id: string; title: string; archived: number; parent_id: string | null; created_at: string; updated_at: string };
type MessageRow = { id: string; conversation_id: string; role: string; content: string; status: string; created_at: string };
type ReceiptRow = { id: string; conversation_id: string; request_id: string; tool_name: string; risk: string; status: string; summary: string; created_at: string; exit_code: number | null; duration_ms: number | null; changed_files_json: string | null; output_truncated: number | null };
type WorkspaceScopeRow = { id: string; path: string; name: string; last_used_at: string };

export class ProviderRepository {
  constructor(private readonly db: DatabaseSync) {}

  getActive(): (ProviderConfiguration & { credentialRef: string }) | null {
    const row = this.db.prepare(`SELECT id, provider, model, credential_ref, temperature, max_tokens, timeout_ms, local_only, failure_count, circuit_open_until, updated_at
      FROM provider_configurations WHERE is_active = 1 ORDER BY updated_at DESC LIMIT 1`).get() as ProviderRow | undefined;
    return row ? toStoredProvider(row) : null;
  }

  list(): Array<ProviderConfiguration & { credentialRef: string }> {
    return (this.db.prepare(`SELECT id, provider, model, credential_ref, temperature, max_tokens, timeout_ms, local_only, failure_count, circuit_open_until, updated_at
      FROM provider_configurations ORDER BY is_active DESC, updated_at DESC`).all() as ProviderRow[]).map(toStoredProvider);
  }

  save(input: SaveProviderInput, credentialRef: string): ProviderConfiguration {
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("UPDATE provider_configurations SET is_active = 0").run();
      this.db.prepare(`INSERT INTO provider_configurations
        (id, provider, model, credential_ref, temperature, max_tokens, timeout_ms, local_only, failure_count, circuit_open_until, is_active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 1, ?, ?)`).run(
        id, input.provider, input.model, credentialRef, input.temperature, input.maxTokens, input.timeoutMs, input.localOnly ? 1 : 0, now, now,
      );
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return providerConfigurationSchema.parse({
      id, provider: input.provider, model: input.model, hasCredential: true,
      temperature: input.temperature, maxTokens: input.maxTokens, timeoutMs: input.timeoutMs,
      localOnly: input.localOnly, failureCount: 0, circuitOpenUntil: null, updatedAt: now,
    });
  }

  activate(id: string): ProviderConfiguration {
    const row = this.db.prepare(`SELECT id, provider, model, credential_ref, temperature, max_tokens, timeout_ms, local_only, failure_count, circuit_open_until, updated_at
      FROM provider_configurations WHERE id = ?`).get(id) as ProviderRow | undefined;
    if (!row) throw new Error("Provider configuration not found.");
    const now = new Date().toISOString();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("UPDATE provider_configurations SET is_active = 0").run();
      this.db.prepare("UPDATE provider_configurations SET is_active = 1, updated_at = ? WHERE id = ?").run(now, id);
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return providerConfigurationSchema.parse({
      id, provider: row.provider, model: row.model, hasCredential: true,
      temperature: row.temperature, maxTokens: row.max_tokens, timeoutMs: row.timeout_ms,
      localOnly: row.local_only === 1, failureCount: row.failure_count, circuitOpenUntil: row.circuit_open_until, updatedAt: now,
    });
  }

  markSuccess(id: string): void {
    this.db.prepare("UPDATE provider_configurations SET failure_count = 0, circuit_open_until = NULL WHERE id = ?").run(id);
  }

  markFailure(id: string): ProviderConfiguration | null {
    const stored = this.list().find((provider) => provider.id === id);
    if (!stored) return null;
    const failures = stored.failureCount + 1;
    const circuitOpenUntil = failures >= 2 ? new Date(Date.now() + 5 * 60_000).toISOString() : null;
    this.db.prepare("UPDATE provider_configurations SET failure_count = ?, circuit_open_until = ? WHERE id = ?").run(failures, circuitOpenUntil, id);
    const row = this.db.prepare(`SELECT id, provider, model, credential_ref, temperature, max_tokens, timeout_ms, local_only, failure_count, circuit_open_until, updated_at
      FROM provider_configurations WHERE id = ?`).get(id) as ProviderRow | undefined;
    return row ? toStoredProvider(row) : null;
  }
}

function toStoredProvider(row: ProviderRow): ProviderConfiguration & { credentialRef: string } {
  return {
    ...providerConfigurationSchema.parse({
      id: row.id, provider: row.provider, model: row.model, hasCredential: true, updatedAt: row.updated_at,
      temperature: row.temperature, maxTokens: row.max_tokens, timeoutMs: row.timeout_ms,
      localOnly: row.local_only === 1, failureCount: row.failure_count, circuitOpenUntil: row.circuit_open_until,
    }),
    credentialRef: row.credential_ref,
  };
}

export class ConversationRepository {
  constructor(private readonly db: DatabaseSync) {}
  list(): Conversation[] {
    return (this.db.prepare(`SELECT id, title, archived, parent_id, created_at, updated_at
      FROM conversations WHERE archived = 0 ORDER BY updated_at DESC`).all() as ConversationRow[]).map(toConversation);
  }
  listArchived(): Conversation[] {
    return (this.db.prepare(`SELECT id, title, archived, parent_id, created_at, updated_at
      FROM conversations WHERE archived = 1 ORDER BY updated_at DESC`).all() as ConversationRow[]).map(toConversation);
  }
  search(query: string): Conversation[] {
    const pattern = `%${query.replaceAll("%", "\\%").replaceAll("_", "\\_")}%`;
    return (this.db.prepare(`SELECT id, title, archived, parent_id, created_at, updated_at FROM conversations
      WHERE archived = 0 AND title LIKE ? ESCAPE '\\' ORDER BY updated_at DESC LIMIT 100`).all(pattern) as ConversationRow[]).map(toConversation);
  }
  create(title: string, parentId: string | null = null): Conversation {
    const id = randomUUID();
    const now = new Date().toISOString();
    this.db.prepare("INSERT INTO conversations (id, title, archived, parent_id, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?)").run(id, title, parentId, now, now);
    return conversationSchema.parse({ id, title, archived: false, parentId, createdAt: now, updatedAt: now });
  }
  get(id: string): Conversation | null {
    const row = this.db.prepare("SELECT id, title, archived, parent_id, created_at, updated_at FROM conversations WHERE id = ?").get(id) as ConversationRow | undefined;
    return row ? toConversation(row) : null;
  }
  rename(id: string, title: string): Conversation {
    const now = new Date().toISOString();
    if (this.db.prepare("UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?").run(title, now, id).changes !== 1) {
      throw new Error("Conversation not found.");
    }
    const conversation = this.get(id);
    if (!conversation) throw new Error("Conversation not found.");
    return conversation;
  }
  archive(id: string): boolean {
    return this.db.prepare("UPDATE conversations SET archived = 1, updated_at = ? WHERE id = ?")
      .run(new Date().toISOString(), id).changes === 1;
  }
  unarchive(id: string): Conversation {
    const now = new Date().toISOString();
    if (this.db.prepare("UPDATE conversations SET archived = 0, updated_at = ? WHERE id = ?").run(now, id).changes !== 1) {
      throw new Error("Conversation not found.");
    }
    const conversation = this.get(id);
    if (!conversation) throw new Error("Conversation not found.");
    return conversation;
  }
  delete(id: string): boolean {
    return this.db.prepare("DELETE FROM conversations WHERE id = ?").run(id).changes === 1;
  }
  touch(id: string): void {
    this.db.prepare("UPDATE conversations SET updated_at = ? WHERE id = ?").run(new Date().toISOString(), id);
  }
}

export class MessageRepository {
  constructor(private readonly db: DatabaseSync) {}
  list(conversationId: string): Message[] {
    return (this.db.prepare(`SELECT id, conversation_id, role, content, status, created_at
      FROM messages WHERE conversation_id = ? ORDER BY created_at ASC`).all(conversationId) as MessageRow[]).map(toMessage);
  }
  create(input: Omit<Message, "id" | "createdAt">): Message {
    const message = messageSchema.parse({ ...input, id: randomUUID(), createdAt: new Date().toISOString() });
    this.db.prepare(`INSERT INTO messages (id, conversation_id, role, content, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?)`).run(message.id, message.conversationId, message.role, message.content, message.status, message.createdAt);
    return message;
  }
}

export class ActionReceiptRepository {
  constructor(private readonly db: DatabaseSync) {}
  create(input: Omit<ActionReceipt, "id" | "createdAt">): ActionReceipt {
    const receipt = actionReceiptSchema.parse({ ...input, summary: redactSensitiveText(input.summary), id: randomUUID(), createdAt: new Date().toISOString() });
    this.db.prepare(`INSERT INTO action_receipts
      (id, conversation_id, request_id, tool_name, risk, status, summary, created_at, exit_code, duration_ms, changed_files_json, output_truncated)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      receipt.id, receipt.conversationId, receipt.requestId, receipt.toolName,
      receipt.risk, receipt.status, receipt.summary, receipt.createdAt,
      receipt.exitCode ?? null, receipt.durationMs ?? null, receipt.changedFiles ? JSON.stringify(receipt.changedFiles) : null,
      receipt.outputTruncated === undefined ? null : Number(receipt.outputTruncated),
    );
    return receipt;
  }
  list(conversationId: string): ActionReceipt[] {
    const rows = this.db.prepare(`SELECT id, conversation_id, request_id, tool_name, risk, status, summary, created_at,
      exit_code, duration_ms, changed_files_json, output_truncated
      FROM action_receipts WHERE conversation_id = ? ORDER BY created_at DESC`).all(conversationId) as ReceiptRow[];
    return rows.map((row) => actionReceiptSchema.parse({
      id: row.id, conversationId: row.conversation_id, requestId: row.request_id,
      toolName: row.tool_name, risk: row.risk, status: row.status,
      summary: row.summary, createdAt: row.created_at, exitCode: row.exit_code, durationMs: row.duration_ms ?? undefined,
      changedFiles: row.changed_files_json ? JSON.parse(row.changed_files_json) as unknown : undefined,
      outputTruncated: row.output_truncated === null ? undefined : Boolean(row.output_truncated),
    }));
  }
}

export class WorkspaceScopeRepository {
  constructor(private readonly db: DatabaseSync) {}

  list(): Workspace[] {
    return (this.db.prepare(`SELECT id, path, name, last_used_at FROM workspace_scopes
      ORDER BY last_used_at DESC`).all() as WorkspaceScopeRow[]).map(toWorkspace);
  }

  get(id: string): Workspace | null {
    const row = this.db.prepare("SELECT id, path, name, last_used_at FROM workspace_scopes WHERE id = ?")
      .get(id) as WorkspaceScopeRow | undefined;
    return row ? toWorkspace(row) : null;
  }

  grant(path: string, name: string): Workspace {
    const existing = this.db.prepare("SELECT id FROM workspace_scopes WHERE path = ?").get(path) as { id: string } | undefined;
    const id = existing?.id ?? randomUUID();
    const now = new Date().toISOString();
    this.db.prepare(`INSERT INTO workspace_scopes (id, path, name, created_at, last_used_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(path) DO UPDATE SET name = excluded.name, last_used_at = excluded.last_used_at`)
      .run(id, path, name, now, now);
    return workspaceSchema.parse({ id, path, name, lastUsedAt: now });
  }

  touch(id: string): Workspace {
    const existing = this.get(id);
    if (!existing) throw new Error("Workspace scope not found.");
    const now = new Date().toISOString();
    this.db.prepare("UPDATE workspace_scopes SET last_used_at = ? WHERE id = ?").run(now, id);
    return { ...existing, lastUsedAt: now };
  }

  revoke(id: string): boolean {
    return this.db.prepare("DELETE FROM workspace_scopes WHERE id = ?").run(id).changes > 0;
  }
}

function toConversation(row: ConversationRow): Conversation {
  return conversationSchema.parse({
    id: row.id, title: row.title, archived: row.archived === 1, parentId: row.parent_id,
    createdAt: row.created_at, updatedAt: row.updated_at,
  });
}
function toMessage(row: MessageRow): Message {
  return messageSchema.parse({ id: row.id, conversationId: row.conversation_id, role: row.role, content: row.content, status: row.status, createdAt: row.created_at });
}
function toWorkspace(row: WorkspaceScopeRow): Workspace {
  return workspaceSchema.parse({ id: row.id, path: row.path, name: row.name, lastUsedAt: row.last_used_at });
}
