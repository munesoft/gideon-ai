import { useEffect, useRef, useState } from "react";
import type { ApprovalRequest } from "@shared/contracts";

type Props = { approval: ApprovalRequest; onDecide: (decision: "approve" | "deny", confirmation?: string, allowForRun?: boolean) => void };

/** One action waiting for the user's decision. Render it with the approval's id as key. */
export function ApprovalCard({ approval, onDecide }: Props) {
  const [confirmation, setConfirmation] = useState("");
  const [allowForRun, setAllowForRun] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  const { confirmationPhrase } = approval;
  useEffect(() => cardRef.current?.focus(), []);

  return <article className="approval-card" ref={cardRef} tabIndex={-1} role="region" aria-labelledby={`approval-${approval.id}`}>
    <header><div><span className={`risk-badge risk-badge--${approval.risk}`}>{approval.risk} risk</span><h3 id={`approval-${approval.id}`}>{approval.summary}</h3></div><span>Approval required</span></header>
    {approval.origin && <p className="approval-card__origin">{approval.origin}</p>}
    {approval.relativePath !== "." && <p className="approval-card__path">{approval.relativePath}</p>}
    {approval.before !== undefined && approval.after !== undefined
      ? <div className="approval-diff" role="table" aria-label="Side-by-side file changes">
        <div role="columnheader">Before</div><div role="columnheader">After</div>
        <pre role="cell">{numberedLines(approval.before)}</pre><pre role="cell">{numberedLines(approval.after)}</pre>
      </div>
      : <pre>{approval.diff}</pre>}
    {confirmationPhrase && <label className="typed-confirmation">Type <strong>{confirmationPhrase}</strong> to confirm
      <input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="off" spellCheck={false} /></label>}
    {approval.canAllowForRun && <label className="approval-card__allow"><input type="checkbox" checked={allowForRun} onChange={(event) => setAllowForRun(event.target.checked)} /> Allow this tool for the rest of this run without asking again</label>}
    <footer>
      <button type="button" className="secondary-button" onClick={() => onDecide("deny")}>Deny action</button>
      <button type="button" className="primary-button" disabled={Boolean(confirmationPhrase) && confirmation !== confirmationPhrase}
        onClick={() => onDecide("approve", confirmation || undefined, allowForRun || undefined)}>Approve action</button>
    </footer>
  </article>;
}

function numberedLines(value: string): string {
  const lines = value.split("\n");
  const shown = lines.slice(0, 420).map((line, index) => `${String(index + 1).padStart(4, " ")}  ${line}`).join("\n");
  return lines.length > 420 ? `${shown}\n… ${lines.length - 420} more lines not shown` : shown;
}
