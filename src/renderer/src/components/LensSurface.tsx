import { useEffect, useRef, useState, type FormEvent } from "react";
import type { LensActionInput } from "@shared/extension-contracts";

/**
 * The Gideon Lens quick window: a minimal composer that routes everything through the normal
 * main-window flow, so Lens can never bypass providers, workspaces, or approvals.
 */
export function LensSurface() {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => { if (event.key === "Escape") window.close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function send(kind: LensActionInput["kind"], event?: FormEvent): Promise<void> {
    event?.preventDefault();
    try { await window.gideon.sendLensAction({ kind, text: text.trim() }); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "The Lens action failed."); }
  }

  return <div className="lens-surface">
    <form className="lens-surface__composer" onSubmit={(event) => void send("ask", event)}>
      <span className="lens-surface__glyph" aria-hidden="true">◈</span>
      <input ref={inputRef} value={text} onChange={(event) => setText(event.target.value)}
        aria-label="Quick ask Gideon" placeholder="Ask Gideon anything…" maxLength={8000} />
      <button type="submit" className="primary-button" disabled={!text.trim()}>Ask</button>
    </form>
    <div className="lens-surface__actions" aria-label="Lens quick actions">
      <button type="button" onClick={() => void send("attach-clipboard")}>Attach clipboard</button>
      <button type="button" onClick={() => void send("attach-screenshot")}>Attach screenshot</button>
      <button type="button" onClick={() => void send("start-mission")} disabled={!text.trim()}>Start mission</button>
      <span className="lens-surface__hint">Enter to ask · Esc to close</span>
    </div>
    {error && <div className="error-banner" role="alert">{error}</div>}
  </div>;
}
