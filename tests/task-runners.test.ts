import { afterEach, describe, expect, it, vi } from "vitest";
import { MissionRunner } from "../src/main/agent/mission-runner";
import { WorkflowRunner } from "../src/main/agent/workflow-runner";
import { parseCron } from "../src/main/capabilities/cron-schedule";
import { WorkflowTriggerEngine } from "../src/main/capabilities/workflow-triggers";
import { MissionRepository, WorkflowRepository } from "../src/main/data/mission-repositories";
import type { Mission, WorkflowDefinition } from "../src/shared/mission-contracts";
import { AgentHarness, answer, callTool, cleanUp, onCleanUp } from "./agent-harness";
import { json } from "./provider-harness";

afterEach(cleanUp);

function missionSetup(harness: AgentHarness, budget: Partial<Mission["budget"]> = {}) {
  const missions = new MissionRepository(harness.database.connection);
  const runner = new MissionRunner({ missions, engine: harness.engine, conversations: harness.taskConversations(), workspace: () => harness.workspace });
  const step = (title: string, dependencies: number[] = []) => ({ title, description: "", dependencies, capabilityScope: "none", workspacePaths: [] });
  const mission = missions.create({ objective: "Ship it", owner: "user", budget: { tokens: 10_000, costUsd: 1, tools: 10, timeMs: 60_000, ...budget }, steps: [step("Second", [1]), step("First")] });
  missions.command(mission.id, "ready");
  missions.command(mission.id, "start");
  return { missions, runner, mission };
}

describe("mission runner", () => {
  it("runs every step in dependency order and records real usage and output", async () => {
    const harness = new AgentHarness(), server = await harness.model(callTool("list_workspace_files", {}), answer("First done."), answer("Second done."));
    harness.use(server);
    const { missions, runner, mission } = missionSetup(harness);
    await runner.run(mission.id);
    const finished = missions.get(mission.id)!;
    expect(finished).toMatchObject({ status: "completed", consumed: { tokens: 45, tools: 1, costUsd: 0 } });
    expect(finished.steps.map(({ title, output }) => [title, output])).toEqual([["Second", "Second done."], ["First", "First done."]]);
    expect(JSON.stringify(server.requests[2]?.body)).toContain("First done.");
  });

  it("marks a step failed when the agent says it could not do it, and retries it", async () => {
    const harness = new AgentHarness(), server = await harness.model(answer("I tried.\nSTEP FAILED: the file is missing"), answer("ok"), answer("ok"));
    harness.use(server);
    const { missions, runner, mission } = missionSetup(harness);
    await runner.run(mission.id);
    expect(missions.get(mission.id)).toMatchObject({ status: "failed", report: expect.stringContaining("the file is missing") as string });
    missions.command(mission.id, "retry");
    await runner.run(mission.id);
    expect(missions.get(mission.id)?.status).toBe("completed");
  });

  it("pauses at the budget and can be paused by the user", async () => {
    const harness = new AgentHarness(), server = await harness.model(callTool("write_workspace_file", { path: "a.txt", content: "x" }));
    harness.use(server);
    harness.onApproval = () => null;
    const limited = missionSetup(harness, { tokens: 5 });
    await limited.runner.run(limited.mission.id);
    expect(limited.missions.get(limited.mission.id)).toMatchObject({ status: "paused", report: expect.stringContaining("budget") as string });

    const waiting = missionSetup(harness);
    void waiting.runner.run(waiting.mission.id);
    await vi.waitFor(() => expect(harness.engine.pendingApprovals()[0]?.approval.origin).toBe("Mission: Ship it"));
    waiting.missions.command(waiting.mission.id, "pause");
    await waiting.runner.stop(waiting.mission.id);
    const paused = waiting.missions.get(waiting.mission.id)!;
    expect(paused.status).toBe("paused");
    expect(paused.steps.every((step) => step.status === "pending")).toBe(true);
  });

  it("puts interrupted work on hold after a restart instead of spending tokens", () => {
    const harness = new AgentHarness(), { missions, runner, mission } = missionSetup(harness);
    missions.startStep(mission.id, mission.steps[1]!.id);
    runner.recover();
    expect(missions.get(mission.id)).toMatchObject({ status: "paused" });
    expect(missions.get(mission.id)?.steps.every((step) => step.status === "pending")).toBe(true);
  });
});

type Node = WorkflowDefinition["nodes"][number];
const node = (id: string, type: Node["type"], config: Node["config"] = {}): Node => ({ id, type, label: id, config });
function workflowSetup(harness: AgentHarness, nodes: Node[], trigger: WorkflowDefinition["trigger"] = { type: "manual", config: {} }) {
  const workflows = new WorkflowRepository(harness.database.connection), notify = vi.fn();
  const runner = new WorkflowRunner({ workflows, engine: harness.engine, conversations: harness.taskConversations(), workspace: () => harness.workspace, notify });
  const workflow = workflows.save({ name: "Report", description: "", status: "active", trigger, nodes: [node("start", "start"), ...nodes, node("end", "end")], approvalPolicy: "always", sourceMissionId: null });
  return { workflows, runner, workflow, notify };
}

