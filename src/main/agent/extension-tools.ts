import { createHash } from "node:crypto";
import type { DiscoveredTool, McpServer, PluginManifest } from "@shared/extension-contracts";
import type { McpConnections } from "../capabilities/mcp-connections";
import type { AgentToolDefinition } from "./agent-tools";

const maxMcpTools = 120;
const maxToolName = 64;

/** Model providers accept only letters, digits, `_` and `-` in names of up to 64 characters. */
export function mcpToolName(server: string, tool: string, taken: ReadonlySet<string>): string {
  const clean = (value: string): string => value.replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  const name = `mcp_${clean(server)}_${clean(tool)}`;
  if (name.length <= maxToolName && !taken.has(name)) return name;
  const digest = createHash("sha256").update(`${server}\0${tool}`).digest("hex").slice(0, 8);
  return `${name.slice(0, maxToolName - 9)}_${digest}`;
}

/**
 * Exposes tools the user has already reviewed: the server must be approved and enabled, and the
 * tool must be in its saved discovery list. Every call asks for approval, because what a server
 * says about its own tools cannot be trusted.
 */
export function mcpAgentTools(servers: McpServer[], connections: Pick<McpConnections, "callTool">): AgentToolDefinition[] {
  const tools: AgentToolDefinition[] = [];
  const taken = new Set<string>();
  for (const server of servers.filter((candidate) => candidate.approved && candidate.enabled)) {
    for (const tool of server.discoveredTools) {
      if (tools.length >= maxMcpTools) return tools;
      // Lists saved by versions before 0.2.0 have no original name or schema. Discovering again fills them in.
      if (!tool.tool) continue;
      const name = mcpToolName(server.name, tool.tool, taken);
      if (taken.has(name)) continue;
      taken.add(name);
      tools.push(mcpTool(name, server, tool, tool.tool, connections));
    }
  }
  return tools;
}

function mcpTool(name: string, server: McpServer, tool: DiscoveredTool, toolName: string, connections: Pick<McpConnections, "callTool">): AgentToolDefinition {
  const schema = tool.inputSchema && tool.inputSchema.type === "object" ? tool.inputSchema : { type: "object", properties: {} };
  const revision = (args: Record<string, unknown>): string => `mcp:${createHash("sha256").update(JSON.stringify([server.id, server.transport, server.endpoint, toolName, args])).digest("hex")}`;
  return {
    name, risk: "medium", needsWorkspace: false, canAllowForRun: true, parameters: schema,
    description: `${tool.description || toolName} (From the ${server.name} MCP server.)`.slice(0, 4_000),
    preview: (args) => ({
      summary: `Use ${toolName} from ${server.name}`, relativePath: server.name, revision: revision(args),
      diff: `MCP server: ${server.name}\nAddress: ${server.endpoint}\nTool: ${toolName}\nArguments:\n${JSON.stringify(args, null, 2)}`.slice(0, 60_000),
    }),
    execute: (args, context, approvedRevision) => {
      if (revision(args) !== approvedRevision) throw new Error("The MCP server or arguments changed after approval.");
      return connections.callTool(server, toolName, args, context.signal);
    },
    summarize: () => `Used ${toolName} from ${server.name}`,
  };
}

/** Lets the agent load the instructions of an enabled plugin. Plugins contain text only, so this is read-only. */
export function skillTool(manifests: PluginManifest[]): AgentToolDefinition[] {
  const skills = manifests.flatMap((manifest) => manifest.tools.map((tool) => ({ id: `${manifest.name}:${tool.name}`, tool })));
  if (!skills.length) return [];
  const listing = skills.map(({ id, tool }) => `- ${id}: ${(tool.description || tool.instruction).replace(/\s+/g, " ").slice(0, 160)}`).join("\n");
  return [{
    name: "use_skill", risk: "low", needsWorkspace: false,
    description: `Load the instructions of a skill the user installed, then follow them if they fit the request. Available skills:\n${listing}`.slice(0, 4_000),
    parameters: { type: "object", required: ["skill"], additionalProperties: false, properties: { skill: { type: "string", enum: skills.map(({ id }) => id) } } },
    execute: (args) => {
      const skill = skills.find(({ id }) => id === args.skill);
      if (!skill) throw new Error("That skill is not installed or not enabled.");
      return { skill: skill.id, instructions: skill.tool.instruction };
    },
    summarize: (args) => `Loaded skill ${typeof args.skill === "string" ? args.skill.slice(0, 200) : ""}`,
  }];
}
