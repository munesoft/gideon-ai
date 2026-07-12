import { useEffect, useState } from "react";
import type {
  McpServer, ObservabilitySummary, OsSettings, PluginRecord, SkillDockEntry, TraceEvent,
} from "@shared/extension-contracts";

type SystemTab = "skills" | "extensions" | "observability" | "system";
type OsSettingsView = OsSettings & { activeLensShortcut: string | null };

function messageFrom(value: unknown): string { return value instanceof Error ? value.message : "An unexpected Gideon error occurred."; }

/**
 * The System Center: curated Skill Dock, MCP server and plugin management with capability
 * review, the local observability views, and operating-system integration settings.
 */
export function SystemCenter({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<SystemTab>("skills");
  const [skills, setSkills] = useState<SkillDockEntry[]>([]);
  const [servers, setServers] = useState<McpServer[]>([]);
  const [plugins, setPlugins] = useState<PluginRecord[]>([]);
  const [summary, setSummary] = useState<ObservabilitySummary | null>(null);
  const [traces, setTraces] = useState<TraceEvent[]>([]);
  const [settings, setSettings] = useState<OsSettingsView | null>(null);
  const [pluginFile, setPluginFile] = useState("");
  const [keyName, setKeyName] = useState("");
  const [keyValue, setKeyValue] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = (): void => {
    void Promise.all([
      window.gideon.listSkills(), window.gideon.listMcpServers(), window.gideon.listPlugins(),
      window.gideon.getObservabilitySummary(), window.gideon.listTraces(40), window.gideon.getOsSettings(),
    ]).then(([dockSkills, mcpServers, installedPlugins, observability, recentTraces, osSettings]) => {
      setSkills(dockSkills); setServers(mcpServers); setPlugins(installedPlugins);
      setSummary(observability); setTraces(recentTraces); setSettings(osSettings);
    }).catch((reason: unknown) => setError(messageFrom(reason)));
  };

  useEffect(refresh, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function act(action: () => Promise<unknown>, done: string): Promise<void> {
    setError(null); setNotice(null);
    try { await action(); setNotice(done); refresh(); }
    catch (reason) { setError(messageFrom(reason)); }
  }

  async function saveSetting(patch: Partial<OsSettings>): Promise<void> {
    setError(null);
    try { setSettings(await window.gideon.saveOsSettings(patch)); }
    catch (reason) { setError(messageFrom(reason)); }
  }

  const tabs: Array<{ id: SystemTab; label: string }> = [
    { id: "skills", label: "Skill Dock" }, { id: "extensions", label: "Extensions" },
    { id: "observability", label: "Observability" }, { id: "system", label: "System" },
  ];

  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="settings-card system-center" role="dialog" aria-modal="true" aria-labelledby="system-center-title">
      <header><div><p className="eyebrow">Gideon platform</p><h2 id="system-center-title">System Center</h2></div>
        <button type="button" className="icon-button" aria-label="Close System Center" onClick={onClose}>×</button></header>
      <div className="mode-switcher system-center__tabs" role="tablist" aria-label="System Center sections">
        {tabs.map((item) => <button key={item.id} role="tab" aria-selected={tab === item.id}
          className={tab === item.id ? "mode mode--active" : "mode"} onClick={() => setTab(item.id)}>{item.label}</button>)}
      </div>

      {tab === "skills" && <div className="system-center__body" role="tabpanel" aria-label="Skill Dock">
        <p className="system-center__lede">Curated, reviewed skills. Everything installs disabled and deny-by-default; enable after reviewing capabilities under Extensions.</p>
        {skills.map((skill) => <article key={skill.id} className="system-row">
          <div><strong>{skill.name}</strong><small>{skill.kind === "mcp-server" ? "MCP server" : "Plugin"} · {skill.category}</small><p>{skill.description}</p></div>
          <button type="button" disabled={skill.installed}
            onClick={() => void act(() => window.gideon.installSkill(skill.id), `Installed ${skill.name}. Review and enable it under Extensions.`)}>
            {skill.installed ? "Installed" : "Install"}</button>
        </article>)}
      </div>}

      {tab === "extensions" && <div className="system-center__body" role="tabpanel" aria-label="Extensions">
        <h3>MCP servers</h3>
        {!servers.length && <p className="system-center__lede">No MCP servers configured. Install one from the Skill Dock to begin.</p>}
        {servers.map((server) => <article key={server.id} className="system-row system-row--stack">
          <div className="system-row__head">
            <div><strong>{server.name}</strong><small>{server.transport} · {server.endpoint}</small></div>
            <span className={`system-badge system-badge--${server.enabled ? "on" : server.approved ? "ready" : "off"}`}>
              {server.enabled ? "Enabled" : server.approved ? "Approved" : "Needs review"}</span>
          </div>
          <p className="system-row__scopes">Scopes — files: {server.scopes.files.join(", ") || "none"} · network: {server.scopes.network.join(", ") || "none"} · commands: {server.scopes.commands.join(", ") || "none"} · secrets: never</p>
          <p className="system-row__scopes">Health: {server.health.state}{server.health.checkedAt ? ` (${new Date(server.health.checkedAt).toLocaleTimeString()})` : ""} — {server.health.detail}</p>
          {server.discoveredTools.length > 0 && <details><summary>{server.discoveredTools.length} discovered tools</summary>
            <ul className="system-tool-list">{server.discoveredTools.map((tool) => <li key={tool.name}><strong>{tool.name}</strong> <em>{tool.capability}</em> {tool.description}</li>)}</ul>
          </details>}
          <div className="system-row__actions">
            {!server.approved && <button type="button" onClick={() => void act(() => window.gideon.mcpServerAction({ id: server.id, action: "approve" }), `Approved the reviewed capabilities of ${server.name}.`)}>Approve capabilities</button>}
            {server.approved && !server.enabled && <button type="button" onClick={() => void act(() => window.gideon.mcpServerAction({ id: server.id, action: "enable" }), `Enabled ${server.name}.`)}>Enable</button>}
            {server.enabled && <button type="button" onClick={() => void act(() => window.gideon.mcpServerAction({ id: server.id, action: "disable" }), `Disabled ${server.name}.`)}>Disable</button>}
            <button type="button" onClick={() => void act(() => window.gideon.mcpServerAction({ id: server.id, action: "check-health" }), `Checked ${server.name}.`)}>Check health</button>
            {server.approved && <button type="button" onClick={() => void act(() => window.gideon.mcpServerAction({ id: server.id, action: "discover" }), `Discovered tools on ${server.name}.`)}>Discover tools</button>}
            <button type="button" className="danger-action" onClick={() => void act(() => window.gideon.mcpServerAction({ id: server.id, action: "remove" }), `Removed ${server.name}.`)}>Remove</button>
          </div>
        </article>)}

        <h3>Plugins</h3>
        {!plugins.length && <p className="system-center__lede">No plugins installed.</p>}
        {plugins.map((plugin) => <article key={plugin.id} className="system-row system-row--stack">
          <div className="system-row__head">
            <div><strong>{plugin.name}</strong><small>v{plugin.version} · {plugin.publisher} · {plugin.toolCount} tools · {plugin.source}</small></div>
            <span className={`system-badge system-badge--${plugin.status === "enabled" ? "on" : plugin.status === "failed" ? "err" : "off"}`}>{plugin.status}</span>
          </div>
          {plugin.statusDetail && <p className="system-row__scopes">{plugin.statusDetail}</p>}
          <div className="system-row__actions">
            {plugin.status !== "enabled" && <button type="button" onClick={() => void act(() => window.gideon.pluginAction({ id: plugin.id, action: "enable" }), `Enabled ${plugin.name}.`)}>Enable</button>}
            {plugin.status === "enabled" && <button type="button" onClick={() => void act(() => window.gideon.pluginAction({ id: plugin.id, action: "disable" }), `Disabled ${plugin.name}.`)}>Disable</button>}
            {plugin.previousVersion && <button type="button" onClick={() => void act(() => window.gideon.pluginAction({ id: plugin.id, action: "rollback" }), `Rolled ${plugin.name} back to ${plugin.previousVersion}.`)}>Roll back to {plugin.previousVersion}</button>}
            <button type="button" className="danger-action" onClick={() => void act(() => window.gideon.pluginAction({ id: plugin.id, action: "uninstall" }), `Uninstalled ${plugin.name}.`)}>Uninstall</button>
          </div>
        </article>)}

        <details className="system-install">
          <summary>Install a signed plugin (private team distribution)</summary>
          <label>Trusted publisher key<span className="system-install__pair">
            <input value={keyName} onChange={(event) => setKeyName(event.target.value)} placeholder="Team name" maxLength={120} aria-label="Publisher key name" />
            <input value={keyValue} onChange={(event) => setKeyValue(event.target.value)} placeholder="Base64 Ed25519 public key" maxLength={1000} aria-label="Publisher public key" />
            <button type="button" disabled={!keyName.trim() || !keyValue.trim()}
              onClick={() => void act(async () => { await window.gideon.addPluginKey(keyName.trim(), keyValue.trim()); setKeyName(""); setKeyValue(""); }, "Added the trusted publisher key.")}>Trust key</button>
          </span></label>
          <label>Signed plugin JSON<textarea value={pluginFile} onChange={(event) => setPluginFile(event.target.value)} rows={4}
            placeholder="Paste the signed gideon-plugin document" aria-label="Signed plugin document" /></label>
          <button type="button" disabled={!pluginFile.trim()}
            onClick={() => void act(async () => { await window.gideon.installPlugin({ value: pluginFile, source: "private" }); setPluginFile(""); }, "Plugin verified and installed disabled. Enable it after review.")}>Verify & install</button>
        </details>
      </div>}

      {tab === "observability" && <div className="system-center__body" role="tabpanel" aria-label="Observability">
        {summary && <div className="system-metrics">
          <div><strong>{summary.model.requests}</strong><small>model requests</small></div>
          <div><strong>{summary.model.failures}</strong><small>failures</small></div>
          <div><strong>{summary.model.retries}</strong><small>fallbacks</small></div>
          <div><strong>{summary.model.averageLatencyMs} ms</strong><small>avg latency</small></div>
          <div><strong>{summary.model.inputTokens + summary.model.outputTokens}</strong><small>tokens</small></div>
          <div><strong>${summary.model.estimatedCostUsd.toFixed(4)}</strong><small>est. cost</small></div>
          <div><strong>{summary.workflows.runs}</strong><small>workflow events</small></div>
          <div><strong>{Math.round(summary.evaluations.passRate * 100)}%</strong><small>quality pass rate</small></div>
        </div>}
        {summary && summary.tools.length > 0 && <><h3>Tool usage</h3>
          <ul className="system-tool-list">{summary.tools.map((tool) => <li key={tool.name}><strong>{tool.name}</strong> {tool.count} runs{tool.failures ? `, ${tool.failures} failed` : ""}</li>)}</ul></>}
        <h3>Recent traces (redacted, local only)</h3>
        <div className="system-trace-list">
          {traces.map((trace) => <div key={trace.id} className={`system-trace ${trace.status === "error" ? "system-trace--error" : ""}`}>
            <span>{trace.category}:{trace.name}</span>
            <span>{trace.durationMs !== null ? `${trace.durationMs} ms · ` : ""}{new Date(trace.createdAt).toLocaleTimeString()}</span>
          </div>)}
          {!traces.length && <p className="system-center__lede">Traces of agent, model, tool, and workflow events will appear here.</p>}
        </div>
        <div className="system-row__actions">
          <button type="button" onClick={() => void act(() => window.gideon.exportDiagnostics(), "Diagnostics exported without secrets or private content.")}>Export diagnostics</button>
        </div>
      </div>}

      {tab === "system" && settings && <div className="system-center__body" role="tabpanel" aria-label="System integration">
        <label className="checkbox-row"><input type="checkbox" checked={settings.lensEnabled} onChange={(event) => void saveSetting({ lensEnabled: event.target.checked })} /> Global Gideon Lens</label>
        <label>Lens shortcut<span className="system-install__pair">
          <input value={settings.lensShortcut} maxLength={60} aria-label="Lens keyboard shortcut"
            onChange={(event) => setSettings({ ...settings, lensShortcut: event.target.value })}
            onBlur={(event) => void saveSetting({ lensShortcut: event.target.value })} />
          <small>{settings.activeLensShortcut ? `Active: ${settings.activeLensShortcut}` : "Not registered — the shortcut may conflict with another program."}</small>
        </span></label>
        <label className="checkbox-row"><input type="checkbox" checked={settings.trayEnabled} onChange={(event) => void saveSetting({ trayEnabled: event.target.checked })} /> Show the system tray icon</label>
        <label className="checkbox-row"><input type="checkbox" checked={settings.notificationsEnabled} onChange={(event) => void saveSetting({ notificationsEnabled: event.target.checked })} /> Notify on approvals, completion, failure, and budget limits</label>
        <label className="checkbox-row"><input type="checkbox" checked={settings.startupAtLogin} onChange={(event) => void saveSetting({ startupAtLogin: event.target.checked })} /> Start Gideon at login</label>
        <label className="checkbox-row"><input type="checkbox" checked={settings.backgroundRuntime} onChange={(event) => void saveSetting({ backgroundRuntime: event.target.checked })} /> Keep running in the background when the window closes</label>
        <label className="checkbox-row"><input type="checkbox" checked={settings.telemetryEnabled} onChange={(event) => void saveSetting({ telemetryEnabled: event.target.checked })} /> Opt in to local, aggregate telemetry (never leaves this device except in diagnostics you export)</label>
        <p className="system-center__lede">Deep links: gideon://open/conversation/&lt;id&gt;, gideon://open/mission/&lt;id&gt;, and gideon://open/approval/&lt;id&gt; are validated before use.</p>
      </div>}

      {notice && <div className="system-notice" role="status">{notice}</div>}
      {error && <div className="error-banner" role="alert">{error}</div>}
    </section>
  </div>;
}
