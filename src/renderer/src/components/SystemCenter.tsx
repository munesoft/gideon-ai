import { useEffect, useState } from "react";
import type {
  McpServer, ObservabilitySummary, OsSettings, PluginRecord, SkillDockEntry, TraceEvent,
} from "@shared/extension-contracts";
import type { RemoteApproval, SelectiveDeleteInput, TeamState } from "@shared/team-contracts";

import { messageFrom } from "../text";
import { McpServerForm } from "./McpServerForm";
import type { TextPromptRequest } from "./TextPrompt";

type SystemTab = "skills" | "extensions" | "observability" | "teams" | "data" | "system";
type OsSettingsView = OsSettings & { activeLensShortcut: string | null };

/**
 * The System Center: curated Skill Dock, MCP server and plugin management with capability
 * review, the local observability views, and operating-system integration settings.
 */
export function SystemCenter({ onClose, onPrompt }: { onClose: () => void; onPrompt: (request: TextPromptRequest) => void }) {
  const [tab, setTab] = useState<SystemTab>("skills");
  const [skills, setSkills] = useState<SkillDockEntry[]>([]);
  const [servers, setServers] = useState<McpServer[]>([]);
  const [plugins, setPlugins] = useState<PluginRecord[]>([]);
  const [summary, setSummary] = useState<ObservabilitySummary | null>(null);
  const [traces, setTraces] = useState<TraceEvent[]>([]);
  const [settings, setSettings] = useState<OsSettingsView | null>(null);
  const [team, setTeam] = useState<TeamState | null>(null);
  const [remoteApprovals, setRemoteApprovals] = useState<RemoteApproval[]>([]);
  const [pluginFile, setPluginFile] = useState("");
  const [keyName, setKeyName] = useState("");
  const [keyValue, setKeyValue] = useState("");
  const [accountEmail, setAccountEmail] = useState("");
  const [accountName, setAccountName] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [dataPassphrase, setDataPassphrase] = useState("");
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [editingServer, setEditingServer] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = (): void => {
    void Promise.all([
      window.gideon.listSkills(), window.gideon.listMcpServers(), window.gideon.listPlugins(),
      window.gideon.getObservabilitySummary(), window.gideon.listTraces(40), window.gideon.getOsSettings(),
      window.gideon.getTeamState(), window.gideon.listRemoteApprovals(),
    ]).then(([dockSkills, mcpServers, installedPlugins, observability, recentTraces, osSettings, teamState, approvals]) => {
      setSkills(dockSkills); setServers(mcpServers); setPlugins(installedPlugins);
      setSummary(observability); setTraces(recentTraces); setSettings(osSettings);
      setTeam(teamState); setRemoteApprovals(approvals);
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
    { id: "observability", label: "Observability" }, { id: "teams", label: "Teams" },
    { id: "data", label: "Data" }, { id: "system", label: "System" },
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
        <p className="system-center__lede">MCP servers give Gideon more tools in Act mode, missions, and automations. Add one, approve it, discover its tools, then enable it. Gideon still asks before each tool call.</p>
        <details className="system-install" open={!servers.length || undefined}><summary>Add an MCP server</summary>
          <McpServerForm key={servers.length} onSave={(input) => act(() => window.gideon.saveMcpServer(input), `Added ${input.name}. Approve it, then discover its tools.`)} /></details>
        {servers.map((server) => <article key={server.id} className="system-row system-row--stack">
          <div className="system-row__head">
            <div><strong>{server.name}</strong><small>{server.transport} · {server.endpoint}</small></div>
            <span className={`system-badge system-badge--${server.enabled ? "on" : server.approved ? "ready" : "off"}`}>
              {server.enabled ? "Enabled" : server.approved ? "Approved" : "Needs review"}</span>
          </div>
          <p className="system-row__scopes">Scopes — files: {server.scopes.files.join(", ") || "none"} · network: {server.scopes.network.join(", ") || "none"} · commands: {server.scopes.commands.join(", ") || "none"} · secrets: never</p>
          <p className="system-row__scopes">Health: {server.health.state}{server.health.checkedAt ? ` (${new Date(server.health.checkedAt).toLocaleTimeString()})` : ""} — {server.health.detail}</p>
          {editingServer === server.id && <McpServerForm server={server} onCancel={() => setEditingServer(null)} onSave={(input) => act(async () => { await window.gideon.saveMcpServer(input); setEditingServer(null); }, `Saved ${input.name}. It needs a new review before it can be used.`)} />}
          {server.discoveredTools.length > 0 && <details><summary>{server.discoveredTools.length} discovered tools</summary>
            <ul className="system-tool-list">{server.discoveredTools.map((tool) => <li key={tool.name}><strong>{tool.name}</strong> <em>{tool.capability}</em> {tool.description}</li>)}</ul>
          </details>}
          <div className="system-row__actions">
            {!server.approved && <button type="button" onClick={() => void act(() => window.gideon.mcpServerAction({ id: server.id, action: "approve" }), `Approved the reviewed capabilities of ${server.name}.`)}>Approve capabilities</button>}
            {server.approved && !server.enabled && <button type="button" onClick={() => void act(() => window.gideon.mcpServerAction({ id: server.id, action: "enable" }), `Enabled ${server.name}.`)}>Enable</button>}
            {server.enabled && <button type="button" onClick={() => void act(() => window.gideon.mcpServerAction({ id: server.id, action: "disable" }), `Disabled ${server.name}.`)}>Disable</button>}
            <button type="button" onClick={() => void act(() => window.gideon.mcpServerAction({ id: server.id, action: "check-health" }), `Checked ${server.name}.`)}>Check health</button>
            {server.approved && <button type="button" onClick={() => void act(() => window.gideon.mcpServerAction({ id: server.id, action: "discover" }), `Discovered tools on ${server.name}.`)}>Discover tools</button>}
            <button type="button" onClick={() => setEditingServer(editingServer === server.id ? null : server.id)}>Edit</button>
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

      {tab === "teams" && team && <div className="system-center__body" role="tabpanel" aria-label="Teams and deployment">
        <p className="system-center__lede">Gideon is local-first: every deployment mode works without a cloud service, and team features can only tighten local security. Sync envelopes are end-to-end encrypted with your passphrase before they leave this app.</p>
        <label>Deployment mode<span className="system-install__pair">
          {(["local-only", "personal-sync", "team"] as const).map((mode) => <button key={mode} type="button" aria-pressed={team.mode === mode}
            className={team.mode === mode ? "theme-option theme-option--active" : "theme-option"}
            onClick={() => void act(() => window.gideon.setDeploymentMode(mode), `Deployment mode set to ${mode}.`)}>{mode}</button>)}
        </span></label>
        {team.account
          ? <article className="system-row"><div><strong>{team.account.displayName}</strong><small>{team.account.email}</small><p>The account passphrase derives the end-to-end sync encryption key. It is never stored.</p></div>
            <button type="button" className="danger-action" onClick={() => void act(() => window.gideon.deleteAccount(), "Account deleted. Gideon returned to local-only mode.")}>Delete account</button></article>
          : <details className="system-install" open={false}><summary>Create an optional account (required only for sync and team modes)</summary>
            <label>Email<input value={accountEmail} onChange={(event) => setAccountEmail(event.target.value)} type="email" maxLength={200} /></label>
            <label>Display name<input value={accountName} onChange={(event) => setAccountName(event.target.value)} maxLength={120} /></label>
            <label>Sync passphrase (10+ characters, never stored)<input value={passphrase} onChange={(event) => setPassphrase(event.target.value)} type="password" maxLength={200} /></label>
            <button type="button" disabled={!accountEmail.trim() || !accountName.trim() || passphrase.length < 10}
              onClick={() => void act(async () => { await window.gideon.createAccount({ email: accountEmail.trim(), displayName: accountName.trim(), passphrase }); setPassphrase(""); }, "Local account created.")}>Create account</button>
          </details>}
        <h3>Organization policy</h3>
        <label className="checkbox-row"><input type="checkbox" checked={team.policy.localOnlyEnforced} onChange={(event) => void act(() => window.gideon.saveOrgPolicy({ localOnlyEnforced: event.target.checked }), "Policy updated.")} /> Enforce local-only providers</label>
        <label className="checkbox-row"><input type="checkbox" checked={team.policy.legalHold} onChange={(event) => void act(() => window.gideon.saveOrgPolicy({ legalHold: event.target.checked }), "Policy updated.")} /> Legal hold (blocks data deletion and audit purging)</label>
        <label>Allowed providers (comma separated, empty allows all)<input defaultValue={team.policy.allowedProviders.join(", ")} maxLength={200}
          onBlur={(event) => void act(() => window.gideon.saveOrgPolicy({ allowedProviders: event.target.value.split(",").map((item) => item.trim()).filter(Boolean).slice(0, 20) }), "Managed provider policy updated.")} /></label>
        <label>Daily quotas (0 = unlimited)<span className="system-install__pair">
          <input type="number" min={0} defaultValue={team.policy.quotas.tokensPerDay} aria-label="Tokens per day" onBlur={(event) => void act(() => window.gideon.saveOrgPolicy({ quotas: { ...team.policy.quotas, tokensPerDay: Math.max(0, Number(event.target.value) || 0) } }), "Quotas updated.")} />
          <input type="number" min={0} step="0.01" defaultValue={team.policy.quotas.costUsdPerDay} aria-label="Cost USD per day" onBlur={(event) => void act(() => window.gideon.saveOrgPolicy({ quotas: { ...team.policy.quotas, costUsdPerDay: Math.max(0, Number(event.target.value) || 0) } }), "Quotas updated.")} />
          <input type="number" min={0} defaultValue={team.policy.quotas.missionsPerDay} aria-label="Missions per day" onBlur={(event) => void act(() => window.gideon.saveOrgPolicy({ quotas: { ...team.policy.quotas, missionsPerDay: Math.max(0, Number(event.target.value) || 0) } }), "Quotas updated.")} />
          <small>Used today: {team.quotaUsage.tokens} tokens · ${team.quotaUsage.costUsd.toFixed(4)} · {team.quotaUsage.missions} missions</small>
        </span></label>
        {team.mode === "team" && <>
          <h3>Shared workspaces</h3>
          {team.sharedWorkspaces.map((workspace) => <article key={workspace.id} className="system-row"><div><strong>{workspace.name}</strong><small>{workspace.members.map((member) => `${member.email} (${member.role})`).join(", ")}</small></div></article>)}
          <div className="system-row__actions"><button type="button" onClick={() => { onPrompt({ title: "Shared workspace name", action: "Create", onSubmit: (name) => void act(() => window.gideon.shareWorkspace(name), "Shared workspace created.") }); }}>Create shared workspace</button></div>
        </>}
        <h3>Remote approvals</h3>
        {!remoteApprovals.length && <p className="system-center__lede">Approval requests raised for remote review will appear here with an expiry.</p>}
        {remoteApprovals.slice(0, 6).map((approval) => <article key={approval.id} className="system-row">
          <div><strong>{approval.summary}</strong><small>{approval.risk} risk · {approval.state} · expires {new Date(approval.expiresAt).toLocaleString()}</small></div>
          {approval.state === "pending" && <span className="system-row__actions">
            <button type="button" onClick={() => void act(() => window.gideon.decideRemoteApproval(approval.id, "approve"), "Remote approval granted.")}>Approve</button>
            <button type="button" className="danger-action" onClick={() => void act(() => window.gideon.decideRemoteApproval(approval.id, "deny"), "Remote approval denied.")}>Deny</button>
          </span>}
        </article>)}
        <div className="system-row__actions">
          <button type="button" onClick={() => void act(() => window.gideon.exportAudit(), "Audit log exported.")}>Export audit log</button>
        </div>
      </div>}

      {tab === "data" && <div className="system-center__body" role="tabpanel" aria-label="Data lifecycle">
        <p className="system-center__lede">All Gideon data lives on this device. Exports use the documented gideon-data-export format; backups and sync envelopes are AES-256-GCM encrypted with a passphrase-derived key. Provider credentials never leave OS-encrypted storage.</p>
        <div className="system-row__actions">
          <button type="button" onClick={() => void act(() => window.gideon.exportAllData(), "Full data export saved.")}>Export all data (JSON)</button>
        </div>
        <h3>Encrypted backup</h3>
        <label>Backup passphrase (10+ characters)<span className="system-install__pair">
          <input value={dataPassphrase} onChange={(event) => setDataPassphrase(event.target.value)} type="password" maxLength={200} aria-label="Backup passphrase" />
          <button type="button" disabled={dataPassphrase.length < 10} onClick={() => void act(() => window.gideon.createEncryptedBackup(dataPassphrase), "Encrypted backup created.")}>Create backup</button>
          <button type="button" disabled={dataPassphrase.length < 10} onClick={() => void act(async () => {
            const result = await window.gideon.restoreEncryptedBackup(dataPassphrase);
            if (result) window.location.reload();
          }, "Backup restored.")}>Restore backup</button>
        </span></label>
        {team?.account && <><h3>Encrypted personal sync</h3>
          <div className="system-row__actions">
            <button type="button" disabled={dataPassphrase.length < 10} onClick={() => void act(() => window.gideon.exportEncryptedSync(dataPassphrase, "full"), "Encrypted sync envelope exported.")}>Export sync envelope</button>
            <button type="button" disabled={dataPassphrase.length < 10} onClick={() => void act(async () => {
              const result = await window.gideon.importEncryptedSync(dataPassphrase);
              if (result) window.location.reload();
            }, "Sync envelope imported.")}>Import sync envelope</button>
            <small className="system-row__scopes">Uses the account passphrase entered above.</small>
          </div></>}
        <h3>Selective deletion</h3>
        <div className="system-row__actions">
          {(["conversations", "missions", "workflows", "memories", "receipts", "traces", "providers", "extensions"] as SelectiveDeleteInput["category"][]).map((category) => <button key={category} type="button" className="danger-action"
            onClick={() => { if (window.confirm(`Permanently delete every item in the ${category} category?`)) void act(() => window.gideon.selectiveDelete({ category }), `Deleted the ${category} category.`); }}>Delete {category}</button>)}
        </div>
        <h3>Delete everything</h3>
        <label>Type <strong>DELETE ALL GIDEON DATA</strong> to enable<span className="system-install__pair">
          <input value={deleteConfirmation} onChange={(event) => setDeleteConfirmation(event.target.value)} autoComplete="off" spellCheck={false} aria-label="Deletion confirmation phrase" />
          <button type="button" className="danger-action" disabled={deleteConfirmation !== "DELETE ALL GIDEON DATA"}
            onClick={() => void act(async () => { await window.gideon.deleteAllLocalData(deleteConfirmation); window.location.reload(); }, "All local data deleted.")}>Delete all local data</button>
        </span></label>
        <p className="system-center__lede">Deletes every conversation, mission, workflow, memory, receipt, trace, extension, account record, and encrypted credential on this device, plus recovery artifacts. Blocked while a legal hold is active.</p>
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