describe("workflow runner", () => {
  it("runs agent, approval, and notification nodes and passes output along", async () => {
    const harness = new AgentHarness(), server = await harness.model(answer("Three issues."), answer("Summary of: Three issues."));
    harness.use(server);
    const { runner, workflow, notify } = workflowSetup(harness, [
      node("find", "agent", { input: "Find issues" }), node("review", "approval"), node("sum", "agent", { input: "Summarize: {{lastOutput}}" }), node("tell", "notification", { message: "Result: {{lastOutput}}" }),
    ]);
    const run = await runner.run(workflow, { dryRun: false, input: {} });
    expect(run.status).toBe("completed");
    expect(JSON.stringify(server.requests[1]?.body)).toContain("Summarize: Three issues.");
    expect(notify).toHaveBeenCalledWith("tell", "Result: Summary of: Three issues.");
    expect(harness.events.find((event) => event.type === "approval_requested")).toMatchObject({ approval: { origin: "Automation: Report", diff: "Three issues." } });
  });

  it("stops when the approval is denied and resumes from that point", async () => {
    const harness = new AgentHarness(), server = await harness.model(answer("Draft."));
    harness.use(server);
    harness.onApproval = () => "deny";
    const { runner, workflow } = workflowSetup(harness, [node("draft", "agent"), node("review", "approval")]);
    const failed = await runner.run(workflow, { dryRun: false, input: {} });
    expect(failed).toMatchObject({ status: "failed" });
    expect(failed.log.at(-1)).toContain("was not approved");
    harness.onApproval = () => "approve";
    expect((await runner.run(workflow, { dryRun: false, input: {}, resumeRunId: failed.id })).status).toBe("completed");
    expect(server.requests).toHaveLength(1);
  });

  it("branches on a condition and honors retry nodes", async () => {
    const harness = new AgentHarness();
    const server = await harness.model(json(400, { error: { message: "odd" } }), answer("All clear"), answer("unreachable"));
    harness.use(server);
    const { runner, workflow } = workflowSetup(harness, [node("check", "agent"), node("again", "retry", { targetNode: "check", maxRetries: 1 }), node("if", "condition", { contains: "problem" }), node("fix", "agent")]);
    expect((await runner.run(workflow, { dryRun: false, input: {} })).status).toBe("completed");
    expect(server.requests).toHaveLength(2);
  });

  it("records a failed agent as a failed run", async () => {
    const harness = new AgentHarness(), server = await harness.model(json(400, { error: { message: "odd" } }));
    harness.use(server);
    const { runner, workflow } = workflowSetup(harness, [node("a", "agent")]);
    expect((await runner.run(workflow, { dryRun: false, input: {} })).status).toBe("failed");
  });

  it("only checks unattended workflows unless live runs are on, and labels webhook data", async () => {
    const harness = new AgentHarness(), server = await harness.model(answer("ok"));
    harness.use(server);
    const safe = workflowSetup(harness, [node("a", "agent")], { type: "webhook", config: {} });
    safe.runner.trigger(safe.workflow, { trigger: "webhook" });
    expect(safe.workflows.listRuns(safe.workflow.id)[0]?.status).toBe("dry-run");
    expect(server.requests).toHaveLength(0);
    const live = workflowSetup(harness, [node("a", "agent")], { type: "webhook", config: { live: true } });
    live.runner.trigger(live.workflow, { trigger: "webhook", body: "{\"order\":7}" });
    await vi.waitFor(() => expect(live.workflows.listRuns(live.workflow.id)[0]?.status).toBe("completed"));
    expect(JSON.stringify(server.requests[0]?.body)).toMatch(/untrusted information.*order/);
  });
});

describe("triggers", () => {
  it("matches cron schedules in their time zone", () => {
    const nine = parseCron("0 9 * * 1-5", "Africa/Nairobi");
    expect(nine.matches(new Date("2027-01-04T06:00:00Z"))).toBe(true);
    expect(nine.matches(new Date("2027-01-04T09:00:00Z"))).toBe(false);
    expect(nine.matches(new Date("2027-01-03T06:00:00Z"))).toBe(false);
    expect(parseCron("*/15 * 1 * 0", "UTC").matches(new Date("2027-01-03T10:45:00Z"))).toBe(true);
    for (const bad of ["* * * *", "60 * * * *", "a * * * *", "5-1 * * * *"]) expect(() => parseCron(bad, "UTC")).toThrow();
    expect(() => parseCron("* * * * *", "Mars/Base")).toThrow(/time zone/);
  });

  it("fires a cron workflow once in its minute", () => {
    vi.useFakeTimers({ now: new Date("2027-01-04T08:58:30Z") });
    const engine = new WorkflowTriggerEngine(), fired = vi.fn();
    onCleanUp(() => { engine.stop(); vi.useRealTimers(); });
    const harness = new AgentHarness(), { workflow } = workflowSetup(harness, [], { type: "schedule", config: { cron: "0 9 * * *", timezone: "UTC" } });
    engine.start([workflow], fired);
    vi.advanceTimersByTime(5 * 60_000);
    expect(fired).toHaveBeenCalledTimes(1);
  });

  it("accepts webhooks only with the secret, and reports a busy port", async () => {
    const harness = new AgentHarness(), port = 47_931;
    const { workflow } = workflowSetup(harness, [], { type: "webhook", config: { port } });
    const engine = new WorkflowTriggerEngine(), second = new WorkflowTriggerEngine(), fired = vi.fn(), onError = vi.fn();
    onCleanUp(() => { engine.stop(); second.stop(); });
    engine.start([workflow], fired, [], { webhookSecret: () => "a-long-enough-secret" });
    const post = (secret: string) => fetch(`http://127.0.0.1:${port}/hooks/${workflow.id}`, { method: "POST", headers: { "x-gideon-secret": secret }, body: "hello" }).then((response) => response.status);
    expect(await post("wrong")).toBe(403);
    expect(await post("a-long-enough-secret")).toBe(202);
    expect(fired).toHaveBeenCalledWith(workflow, { trigger: "webhook", body: "hello" });
    second.start([workflow], fired, [], { webhookSecret: () => "a-long-enough-secret", onError });
    await vi.waitFor(() => expect(onError).toHaveBeenCalled());
  });
});
