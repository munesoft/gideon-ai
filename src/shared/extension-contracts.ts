import { z } from "zod";

export const mcpScopesSchema = z.object({
  files: z.array(z.string().trim().min(1).max(500)).max(50).default([]),
  network: z.array(z.string().trim().min(1).max(200)).max(50).default([]),
  secrets: z.boolean().default(false),
  commands: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
});

export const discoveredToolSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(2_000).default(""),
  source: z.string().min(1).max(200),
  capability: z.enum(["read", "write", "network", "command"]).default("read"),
  /** The tool's own name and input schema on the server. Missing on lists saved before 0.2.0. */
  tool: z.string().min(1).max(200).optional(),
  inputSchema: z.record(z.string(), z.unknown()).optional(),
});

export const mcpServerHealthSchema = z.object({
  state: z.enum(["unknown", "healthy", "unreachable"]),
  detail: z.string().max(500),
  checkedAt: z.iso.datetime().nullable(),
});

export const mcpServerSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(80),
  transport: z.enum(["http", "stdio"]),
  endpoint: z.string().trim().min(1).max(500),
  scopes: mcpScopesSchema,
  approved: z.boolean(),
  enabled: z.boolean(),
  health: mcpServerHealthSchema,
  discoveredTools: z.array(discoveredToolSchema).max(200),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const saveMcpServerSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1).max(80),
  transport: z.enum(["http", "stdio"]),
  endpoint: z.string().trim().min(1).max(500),
  scopes: mcpScopesSchema,
  /** Optional bearer token for an HTTP server. Write-only: it goes to the encrypted vault. Empty removes it. */
  accessToken: z.string().trim().max(4_000).optional(),
});

export const mcpServerActionSchema = z.object({
  id: z.uuid(),
  action: z.enum(["approve", "enable", "disable", "remove", "check-health", "discover"]),
});

export const pluginToolSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(1_000).default(""),
  kind: z.enum(["prompt", "template"]),
  instruction: z.string().min(1).max(8_000),
});

export const pluginManifestSchema = z.object({
  format: z.literal("gideon-plugin"),
  schemaVersion: z.literal(1),
  name: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{1,78}[a-z0-9]$/, "Plugin names use lowercase letters, digits, and dashes."),
  version: z.string().trim().regex(/^\d+\.\d+\.\d+$/, "Plugin versions use semantic versioning."),
  description: z.string().max(1_000).default(""),
  publisher: z.string().trim().min(1).max(120),
  capabilities: z.array(z.enum(["prompt-tools", "workflow-templates"])).min(1).max(4),
  tools: z.array(pluginToolSchema).min(1).max(50),
});

export const signedPluginSchema = z.object({
  manifest: pluginManifestSchema,
  integrity: z.string().regex(/^[a-f0-9]{64}$/, "Integrity must be a SHA-256 hex digest."),
  signature: z.string().min(1).max(2_000),
  publicKey: z.string().min(1).max(1_000),
});

export const pluginRecordSchema = z.object({
  id: z.uuid(),
  name: pluginManifestSchema.shape.name,
  version: pluginManifestSchema.shape.version,
  description: z.string().max(1_000),
  publisher: z.string().min(1).max(120),
  source: z.enum(["skill-dock", "private", "file"]),
  capabilities: pluginManifestSchema.shape.capabilities,
  toolCount: z.number().int().nonnegative(),
  status: z.enum(["enabled", "disabled", "failed"]),
  statusDetail: z.string().max(500).nullable(),
  previousVersion: z.string().nullable(),
  installedAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const installPluginSchema = z.object({
  value: z.string().min(2).max(1_048_576),
  source: z.enum(["private", "file"]).default("file"),
});

export const pluginActionSchema = z.object({
  id: z.uuid(),
  action: z.enum(["enable", "disable", "uninstall", "rollback"]),
});

export const pluginKeySchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(120),
  publicKey: z.string().min(1).max(1_000),
  createdAt: z.iso.datetime(),
});

export const addPluginKeySchema = pluginKeySchema.pick({ name: true, publicKey: true });

