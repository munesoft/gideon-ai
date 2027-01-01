import { useEffect, useRef, useState, type KeyboardEvent } from "react";

export type TextPromptRequest = { title: string; value?: string; multiline?: boolean; action?: string; onSubmit: (value: string) => void };

/** Asks for one piece of text. Electron does not support window.prompt. */
export function TextPrompt({ title, value: initial = "", multiline, action = "Save", onSubmit, onClose }: TextPromptRequest & { onClose: () => void }) {
  const [value, setValue] = useState(initial);
  const fieldRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    fieldRef.current?.focus();
    fieldRef.current?.select();
    return () => previousFocus?.focus();
  }, []);

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>): void {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    onClose();
  }

  const field = { ref: fieldRef, value, "aria-label": title, onChange: (event: { target: { value: string } }) => setValue(event.target.value) };
  return <div className="modal-backdrop modal-backdrop--top" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <form className="settings-card text-prompt" role="dialog" aria-modal="true" aria-labelledby="text-prompt-title" onKeyDown={onKeyDown}
      onSubmit={(event) => { event.preventDefault(); if (!value.trim()) return; onClose(); onSubmit(value.trim()); }}>
      <h2 id="text-prompt-title">{title}</h2>
      {multiline ? <textarea {...field} rows={12} spellCheck={false} /> : <input {...field} />}
      <footer><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button" disabled={!value.trim()}>{action}</button></footer>
    </form>
  </div>;
}
