import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  mcpServerSchema, osSettingsSchema, pluginKeySchema, pluginRecordSchema, traceEventSchema,
  type McpServer, type ObservabilitySummary, type OsSettings, type PluginKey,
  type PluginManifest, type PluginRecord, type SaveMcpServerInput, type TraceEvent,
} from "@shared/extension-contracts";

export type McpServerHealth = McpServer["health"];

const json = (value: unknown): string => JSON.stringify(value);
const parse = <T>(value: string): T => JSON.parse(value) as T;
const now = (): string => new Date().toISOString();

export class McpServerRepository {
  constructor(private readonly db: DatabaseSync) {}
  list(): McpServer[] { return (this.db.prepare("SELECT * FROM mcp_servers ORDER BY name").all() as Array<Record<string, unknown>>).map(toMcpServer); }
  get(id: string): McpServer | null { const row = this.db.prepare("SELECT * FROM mcp_servers WHERE id=?").get(id) as Record<string, unknown> | undefined; return row ? toMcpServer(row) : null; }
  save(input: SaveMcpServerInput): McpServer {
    const existing = input.id ? this.get(input.id) : null;
    const id = existing?.id ?? randomUUID(), created = existing?.createdAt ?? now(), at = now();
    const health = { state: "unknown", detail: "Not checked since the last configuration change.", checkedAt: null };
    this.db.prepare(`INSERT INTO mcp_servers VALUES (?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name, transport=excluded.transport, endpoint=excluded.endpoint, scopes_json=excluded.scopes_json,
      approved=excluded.approved, enabled=excluded.enabled, health_json=excluded.health_json, tools_json=excluded.tools_json, updated_at=excluded.updated_at`)
      .run(id, input.name, input.transport, input.endpoint, json(input.scopes), 0, 0, json(health), json([]), created, at);
    return this.get(id)!;
  }
  setApproval(id: string, approved: boolean): McpServer {
    const server = this.get(id); if (!server) throw new Error("MCP server not found.");
    this.db.prepare("UPDATE mcp_servers SET approved=?, enabled=CASE WHEN ?=0 THEN 0 ELSE enabled END, updated_at=? WHERE id=?").run(approved ? 1 : 0, approved ? 1 : 0, now(), id);
    return this.get(id)!;
  }
  setEnabled(id: string, enabled: boolean): McpServer {
    const server = this.get(id); if (!server) throw new Error("MCP server not found.");
    if (enabled && !server.approved) throw new Error("Review and approve this server's capabilities before enabling it.");
    this.db.prepare("UPDATE mcp_servers SET enabled=?, updated_at=? WHERE id=?").run(enabled ? 1 : 0, now(), id);
    return this.get(id)!;
  }
  setHealth(id: string, health: McpServerHealth): McpServer {
    if (!this.get(id)) throw new Error("MCP server not found.");
    this.db.prepare("UPDATE mcp_servers SET health_json=?, updated_at=? WHERE id=?").run(json(health), now(), id);
    return this.get(id)!;
  }
  setDiscoveredTools(id: string, tools: McpServer["discoveredTools"]): McpServer {
    if (!this.get(id)) throw new Error("MCP server not found.");
    this.db.prepare("UPDATE mcp_servers SET tools_json=?, updated_at=? WHERE id=?").run(json(tools.slice(0, 200)), now(), id);
    return this.get(id)!;
  }
  remove(id: string): boolean { return this.db.prepare("DELETE FROM mcp_servers WHERE id=?").run(id).changes === 1; }
}
function toMcpServer(row: Record<string, unknown>): McpServer {
  return mcpServerSchema.parse({
    id: row.id, name: row.name, transport: row.transport, endpoint: row.endpoint, scopes: parse(String(row.scopes_json)),
    approved: row.approved === 1, enabled: row.enabled === 1, health: parse(String(row.health_json)),
    discoveredTools: parse(String(row.tools_json)), createdAt: row.created_at, updatedAt: row.updated_at,
  });
}