export const skillSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{2,80}$/),
  name: z.string().min(1).max(120),
  description: z.string().max(500),
  category: z.enum(["research", "development", "productivity", "quality"]),
  kind: z.enum(["mcp-server", "plugin"]),
  installed: z.boolean(),
});

export const installSkillSchema = z.object({ id: skillSchema.shape.id });

export const traceEventSchema = z.object({
  id: z.uuid(),
  category: z.enum(["agent", "workflow", "model", "tool", "evaluation"]),
  name: z.string().min(1).max(160),
  status: z.enum(["ok", "error"]),
  attributes: z.record(z.string(), z.string().max(600)),
  durationMs: z.number().int().nonnegative().nullable(),
  createdAt: z.iso.datetime(),
});

export const listTracesSchema = z.object({
  limit: z.number().int().min(1).max(500).default(100),
  category: traceEventSchema.shape.category.optional(),
});

export const observabilitySummarySchema = z.object({
  totalEvents: z.number().int().nonnegative(),
  model: z.object({
    requests: z.number().int().nonnegative(),
    failures: z.number().int().nonnegative(),
    retries: z.number().int().nonnegative(),
    averageLatencyMs: z.number().nonnegative(),
    inputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(),
    estimatedCostUsd: z.number().nonnegative(),
  }),
  tools: z.array(z.object({
    name: z.string(),
    count: z.number().int().nonnegative(),
    failures: z.number().int().nonnegative(),
  })).max(50),
  workflows: z.object({ runs: z.number().int().nonnegative(), failures: z.number().int().nonnegative() }),
  evaluations: z.object({
    count: z.number().int().nonnegative(),
    averageScore: z.number().min(0).max(1),
    passRate: z.number().min(0).max(1),
  }),
});

export const osSettingsSchema = z.object({
  lensShortcut: z.string().trim().min(1).max(60).default("Alt+Space"),
  lensEnabled: z.boolean().default(true),
  trayEnabled: z.boolean().default(true),
  notificationsEnabled: z.boolean().default(true),
  startupAtLogin: z.boolean().default(false),
  backgroundRuntime: z.boolean().default(false),
  telemetryEnabled: z.boolean().default(false),
});

export const saveOsSettingsSchema = osSettingsSchema.partial();

export const lensActionSchema = z.object({
  kind: z.enum(["ask", "attach-clipboard", "attach-screenshot", "start-mission"]),
  text: z.string().max(8_000).default(""),
});

export const systemEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("lens-action"),
    kind: lensActionSchema.shape.kind,
    text: z.string().max(8_000),
    attachmentName: z.string().max(200).optional(),
    attachmentContent: z.string().max(100_000).optional(),
  }),
  z.object({
    type: z.literal("deep-link"),
    target: z.enum(["conversation", "mission", "approval"]),
    id: z.uuid(),
  }),
  z.object({ type: z.literal("shortcut-conflict"), requested: z.string().max(60), registered: z.string().max(60).nullable() }),
]);

export type McpScopes = z.infer<typeof mcpScopesSchema>;
export type McpServer = z.infer<typeof mcpServerSchema>;
export type SaveMcpServerInput = z.infer<typeof saveMcpServerSchema>;
export type McpServerActionInput = z.infer<typeof mcpServerActionSchema>;
export type DiscoveredTool = z.infer<typeof discoveredToolSchema>;
export type PluginManifest = z.infer<typeof pluginManifestSchema>;
export type SignedPlugin = z.infer<typeof signedPluginSchema>;
export type PluginRecord = z.infer<typeof pluginRecordSchema>;
export type InstallPluginInput = z.infer<typeof installPluginSchema>;
export type PluginActionInput = z.infer<typeof pluginActionSchema>;
export type PluginKey = z.infer<typeof pluginKeySchema>;
export type SkillDockEntry = z.infer<typeof skillSchema>;
export type TraceEvent = z.infer<typeof traceEventSchema>;
export type ObservabilitySummary = z.infer<typeof observabilitySummarySchema>;
export type OsSettings = z.infer<typeof osSettingsSchema>;
export type LensActionInput = z.infer<typeof lensActionSchema>;
export type SystemEvent = z.infer<typeof systemEventSchema>;
