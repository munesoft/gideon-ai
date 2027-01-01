import type { Mission, MissionStep } from "@shared/mission-contracts";
import type { MissionRepository } from "../data/mission-repositories";
import type { ChatEngine, EngineWorkspace } from "./chat-engine";

export type TaskConversations = { open(ownerId: string, title: string): string };
type Dependencies = {
  missions: MissionRepository;
  engine: Pick<ChatEngine, "start" | "cancelConversation">;
  conversations: TaskConversations;
  workspace(): EngineWorkspace | null;
  onUpdate?(mission: Mission): void;
};

const failedMarker = /^\W*STEP FAILED:\s*(.+)$/im;

/** Works through a mission's steps with the agent, in dependency order, one conversation per mission. */
export class MissionRunner {
  private readonly running = new Map<string, { conversationId: string; done: Promise<void> }>();
  constructor(private readonly dependencies: Dependencies) {}

  isRunning(missionId: string): boolean { return this.running.has(missionId); }

  /** Starts or continues a mission whose status is "running". */
  run(missionId: string): Promise<void> {
    const existing = this.running.get(missionId);
    if (existing) return existing.done;
    const mission = this.dependencies.missions.get(missionId);
    if (!mission) throw new Error("Mission not found.");
    const conversationId = this.dependencies.conversations.open(missionId, `Mission: ${mission.objective.slice(0, 80)}`);
    const done = this.work(missionId, conversationId)
      .catch((error: unknown) => this.settle(missionId, "failed", error instanceof Error ? error.message : "The mission could not continue."))
      .finally(() => this.running.delete(missionId));
    this.running.set(missionId, { conversationId, done });
    return done;
  }

  /** Stops the step in progress and waits until it has been put back in the queue. */
  async stop(missionId: string): Promise<void> {
    const current = this.running.get(missionId);
    if (!current) return;
    this.dependencies.engine.cancelConversation(current.conversationId);
    await current.done;
  }

  /** After a restart nothing is running any more. Missions wait for the user instead of spending tokens on their own. */
  recover(): void {
    const { missions } = this.dependencies;
    for (const mission of missions.list()) {
      for (const step of mission.steps) if (step.status === "running") missions.finishStep(mission.id, step.id, { status: "pending" });
      if (mission.status === "running") missions.setStatus(mission.id, "paused", "Paused because Gideon was closed. Resume to continue.");
    }
  }

  private async work(missionId: string, conversationId: string): Promise<void> {
    const { missions, engine } = this.dependencies;
    for (;;) {
      const mission = missions.get(missionId);
      if (!mission || mission.status !== "running") return;
      const step = nextStep(mission);
      if (!step) { this.settle(missionId, mission.steps.every(finished) ? "completed" : "failed", mission.steps.every(finished) ? null : "No remaining step can run. Retry the failed step or change the plan."); return; }
      const left = remaining(mission);
      if (left.tokens <= 0 || left.tools <= 0 || left.costUsd <= 0 || left.timeMs <= 0) { this.settle(missionId, "paused", budgetReached); return; }

      missions.startStep(missionId, step.id);
      this.notify(missionId);
      const startedAt = Date.now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const { requestId, outcome } = engine.start({
          conversationId, content: stepPrompt(mission, step), mode: "act", workspace: this.dependencies.workspace(), providerId: mission.providerOverride,
          origin: `Mission: ${mission.objective}`, limits: { tokens: left.tokens, costUsd: left.costUsd, tools: left.tools },
        });
        void requestId;
        timer = setTimeout(() => engine.cancelConversation(conversationId), Math.min(left.timeMs, 2_147_483_647));
        const result = await outcome;
        const spent = { tokens: result.usage.inputTokens + result.usage.outputTokens, costUsd: result.usage.costUsd, tools: result.usage.tools, timeMs: Date.now() - startedAt };
        const reportedFailure = result.status === "completed" ? failedMarker.exec(result.text)?.[1]?.trim() : undefined;
        if (result.status === "cancelled") {
          missions.finishStep(missionId, step.id, { status: "pending", spent });
          // The user may already have paused or cancelled the mission. Otherwise the step hit a limit or was stopped in its chat.
          if (missions.get(missionId)?.status === "running") this.settle(missionId, "paused", overBudget(missions.get(missionId)) ? budgetReached : "Paused because the step was stopped. Resume to continue.");
          return;
        }
        if (result.status === "failed" || reportedFailure) {
          missions.finishStep(missionId, step.id, { status: "failed", output: result.text, spent });
          this.settle(missionId, "failed", `"${step.title}" failed: ${reportedFailure ?? result.text}`);
          return;
        }
        missions.finishStep(missionId, step.id, { status: "completed", output: result.text, spent });
        this.notify(missionId);
      } catch (error) {
        missions.finishStep(missionId, step.id, { status: "pending" });
        this.settle(missionId, "paused", error instanceof Error ? error.message : "The step could not start.");
        return;
      } finally { clearTimeout(timer); }
    }
  }

  private settle(missionId: string, status: Mission["status"], report: string | null): void {
    this.dependencies.missions.setStatus(missionId, status, report);
    this.notify(missionId);
  }

  private notify(missionId: string): void {
    const mission = this.dependencies.missions.get(missionId);
    try { if (mission) this.dependencies.onUpdate?.(mission); } catch { /* Observers never affect a mission. */ }
  }
}

const budgetReached = "Mission paused because its budget was reached.";
const finished = (step: MissionStep): boolean => step.status === "completed" || step.status === "skipped";

export function nextStep(mission: Mission): MissionStep | undefined {
  const done = new Set(mission.steps.filter(finished).map((step) => step.id));
  return mission.steps.find((step) => step.status === "pending" && step.dependencies.every((id) => done.has(id)));
}

const remaining = ({ budget, consumed }: Mission): Mission["budget"] => ({
  tokens: budget.tokens - consumed.tokens, costUsd: budget.costUsd - consumed.costUsd, tools: budget.tools - consumed.tools, timeMs: budget.timeMs - consumed.timeMs,
});
const overBudget = (mission: Mission | null): boolean => Boolean(mission) && Object.values(remaining(mission!)).some((value) => value <= 0);

function stepPrompt(mission: Mission, step: MissionStep): string {
  const plan = mission.steps.map((item, index) => `${index + 1}. ${item.title}${finished(item) ? " (done)" : item.id === step.id ? " (this step)" : ""}`).join("\n");
  return [
    `Mission: ${mission.objective}`, `Plan:\n${plan}`, `Do this step now: ${step.title}`, step.description,
    step.workspacePaths.length ? `Only change files under: ${step.workspacePaths.join(", ")}` : "",
    "Do only this step, and first check whether an earlier attempt already did part of it. Finish with a short summary of the result for the next step. If you could not complete the step, end your reply with a line that starts with STEP FAILED: and the reason.",
  ].filter(Boolean).join("\n\n");
}
