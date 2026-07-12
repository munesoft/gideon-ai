import { createHash, verify as verifySignature } from "node:crypto";
import { existsSync } from "node:fs";
import agentPackage from "@munesoft/agent";
import {
  pluginManifestSchema, signedPluginSchema,
  type DiscoveredTool, type McpServer, type PluginManifest, type SignedPlugin, type SkillDockEntry,
} from "@shared/extension-contracts";
import type { McpServerRepository, PluginRepository } from "../data/extension-repositories";
const { MCPDiscovery, PluginRegistry, ToolRegistry } = agentPackage;

export type McpToolListing = { name: string; description?: string; inputSchema?: unknown };
export type McpClient = { listTools(): Promise<{ tools: McpToolListing[] }>; callTool(input: { name: string; arguments: Record<string, unknown> }): Promise<unknown> };
export type McpClientFactory = (server: McpServer) => McpClient;

/** Serializes a manifest with sorted keys so integrity hashes are stable across writers. */
export function canonicalManifestJson(manifest: PluginManifest): string {
  const sort = (value: unknown): unknown => Array.isArray(value)
    ? value.map(sort)
    : value && typeof value === "object"
      ? Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, sort(entry)]))
      : value;
  return JSON.stringify(sort(manifest));
}

export function manifestIntegrity(manifest: PluginManifest): string {
  return createHash("sha256").update(canonicalManifestJson(manifest)).digest("hex");
}

/**
 * Verifies a signed plugin document end to end: schema, integrity hash, Ed25519 signature,
 * and membership of the signing key in the trusted key list. Returns the verified manifest.
 */
export function verifySignedPlugin(value: string, trustedPublicKeys: string[]): PluginManifest {
  let parsed: SignedPlugin;
  try { parsed = signedPluginSchema.parse(JSON.parse(value) as unknown); }
  catch { throw new Error("This file is not a valid signed Gideon plugin."); }
  const manifest = pluginManifestSchema.parse(parsed.manifest);
  if (manifestIntegrity(manifest) !== parsed.integrity) throw new Error("The plugin failed its integrity check: the manifest does not match its hash.");
  if (!trustedPublicKeys.includes(parsed.publicKey)) throw new Error("The plugin is signed by an untrusted publisher. Add the publisher's key under plugin trust first.");
  const publicKey = `-----BEGIN PUBLIC KEY-----\n${parsed.publicKey}\n-----END PUBLIC KEY-----\n`;
  let valid = false;
  try { valid = verifySignature(null, Buffer.from(parsed.integrity, "utf8"), publicKey, Buffer.from(parsed.signature, "base64")); }
  catch { valid = false; }
  if (!valid) throw new Error("The plugin signature is invalid. The file may have been tampered with.");
  return manifest;
}

/**
 * Installs a verified manifest into an isolated framework PluginRegistry. Declarative tools are
 * the only executable surface, capability declarations are enforced, the host receives no vault
 * or provider access, and a crashing or hanging setup is contained to a "failed" result.
 */
export async function activatePluginManifest(manifest: PluginManifest, timeoutMs = 5_000): Promise<{ status: "enabled" | "failed"; detail: string | null; toolNames: string[] }> {
  for (const tool of manifest.tools) {
    if (tool.kind === "prompt" && !manifest.capabilities.includes("prompt-tools")) return { status: "failed", detail: `Tool ${tool.name} exceeds the plugin's declared capabilities.`, toolNames: [] };
    if (tool.kind === "template" && !manifest.capabilities.includes("workflow-templates")) return { status: "failed", detail: `Tool ${tool.name} exceeds the plugin's declared capabilities.`, toolNames: [] };
  }
  const registry = new ToolRegistry();
  // The plugin host context deliberately contains only the isolated tool registry: no vault,
  // no provider repository, and no orchestrator, so plugins cannot reach credentials.
  const plugins = new PluginRegistry({ registry });
  const install = plugins.install({
    name: manifest.name, version: manifest.version, description: manifest.description,
    setup(api: { registerTool: (tool: { name: string; description: string; schema: object; handler: () => unknown }) => unknown }) {
      for (const tool of manifest.tools) api.registerTool({
        name: `${manifest.name}:${tool.name}`,
        description: tool.description || tool.instruction.slice(0, 140),
        schema: {},
        handler: () => ({ instruction: tool.instruction, kind: tool.kind }),
      });
    },
  });
  try {
    await Promise.race([
      install,
      new Promise((_resolve, reject) => setTimeout(() => reject(new Error("Plugin setup exceeded its time limit.")), timeoutMs)),
    ]);
    return { status: "enabled", detail: null, toolNames: manifest.tools.map((tool) => `${manifest.name}:${tool.name}`) };
  } catch (error) {
    return { status: "failed", detail: error instanceof Error ? error.message.slice(0, 500) : "Plugin activation failed.", toolNames: [] };
  }
}