export class PluginRepository {
  constructor(private readonly db: DatabaseSync) {}
  list(): PluginRecord[] { return (this.db.prepare("SELECT * FROM plugins ORDER BY name").all() as Array<Record<string, unknown>>).map(toPluginRecord); }
  get(id: string): PluginRecord | null { const row = this.db.prepare("SELECT * FROM plugins WHERE id=?").get(id) as Record<string, unknown> | undefined; return row ? toPluginRecord(row) : null; }
  getByName(name: string): PluginRecord | null { const row = this.db.prepare("SELECT * FROM plugins WHERE name=?").get(name) as Record<string, unknown> | undefined; return row ? toPluginRecord(row) : null; }
  manifest(id: string): PluginManifest | null { const row = this.db.prepare("SELECT manifest_json FROM plugins WHERE id=?").get(id) as { manifest_json: string } | undefined; return row ? parse<PluginManifest>(row.manifest_json) : null; }
  previousManifest(id: string): PluginManifest | null { const row = this.db.prepare("SELECT previous_manifest_json FROM plugins WHERE id=?").get(id) as { previous_manifest_json: string | null } | undefined; return row?.previous_manifest_json ? parse<PluginManifest>(row.previous_manifest_json) : null; }
  install(manifest: PluginManifest, source: PluginRecord["source"], status: PluginRecord["status"], statusDetail: string | null): PluginRecord {
    const existing = this.getByName(manifest.name), at = now();
    const id = existing?.id ?? randomUUID(), installed = existing?.installedAt ?? at;
    const previous = existing ? json(this.manifest(existing.id)) : null;
    this.db.prepare(`INSERT INTO plugins VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET version=excluded.version, description=excluded.description, publisher=excluded.publisher, source=excluded.source,
      capabilities_json=excluded.capabilities_json, manifest_json=excluded.manifest_json, previous_manifest_json=excluded.previous_manifest_json,
      status=excluded.status, status_detail=excluded.status_detail, updated_at=excluded.updated_at`)
      .run(id, manifest.name, manifest.version, manifest.description, manifest.publisher, source, json(manifest.capabilities), json(manifest), previous, status, statusDetail, installed, at);
    return this.get(id)!;
  }
  setStatus(id: string, status: PluginRecord["status"], statusDetail: string | null): PluginRecord {
    if (!this.get(id)) throw new Error("Plugin not found.");
    this.db.prepare("UPDATE plugins SET status=?, status_detail=?, updated_at=? WHERE id=?").run(status, statusDetail, now(), id);
    return this.get(id)!;
  }
  rollback(id: string): PluginRecord {
    const previous = this.previousManifest(id);
    if (!previous) throw new Error("This plugin has no previous version to roll back to.");
    this.db.prepare("UPDATE plugins SET version=?, description=?, publisher=?, capabilities_json=?, manifest_json=?, previous_manifest_json=NULL, status='disabled', status_detail='Rolled back; re-enable after review.', updated_at=? WHERE id=?")
      .run(previous.version, previous.description, previous.publisher, json(previous.capabilities), json(previous), now(), id);
    return this.get(id)!;
  }
  remove(id: string): boolean { return this.db.prepare("DELETE FROM plugins WHERE id=?").run(id).changes === 1; }
}
function toPluginRecord(row: Record<string, unknown>): PluginRecord {
  const manifest = parse<PluginManifest>(String(row.manifest_json));
  const previous = row.previous_manifest_json ? parse<PluginManifest>(String(row.previous_manifest_json)) : null;
  return pluginRecordSchema.parse({
    id: row.id, name: row.name, version: row.version, description: row.description, publisher: row.publisher, source: row.source,
    capabilities: parse(String(row.capabilities_json)), toolCount: manifest.tools.length, status: row.status,
    statusDetail: row.status_detail, previousVersion: previous?.version ?? null, installedAt: row.installed_at, updatedAt: row.updated_at,
  });
}

export class PluginKeyRepository {
  constructor(private readonly db: DatabaseSync) {}
  list(): PluginKey[] { return (this.db.prepare("SELECT * FROM plugin_keys ORDER BY created_at").all() as Array<Record<string, unknown>>).map((row) => pluginKeySchema.parse({ id: row.id, name: row.name, publicKey: row.public_key, createdAt: row.created_at })); }
  add(name: string, publicKey: string): PluginKey {
    const id = randomUUID();
    this.db.prepare("INSERT INTO plugin_keys VALUES (?,?,?,?)").run(id, name, publicKey, now());
    return this.list().find((key) => key.id === id)!;
  }
  remove(id: string): boolean { return this.db.prepare("DELETE FROM plugin_keys WHERE id=?").run(id).changes === 1; }
}

