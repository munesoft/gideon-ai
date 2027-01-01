import { useCallback, useEffect, useState } from "react";
import type { MemoryRecord } from "@shared/mission-contracts";
import { messageFrom } from "../text";
import type { TextPromptRequest } from "./TextPrompt";

type Props = { workspaceId?: string; onPrompt: (request: TextPromptRequest) => void; onError: (message: string) => void };
type Scope = MemoryRecord["scope"];

/** Saved memories. Chats only use them when the Memory switch in the message box is on. */
export function MemoryGraph({ workspaceId, onPrompt, onError }: Props) {
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [text, setText] = useState("");
  const [scope, setScope] = useState<Scope>("user");
  const [sensitive, setSensitive] = useState(false);
  const [consent, setConsent] = useState(false);
  const [query, setQuery] = useState("");

  const refresh = useCallback(async (): Promise<void> => setMemories(await window.gideon.listMemories()), []);
  const attempt = useCallback(async (action: () => Promise<unknown>): Promise<void> => {
    try { await action(); } catch (reason) { onError(messageFrom(reason)); }
  }, [onError]);
  useEffect(() => {
    const timer = setTimeout(() => void attempt(refresh), 0);
    return () => clearTimeout(timer);
  }, [attempt, refresh]);

  const change = (action: () => Promise<unknown>): void => void attempt(async () => { await action(); await refresh(); });
  const save = (): void => change(async () => {
    await window.gideon.saveMemory({
      scope, workspaceId: scope === "workspace" ? workspaceId ?? null : null, content: text.trim(), provenanceType: "user", provenanceId: "memory-graph",
      sensitive, consent, pinned: false, expiresAt: scope === "short-term" ? new Date(Date.now() + 86_400_000).toISOString() : null,
    });
    setText("");
  });
  const search = (): void => void attempt(async () => {
    if (!query.trim()) { await refresh(); return; }
    setMemories((await window.gideon.searchMemories({ query: query.trim(), limit: 20, contextTokenBudget: 8_000 })).memories);
  });

  return <aside className="memory-graph" aria-label="Saved memories">
    <header><strong>Memory Graph</strong><button type="button" onClick={() => void attempt(async () => navigator.clipboard.writeText(await window.gideon.exportMemories()))}>Copy all</button></header>
    <p>Gideon only uses memories in a chat when you switch on Memory in the message box. Sensitive ones are never sent to a hosted model.</p>
    <form className="memory-graph__row" onSubmit={(event) => { event.preventDefault(); save(); }}>
      <select value={scope} onChange={(event) => setScope(event.target.value as Scope)} aria-label="Memory scope"><option value="user">Always</option><option value="workspace" disabled={!workspaceId}>This workspace</option><option value="short-term">One day</option></select>
      <input value={text} onChange={(event) => setText(event.target.value)} placeholder="Something Gideon should remember" aria-label="New memory" />
      <label><input type="checkbox" checked={sensitive} onChange={(event) => setSensitive(event.target.checked)} /> Sensitive</label>
      {sensitive && <label><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /> I agree to store it</label>}
      <button type="submit" disabled={!text.trim() || (sensitive && !consent)}>Save</button>
    </form>
    <form className="memory-graph__row" onSubmit={(event) => { event.preventDefault(); search(); }}>
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search memories" aria-label="Search memories" /><button type="submit">Search</button>
    </form>
    <ul>{memories.slice(0, 50).map((memory) => <li key={memory.id}>
      <strong>{memory.scope}{memory.pinned ? " · pinned" : ""}{memory.sensitive ? " · sensitive" : ""}</strong><p>{memory.content}</p>
      <button type="button" onClick={() => onPrompt({ title: "Edit memory", value: memory.content, multiline: true, onSubmit: (content) => change(() => window.gideon.updateMemory(memory.id, { content })) })}>Edit</button>
      <button type="button" onClick={() => change(() => window.gideon.updateMemory(memory.id, { pinned: !memory.pinned }))}>{memory.pinned ? "Unpin" : "Pin"}</button>
      <button type="button" onClick={() => change(() => window.gideon.deleteMemory(memory.id))}>Delete</button>
    </li>)}</ul>
  </aside>;
}
