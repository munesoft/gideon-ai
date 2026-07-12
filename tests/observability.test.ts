import { afterEach, describe, expect, it } from "vitest";
import { chatEventSchema } from "../src/shared/contracts";
import { workflowSchema } from "../src/shared/mission-contracts";
import { GideonDatabase } from "../src/main/data/database";
import { TraceRepository } from "../src/main/data/extension-repositories";
import { MissionRepository } from "../src/main/data/mission-repositories";
import { TraceService } from "../src/main/observability/trace-service";
import { buildFrameworkWorkflow } from "../src/main/capabilities/framework-workflow";

let database: GideonDatabase | null = null;
const service = (): TraceService => { database = new GideonDatabase(":memory:"); return new TraceService(new TraceRepository(database.connection)); };
afterEach(() => { database?.close(); database = null; });

describe("trace service privacy", () => {
  it("redacts credentials and local usernames from every stored attribute", () => {
    const traces = service();
    const event = traces.record({ category: "tool", name: "run_workspace_command", attributes: {
      output: "api_key=sk-super-secret-value-123456 finished",
      path: "C:\\Users\\PrivateName\\project",
      header: "Authorization: Bearer abc.def.ghi",
    } });
    const stored = JSON.stringify(event.attributes);
    expect(stored).not.toContain("sk-super-secret-value");
    expect(stored).not.toContain("PrivateName");
    expect(stored).not.toContain("abc.def.ghi");
  });
  it("excludes secrets from the diagnostics export", () => {
    const traces = service();
    traces.record({ category: "model", name: "response", attributes: { note: "password: hunter2-hunter2" } });
    const exported = traces.exportDiagnostics({ appVersion: "0.1.0", platform: "win32", telemetryEnabled: false });
    expect(exported).not.toContain("hunter2-hunter2");
    const parsed = JSON.parse(exported) as { format: string; summary: unknown; recentEvents: unknown[] };
    expect(parsed.format).toBe("gideon-diagnostics");
    expect(parsed.recentEvents.length).toBe(1);
  });
});

describe("observability summaries", () => {
  it("aggregates latency, tokens, cost, retries, failures, and tool usage", () => {
    const traces = service();
    traces.record({ category: "model", name: "response", durationMs: 100 });
    traces.record({ category: "model", name: "response", durationMs: 300 });
    traces.record({ category: "model", name: "response", status: "error", attributes: { error: "timeout" } });
    traces.record({ category: "model", name: "fallback", attributes: { provider: "ollama" } });
    traces.recordUsage({ provider: "openai", model: "gpt-4.1-mini", inputTokens: 900, outputTokens: 100, estimatedCostUsd: 0.0005 });
    traces.record({ category: "tool", name: "write_workspace_file", status: "ok", attributes: {} });
    traces.record({ category: "tool", name: "write_workspace_file", status: "error", attributes: {} });
    traces.record({ category: "workflow", name: "run", status: "error", attributes: {} });
    const summary = traces.summary();
    expect(summary.model.requests).toBe(3);
    expect(summary.model.failures).toBe(1);
    expect(summary.model.retries).toBe(1);
    expect(summary.model.averageLatencyMs).toBe(200);
    expect(summary.model.inputTokens).toBe(900);
    expect(summary.model.outputTokens).toBe(100);
    expect(summary.model.estimatedCostUsd).toBeCloseTo(0.0005, 6);
    expect(summary.tools[0]).toEqual({ name: "write_workspace_file", count: 2, failures: 1 });
    expect(summary.workflows.failures).toBe(1);
  });
  it("scores response quality and fails responses that leak secrets", async () => {
    const traces = service();
    const good = await traces.evaluateResponse("prompt", "A clear and safe answer.");
    expect(good.passed).toBe(true);
    const leaking = await traces.evaluateResponse("prompt", "Your key is sk-live-abcdef1234567890");
    expect(leaking.passed).toBe(false);
    const summary = traces.summary();
    expect(summary.evaluations.count).toBe(2);
    expect(summary.evaluations.passRate).toBeCloseTo(0.5, 4);
  });
});

describe("recovery regression fixtures", () => {
  it("rejects a corrupted mission checkpoint without damaging the mission", () => {
    database = new GideonDatabase(":memory:");
    const missions = new MissionRepository(database.connection);
    const mission = missions.create({
      objective: "Ship the release notes", owner: "user",
      steps: [{ title: "Draft", description: "", dependencies: [], capabilityScope: "none", workspacePaths: [] }],
      budget: { tokens: 10_000, costUsd: 5, tools: 50, timeMs: 3_600_000 },
    });
    database.connection.prepare("UPDATE mission_checkpoints SET state_json='{corrupt' WHERE mission_id=?").run(mission.id);
    expect(() => missions.command(mission.id, "replay-checkpoint", undefined, 0)).toThrow();
    expect(missions.get(mission.id)?.objective).toBe("Ship the release notes");
  });
  it("accepts the Ask, Act, and Automate event fixtures end to end", () => {
    const requestId = "6e0f9f3a-97a1-4bb8-9e1e-2f3a4b5c6d7e", conversationId = "0b7b0f66-3f0e-4a54-9a3a-1c2d3e4f5a6b";
    const fixtures = [
      { type: "started", requestId, conversationId },
      { type: "delta", requestId, conversationId, content: "Working" },
      { type: "provider_fallback", requestId, conversationId, provider: "ollama", model: "llama3.2" },
      { type: "approval_requested", requestId, conversationId, approval: { id: requestId, toolName: "write_workspace_file", risk: "medium", summary: "Write README.md", relativePath: "README.md", diff: "+ hello" } },
      { type: "usage_report", requestId, conversationId, provider: "openai", model: "gpt-4.1-mini", inputTokens: 10, outputTokens: 5, estimatedCostUsd: 0.00001 },
    ];
    for (const fixture of fixtures) expect(chatEventSchema.safeParse(fixture).success).toBe(true);
    const workflow = workflowSchema.parse({
      id: conversationId, name: "Report", description: "", version: 1, status: "active",
      trigger: { type: "manual", config: {} },
      nodes: [
        { id: "start", type: "start", label: "Start", config: {} },
        { id: "step", type: "transform", label: "Summarize", config: {} },
        { id: "end", type: "end", label: "End", config: {} },
      ],
      approvalPolicy: "always", sourceMissionId: null,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    });
    expect(() => buildFrameworkWorkflow(workflow)).not.toThrow();
  });
});
