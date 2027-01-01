import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { selectProvider } from "../src/main/agent/provider-selection";
import type { StoredProvider } from "../src/main/data/repositories";
import { AgentHarness, answer, callTool, cleanUp } from "./agent-harness";
import { json, type Recorded } from "./provider-harness";

afterEach(cleanUp);
const lastToolResult = (request: Recorded | undefined): string => {
  const messages = request?.body.messages as Array<{ role: string; content: unknown }>;
  return JSON.stringify(messages.filter((message) => message.role === "tool").at(-1)?.content);
};

describe("chat engine", () => {
  it("streams an answer, saves it, and reports real usage", async () => {
    const harness = new AgentHarness(), server = await harness.model(answer("Hello there."));
    harness.use(server);
    const conversationId = harness.conversation();
    const outcome = await harness.engine.start({ conversationId, content: "Hi", mode: "ask" }).outcome;
    expect(outcome).toMatchObject({ status: "completed", text: "Hello there.", usage: { inputTokens: 10, outputTokens: 5, costUsd: 0, costSource: "local" } });
    expect(harness.messages.list(conversationId).map(({ role, content }) => [role, content])).toEqual([["user", "Hi"], ["assistant", "Hello there."]]);
    expect(harness.types()).toEqual(expect.arrayContaining(["started", "delta", "usage_report", "completed"]));
    expect(server.requests[0]?.body.tools).toBeUndefined();
  });

  it("works through several tools in one request and edits a file after approval", async () => {
    const harness = new AgentHarness();
    writeFileSync(join(harness.folder, "notes.txt"), "one\r\ntwo\r\nthree\r\n");
    const server = await harness.model(
      callTool("read_workspace_file", { path: "notes.txt" }),
      callTool("edit_workspace_file", { path: "notes.txt", old_text: "one\ntwo", new_text: "one\n2" }),
      callTool("read_workspace_file", { path: "notes.txt", start_line: 2, end_line: 2 }),
      answer("Done."),
    );
    harness.use(server);
    const conversationId = harness.conversation();
    const outcome = await harness.engine.start({ conversationId, content: "Change two to 2", mode: "act", workspace: harness.workspace }).outcome;
    expect(outcome).toMatchObject({ status: "completed", text: "Done.", acted: true, usage: { tools: 3 } });
    expect(readFileSync(join(harness.folder, "notes.txt"), "utf8")).toBe("one\r\n2\r\nthree\r\n");
    expect(harness.types().filter((type) => type === "approval_requested")).toHaveLength(1);
    expect(lastToolResult(server.requests[3])).toContain("totalLines");
    expect(harness.receipts.list(conversationId).map((receipt) => receipt.status)).toEqual(["completed", "completed", "completed"]);
  });

  it("tells the model about a denial and changes nothing", async () => {
    const harness = new AgentHarness();
    harness.onApproval = () => "deny";
    const server = await harness.model(callTool("write_workspace_file", { path: "a.txt", content: "x" }), answer("Understood."));
    harness.use(server);
    const conversationId = harness.conversation();
    const outcome = await harness.engine.start({ conversationId, content: "Write", mode: "act", workspace: harness.workspace }).outcome;
    expect(outcome).toMatchObject({ status: "completed", acted: false });
    expect(existsSync(join(harness.folder, "a.txt"))).toBe(false);
    expect(lastToolResult(server.requests[1])).toMatch(/den|declin|not approve/i);
    expect(harness.receipts.list(conversationId)[0]?.status).toBe("denied");
  });

  it("gives the model the reason when a preview fails, without asking the user", async () => {
    const harness = new AgentHarness();
    writeFileSync(join(harness.folder, "a.txt"), "x x");
    const server = await harness.model(callTool("edit_workspace_file", { path: "a.txt", old_text: "x", new_text: "y" }), answer("I need more context."));
    harness.use(server);
    await harness.engine.start({ conversationId: harness.conversation(), content: "Edit", mode: "act", workspace: harness.workspace }).outcome;
    expect(lastToolResult(server.requests[1])).toContain("appears 2 times");
    expect(harness.types()).not.toContain("approval_requested");
  });

  it("refuses a side effect the runtime asks for without an approval", async () => {
    const harness = new AgentHarness(), server = await harness.model(answer("never used"));
    harness.use(server);
    const conversationId = harness.conversation();
    harness.runtime.sendChat = (request) => {
      const errors = vi.spyOn(harness.runtime, "sendToolError").mockImplementation((_id, error) => {
        expect(error).toMatch(/did not match an unused approval/);
        harness.runtime.emit({ type: "completed", requestId: request.requestId, content: "blocked" });
        errors.mockRestore();
      });
      harness.runtime.emit({ type: "tool-execute", requestId: request.requestId, toolCallId: crypto.randomUUID(), toolName: "write_workspace_file", args: { path: "a.txt", content: "x" } });
    };
    await harness.engine.start({ conversationId, content: "Write", mode: "act", workspace: harness.workspace }).outcome;
    expect(existsSync(join(harness.folder, "a.txt"))).toBe(false);
    expect(harness.receipts.list(conversationId)[0]).toMatchObject({ status: "failed" });
  });

  it("requires the typed confirmation for high-risk actions", async () => {
    const harness = new AgentHarness();
    writeFileSync(join(harness.folder, "a.txt"), "x");
    harness.onApproval = () => null;
    const server = await harness.model(callTool("delete_workspace_path", { path: "a.txt" }), answer("Not deleted."));
    harness.use(server);
    const { outcome } = harness.engine.start({ conversationId: harness.conversation(), content: "Delete", mode: "act", workspace: harness.workspace });
    await vi.waitFor(() => expect(harness.engine.pendingApprovals()).toHaveLength(1));
    const { approval } = harness.engine.pendingApprovals()[0]!;
    expect(approval.risk).toBe("high");
    expect(() => harness.engine.decide({ approvalId: approval.id, decision: "approve", confirmation: "wrong" })).toThrow(/did not match/);
    await outcome;
    expect(existsSync(join(harness.folder, "a.txt"))).toBe(true);
    expect(lastToolResult(server.requests[1])).toContain("did not match");
  });

  it("stops on cancel, keeps the partial answer, and clears the approval", async () => {
    const harness = new AgentHarness();
    harness.onApproval = () => null;
    const server = await harness.model(callTool("write_workspace_file", { path: "a.txt", content: "x" }, "I will write it."));
    harness.use(server);
    const conversationId = harness.conversation();
    const { requestId, outcome } = harness.engine.start({ conversationId, content: "Write", mode: "act", workspace: harness.workspace });
    await vi.waitFor(() => expect(harness.engine.pendingApprovals()).toHaveLength(1));
    expect(() => harness.engine.start({ conversationId, content: "Again", mode: "ask" })).toThrow(/still working/);
    harness.engine.cancel(requestId);
    expect((await outcome).status).toBe("cancelled");
    expect(harness.engine.pendingApprovals()).toEqual([]);
    expect(harness.messages.list(conversationId).at(-1)?.content).toContain("I will write it.");
    expect(harness.types()).toContain("cancelled");
  });

  it("falls back to another profile when the provider is down, and keeps failed replies out of history", async () => {
    const harness = new AgentHarness();
    const backup = await harness.model(answer("From the backup.")), broken = await harness.model(json(503, { error: { message: "down" } }));
    harness.use(backup, { model: "backup" });
    harness.use(broken, { model: "main" });
    const conversationId = harness.conversation();
    harness.messages.create({ conversationId, role: "assistant", content: "An old error", status: "failed" });
    expect(await harness.engine.start({ conversationId, content: "Hi", mode: "ask" }).outcome).toMatchObject({ status: "completed", text: "From the backup." });
    expect(harness.events.find((event) => event.type === "provider_fallback")).toMatchObject({ model: "backup" });
    expect(JSON.stringify(backup.requests[0]?.body)).not.toContain("An old error");
    expect(harness.providers.list().find((provider) => provider.model === "main")?.failureCount).toBe(1);
  });

  it("never resends a request to another provider after an approved change", async () => {
    const harness = new AgentHarness(), backup = await harness.model(answer("unused"));
    const main = await harness.model(callTool("write_workspace_file", { path: "a.txt", content: "x" }), json(503, { error: { message: "down" } }));
    harness.use(backup, { model: "backup" });
    harness.use(main, { model: "main" });
    const outcome = await harness.engine.start({ conversationId: harness.conversation(), content: "Write", mode: "act", workspace: harness.workspace }).outcome;
    expect(outcome).toMatchObject({ status: "failed", acted: true });
    expect(backup.requests).toHaveLength(0);
  });

  it("stops at the token and tool budgets", async () => {
    const harness = new AgentHarness(), server = await harness.model(callTool("list_workspace_files", {}));
    harness.use(server);
    const run = (limits: { tokens?: number; tools?: number }) => harness.engine.start({ conversationId: harness.conversation(), content: "Loop", mode: "act", workspace: harness.workspace, limits }).outcome;
    expect(await run({ tools: 2 })).toMatchObject({ status: "cancelled", text: expect.stringContaining("tool budget") as string, usage: { tools: 2 } });
    expect(await run({ tokens: 20 })).toMatchObject({ status: "cancelled", text: expect.stringContaining("token budget") as string });
  });

  it("asks once when the user allows a tool for the rest of the run", async () => {
    const harness = new AgentHarness();
    const calls: unknown[] = [];
    harness.allowForRun = true;
    harness.extraTools = [{
      name: "mcp_notes_add", description: "Add a note.", parameters: { type: "object" }, risk: "medium", needsWorkspace: false, canAllowForRun: true,
      preview: (args) => ({ summary: "Add", relativePath: "notes", diff: "", revision: JSON.stringify(args) }), execute: (args) => { calls.push(args); return "ok"; }, summarize: () => "Added a note",
    }];
    const server = await harness.model(callTool("mcp_notes_add", { n: 1 }), callTool("mcp_notes_add", { n: 2 }), callTool("write_workspace_file", { path: "a.txt", content: "x" }), answer("Done"));
    harness.use(server);
    await harness.engine.start({ conversationId: harness.conversation(), content: "Go", mode: "act", workspace: harness.workspace }).outcome;
    expect(calls).toEqual([{ n: 1 }, { n: 2 }]);
    expect(harness.types().filter((type) => type === "approval_requested")).toHaveLength(2);
  });

  it("sends images and keeps only the recent ones", async () => {
    const harness = new AgentHarness(), server = await harness.model(answer("A cat."));
    harness.use(server);
    const conversationId = harness.conversation();
    const image = (name: string) => ({ name, mimeType: "image/png" as const, data: "iVBORw0KGgo=" });
    for (let index = 1; index <= 4; index++) await harness.engine.start({ conversationId, content: `Look ${index}`, images: [image(`${index}.png`)], mode: "ask" }).outcome;
    const body = JSON.stringify(server.requests[3]?.body);
    expect(body.match(/data:image\/png;base64/g)).toHaveLength(3);
    expect(body).toContain("Earlier images no longer attached: 1.png");
  });

  it("applies organization policy when choosing a provider", async () => {
    const harness = new AgentHarness(), server = await harness.model(answer("x"));
    harness.use(server);
    harness.providerAllowed = () => false;
    expect(() => harness.engine.start({ conversationId: harness.conversation(), content: "Hi", mode: "ask" })).toThrow(/policy/);
  });
});

