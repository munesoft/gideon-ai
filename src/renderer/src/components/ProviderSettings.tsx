import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { providerLimits, type ModelDetails, type ProviderConfiguration } from "@shared/contracts";
import { isLocalProvider, providerCatalog, providerNames, retiredModelNotice, type ProviderName } from "@shared/provider-catalog";
import { messageFrom, providerTitle } from "../text";
import type { ThemePreference } from "../theme";

type Props = {
  current: ProviderConfiguration | null;
  savedProviders: ProviderConfiguration[];
  theme: ThemePreference;
  onTheme: (theme: ThemePreference) => void;
  onClose: () => void;
  /** Called after any change. `done` closes the dialog. */
  onChanged: (done: boolean) => Promise<void>;
};

type Form = { provider: ProviderName; label: string; model: string; baseUrl: string; temperature: string; maxTokens: number; timeoutMs: number; localOnly: boolean };
const blank = (provider: ProviderName): Form => ({
  provider, label: "", model: providerCatalog[provider].defaultModel, baseUrl: "", temperature: "",
  maxTokens: providerLimits.maxTokens.default, timeoutMs: providerLimits.timeoutMs.default, localOnly: false,
});
const fromProfile = (profile: ProviderConfiguration): Form => ({
  provider: profile.provider, label: profile.label ?? "", model: profile.model, baseUrl: profile.baseUrl ?? "",
  temperature: profile.temperature === null ? "" : String(profile.temperature), maxTokens: profile.maxTokens, timeoutMs: profile.timeoutMs, localOnly: profile.localOnly,
});
const sameAddress = (a: string, b: string | null): boolean => a.trim().replace(/\/+$/, "") === (b ?? "");

