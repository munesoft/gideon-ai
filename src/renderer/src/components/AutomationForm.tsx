import { useState, type FormEvent } from "react";
import type { Workspace } from "@shared/contracts";
import type { SaveWorkflowInput, WorkflowDefinition } from "@shared/mission-contracts";

const templates = {
  research: "Research the topic below and write a short, sourced summary.\n\nTopic: ",
  content: "Draft the content described below, then review it for accuracy and tone and give the improved version.\n\nContent: ",
  code: "Review the uncommitted changes in this workspace. List real problems first, with file and line, and suggest fixes.",
  report: "Collect the key facts from the files in this workspace and write a status report: what changed, what is blocked, and what is next.",
  support: "Sort the support requests in this workspace by urgency. Draft a reply for each, and flag the ones that need a person.",
} as const;
const schedules = [["0 * * * *", "Every hour"], ["0 9 * * *", "Every day at 9:00"], ["0 9 * * 1-5", "Weekdays at 9:00"], ["0 9 * * 1", "Mondays at 9:00"], ["", "Custom cron"]] as const;
type Trigger = WorkflowDefinition["trigger"]["type"];

export function AutomationForm({ workspace, scopes, onCreate }: { workspace: Workspace | null; scopes: Workspace[]; onCreate: (input: SaveWorkflowInput) => Promise<void> }) {
  const [name, setName] = useState("");
  const [instructions, setInstructions] = useState("");
  const [trigger, setTrigger] = useState<Trigger>("manual");
  const [cron, setCron] = useState("0 9 * * 1-5");
  const [customCron, setCustomCron] = useState(false);
  const [port, setPort] = useState(47_821);
  const [chosenFolder, setFolder] = useState<string | null>(null);
  const [review, setReview] = useState(true);
  const [notify, setNotify] = useState(true);
  const folder = chosenFolder ?? workspace?.path ?? "";

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    const config: Record<string, unknown> = {
      ...(folder ? { workspacePath: folder } : {}),
      ...(trigger === "schedule" ? { cron: cron.trim(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } : {}),
      ...(trigger === "folder" ? { path: folder } : {}), ...(trigger === "webhook" ? { port } : {}),
    };
    const nodes: WorkflowDefinition["nodes"] = [
      { id: "start", type: "start", label: "Start", config: {} },
      { id: "agent", type: "agent", label: "Gideon does the work", config: { input: instructions.trim() } },
      ...(review ? [{ id: "review", type: "approval" as const, label: "You review the result", config: {} }] : []),
      ...(notify ? [{ id: "notify", type: "notification" as const, label: `${name.trim()} finished`, config: { message: "{{lastOutput}}" } }] : []),
      { id: "end", type: "end", label: "End", config: {} },
    ];
    await onCreate({ name: name.trim(), description: instructions.trim().slice(0, 300), status: "draft", trigger: { type: trigger, config }, nodes, approvalPolicy: "always", sourceMissionId: null });
    setName(""); setInstructions("");
  }

  return <form className="automation-form" onSubmit={(event) => void submit(event)}>
    <label>Name<input value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} placeholder="Morning report" /></label>
    <label>What should Gideon do?<textarea value={instructions} onChange={(event) => setInstructions(event.target.value)} required rows={4} maxLength={8_000} /></label>
    <div className="automation-form__templates" aria-label="Start from a template">{Object.entries(templates).map(([key, text]) => <button key={key} type="button" onClick={() => { setInstructions(text); if (!name) setName(`${key[0]!.toUpperCase()}${key.slice(1)} automation`); }}>{key}</button>)}</div>
    <div className="automation-form__row">
      <label>When<select value={trigger} onChange={(event) => setTrigger(event.target.value as Trigger)}>
        <option value="manual">When I run it</option><option value="schedule">On a schedule</option><option value="folder">When a folder changes</option><option value="webhook">When a webhook is called</option></select></label>
      {trigger === "schedule" && <label>Schedule<select value={customCron ? "" : cron} onChange={(event) => { setCustomCron(!event.target.value); if (event.target.value) setCron(event.target.value); }}>
        {schedules.map(([value, label]) => <option key={label} value={value}>{label}</option>)}</select></label>}
      {trigger === "schedule" && customCron && <label>Cron (minute hour day month weekday)<input value={cron} onChange={(event) => setCron(event.target.value)} required spellCheck={false} /></label>}
      {trigger === "webhook" && <label>Local port<input type="number" min={1024} max={65_535} value={port} onChange={(event) => setPort(Number(event.target.value))} /></label>}
      <label>{trigger === "folder" ? "Folder to watch and work in" : "Folder Gideon may use"}<select value={folder} required={trigger === "folder"} onChange={(event) => setFolder(event.target.value)}>
        <option value="">{trigger === "folder" ? "Choose an approved folder" : "The active workspace, if any"}</option>{scopes.map((scope) => <option key={scope.id} value={scope.path}>{scope.name}</option>)}</select></label>
    </div>
    <label className="checkbox-row"><input type="checkbox" checked={review} onChange={(event) => setReview(event.target.checked)} /> Ask me to review the result before it finishes</label>
    <label className="checkbox-row"><input type="checkbox" checked={notify} onChange={(event) => setNotify(event.target.checked)} /> Show a notification with the result</label>
    <button type="submit" disabled={!name.trim() || !instructions.trim()}>Create automation</button>
  </form>;
}
