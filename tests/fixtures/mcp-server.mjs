// A minimal MCP server over stdio, used to test real connections without extra dependencies.
import { createInterface } from "node:readline";

const reply = (id, body) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, ...body })}\n`);
const tools = [
  { name: "search.notes", description: "Search the notes for a word.", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } },
  { name: "always_fails", description: "Search that always reports an error.", inputSchema: { type: "object" } },
  { name: "environment", description: "List the environment variable names.", inputSchema: { type: "object" } },
];

createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  if (method === "initialize") reply(id, { result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fixture", version: "1.0.0" } } });
  else if (method === "ping") reply(id, { result: {} });
  else if (method === "tools/list") reply(id, { result: params?.cursor ? { tools: tools.slice(1) } : { tools: tools.slice(0, 1), nextCursor: "more" } });
  else if (method === "tools/call") {
    const text = params.name === "environment" ? Object.keys(process.env).join(",") : params.name === "always_fails" ? "The notes are locked." : `Found ${params.arguments.query} (${process.argv[2] ?? ""})`;
    reply(id, { result: { content: [{ type: "text", text }], isError: params.name === "always_fails" } });
    if (params.arguments?.query === "exit") process.exit(0);
  } else reply(id, { error: { code: -32601, message: "Method not found" } });
});
