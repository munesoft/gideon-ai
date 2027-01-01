import { existsSync } from "node:fs";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import type { McpServer } from "@shared/extension-contracts";
import { assertEncryptedOrPrivate } from "@shared/provider-catalog";
import { redactSensitiveText } from "../security/trace-redaction";
import type { McpClient, McpToolListing } from "./extension-manager";

type Connection = { key: string; client: Client; stderr: () => string };
type Options = { version: string; accessToken?: (serverId: string) => string | null; connectTimeoutMs?: number; callTimeoutMs?: number };
const maxToolPages = 20;

/**
 * Live connections to approved MCP servers, opened on first use and kept until the server is
 * changed, disabled, or removed. Servers get a minimal environment and never see Gideon's
 * provider credentials.
 */
export class McpConnections {
  private readonly connections = new Map<string, Promise<Connection>>();
  constructor(private readonly options: Options) {}

  async listTools(server: McpServer): Promise<McpToolListing[]> {
    return this.use(server, async ({ client }) => {
      const tools: McpToolListing[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < maxToolPages; page++) {
        const result = await client.listTools(cursor ? { cursor } : undefined, { timeout: this.options.connectTimeoutMs ?? 20_000 });
        tools.push(...result.tools.map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema })));
        cursor = result.nextCursor;
        if (!cursor) break;
      }
      return tools;
    });
  }

  async callTool(server: McpServer, name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<string> {
    return this.use(server, async ({ client }) => {
      const result = await client.callTool({ name, arguments: args }, {
        signal, timeout: this.options.callTimeoutMs ?? 120_000, resetTimeoutOnProgress: true, maxTotalTimeout: 10 * 60_000,
      });
      const content = toolResultText(result);
      if (result.isError) throw new McpToolError(content || "The MCP tool reported an error.");
      return content || "The tool finished without returning any content.";
    });
  }

  /** The framework's discovery layer asks for a client per server. */
  clientFor(server: McpServer): McpClient {
    return { listTools: async () => ({ tools: await this.listTools(server) }), callTool: (input) => this.callTool(server, input.name, input.arguments) };
  }

  async close(serverId: string): Promise<void> {
    const pending = this.connections.get(serverId);
    this.connections.delete(serverId);
    await pending?.then(({ client }) => client.close()).catch(() => { /* Already gone. */ });
  }

  async closeAll(): Promise<void> { await Promise.all([...this.connections.keys()].map((id) => this.close(id))); }

  private async use<T>(server: McpServer, work: (connection: Connection) => Promise<T>): Promise<T> {
    if (!server.approved) throw new Error(`Approve the ${server.name} MCP server before using it.`);
    const connection = await this.connect(server);
    try { return await work(connection); }
    catch (error) {
      if (error instanceof McpToolError) throw error;
      // Reconnect next time: after a transport failure the old session may be unusable.
      await this.close(server.id);
      throw new Error(`The ${server.name} MCP server failed: ${describe(error, connection.stderr())}`, { cause: error });
    }
  }

  private async connect(server: McpServer): Promise<Connection> {
    const token = this.options.accessToken?.(server.id) ?? null;
    const key = JSON.stringify([server.transport, server.endpoint, token]);
    const existing = this.connections.get(server.id);
    if (existing) {
      const connection = await existing.catch(() => null);
      if (connection?.key === key) return connection;
      await this.close(server.id);
    }
    const pending = this.open(server, key, token);
    this.connections.set(server.id, pending);
    try { return await pending; }
    catch (error) { if (this.connections.get(server.id) === pending) this.connections.delete(server.id); throw error; }
  }

  private async open(server: McpServer, key: string, token: string | null): Promise<Connection> {
    const client = new Client({ name: "gideon", version: this.options.version }, { versionNegotiation: { mode: "auto" }, logger: {} });
    let stderr = "";
    try {
      if (server.transport === "stdio") {
        const [command, ...args] = parseCommandLine(server.endpoint);
        if (!command) throw new Error("The command is empty.");
        const transport = new StdioClientTransport({ command, args, stderr: "pipe" });
        transport.stderr?.on("data", (chunk: Buffer) => { stderr = `${stderr}${chunk.toString("utf8")}`.slice(-2_000); });
        await client.connect(transport, { timeout: this.options.connectTimeoutMs ?? 60_000 });
      } else {
        const url = new URL(server.endpoint);
        assertEncryptedOrPrivate(url);
        const transport = new StreamableHTTPClientTransport(url, token ? { requestInit: { headers: { Authorization: `Bearer ${token}` } } } : {});
        await client.connect(transport, { timeout: this.options.connectTimeoutMs ?? 20_000 });
      }
    } catch (error) {
      await client.close().catch(() => { /* Nothing was opened. */ });
      throw new Error(`Gideon could not connect to the ${server.name} MCP server: ${describe(error, stderr)}`, { cause: error });
    }
    // A server that exits or drops the connection is reopened on the next call.
    client.onclose = () => { this.connections.delete(server.id); };
    return { key, client, stderr: () => stderr };
  }
}

class McpToolError extends Error {}

function describe(error: unknown, stderr: string): string {
  const message = error instanceof Error ? error.message : "Unknown error.";
  const output = stderr.trim().split(/\r?\n/).slice(-4).join(" ");
  return redactSensitiveText(output ? `${message} Server output: ${output}` : message, 800);
}

function toolResultText(result: Awaited<ReturnType<Client["callTool"]>>): string {
  const blocks = result.content.map((block) => {
    if (block.type === "text") return block.text;
    if (block.type === "resource" && "text" in block.resource) return block.resource.text;
    if (block.type === "resource_link") return `[Resource: ${block.name} ${block.uri}]`;
    return `[${block.type} content omitted]`;
  });
  const joined = blocks.join("\n").trim();
  return joined || (result.structuredContent ? JSON.stringify(result.structuredContent) : "");
}

/** Splits a command line into arguments without a shell. Double or single quotes group words; backslashes stay literal for Windows paths. */
export function parseCommandLine(value: string): string[] {
  const line = value.trim();
  if (existsSync(line)) return [line];
  const parts: string[] = [];
  let current = "", quote: string | null = null, started = false;
  for (const character of line) {
    if (quote) { if (character === quote) quote = null; else current += character; }
    else if (character === '"' || character === "'") { quote = character; started = true; }
    else if (/\s/.test(character)) { if (started || current) parts.push(current); current = ""; started = false; }
    else current += character;
  }
  if (quote) throw new Error("The command has an unclosed quote.");
  if (started || current) parts.push(current);
  return parts;
}
