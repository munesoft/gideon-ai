import { createRequire } from "node:module";
import type * as AgentFramework from "@munesoft/agent";
import { runtimeRequestSchema, type RuntimeEvent } from "@shared/runtime-protocol";

const require = createRequire(import.meta.url);
const { createAgent, createLLM, defineTool, ApprovalPolicy, ModelRouter } = require("@munesoft/agent") as typeof AgentFramework;

const parentPort = (process as NodeJS.Process & { parentPort?: Electron.ParentPort }).parentPort;
if (!parentPort) throw new Error("Gideon runtime requires an Electron utility-process parent port.");

const cancelled = new Set<string>();
const approvalResolvers = new Map<string, (approved: boolean) => void>();
const toolResolvers = new Map<string, { resolve: (result: unknown) => void; reject: (error: Error) => void }>();

function send(event: RuntimeEvent): void {
  parentPort?.postMessage(event);
}

parentPort.on("message", (messageEvent) => {
  const parsed = runtimeRequestSchema.safeParse(messageEvent.data);
  if (!parsed.success) return;
  if (parsed.data.type === "cancel") {
    cancelled.add(parsed.data.requestId);
    send({ type: "cancelled", requestId: parsed.data.requestId });
    return;
  }
  if (parsed.data.type === "approval-decision") {
    approvalResolvers.get(parsed.data.approvalId)?.(parsed.data.approved);
    approvalResolvers.delete(parsed.data.approvalId);
    return;
  }
  if (parsed.data.type === "tool-result") {
    const pending = toolResolvers.get(parsed.data.toolCallId);
    toolResolvers.delete(parsed.data.toolCallId);
    if (parsed.data.ok) pending?.resolve(parsed.data.result);
    else pending?.reject(new Error(parsed.data.error ?? "The tool failed."));
    return;
  }
  if (parsed.data.type === "provider-test") {
    void testProvider(parsed.data);
    return;
  }
  void runChat(parsed.data);
});

async function testProvider(request: Extract<typeof runtimeRequestSchema._output, { type: "provider-test" }>): Promise<void> {
  try {
    const adapter = createLLM(request.provider.name, {
      apiKey: request.provider.apiKey || undefined,
      model: request.provider.model,
      temperature: request.provider.temperature,
      maxTokens: request.provider.maxTokens,
      requestTimeout: request.provider.timeoutMs,
    });
    await adapter.complete({
      system: "This is a connection test.",
      user: "Reply with OK.",
    });
    send({ type: "provider-tested", requestId: request.requestId });
  } catch {
    // Provider errors can contain request metadata. Keep the renderer-facing result opaque.
    send({ type: "provider-test-failed", requestId: request.requestId });
  }
}

async function runChat(request: Extract<typeof runtimeRequestSchema._output, { type: "chat" }>): Promise<void> {
  send({ type: "started", requestId: request.requestId });
  try {
    const adapter = createLLM(request.provider.name, {
      apiKey: request.provider.apiKey || undefined,
      model: request.provider.model,
      temperature: request.provider.temperature,
      maxTokens: request.provider.maxTokens,
      requestTimeout: request.provider.timeoutMs,
    });
    const router = new ModelRouter({ routes: [{ name: request.provider.name, adapter }] });
    const latest = request.messages.at(-1);
    if (!latest) throw new Error("A chat request requires at least one message.");
    const history = request.messages.slice(0, -1)
      .map((message) => `${message.role === "user" ? "User" : "Gideon"}: ${message.content}`)
      .join("\n\n");
    const user = history ? `Conversation so far:\n\n${history}\n\nUser: ${latest.content}` : latest.content;
    const output = request.mode === "act" && request.workspace
      ? await runAct(request.requestId, latest.content, user, adapter)
      : await runAsk(request.requestId, user, router, request.systemInstruction);
    if (!cancelled.has(request.requestId)) send({ type: "completed", requestId: request.requestId, content: output });
  } catch (error) {
    if (!cancelled.has(request.requestId)) {
      send({ type: "failed", requestId: request.requestId, error: error instanceof Error ? error.message : "Model execution failed." });
    }
  } finally {
    cancelled.delete(request.requestId);
  }
}

async function runAsk(requestId: string, user: string, router: InstanceType<typeof ModelRouter>, systemInstruction?: string): Promise<string> {
  let output = "";
  for await (const chunk of router.stream({
    system: systemInstruction || "You are Gideon, a precise and capable AI operator. Be direct, explain consequential choices, and never claim an action was performed unless a tool result proves it.",
    user,
  })) {
    if (cancelled.has(requestId)) return output;
    const content = typeof chunk === "string" ? chunk : JSON.stringify(chunk);
    output += content;
    send({ type: "delta", requestId, content });
  }
  return output;
}