describe("provider selection", () => {
  const profile = (id: string, patch: Partial<StoredProvider> = {}): StoredProvider => ({
    id, provider: "openai", label: null, model: "m", baseUrl: null, hasCredential: true, temperature: null, maxTokens: 8192, timeoutMs: 120_000,
    localOnly: false, failureCount: 0, circuitOpenUntil: null, updatedAt: new Date().toISOString(), credentialRef: id, ...patch,
  });
  const cooling = { circuitOpenUntil: new Date(Date.now() + 60_000).toISOString() };
  it("uses the active profile even when a local one exists", () => {
    const active = profile("cloud"), local = profile("local", { provider: "ollama" });
    expect(selectProvider([local, active], active)?.id).toBe("cloud");
  });
  it("skips a cooling-down profile only when there is an alternative", () => {
    const active = profile("main", cooling), other = profile("other");
    expect(selectProvider([active, other], active)?.id).toBe("other");
    expect(selectProvider([active], active)?.id).toBe("main");
  });
  it("never moves a local request to a hosted provider", () => {
    const active = profile("local", { provider: "ollama" }), cloud = profile("cloud"), second = profile("second", { provider: "lmstudio" });
    expect(selectProvider([active, cloud], active, { attempted: ["local"] })).toBeNull();
    expect(selectProvider([active, cloud, second], active, { attempted: ["local"] })?.id).toBe("second");
  });
});
