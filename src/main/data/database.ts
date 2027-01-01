import { copyFileSync, existsSync, mkdirSync, renameSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export type DatabaseStartupStatus = {
  state: "healthy" | "migrated" | "recovered";
  notice: string | null;
  backupPath: string | null;
  quarantinedPath: string | null;
};

const migrations = [{ version: 1, sql: `
  CREATE TABLE IF NOT EXISTS provider_configurations (
    id TEXT PRIMARY KEY, provider TEXT NOT NULL, model TEXT NOT NULL,
    credential_ref TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('complete', 'failed')),
    created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS messages_conversation_created ON messages(conversation_id, created_at);
` }, { version: 2, sql: `
  CREATE TABLE IF NOT EXISTS action_receipts (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL,
    tool_name TEXT NOT NULL,
    risk TEXT NOT NULL CHECK (risk IN ('low', 'medium', 'high')),
    status TEXT NOT NULL CHECK (status IN ('completed', 'denied', 'failed')),
    summary TEXT NOT NULL,
    created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS receipts_conversation_created ON action_receipts(conversation_id, created_at);
` }, { version: 3, sql: `
  CREATE TABLE IF NOT EXISTS workspace_scopes (
    id TEXT PRIMARY KEY,
    path TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_used_at TEXT NOT NULL
  ) STRICT;
` }, { version: 4, sql: `
  ALTER TABLE conversations ADD COLUMN archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1));
  ALTER TABLE conversations ADD COLUMN parent_id TEXT REFERENCES conversations(id) ON DELETE SET NULL;
  CREATE INDEX IF NOT EXISTS conversations_archived_updated ON conversations(archived, updated_at DESC);
` }, { version: 5, sql: `
  ALTER TABLE provider_configurations ADD COLUMN temperature REAL NOT NULL DEFAULT 0.25 CHECK (temperature >= 0 AND temperature <= 2);
  ALTER TABLE provider_configurations ADD COLUMN max_tokens INTEGER NOT NULL DEFAULT 2048 CHECK (max_tokens >= 64 AND max_tokens <= 32000);
  ALTER TABLE provider_configurations ADD COLUMN timeout_ms INTEGER NOT NULL DEFAULT 60000 CHECK (timeout_ms >= 5000 AND timeout_ms <= 300000);
  ALTER TABLE provider_configurations ADD COLUMN local_only INTEGER NOT NULL DEFAULT 0 CHECK (local_only IN (0, 1));
  ALTER TABLE provider_configurations ADD COLUMN failure_count INTEGER NOT NULL DEFAULT 0 CHECK (failure_count >= 0);
  ALTER TABLE provider_configurations ADD COLUMN circuit_open_until TEXT;
  CREATE INDEX IF NOT EXISTS provider_configurations_active_status ON provider_configurations(is_active, circuit_open_until, updated_at DESC);
` }, { version: 6, sql: `
  ALTER TABLE action_receipts ADD COLUMN exit_code INTEGER;
  ALTER TABLE action_receipts ADD COLUMN duration_ms INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0);
  ALTER TABLE action_receipts ADD COLUMN changed_files_json TEXT;
  ALTER TABLE action_receipts ADD COLUMN output_truncated INTEGER CHECK (output_truncated IS NULL OR output_truncated IN (0, 1));
` }, { version: 7, sql: `
  CREATE TABLE missions (id TEXT PRIMARY KEY, objective TEXT NOT NULL, status TEXT NOT NULL, owner TEXT NOT NULL, parent_id TEXT REFERENCES missions(id) ON DELETE SET NULL, provider_override TEXT, budget_json TEXT NOT NULL, consumed_json TEXT NOT NULL, report TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
  CREATE TABLE mission_steps (id TEXT PRIMARY KEY, mission_id TEXT NOT NULL REFERENCES missions(id) ON DELETE CASCADE, title TEXT NOT NULL, description TEXT NOT NULL, status TEXT NOT NULL, progress REAL NOT NULL, dependencies_json TEXT NOT NULL, retries INTEGER NOT NULL, max_retries INTEGER NOT NULL, capability_scope TEXT NOT NULL, workspace_paths_json TEXT NOT NULL, artifact TEXT, output TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
  CREATE INDEX mission_steps_mission ON mission_steps(mission_id, created_at);
  CREATE TABLE mission_checkpoints (mission_id TEXT NOT NULL REFERENCES missions(id) ON DELETE CASCADE, sequence INTEGER NOT NULL, state_json TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (mission_id, sequence)) STRICT;
  CREATE TABLE workflows (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, version INTEGER NOT NULL, status TEXT NOT NULL, trigger_json TEXT NOT NULL, nodes_json TEXT NOT NULL, approval_policy TEXT NOT NULL, source_mission_id TEXT REFERENCES missions(id) ON DELETE SET NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
  CREATE TABLE workflow_runs (id TEXT PRIMARY KEY, workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE, status TEXT NOT NULL, dry_run INTEGER NOT NULL, input_json TEXT NOT NULL, log_json TEXT NOT NULL, checkpoint_json TEXT NOT NULL, started_at TEXT NOT NULL, completed_at TEXT) STRICT;
  CREATE INDEX workflow_runs_workflow ON workflow_runs(workflow_id, started_at DESC);
  CREATE TABLE memories (id TEXT PRIMARY KEY, scope TEXT NOT NULL, workspace_id TEXT, content TEXT NOT NULL, provenance_type TEXT NOT NULL, provenance_id TEXT NOT NULL, sensitive INTEGER NOT NULL, consented INTEGER NOT NULL, pinned INTEGER NOT NULL, expires_at TEXT, embedding_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
  CREATE INDEX memories_scope_workspace ON memories(scope, workspace_id, updated_at DESC);
` }, { version: 8, sql: `
  CREATE TABLE mcp_servers (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, transport TEXT NOT NULL CHECK (transport IN ('http', 'stdio')), endpoint TEXT NOT NULL, scopes_json TEXT NOT NULL, approved INTEGER NOT NULL CHECK (approved IN (0, 1)), enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)), health_json TEXT NOT NULL, tools_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
  CREATE TABLE plugins (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, version TEXT NOT NULL, description TEXT NOT NULL, publisher TEXT NOT NULL, source TEXT NOT NULL CHECK (source IN ('skill-dock', 'private', 'file')), capabilities_json TEXT NOT NULL, manifest_json TEXT NOT NULL, previous_manifest_json TEXT, status TEXT NOT NULL CHECK (status IN ('enabled', 'disabled', 'failed')), status_detail TEXT, installed_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
  CREATE TABLE plugin_keys (id TEXT PRIMARY KEY, name TEXT NOT NULL, public_key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL) STRICT;
  CREATE TABLE trace_events (id TEXT PRIMARY KEY, category TEXT NOT NULL CHECK (category IN ('agent', 'workflow', 'model', 'tool', 'evaluation')), name TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('ok', 'error')), attributes_json TEXT NOT NULL, duration_ms INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0), created_at TEXT NOT NULL) STRICT;
  CREATE INDEX trace_events_created ON trace_events(created_at DESC);
  CREATE INDEX trace_events_category ON trace_events(category, created_at DESC);
  CREATE TABLE app_settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
` }, { version: 9, sql: `
  CREATE TABLE accounts (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, key_salt TEXT NOT NULL, key_verifier TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
  CREATE TABLE org_policy (id INTEGER PRIMARY KEY CHECK (id = 1), policy_json TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
  CREATE TABLE shared_workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_email TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
  CREATE TABLE shared_workspace_members (workspace_id TEXT NOT NULL REFERENCES shared_workspaces(id) ON DELETE CASCADE, email TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'member', 'viewer')), PRIMARY KEY (workspace_id, email)) STRICT;
  CREATE TABLE remote_approvals (id TEXT PRIMARY KEY, mission_id TEXT, summary TEXT NOT NULL, risk TEXT NOT NULL CHECK (risk IN ('medium', 'high')), state TEXT NOT NULL CHECK (state IN ('pending', 'approved', 'denied', 'expired')), requested_at TEXT NOT NULL, decided_at TEXT, expires_at TEXT NOT NULL) STRICT;
  CREATE TABLE audit_log (id TEXT PRIMARY KEY, category TEXT NOT NULL CHECK (category IN ('approval', 'deletion', 'policy', 'account', 'data', 'extension')), action TEXT NOT NULL, detail TEXT NOT NULL, actor_email TEXT, created_at TEXT NOT NULL) STRICT;
  CREATE INDEX audit_log_created ON audit_log(created_at DESC);
  CREATE TABLE quota_usage (day TEXT PRIMARY KEY, tokens INTEGER NOT NULL CHECK (tokens >= 0), cost_usd REAL NOT NULL CHECK (cost_usd >= 0), missions INTEGER NOT NULL CHECK (missions >= 0)) STRICT;
` }, { version: 10, sql: `
  CREATE TABLE provider_configurations_v10 (
    id TEXT PRIMARY KEY, provider TEXT NOT NULL, label TEXT, model TEXT NOT NULL, base_url TEXT,
    credential_ref TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    temperature REAL CHECK (temperature IS NULL OR (temperature >= 0 AND temperature <= 2)),
    max_tokens INTEGER NOT NULL DEFAULT 8192 CHECK (max_tokens >= 64 AND max_tokens <= 128000),
    timeout_ms INTEGER NOT NULL DEFAULT 120000 CHECK (timeout_ms >= 5000 AND timeout_ms <= 600000),
    local_only INTEGER NOT NULL DEFAULT 0 CHECK (local_only IN (0, 1)),
    failure_count INTEGER NOT NULL DEFAULT 0 CHECK (failure_count >= 0),
    circuit_open_until TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  ) STRICT;
  -- Values still at the old defaults move to the new ones. Deliberate choices are kept as they are.
  INSERT INTO provider_configurations_v10
    (id, provider, label, model, base_url, credential_ref, is_active, temperature, max_tokens, timeout_ms, local_only, failure_count, circuit_open_until, created_at, updated_at)
    SELECT id, provider, NULL, model, NULL, credential_ref, is_active,
      CASE WHEN temperature = 0.25 THEN NULL ELSE temperature END,
      CASE WHEN max_tokens = 2048 THEN 8192 ELSE max_tokens END,
      CASE WHEN timeout_ms = 60000 THEN 120000 ELSE timeout_ms END,
      local_only, 0, NULL, created_at, updated_at FROM provider_configurations;
  DROP TABLE provider_configurations;
  ALTER TABLE provider_configurations_v10 RENAME TO provider_configurations;
  CREATE INDEX provider_configurations_active_status ON provider_configurations(is_active, circuit_open_until, updated_at DESC);
  CREATE TABLE message_attachments (
    id TEXT PRIMARY KEY, message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    position INTEGER NOT NULL, name TEXT NOT NULL, mime_type TEXT NOT NULL, data_base64 TEXT NOT NULL
  ) STRICT;
  CREATE INDEX message_attachments_message ON message_attachments(message_id, position);
  CREATE TABLE task_conversations (
    owner_id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, created_at TEXT NOT NULL
  ) STRICT;
` }] as const;

export class GideonDatabase {
  readonly connection: DatabaseSync;
  readonly startupStatus: DatabaseStartupStatus;
  private readonly path: string;

  constructor(path: string) {
    this.path = path;
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    const existed = path !== ":memory:" && existsSync(path);
    let connection: DatabaseSync | null = null;
    let recovered: DatabaseStartupStatus | null = null;
    try {
      connection = this.open(path);
      this.assertIntegrity(connection);
    } catch {
      connection?.close();
      if (path === ":memory:") throw new Error("The in-memory database failed its integrity check.");
      const quarantinedPath = this.quarantine(path);
      connection = this.open(path);
      recovered = {
        state: "recovered",
        notice: "Gideon isolated a damaged database and started a clean one. The original was preserved for recovery.",
        backupPath: null,
        quarantinedPath,
      };
    }
    this.connection = connection;
    const backupPath = this.migrate(existed && !recovered);
    this.startupStatus = recovered ?? (backupPath ? {
      state: "migrated",
      notice: "Gideon upgraded the local database after creating a recovery backup.",
      backupPath,
      quarantinedPath: null,
    } : { state: "healthy", notice: null, backupPath: null, quarantinedPath: null });
  }

  close(): void {
    if (this.connection.isOpen) this.connection.close();
  }

  private open(path: string): DatabaseSync {
    const connection = new DatabaseSync(path, { timeout: 5_000 });
    try {
      connection.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
      return connection;
    } catch (error) {
      if (connection.isOpen) connection.close();
      throw error;
    }
  }

  private assertIntegrity(connection: DatabaseSync): void {
    const rows = connection.prepare("PRAGMA integrity_check").all() as Array<{ integrity_check: string }>;
    if (rows.length !== 1 || rows[0]?.integrity_check !== "ok") throw new Error("Database integrity check failed.");
  }

  private migrate(backupExisting: boolean): string | null {
    this.connection.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL
    ) STRICT;`);
    const applied = new Set(
      (this.connection.prepare("SELECT version FROM schema_migrations").all() as Array<{ version: number }>)
        .map((row) => row.version),
    );
    const pending = migrations.filter((migration) => !applied.has(migration.version));
    let backupPath: string | null = null;
    if (pending.length && backupExisting && this.path !== ":memory:") {
      this.connection.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      backupPath = `${this.path}.backup-${timestamp()}`;
      copyFileSync(this.path, backupPath);
    }
    for (const migration of pending) {
      this.connection.exec("BEGIN IMMEDIATE");
      try {
        this.connection.exec(migration.sql);
        this.connection.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)")
          .run(migration.version, new Date().toISOString());
        this.connection.exec("COMMIT");
      } catch (error) {
        this.connection.exec("ROLLBACK");
        throw error;
      }
    }
    return backupPath;
  }

  private quarantine(path: string): string {
    const quarantinedPath = `${path}.corrupt-${timestamp()}`;
    if (existsSync(path)) renameSync(path, quarantinedPath);
    for (const suffix of ["-wal", "-shm"]) {
      const sidecar = `${path}${suffix}`;
      if (existsSync(sidecar)) renameSync(sidecar, `${quarantinedPath}${suffix}`);
    }
    return quarantinedPath;
  }
}

function timestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}
