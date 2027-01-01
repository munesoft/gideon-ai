import { useCallback, useEffect, useState } from "react";
import type { Workspace } from "@shared/contracts";
import type { Mission, MissionCommandInput, MissionStep, WorkflowDefinition, WorkflowRun } from "@shared/mission-contracts";
import { messageFrom } from "../text";
import { AutomationForm } from "./AutomationForm";
import { MemoryGraph } from "./MemoryGraph";
import type { TextPromptRequest } from "./TextPrompt";

type Props = {
  view: "mission" | "automate";
  workspace: Workspace | null;
  scopes: Workspace[];
  onAddWorkspace: () => void;
  onOpenConversation: (id: string) => void;
  onPrompt: (request: TextPromptRequest) => void;
};
const pollMs = 2_000;

export function MissionWorkspace({ view, workspace, scopes, onAddWorkspace, onOpenConversation, onPrompt }: Props) {
  const [missions, setMissions] = useState<Mission[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowDefinition[]>([]);
  const [runs, setRuns] = useState<Record<string, WorkflowRun[]>>({});
  const [objective, setObjective] = useState("");
  const [steps, setSteps] = useState("Understand the goal and look at what exists\nDo the work\nCheck the result and report");
  const [budget, setBudget] = useState({ tokens: 200_000, costUsd: 5, tools: 100, minutes: 60 });
  const [webhook, setWebhook] = useState<{ id: string; url: string; header: string; secret: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    const [nextMissions, nextWorkflows] = await Promise.all([window.gideon.listMissions(), window.gideon.listWorkflows()]);
    const history = await Promise.all(nextWorkflows.map(async (workflow) => [workflow.id, (await window.gideon.listWorkflowRuns(workflow.id)).slice(0, 5)] as const));
    setMissions(nextMissions); setWorkflows(nextWorkflows); setRuns(Object.fromEntries(history));
  }, []);

  // Missions and triggered automations change in the background.
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async (): Promise<void> => {
      try { await refresh(); } catch (reason) { if (!stopped) setError(messageFrom(reason)); }
      if (!stopped) timer = setTimeout(() => void poll(), pollMs);
    };
    timer = setTimeout(() => void poll(), 0);
    return () => { stopped = true; clearTimeout(timer); };
  }, [refresh]);

  async function attempt(action: () => Promise<unknown>, done: string | null = null): Promise<void> {
    setError(null); setNotice(null);
    try { await action(); setNotice(done); } catch (reason) { setError(messageFrom(reason)); }
    await refresh().catch((reason: unknown) => setError(messageFrom(reason)));
  }

  const createMission = (): Promise<void> => attempt(async () => {
    const titles = steps.split("\n").map((line) => line.trim()).filter(Boolean);
    await window.gideon.createMission({
      objective: objective.trim(), owner: "user", providerOverride: null,
      steps: titles.map((title) => ({ title, description: "", dependencies: [], capabilityScope: "approved-only", workspacePaths: [] })),
      budget: { tokens: budget.tokens, costUsd: budget.costUsd, tools: budget.tools, timeMs: budget.minutes * 60_000 },
    });
    setObjective("");
  });
  const command = (mission: Mission, action: MissionCommandInput["action"], stepId?: string): void => void attempt(() => window.gideon.commandMission({ missionId: mission.id, action, stepId }));
  const renameStep = (mission: Mission, step: MissionStep, title: string): void => {
    if (!title.trim() || title === step.title) return;
    void attempt(() => window.gideon.updateMissionPlan(mission.id, mission.steps.map((item) => item.id === step.id ? { ...item, title: title.trim() } : item)));
  };
  const openWork = (ownerId: string): void => void attempt(async () => {
    const id = await window.gideon.getTaskConversation(ownerId);
    if (!id) throw new Error("There is no conversation yet. It is created on the first run.");
    onOpenConversation(id);
  });

  const update = (workflow: WorkflowDefinition, patch: Partial<Pick<WorkflowDefinition, "status" | "nodes" | "trigger">>): void => void attempt(() => window.gideon.saveWorkflow({
    id: workflow.id, name: workflow.name, description: workflow.description, status: workflow.status, trigger: workflow.trigger, nodes: workflow.nodes,
    approvalPolicy: workflow.approvalPolicy, sourceMissionId: workflow.sourceMissionId, ...patch,
  }));
  const editNodes = (workflow: WorkflowDefinition): void => onPrompt({
    title: `Steps of ${workflow.name} (JSON)`, value: JSON.stringify(workflow.nodes, null, 2), multiline: true,
    onSubmit: (value) => { try { update(workflow, { nodes: JSON.parse(value) as WorkflowDefinition["nodes"] }); } catch { setError("The steps are not valid JSON."); } },
  });
  const copy = (text: Promise<string>, done: string): void => void attempt(async () => navigator.clipboard.writeText(await text), done);

  return <section className="mission-workspace">
    <header><div><p className="eyebrow">{view === "mission" ? "Mission Constellation" : "Automation Studio"}</p><h2>{view === "mission" ? "Durable outcomes" : "Repeatable intelligence"}</h2></div>
      <span>{workspace ? `Working in ${workspace.name}` : "No active workspace: file tools are off"}{" "}<button type="button" onClick={onAddWorkspace}>{workspace ? "Change" : "Choose folder"}</button></span></header>
    {error && <div className="error-banner" role="alert">{error}<button type="button" onClick={() => setError(null)}>Dismiss</button></div>}
    {notice && <div className="system-notice" role="status">{notice}</div>}

    {view === "mission" && <>
      <form className="mission-create" onSubmit={(event) => { event.preventDefault(); void createMission(); }}>
        <input value={objective} onChange={(event) => setObjective(event.target.value)} placeholder="What should be true when this mission is done?" aria-label="Mission objective" />
        <textarea value={steps} onChange={(event) => setSteps(event.target.value)} rows={4} aria-label="Mission steps, one per line" />
        <details><summary>Limits</summary><div className="mission-limits">
          <label>Tokens<input type="number" min={1_000} value={budget.tokens} onChange={(event) => setBudget({ ...budget, tokens: Number(event.target.value) })} /></label>
          <label>Cost (USD)<input type="number" min={0.01} step={0.01} value={budget.costUsd} onChange={(event) => setBudget({ ...budget, costUsd: Number(event.target.value) })} /></label>
          <label>Tool calls<input type="number" min={1} value={budget.tools} onChange={(event) => setBudget({ ...budget, tools: Number(event.target.value) })} /></label>
          <label>Minutes<input type="number" min={1} value={budget.minutes} onChange={(event) => setBudget({ ...budget, minutes: Number(event.target.value) })} /></label>
        </div></details>
        <button type="submit" disabled={!objective.trim() || !steps.trim()}>Create plan</button>
      </form>
      {!missions.length && <p className="empty-mini">A mission works through its steps with your model, asks before every change, and pauses at its limits.</p>}
      <div className="mission-grid">{missions.map((mission) => <article className="mission-card" key={mission.id}>
        <header><strong>{mission.objective}</strong><span className={`run-status run-status--${mission.status}`}>{mission.status}</span></header>
        <p>{mission.consumed.tokens.toLocaleString()} of {mission.budget.tokens.toLocaleString()} tokens · {mission.consumed.tools} of {mission.budget.tools} tool calls · ${mission.consumed.costUsd.toFixed(2)} of ${mission.budget.costUsd}</p>
        <ol>{mission.steps.map((step) => <li key={step.id} className={`mission-step mission-step--${step.status}`}>
          <input key={step.title} defaultValue={step.title} aria-label="Step title" readOnly={!["draft", "ready", "paused"].includes(mission.status)} onBlur={(event) => renameStep(mission, step, event.target.value)} />
          <small>{step.status}{step.retries ? ` · attempt ${step.retries + 1}` : ""}</small>
          {step.output && <details><summary>Result</summary><p>{step.output}</p></details>}
          {mission.status === "paused" && step.status === "pending" && <button type="button" onClick={() => command(mission, "complete-step", step.id)}>Mark as done</button>}
        </li>)}</ol>
        {mission.report && <p>{mission.report}</p>}
        <footer>
          {mission.status === "draft" && <button type="button" onClick={() => command(mission, "ready")}>Approve plan</button>}
          {mission.status === "ready" && <button type="button" onClick={() => command(mission, "start")}>Start</button>}
          {mission.status === "running" && <button type="button" onClick={() => command(mission, "pause")}>Pause</button>}
          {mission.status === "paused" && <button type="button" onClick={() => command(mission, "resume")}>Resume</button>}
          {mission.status === "failed" && <button type="button" onClick={() => command(mission, "retry")}>Retry</button>}
          {mission.status !== "draft" && mission.status !== "ready" && <button type="button" onClick={() => openWork(mission.id)}>Open conversation</button>}
          <button type="button" onClick={() => command(mission, "branch")}>Branch</button>
          {!["completed", "cancelled"].includes(mission.status) && <button type="button" onClick={() => command(mission, "cancel")}>Cancel</button>}
        </footer>
      </article>)}</div>
    </>}

    {view === "automate" && <>
      <AutomationForm workspace={workspace} scopes={scopes} onCreate={(input) => attempt(() => window.gideon.saveWorkflow(input), `Created ${input.name}. Try a dry run, then run it or activate its trigger.`)} />
      <div className="system-row__actions"><button type="button" onClick={() => onPrompt({ title: "Paste a Gideon automation (JSON)", multiline: true, action: "Import", onSubmit: (value) => void attempt(() => window.gideon.importWorkflow(value), "Imported as a draft. Review its steps before you activate it.") })}>Import automation</button></div>
      <div className="workflow-grid">{workflows.map((workflow) => {
        const last = runs[workflow.id]?.[0], unattended = workflow.trigger.type !== "manual", live = workflow.trigger.config.live === true;
        return <article className="workflow-card" key={workflow.id}>
          <header><strong>{workflow.name}</strong><span>v{workflow.version} · {describeTrigger(workflow)} · {workflow.status}</span></header>
          <div className="workflow-nodes">{workflow.nodes.map((node, index) => <span key={node.id}>{index ? "→ " : ""}{node.label}<small>{node.type}</small></span>)}</div>
          {unattended && <label className="checkbox-row"><input type="checkbox" checked={live} onChange={(event) => update(workflow, { trigger: { ...workflow.trigger, config: { ...workflow.trigger.config, live: event.target.checked } } })} /> Live runs: do the work when the trigger fires. When off, Gideon only logs that it fired.</label>}
          {last && <details open={last.status !== "completed" && last.status !== "dry-run"}><summary>Last run: <span className={`run-status run-status--${last.status}`}>{last.status}</span></summary><ul className="run-log">{last.log.map((line, index) => <li key={index}>{line}</li>)}</ul></details>}
          {webhook?.id === workflow.id && <dl className="webhook-details"><dt>POST to</dt><dd><code>{webhook.url}</code></dd><dt>Header</dt><dd><code>{webhook.header}: {webhook.secret}</code></dd></dl>}
          <footer>
            <button type="button" onClick={() => void attempt(() => window.gideon.runWorkflow({ workflowId: workflow.id, dryRun: true, input: {} }))}>Dry run</button>
            <button type="button" disabled={last?.status === "running"} onClick={() => void attempt(() => window.gideon.runWorkflow({ workflowId: workflow.id, dryRun: false, input: {} }))}>{last?.status === "running" ? "Running…" : "Run now"}</button>
            {last?.status === "failed" && <button type="button" onClick={() => void attempt(() => window.gideon.runWorkflow({ workflowId: workflow.id, dryRun: false, input: {}, resumeRunId: last.id }))}>Resume</button>}
            {last && last.status !== "dry-run" && <button type="button" onClick={() => openWork(last.id)}>Open conversation</button>}
            {unattended && <button type="button" onClick={() => update(workflow, { status: workflow.status === "active" ? "disabled" : "active" })}>{workflow.status === "active" ? "Deactivate" : "Activate"}</button>}
            {workflow.trigger.type === "webhook" && <button type="button" onClick={() => void attempt(async () => setWebhook(webhook?.id === workflow.id ? null : { id: workflow.id, ...await window.gideon.getWorkflowWebhook(workflow.id) }))}>{webhook?.id === workflow.id ? "Hide webhook" : "Show webhook"}</button>}
            <button type="button" onClick={() => editNodes(workflow)}>Edit steps</button>
            <button type="button" onClick={() => copy(window.gideon.exportWorkflow(workflow.id), "Copied the automation to the clipboard.")}>Export</button>
            <button type="button" className="danger-action" onClick={() => { if (window.confirm(`Delete ${workflow.name} and its run history?`)) void attempt(() => window.gideon.deleteWorkflow(workflow.id)); }}>Delete</button>
          </footer>
        </article>;
      })}</div>
    </>}
    <MemoryGraph workspaceId={workspace?.id} onPrompt={onPrompt} onError={setError} />
  </section>;
}

function describeTrigger({ trigger }: WorkflowDefinition): string {
  const { cron, timezone, path } = trigger.config;
  if (trigger.type === "schedule") return `${String(cron ?? "interval")} (${String(timezone)})`;
  if (trigger.type === "folder") return `watches ${String(path)}`;
  return trigger.type;
}