export class TraceRepository {
  constructor(private readonly db: DatabaseSync, private readonly maxRows = 5_000) {}
  create(input: { category: TraceEvent["category"]; name: string; status: TraceEvent["status"]; attributes: Record<string, string>; durationMs: number | null }): TraceEvent {
    const id = randomUUID();
    this.db.prepare("INSERT INTO trace_events VALUES (?,?,?,?,?,?,?)").run(id, input.category, input.name, input.status, json(input.attributes), input.durationMs, now());
    this.db.prepare(`DELETE FROM trace_events WHERE id IN (SELECT id FROM trace_events ORDER BY created_at DESC LIMIT -1 OFFSET ?)`).run(this.maxRows);
    return this.list(1).find((event) => event.id === id) ?? this.getRequired(id);
  }
  list(limit = 100, category?: TraceEvent["category"]): TraceEvent[] {
    const rows = category
      ? this.db.prepare("SELECT * FROM trace_events WHERE category=? ORDER BY created_at DESC, id LIMIT ?").all(category, limit)
      : this.db.prepare("SELECT * FROM trace_events ORDER BY created_at DESC, id LIMIT ?").all(limit);
    return (rows as Array<Record<string, unknown>>).map(toTraceEvent);
  }
  clear(): void { this.db.prepare("DELETE FROM trace_events").run(); }
  summary(): ObservabilitySummary {
    const events = this.list(this.maxRows);
    const model = events.filter((event) => event.category === "model");
    const completions = model.filter((event) => event.name === "response" && event.status === "ok");
    const latencies = completions.map((event) => event.durationMs ?? 0).filter((value) => value > 0);
    const usage = model.filter((event) => event.name === "usage");
    const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);
    const numberAttr = (event: TraceEvent, key: string): number => Number(event.attributes[key] ?? 0) || 0;
    const toolEvents = events.filter((event) => event.category === "tool");
    const toolNames = new Map<string, { count: number; failures: number }>();
    for (const event of toolEvents) {
      const entry = toolNames.get(event.name) ?? { count: 0, failures: 0 };
      entry.count += 1; if (event.status === "error") entry.failures += 1;
      toolNames.set(event.name, entry);
    }
    const workflowEvents = events.filter((event) => event.category === "workflow");
    const evaluations = events.filter((event) => event.category === "evaluation");
    const scores = evaluations.map((event) => Math.min(1, Math.max(0, numberAttr(event, "score"))));
    return {
      totalEvents: events.length,
      model: {
        requests: model.filter((event) => event.name === "response").length,
        failures: model.filter((event) => event.status === "error").length,
        retries: model.filter((event) => event.name === "fallback").length,
        averageLatencyMs: latencies.length ? Math.round(sum(latencies) / latencies.length) : 0,
        inputTokens: sum(usage.map((event) => Math.round(numberAttr(event, "inputTokens")))),
        outputTokens: sum(usage.map((event) => Math.round(numberAttr(event, "outputTokens")))),
        estimatedCostUsd: Number(sum(usage.map((event) => numberAttr(event, "estimatedCostUsd"))).toFixed(6)),
      },
      tools: [...toolNames.entries()].map(([name, entry]) => ({ name, ...entry })).sort((a, b) => b.count - a.count).slice(0, 50),
      workflows: { runs: workflowEvents.length, failures: workflowEvents.filter((event) => event.status === "error").length },
      evaluations: {
        count: evaluations.length,
        averageScore: scores.length ? Number((sum(scores) / scores.length).toFixed(4)) : 0,
        passRate: evaluations.length ? Number((evaluations.filter((event) => event.attributes.passed === "true").length / evaluations.length).toFixed(4)) : 0,
      },
    };
  }
  private getRequired(id: string): TraceEvent {
    const row = this.db.prepare("SELECT * FROM trace_events WHERE id=?").get(id) as Record<string, unknown> | undefined;
    if (!row) throw new Error("Trace event not found.");
    return toTraceEvent(row);
  }
}
function toTraceEvent(row: Record<string, unknown>): TraceEvent {
  return traceEventSchema.parse({ id: row.id, category: row.category, name: row.name, status: row.status, attributes: parse(String(row.attributes_json)), durationMs: row.duration_ms, createdAt: row.created_at });
}

export class SettingsRepository {
  constructor(private readonly db: DatabaseSync) {}
  getOsSettings(): OsSettings {
    const row = this.db.prepare("SELECT value_json FROM app_settings WHERE key='os-integration'").get() as { value_json: string } | undefined;
    const stored = row ? (JSON.parse(row.value_json) as unknown) : {};
    return osSettingsSchema.parse(typeof stored === "object" && stored !== null ? stored : {});
  }
  saveOsSettings(patch: Partial<OsSettings>): OsSettings {
    const next = osSettingsSchema.parse({ ...this.getOsSettings(), ...patch });
    this.db.prepare(`INSERT INTO app_settings VALUES ('os-integration', ?, ?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at`).run(json(next), now());
    return next;
  }
}