const scopeViolation = (server: McpServer): string | null => {
  if (server.scopes.secrets) return "MCP servers can never receive secret access. Remove the secret scope.";
  return null;
};

export async function checkMcpServerHealth(server: McpServer, fetchImpl: typeof fetch = fetch): Promise<{ state: "healthy" | "unreachable"; detail: string }> {
  if (server.transport === "stdio") {
    return existsSync(server.endpoint)
      ? { state: "healthy", detail: "The configured command exists. Tools are discovered when the server is enabled." }
      : { state: "unreachable", detail: "The configured command path does not exist on this machine." };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    const response = await fetchImpl(server.endpoint, {
      method: "POST", signal: controller.signal, headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
    });
    clearTimeout(timer);
    return response.ok
      ? { state: "healthy", detail: `The server answered with status ${response.status}.` }
      : { state: "unreachable", detail: `The server answered with status ${response.status}.` };
  } catch {
    return { state: "unreachable", detail: "The server did not answer within 8 seconds." };
  }
}

function defaultMcpClient(server: McpServer, fetchImpl: typeof fetch): McpClient {
  const rpc = async (method: string, params?: Record<string, unknown>): Promise<unknown> => {
    if (server.transport === "stdio") throw new Error("Stdio MCP discovery requires the server to be launched from an approved command scope.");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetchImpl(server.endpoint, {
        method: "POST", signal: controller.signal, headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      if (!response.ok) throw new Error(`The MCP server answered ${method} with status ${response.status}.`);
      return (await response.json() as { result?: unknown }).result;
    } finally { clearTimeout(timer); }
  };
  return {
    async listTools() {
      const result = await rpc("tools/list") as { tools?: McpToolListing[] } | undefined;
      return { tools: Array.isArray(result?.tools) ? result.tools : [] };
    },
    async callTool(input) { return rpc("tools/call", input); },
  };
}

function classifyToolCapability(tool: McpToolListing): DiscoveredTool["capability"] {
  const haystack = `${tool.name} ${tool.description ?? ""}`.toLowerCase();
  if (/\b(write|create|update|delete|move|rename|edit)\b/.test(haystack)) return "write";
  if (/\b(fetch|http|request|url|download|search|web)\b/.test(haystack)) return "network";
  if (/\b(exec|command|shell|run|spawn)\b/.test(haystack)) return "command";
  return "read";
}

/**
 * Discovers an approved MCP server's tools through the framework MCPDiscovery layer and returns
 * them with their schema-derived capability so the user can review before enabling. Tools whose
 * inferred capability is outside the server's granted scopes are filtered out of the registry.
 */
export async function discoverMcpTools(server: McpServer, clientFactory?: McpClientFactory, fetchImpl: typeof fetch = fetch): Promise<DiscoveredTool[]> {
  if (!server.approved) throw new Error("Approve this MCP server's capability request before discovering tools.");
  const violation = scopeViolation(server);
  if (violation) throw new Error(violation);
  const client = (clientFactory ?? ((target: McpServer) => defaultMcpClient(target, fetchImpl)))(server);
  const registry = new ToolRegistry();
  const discovery = new MCPDiscovery({ prefix: true });
  discovery.add(server.name, client);
  const allowed = (tool: McpToolListing): boolean => {
    const capability = classifyToolCapability(tool);
    if (capability === "network" && !server.scopes.network.length) return false;
    if (capability === "command" && !server.scopes.commands.length) return false;
    if (capability === "write" && !server.scopes.files.length) return false;
    return true;
  };
  const discovered = await discovery.discover(registry, { filter: (tool) => allowed(tool as McpToolListing) });
  const byName = new Map((await client.listTools()).tools.map((tool) => [tool.name, tool]));
  return discovered.slice(0, 200).map((entry) => {
    const listing = byName.get(entry.source) ?? { name: entry.name };
    return {
      name: entry.name, description: (listing.description ?? "").slice(0, 2_000),
      source: entry.server, capability: classifyToolCapability(listing),
    };
  });
}

export type SkillDockDefinition = SkillDockEntry & (
  | { kind: "mcp-server"; server: { name: string; transport: "http" | "stdio"; endpoint: string; scopes: McpServer["scopes"] } }
  | { kind: "plugin"; manifest: PluginManifest }
);

/** Curated, reviewed Skill Dock catalog. Everything installs disabled and deny-by-default. */
export const skillDockCatalog: SkillDockDefinition[] = [
  {
    id: "web-research", name: "Web research", category: "research", kind: "mcp-server", installed: false,
    description: "Connect a local MCP fetch server for allowlisted web research. Network scope only; review before enabling.",
    server: { name: "web-research", transport: "http", endpoint: "http://127.0.0.1:3845/mcp", scopes: { files: [], network: ["127.0.0.1"], secrets: false, commands: [] } },
  },
  {
    id: "docs-filesystem", name: "Documentation reader", category: "development", kind: "mcp-server", installed: false,
    description: "Connect a local MCP filesystem server scoped to a docs directory for read-only lookup.",
    server: { name: "docs-filesystem", transport: "http", endpoint: "http://127.0.0.1:3846/mcp", scopes: { files: ["docs"], network: [], secrets: false, commands: [] } },
  },
  {
    id: "code-review-checklist", name: "Code review checklist", category: "quality", kind: "plugin", installed: false,
    description: "Structured review prompts for correctness, security, and performance passes on a diff.",
    manifest: {
      format: "gideon-plugin", schemaVersion: 1, name: "code-review-checklist", version: "1.0.0", publisher: "Gideon curated",
      description: "Structured review prompts for correctness, security, and performance passes.", capabilities: ["prompt-tools"],
      tools: [
        { name: "correctness-pass", kind: "prompt", description: "Review a diff for logic and boundary errors.", instruction: "Review the provided diff strictly for correctness: logic errors, boundary conditions, error handling gaps, and unhandled states. Report findings with file and line references." },
        { name: "security-pass", kind: "prompt", description: "Review a diff for security issues.", instruction: "Review the provided diff for security issues: injection, path traversal, secret exposure, unsafe deserialization, and missing validation. Rank findings by severity." },
      ],
    },
  },
  {
    id: "research-summarizer", name: "Research summarizer", category: "research", kind: "plugin", installed: false,
    description: "Prompts that turn collected notes into structured, sourced summaries.",
    manifest: {
      format: "gideon-plugin", schemaVersion: 1, name: "research-summarizer", version: "1.0.0", publisher: "Gideon curated",
      description: "Turns collected notes into structured, sourced summaries.", capabilities: ["prompt-tools"],
      tools: [{ name: "summarize-notes", kind: "prompt", description: "Summarize research notes with sources.", instruction: "Summarize the provided notes into key findings, open questions, and cited sources. Never invent citations; mark unsourced claims explicitly." }],
    },
  },
  {
    id: "weekly-report", name: "Weekly report writer", category: "productivity", kind: "plugin", installed: false,
    description: "Prompt templates for progress reports grounded in receipts and mission artifacts.",
    manifest: {
      format: "gideon-plugin", schemaVersion: 1, name: "weekly-report", version: "1.0.0", publisher: "Gideon curated",
      description: "Progress reports grounded in receipts and mission artifacts.", capabilities: ["prompt-tools"],
      tools: [{ name: "draft-report", kind: "prompt", description: "Draft a weekly progress report.", instruction: "Draft a weekly progress report from the provided mission reports and action receipts: completed work, in progress, blocked, and next steps. Use only supplied facts." }],
    },
  },
];

export function listSkillDock(mcpServers: McpServerRepository, plugins: PluginRepository): SkillDockEntry[] {
  const serverNames = new Set(mcpServers.list().map((server) => server.name));
  const pluginNames = new Set(plugins.list().map((plugin) => plugin.name));
  return skillDockCatalog.map((entry) => ({
    id: entry.id, name: entry.name, description: entry.description, category: entry.category, kind: entry.kind,
    installed: entry.kind === "mcp-server" ? serverNames.has(entry.server.name) : pluginNames.has(entry.manifest.name),
  }));
}

export function installSkill(id: string, mcpServers: McpServerRepository, plugins: PluginRepository): SkillDockEntry {
  const entry = skillDockCatalog.find((candidate) => candidate.id === id);
  if (!entry) throw new Error("This skill is not in the curated Skill Dock.");
  if (entry.kind === "mcp-server") {
    const existing = mcpServers.list().find((server) => server.name === entry.server.name);
    if (!existing) mcpServers.save(entry.server);
  } else {
    // Curated manifests ship inside the application, so integrity is asserted by the build; they
    // still install disabled and pass the same capability enforcement before activation.
    const manifest = pluginManifestSchema.parse(entry.manifest);
    plugins.install(manifest, "skill-dock", "disabled", "Installed from the Skill Dock. Enable after review.");
  }
  return { ...entry, installed: true };
}