export function ProviderSettings({ current, savedProviders, theme, onTheme, onClose, onChanged }: Props) {
  const [form, setForm] = useState<Form>(() => current ? fromProfile(current) : blank("openrouter"));
  const [apiKey, setApiKey] = useState("");
  const [models, setModels] = useState<ModelDetails[]>([]);
  const [saving, setSaving] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const dialogRef = useRef<HTMLFormElement>(null);

  const definition = providerCatalog[form.provider];
  const savedKey = savedProviders.some((item) => item.provider === form.provider && item.hasCredential && sameAddress(form.baseUrl, item.baseUrl));
  const retired = retiredModelNotice(form.provider, form.model);
  const details = models.find((item) => item.id === form.model);
  const patch = (value: Partial<Form>): void => setForm((previous) => ({ ...previous, ...value }));

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
    return () => previousFocus?.focus();
  }, []);

  function load(next: Form): void { setForm(next); setApiKey(""); setModels([]); setError(null); setNotice(null); }

  function onKeyDown(event: KeyboardEvent<HTMLFormElement>): void {
    if (event.key === "Escape") { event.preventDefault(); onClose(); return; }
    if (event.key !== "Tab" || !dialogRef.current) return;
    const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
    )).filter((element) => !element.hasAttribute("hidden"));
    const first = focusable[0], last = focusable.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  async function change(action: () => Promise<unknown>, done: boolean): Promise<void> {
    setSaving(true); setError(null); setNotice(null);
    try { await action(); await onChanged(done); }
    catch (reason) { setError(messageFrom(reason)); }
    finally { setSaving(false); }
  }

  function save(event: FormEvent): void {
    event.preventDefault();
    void change(() => window.gideon.saveProvider({
      provider: form.provider, label: form.label.trim() || null, model: form.model, baseUrl: form.baseUrl.trim() || null, apiKey: apiKey || undefined,
      temperature: form.temperature === "" ? null : Number(form.temperature), maxTokens: form.maxTokens, timeoutMs: form.timeoutMs, localOnly: form.localOnly,
    }), true);
  }

  function remove(profile: ProviderConfiguration): void {
    if (!window.confirm(`Remove ${providerTitle(profile)} / ${profile.model}? Its saved key is deleted too, unless another connection uses it.`)) return;
    void change(() => window.gideon.deleteProvider(profile.id), false);
  }

  async function discover(): Promise<void> {
    setDiscovering(true); setError(null); setNotice(null);
    try {
      const result = await window.gideon.discoverProviderModels(form.provider, apiKey || undefined, form.baseUrl.trim() || null);
      setModels(result.details.length ? result.details : result.models.map((id) => ({ id })));
      if (!form.model && result.models[0]) patch({ model: result.models[0] });
      if (result.source === "provider") setNotice(`Found ${result.models.length} models. Open the model list, or type part of a name.`);
      else setError(result.error ?? "The model list could not be loaded. You can still type a model name.");
    } catch (reason) { setError(messageFrom(reason)); }
    finally { setDiscovering(false); }
  }

  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <form ref={dialogRef} className="settings-card" role="dialog" aria-modal="true" aria-labelledby="settings-title" aria-describedby="settings-description" aria-busy={saving}
      onKeyDown={onKeyDown} onSubmit={save}>
      <header><div><p className="eyebrow">Encrypted configuration</p><h2 id="settings-title">Connect a model</h2><p id="settings-description" className="sr-only">Configure appearance and an encrypted AI model provider.</p></div><button data-initial-focus type="button" className="icon-button" aria-label="Close settings" onClick={onClose}>×</button></header>
      <fieldset className="theme-control">
        <legend>Appearance</legend>
        <div>{(["system", "dark", "light"] as const).map((option) => <button key={option} type="button"
          aria-pressed={theme === option} aria-label={`Use ${option} appearance`} className={theme === option ? "theme-option theme-option--active" : "theme-option"} onClick={() => onTheme(option)}>
          <span aria-hidden="true">{option === "system" ? "◐" : option === "dark" ? "●" : "○"}</span>{option}
        </button>)}</div>
      </fieldset>

      {savedProviders.length > 0 && <fieldset className="saved-providers">
        <legend>Saved connections</legend>
        <ul>{savedProviders.map((item) => {
          const active = item.id === current?.id, name = `${providerTitle(item)}, ${item.model}`;
          return <li key={item.id} className={active ? "saved-provider saved-provider--active" : "saved-provider"}>
            <span><strong>{providerTitle(item)}</strong><small>{item.model}{item.circuitOpenUntil && Date.parse(item.circuitOpenUntil) > Date.parse(item.updatedAt) ? " · had recent errors" : ""}{item.localOnly ? " · local only" : ""}</small></span>
            <button type="button" disabled={saving || active} aria-label={active ? `${name} is the default` : `Use ${name}`} onClick={() => void change(() => window.gideon.activateProvider(item.id), true)}>{active ? "Default" : "Use"}</button>
            <button type="button" disabled={saving} aria-label={`Edit ${name}`} onClick={() => load(fromProfile(item))}>Edit</button>
            <button type="button" disabled={saving} aria-label={`Remove ${name}`} className="danger-action" onClick={() => remove(item)}>Remove</button>
          </li>;
        })}</ul>
      </fieldset>}

      <label>Provider<select name="provider" value={form.provider} onChange={(event) => load(blank(event.target.value as ProviderName))}>
        {providerNames.map((name) => <option key={name} value={name}>{providerCatalog[name].label}</option>)}</select>
        {definition.note && <small>{definition.note}</small>}</label>
      <label>API key{definition.requiresKey ? "" : " (optional)"}<input name="api-key" aria-describedby="credential-hint" value={apiKey} onChange={(event) => setApiKey(event.target.value)} type="password" autoComplete="off" placeholder={savedKey ? "••••••••••••" : "Paste API key"} />
        <small id="credential-hint">{savedKey ? "Leave blank to keep the saved key." : definition.requiresKey ? "Encrypted by your operating system and never shown again." : "Only needed if the server asks for one."}{definition.keyUrl && !savedKey ? ` Create one at ${definition.keyUrl.replace("https://", "")}` : ""}</small></label>
      <label>Model<div className="model-picker"><input name="model" value={form.model} onChange={(event) => patch({ model: event.target.value })} required autoComplete="off" list="provider-models" placeholder="Model ID" />
        <button type="button" onClick={() => void discover()} disabled={discovering || saving}>{discovering ? "Finding…" : "Discover"}</button></div>
        <datalist id="provider-models">{(models.length ? models : definition.suggestedModels.map((id): ModelDetails => ({ id }))).map((item) => <option key={item.id} value={item.id}>{item.name ?? item.id}</option>)}</datalist>
        {notice && <small role="status">{notice}</small>}
        {retired && <small className="field-warning">{retired}</small>}
        {details && describeModel(details) && <small>{describeModel(details)}</small>}</label>
      <label>Base URL{definition.baseUrl ? " (optional)" : ""}<input name="base-url" value={form.baseUrl} onChange={(event) => patch({ baseUrl: event.target.value })} required={!definition.baseUrl} autoComplete="off" spellCheck={false} placeholder={definition.baseUrlHint} />
        <small>{definition.baseUrl ? "Leave blank for the standard address. Change it to use a proxy or gateway." : `For example ${definition.baseUrlHint}`}</small></label>
      <label>Name (optional)<input name="label" value={form.label} onChange={(event) => patch({ label: event.target.value })} maxLength={60} placeholder={definition.label} /></label>

      <fieldset className="request-limits">
        <legend>Request controls</legend>
        <label>Temperature<input type="number" min="0" max="2" step="0.05" value={form.temperature} placeholder="Default" onChange={(event) => patch({ temperature: event.target.value })} /></label>
        <label>Output tokens<input type="number" min={providerLimits.maxTokens.min} max={providerLimits.maxTokens.max} value={form.maxTokens} onChange={(event) => patch({ maxTokens: Number(event.target.value) })} /></label>
        <label>Timeout (s)<input type="number" min={providerLimits.timeoutMs.min / 1_000} max={providerLimits.timeoutMs.max / 1_000} value={form.timeoutMs / 1_000} onChange={(event) => patch({ timeoutMs: Math.round(Number(event.target.value) * 1_000) })} /></label>
        <label className="checkbox-row"><input type="checkbox" checked={form.localOnly} onChange={(event) => {
          if (event.target.checked && !isLocalProvider(form.provider, form.baseUrl, form.model)) load({ ...blank("ollama"), localOnly: true });
          else patch({ localOnly: event.target.checked });
        }} /> Local-only mode: never send prompts off this computer</label>
      </fieldset>
      <footer>{error && <div className="error-banner" role="alert">{error}</div>}<button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button" disabled={saving}>{saving ? "Testing connection…" : "Test & save"}</button></footer>
    </form>
  </div>;
}

function describeModel({ contextLength, tools, vision, inputPrice, outputPrice }: ModelDetails): string {
  return [
    contextLength ? `${contextLength.toLocaleString()} token context` : "",
    tools === undefined ? "" : tools ? "supports tools" : "no tool support, so Act mode will not work",
    vision ? "reads images" : "",
    inputPrice !== undefined && outputPrice !== undefined ? `$${inputPrice} in / $${outputPrice} out per million tokens` : "",
  ].filter(Boolean).join(" · ");
}