async function runAct(
  requestId: string,
  latestInput: string,
  contextualInput: string,
  adapter: ReturnType<typeof createLLM>,
): Promise<string> {
  const tools = [
    defineTool({
      name: "list_workspace_files",
      description: "List text and source files inside the selected workspace. Use relative directory paths only.",
      jsonSchema: { type: "object", properties: { path: { type: "string", default: "." } } },
      options: { tags: ["read"] },
      handler: (args) => executeTool(requestId, "list_workspace_files", args),
    }),
    defineTool({
      name: "read_workspace_file",
      description: "Read one text file inside the selected workspace using a relative path.",
      jsonSchema: { type: "object", required: ["path"], properties: { path: { type: "string" } } },
      options: { tags: ["read"] },
      handler: (args) => executeTool(requestId, "read_workspace_file", args),
    }),
    defineTool({
      name: "search_workspace_files",
      description: "Search bounded text files inside the selected workspace. Use literal mode unless a regular expression is necessary.",
      jsonSchema: {
        type: "object", required: ["query"],
        properties: {
          query: { type: "string" }, mode: { type: "string", enum: ["literal", "regex"], default: "literal" },
          path: { type: "string", default: "." },
        },
      },
      options: { tags: ["read"] },
      handler: (args) => executeTool(requestId, "search_workspace_files", args),
    }),
    defineTool({
      name: "write_workspace_file",
      description: "Create or replace a text file inside the selected workspace. This always requires user approval after showing a diff.",
      jsonSchema: { type: "object", required: ["path", "content"], properties: { path: { type: "string" }, content: { type: "string" } } },
      options: { tags: ["write", "sensitive"] },
      handler: (args) => executeTool(requestId, "write_workspace_file", args),
    }),
    defineTool({
      name: "create_workspace_directory",
      description: "Create one directory inside the selected workspace after explicit user approval.",
      jsonSchema: { type: "object", required: ["path"], properties: { path: { type: "string" } } },
      options: { tags: ["write", "sensitive"] },
      handler: (args) => executeTool(requestId, "create_workspace_directory", args),
    }),
    defineTool({
      name: "rename_workspace_path",
      description: "Rename or move a workspace path after explicit user approval. Both paths must be relative.",
      jsonSchema: { type: "object", required: ["path", "destination"], properties: { path: { type: "string" }, destination: { type: "string" } } },
      options: { tags: ["write", "sensitive"] },
      handler: (args) => executeTool(requestId, "rename_workspace_path", args),
    }),
    defineTool({
      name: "delete_workspace_path",
      description: "Move a file or directory into Gideon's recovery storage. This is high risk and requires typed user confirmation.",
      jsonSchema: { type: "object", required: ["path"], properties: { path: { type: "string" } } },
      options: { tags: ["write", "delete", "sensitive"] },
      handler: (args) => executeTool(requestId, "delete_workspace_path", args),
    }),
    defineTool({
      name: "run_workspace_command",
      description: "Run one approved development preset from package.json: test, lint, typecheck, or build. Arbitrary commands are not accepted.",
      jsonSchema: { type: "object", required: ["preset"], properties: { preset: { type: "string", enum: ["test", "lint", "typecheck", "build"] } } },
      options: { tags: ["command", "sensitive"] },
      handler: (args) => executeTool(requestId, "run_workspace_command", args),
    }),
    defineTool({ name: "git_status", description: "Inspect scoped Git status without changing the repository.",
      jsonSchema: { type: "object", properties: {} }, options: { tags: ["read", "git"] }, handler: (args) => executeTool(requestId, "git_status", args) }),
    defineTool({ name: "git_diff", description: "Inspect an unstaged or staged Git diff, optionally for one relative path.",
      jsonSchema: { type: "object", properties: { path: { type: "string" }, staged: { type: "boolean", default: false } } }, options: { tags: ["read", "git"] }, handler: (args) => executeTool(requestId, "git_diff", args) }),
    defineTool({ name: "git_log", description: "Inspect up to 50 recent Git commits.",
      jsonSchema: { type: "object", properties: { count: { type: "number", minimum: 1, maximum: 50, default: 20 } } }, options: { tags: ["read", "git"] }, handler: (args) => executeTool(requestId, "git_log", args) }),
    defineTool({ name: "git_branches", description: "Inspect local Git branches and upstreams.",
      jsonSchema: { type: "object", properties: {} }, options: { tags: ["read", "git"] }, handler: (args) => executeTool(requestId, "git_branches", args) }),
    defineTool({ name: "git_add", description: "Stage only the listed relative paths after explicit user approval.",
      jsonSchema: { type: "object", required: ["paths"], properties: { paths: { type: "array", minItems: 1, maxItems: 100, items: { type: "string" } } } }, options: { tags: ["write", "git"] }, handler: (args) => executeTool(requestId, "git_add", args) }),
    defineTool({ name: "git_commit", description: "Commit the currently staged diff after explicit user approval.",
      jsonSchema: { type: "object", required: ["message"], properties: { message: { type: "string", minLength: 1, maxLength: 500 } } }, options: { tags: ["write", "git"] }, handler: (args) => executeTool(requestId, "git_commit", args) }),
    defineTool({ name: "git_push", description: "Push HEAD to one remote branch without force. This is high risk and requires exact typed confirmation.",
      jsonSchema: { type: "object", required: ["remote", "branch"], properties: { remote: { type: "string" }, branch: { type: "string" } } }, options: { tags: ["write", "git", "publish", "sensitive"] }, handler: (args) => executeTool(requestId, "git_push", args) }),
    defineTool({ name: "browser_navigate", description: "Open a public HTTPS page in Gideon's ephemeral sandboxed browser after domain approval.",
      jsonSchema: { type: "object", required: ["url"], properties: { url: { type: "string" } } }, options: { tags: ["browser", "network", "sensitive"] }, handler: (args) => executeTool(requestId, "browser_navigate", args) }),
    defineTool({ name: "browser_capture", description: "Capture bounded visible page text and a screenshot artifact from the currently approved browser domain.",
      jsonSchema: { type: "object", properties: {} }, options: { tags: ["read", "site-content"] }, handler: (args) => executeTool(requestId, "browser_capture", args) }),
    defineTool({ name: "browser_submit_form", description: "Fill named form fields and click one submit control after a redacted preview and high-risk typed confirmation.",
      jsonSchema: { type: "object", required: ["fields", "submitSelector"], properties: { fields: { type: "object", additionalProperties: { type: "string" } }, submitSelector: { type: "string" } } },
      options: { tags: ["write", "browser", "submit", "sensitive"] }, handler: (args) => executeTool(requestId, "browser_submit_form", args) }),
  ];
  const approval = new ApprovalPolicy({
    rules: [
      { tags: "write", decision: "ask", reason: "Workspace writes require an explicit diff approval." },
      { tags: "command", decision: "ask", reason: "Workspace commands require exact-command approval." },
      { tags: "browser", decision: "ask", reason: "Browser navigation and submission require explicit site-scoped approval." },
    ],
    defaultDecision: "allow",
    approve: ({ tool, args }) => requestApproval(requestId, tool.name, args),
  });
  const agent = createAgent({
    name: "gideon-workspace-operator",
    tools,
    llmProvider: adapter,
    useFunctionCalling: true,
    approval,
    guardrails: false,
  });
  const result = await agent.run(contextualInput, { sessionId: requestId });
  if (!result.success) throw result.error ?? new Error("Gideon could not complete the workspace action.");
  const toolResult = JSON.stringify(result.output).slice(0, 80_000);
  const summary = await adapter.complete({
    system: "You are Gideon reporting a completed workspace tool action. Explain only what the verified tool result proves. Be concise and mention the affected relative path when available.",
    user: `User request: ${latestInput}\nTool used: ${result.tool}\nVerified tool result: ${toolResult}`,
  });
  send({ type: "delta", requestId, content: summary });
  return summary;
}

function requestApproval(requestId: string, toolName: string, args: Record<string, unknown>): Promise<boolean> {
  const approvalId = crypto.randomUUID();
  send({ type: "approval-request", requestId, approvalId, toolName, args });
  return new Promise((resolve) => approvalResolvers.set(approvalId, resolve));
}

function executeTool(requestId: string, toolName: string, args: Record<string, unknown>): Promise<unknown> {
  const toolCallId = crypto.randomUUID();
  send({ type: "tool-execute", requestId, toolCallId, toolName, args });
  return new Promise((resolve, reject) => toolResolvers.set(toolCallId, { resolve, reject }));
}

send({ type: "ready" });
