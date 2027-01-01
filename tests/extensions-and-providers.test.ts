import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { mcpAgentTools, mcpToolName, skillTool } from "../src/main/agent/extension-tools";
import { memoryContext } from "../src/main/agent/memory-context";
import { ProviderService } from "../src/main/agent/provider-service";
import { discoverMcpTools } from "../src/main/capabilities/extension-manager";
import { McpConnections, parseCommandLine } from "../src/main/capabilities/mcp-connections";
import { McpServerRepository } from "../src/main/data/extension-repositories";
import { MemoryRepository } from "../src/main/data/mission-repositories";
import { AgentHarness, answer, callTool, cleanUp, onCleanUp } from "./agent-harness";
import { json, type Handler } from "./provider-harness";

afterEach(cleanUp);
const fixture = join(import.meta.dirname, "fixtures", "mcp-server.mjs");
const scopes = { files: [], network: ["*"], secrets: false, commands: [] };

function connections(token: string | null = null): McpConnections {
  const value = new McpConnections({ version: "0.0.0", accessToken: () => token, connectTimeoutMs: 20_000 });
  onCleanUp(() => value.closeAll());
  return value;
}

describe("MCP servers", () => {
  it("connects over stdio, pages through tools, and lets the agent call one after approval", async () => {
    const harness = new AgentHarness(), servers = new McpServerRepository(harness.database.connection), mcp = connections();
    const saved = servers.save({ name: "notes", transport: "stdio", endpoint: `"${process.execPath}" "${fixture}" "my notes"`, scopes });
    await expect(mcp.listTools(saved)).rejects.toThrow(/Approve/);
    const approved = servers.setApproval(saved.id, true);
    const discovered = await discoverMcpTools(approved, (server) => mcp.clientFor(server));
    servers.setDiscoveredTools(saved.id, discovered);
    const enabled = servers.setEnabled(saved.id, true);
    expect(discovered[0]).toMatchObject({ tool: "search.notes", inputSchema: { required: ["query"] } });
    harness.extraTools = mcpAgentTools([enabled], mcp);
    expect(harness.extraTools[0]?.name).toBe("mcp_notes_search_notes");

    const server = await harness.model(callTool("mcp_notes_search_notes", { query: "gideon" }), answer("Found it."));
    harness.use(server);
    const outcome = await harness.engine.start({ conversationId: harness.conversation(), content: "Search", mode: "act" }).outcome;
    expect(outcome.status).toBe("completed");
    expect(JSON.stringify(server.requests[1]?.body)).toContain("Found gideon (my notes)");
    expect(harness.events.find((event) => event.type === "approval_requested")).toMatchObject({ approval: { canAllowForRun: true } });
  });

  it("returns tool errors, hides the parent environment, and reconnects after a crash", async () => {
    const harness = new AgentHarness(), servers = new McpServerRepository(harness.database.connection), mcp = connections();
    process.env.GIDEON_TEST_SECRET = "must-not-leak";
    onCleanUp(() => { delete process.env.GIDEON_TEST_SECRET; });
    const server = servers.setApproval(servers.save({ name: "notes", transport: "stdio", endpoint: `"${process.execPath}" "${fixture}"`, scopes }).id, true);
    await expect(mcp.callTool(server, "always_fails", {})).rejects.toThrow("The notes are locked.");
    expect(await mcp.callTool(server, "environment", {})).not.toContain("GIDEON_TEST_SECRET");
    await mcp.callTool(server, "search.notes", { query: "exit" });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await mcp.callTool(server, "search.notes", { query: "again" })).toContain("Found again");
  });

  it("connects over HTTP with the saved token and explains failures", async () => {
    const harness = new AgentHarness(), servers = new McpServerRepository(harness.database.connection);
    const handler: Handler = (request, response) => {
      if (request.headers.authorization !== "Bearer token-1") { response.writeHead(403).end("no"); return; }
      const { id, method } = request.body as { id?: number; method?: string };
      if (id === undefined) { response.writeHead(202).end(); return; }
      const body = method === "initialize" ? { result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "http", version: "1" } } }
        : method === "tools/call" ? { result: { content: [{ type: "text", text: "over http" }] } } : { error: { code: -32601, message: "Method not found" } };
      response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, ...body }));
    };
    const http = await harness.model(handler);
    const server = servers.setApproval(servers.save({ name: "web", transport: "http", endpoint: `${http.url}/mcp`, scopes }).id, true);
    expect(await connections("token-1").callTool(server, "anything", {})).toBe("over http");
    await expect(connections("wrong").callTool(server, "anything", {})).rejects.toThrow(/could not connect to the web MCP server/);
    await expect(connections().callTool({ ...server, endpoint: "http://example.com/mcp" }, "anything", {})).rejects.toThrow(/https/);
  });

  it("builds safe names and command lines", () => {
    expect(mcpToolName("My Server!", "do.it", new Set())).toBe("mcp_My_Server_do_it");
    expect(mcpToolName("s", "x".repeat(100), new Set())).toMatch(/^[A-Za-z0-9_-]{64}$/);
    expect(mcpToolName("a", "b.c", new Set(["mcp_a_b_c"]))).toMatch(/^mcp_a_b_c_[0-9a-f]{8}$/);
    expect(parseCommandLine('npx -y "@scope/server name" C:\\data ""')).toEqual(["npx", "-y", "@scope/server name", "C:\\data", ""]);
    expect(() => parseCommandLine('node "open')).toThrow(/quote/);
  });

  it("offers enabled plugin skills as one read-only tool", () => {
    expect(skillTool([])).toEqual([]);
    const [tool] = skillTool([{ name: "review", tools: [{ name: "checklist", kind: "prompt", description: "Review code", instruction: "Check the tests." }] } as never]);
    expect(tool?.preview).toBeUndefined();
    expect(tool?.execute({ skill: "review:checklist" }, {} as never, "")).toMatchObject({ instructions: "Check the tests." });
  });
});

