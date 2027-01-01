import { renameSync, writeFileSync } from "node:fs";
import { dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { IPC_CHANNELS } from "@shared/contracts";
import {
  addPluginKeySchema, installPluginSchema, installSkillSchema, listTracesSchema, mcpServerActionSchema,
  pluginActionSchema, saveMcpServerSchema, saveOsSettingsSchema,
} from "@shared/extension-contracts";
import {
  activatePluginManifest, checkMcpServerHealth, discoverMcpTools, installSkill, listSkillDock, verifySignedPlugin,
} from "../capabilities/extension-manager";
import type { McpConnections } from "../capabilities/mcp-connections";
import type { McpServerRepository, PluginKeyRepository, PluginRepository, SettingsRepository } from "../data/extension-repositories";
import type { TraceService } from "../observability/trace-service";
import type { OsIntegration } from "../os-integration";

type Dependencies = {
  window: BrowserWindow;
  mcpServers: McpServerRepository;
  plugins: PluginRepository;
  pluginKeys: PluginKeyRepository;
  settings: SettingsRepository;
  traces: TraceService;
  osIntegration: OsIntegration;
  appVersion: string;
  mcpConnections: McpConnections;
  vault: { get(reference: string): string | null; set(reference: string, secret: string): void; delete(reference: string): void };
};

export const mcpTokenReference = (serverId: string): string => `mcp:${serverId}`;

export function registerExtensionIpc(dependencies: Dependencies): () => void {
  const { window, mcpServers, plugins, pluginKeys, settings, traces, osIntegration, mcpConnections, vault } = dependencies;
  const connect = (server: Parameters<McpConnections["clientFor"]>[0]) => mcpConnections.clientFor(server);
  const channels = [
    IPC_CHANNELS.mcpServersList, IPC_CHANNELS.mcpServerSave, IPC_CHANNELS.mcpServerAction,
    IPC_CHANNELS.pluginsList, IPC_CHANNELS.pluginInstall, IPC_CHANNELS.pluginAction,
    IPC_CHANNELS.pluginKeysList, IPC_CHANNELS.pluginKeyAdd, IPC_CHANNELS.skillsList, IPC_CHANNELS.skillInstall,
    IPC_CHANNELS.tracesList, IPC_CHANNELS.observabilitySummary, IPC_CHANNELS.diagnosticsExport,
    IPC_CHANNELS.osSettingsGet, IPC_CHANNELS.osSettingsSave,
  ];
  const trusted = (event: IpcMainInvokeEvent): void => { if (event.sender.id !== window.webContents.id) throw new Error("Untrusted IPC sender."); };

  ipcMain.handle(IPC_CHANNELS.mcpServersList, (event) => { trusted(event); return mcpServers.list(); });
  ipcMain.handle(IPC_CHANNELS.mcpServerSave, (event, value: unknown) => {
    trusted(event);
    const { accessToken, ...input } = saveMcpServerSchema.parse(value);
    if (input.scopes.secrets) throw new Error("MCP servers can never receive secret access.");
    // Saving resets approval and enablement: any configuration change requires a fresh capability review.
    const previous = input.id ? mcpServers.get(input.id) : null;
    const server = mcpServers.save(input);
    void mcpConnections.close(server.id);
    if (accessToken) vault.set(mcpTokenReference(server.id), accessToken);
    // A token is only kept for the address it was entered for.
    else if (accessToken === "" || (previous && previous.endpoint !== server.endpoint)) vault.delete(mcpTokenReference(server.id));
    return server;
  });
  ipcMain.handle(IPC_CHANNELS.mcpServerAction, async (event, value: unknown) => {
    trusted(event);
    const input = mcpServerActionSchema.parse(value);
    const server = mcpServers.get(input.id);
    if (!server) throw new Error("MCP server not found.");
    if (input.action === "remove") {
      await mcpConnections.close(input.id);
      vault.delete(mcpTokenReference(input.id));
      mcpServers.remove(input.id);
      return null;
    }
    if (input.action === "approve") return mcpServers.setApproval(input.id, true);
    if (input.action === "enable") return mcpServers.setEnabled(input.id, true);
    if (input.action === "disable") void mcpConnections.close(input.id);
    if (input.action === "disable") return mcpServers.setEnabled(input.id, false);
    if (input.action === "check-health") {
      const health = await checkMcpServerHealth(server, connect);
      return mcpServers.setHealth(input.id, { ...health, checkedAt: new Date().toISOString() });
    }
    const tools = await discoverMcpTools(server, connect);
    traces.record({ category: "agent", name: "mcp-discovery", attributes: { server: server.name, tools: String(tools.length) } });
    return mcpServers.setDiscoveredTools(input.id, tools);
  });

  ipcMain.handle(IPC_CHANNELS.pluginsList, (event) => { trusted(event); return plugins.list(); });
  ipcMain.handle(IPC_CHANNELS.pluginInstall, async (event, value: unknown) => {
    trusted(event);
    const input = installPluginSchema.parse(value);
    const manifest = verifySignedPlugin(input.value, pluginKeys.list().map((key) => key.publicKey));
    const record = plugins.install(manifest, input.source, "disabled", "Installed and verified. Enable after review.");
    traces.record({ category: "agent", name: "plugin-install", attributes: { plugin: manifest.name, version: manifest.version } });
    return record;
  });
  ipcMain.handle(IPC_CHANNELS.pluginAction, async (event, value: unknown) => {
    trusted(event);
    const input = pluginActionSchema.parse(value);
    if (input.action === "uninstall") {
      if (!plugins.remove(input.id)) throw new Error("Plugin not found.");
      return null;
    }
    if (input.action === "disable") return plugins.setStatus(input.id, "disabled", null);
    if (input.action === "rollback") return plugins.rollback(input.id);
    const manifest = plugins.manifest(input.id);
    if (!manifest) throw new Error("Plugin not found.");
    const activation = await activatePluginManifest(manifest);
    if (activation.status === "failed") traces.record({ category: "agent", name: "plugin-activation", status: "error", attributes: { plugin: manifest.name, detail: activation.detail ?? "" } });
    return plugins.setStatus(input.id, activation.status, activation.detail);
  });
  ipcMain.handle(IPC_CHANNELS.pluginKeysList, (event) => { trusted(event); return pluginKeys.list(); });
  ipcMain.handle(IPC_CHANNELS.pluginKeyAdd, (event, value: unknown) => {
    trusted(event);
    const input = addPluginKeySchema.parse(value);
    return pluginKeys.add(input.name, input.publicKey);
  });

  ipcMain.handle(IPC_CHANNELS.skillsList, (event) => { trusted(event); return listSkillDock(mcpServers, plugins); });
  ipcMain.handle(IPC_CHANNELS.skillInstall, (event, value: unknown) => {
    trusted(event);
    const input = installSkillSchema.parse(value);
    const entry = installSkill(input.id, mcpServers, plugins);
    traces.record({ category: "agent", name: "skill-install", attributes: { skill: entry.id, kind: entry.kind } });
    return entry;
  });

  ipcMain.handle(IPC_CHANNELS.tracesList, (event, value: unknown) => {
    trusted(event);
    const input = listTracesSchema.parse(value ?? {});
    return traces.list(input.limit, input.category);
  });
  ipcMain.handle(IPC_CHANNELS.observabilitySummary, (event) => { trusted(event); return traces.summary(); });
  ipcMain.handle(IPC_CHANNELS.diagnosticsExport, async (event) => {
    trusted(event);
    const result = await dialog.showSaveDialog(window, {
      title: "Export Gideon diagnostics",
      defaultPath: "gideon-diagnostics.json",
      filters: [{ name: "Gideon diagnostics", extensions: ["json"] }],
    });
    if (result.canceled || !result.filePath) return false;
    const payload = traces.exportDiagnostics({
      appVersion: dependencies.appVersion, platform: process.platform,
      telemetryEnabled: settings.getOsSettings().telemetryEnabled,
    });
    const temporary = `${result.filePath}.tmp`;
    writeFileSync(temporary, payload, { encoding: "utf8", mode: 0o600 });
    renameSync(temporary, result.filePath);
    return true;
  });

  ipcMain.handle(IPC_CHANNELS.osSettingsGet, (event) => {
    trusted(event);
    return { ...settings.getOsSettings(), activeLensShortcut: osIntegration.activeShortcut };
  });
  ipcMain.handle(IPC_CHANNELS.osSettingsSave, (event, value: unknown) => {
    trusted(event);
    const next = settings.saveOsSettings(saveOsSettingsSchema.parse(value));
    osIntegration.apply(next);
    return { ...next, activeLensShortcut: osIntegration.activeShortcut };
  });

  return () => { for (const channel of channels) ipcMain.removeHandler(channel); };
}