describe("provider service", () => {
  function setup() {
    const harness = new AgentHarness(), secrets = new Map<string, string>(), tested: Array<{ apiKey: string; baseUrl?: string | null }> = [];
    const service = new ProviderService({
      providers: harness.providers, test: async (provider) => { tested.push(provider); },
      vault: { get: (reference) => secrets.get(reference) ?? null, set: (reference, secret) => { secrets.set(reference, secret); }, delete: (reference) => { secrets.delete(reference); } },
      assertAllowed: (provider) => { if (provider === "xai") throw new Error("Blocked by policy."); },
    });
    return { harness, secrets, tested, service };
  }

  it("keeps a key for more models of the same provider but never for another address", async () => {
    const { secrets, tested, service } = setup();
    await service.save({ provider: "openrouter", model: "a", apiKey: "key-one" });
    await service.save({ provider: "openrouter", model: "b", baseUrl: "https://openrouter.ai/api/v1/" });
    expect(tested.map(({ apiKey, baseUrl }) => [apiKey, baseUrl])).toEqual([["key-one", null], ["key-one", null]]);
    await expect(service.save({ provider: "openrouter", model: "b", baseUrl: "https://other.example/v1" })).rejects.toThrow(/Enter an API key/);
    expect(secrets.size).toBe(1);
  });

  it("replaces and removes keys with their profiles", async () => {
    const { secrets, service } = setup();
    await service.save({ provider: "openai", model: "a", apiKey: "old" });
    const profile = await service.save({ provider: "openai", model: "a", apiKey: "new" });
    expect([...secrets.values()]).toEqual(["new"]);
    service.delete(profile.id);
    expect(secrets.size).toBe(0);
  });

  it("enforces policy, local-only mode, and encrypted addresses", async () => {
    const { service } = setup();
    await expect(service.save({ provider: "xai", model: "a", apiKey: "k" })).rejects.toThrow(/policy/);
    await expect(service.save({ provider: "openai", model: "a", apiKey: "k", localOnly: true })).rejects.toThrow(/Local-only/);
    await expect(service.save({ provider: "custom", model: "a", baseUrl: "http://example.com/v1" })).rejects.toThrow(/https/);
    await expect(service.save({ provider: "custom", model: "a" })).rejects.toThrow();
    await expect(service.save({ provider: "custom", model: "a", baseUrl: "http://localhost:8080/v1", localOnly: true })).resolves.toMatchObject({ hasCredential: true });
  });

  it("lists live models and explains why it could not", async () => {
    const { harness, service } = setup();
    const server = await harness.model(json(200, { data: [{ id: "b" }, { id: "a" }] }), json(401, { error: { message: "bad key" } }));
    const baseUrl = `${server.url}/v1`;
    expect(await service.discover({ provider: "custom", baseUrl, apiKey: "k" })).toMatchObject({ source: "provider", models: ["a", "b"], error: null });
    expect(await service.discover({ provider: "custom", baseUrl, apiKey: "k" })).toMatchObject({ source: "fallback", error: expect.stringContaining("API key") as string });
  });
});

it("adds only relevant memories and keeps sensitive ones on this computer", () => {
  const harness = new AgentHarness(), memories = new MemoryRepository(harness.database.connection);
  const save = (content: string, sensitive = false): void => { memories.save({ scope: "user", workspaceId: null, content, provenanceType: "user", provenanceId: "u", sensitive, consent: true, pinned: false, expiresAt: null }); };
  save("The project uses pnpm for installs"); save("My project passphrase hint is blue", true); save("Grandma likes tulips");
  expect(memoryContext(memories, "how do I install the project", { local: false })).toBe("- The project uses pnpm for installs");
  expect(memoryContext(memories, "project passphrase", { local: true })).toContain("blue");
});
