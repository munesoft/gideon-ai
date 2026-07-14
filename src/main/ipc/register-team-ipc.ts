import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { IPC_CHANNELS } from "@shared/contracts";
import {
  createAccountSchema, createRemoteApprovalSchema, deleteAllDataSchema, passphraseInputSchema, remoteApprovalDecisionSchema,
  savePolicyInputSchema, selectiveDeleteSchema, setModeInputSchema, shareWorkspaceInputSchema, syncExportInputSchema, workspaceMemberInputSchema,
} from "@shared/team-contracts";
import { dataExportSchema, LifecycleService, type DataExport } from "../data/lifecycle-service";
import type { TeamService } from "../teams/team-service";
import type { SecretVault } from "../security/secret-vault";

type Dependencies = {
  window: BrowserWindow;
  team: TeamService;
  lifecycle: LifecycleService;
  vault: SecretVault;
  recoveryRoots: string[];
};

const scopeTables: Record<"conversations" | "settings" | "full", readonly string[] | null> = {
  conversations: ["conversations", "messages"],
  settings: ["app_settings", "org_policy"],
  full: null,
};

export function registerTeamIpc(dependencies: Dependencies): () => void {
  const { window, team, lifecycle, vault, recoveryRoots } = dependencies;
  const channels = [
    IPC_CHANNELS.teamState, IPC_CHANNELS.teamSetMode, IPC_CHANNELS.teamCreateAccount, IPC_CHANNELS.teamDeleteAccount,
    IPC_CHANNELS.teamSavePolicy, IPC_CHANNELS.teamShareWorkspace, IPC_CHANNELS.teamWorkspaceMember,
    IPC_CHANNELS.remoteApprovalsList, IPC_CHANNELS.remoteApprovalCreate, IPC_CHANNELS.remoteApprovalDecide,
    IPC_CHANNELS.auditList, IPC_CHANNELS.auditExport, IPC_CHANNELS.syncExport, IPC_CHANNELS.syncImport,
    IPC_CHANNELS.dataExport, IPC_CHANNELS.backupCreate, IPC_CHANNELS.backupRestore,
    IPC_CHANNELS.dataSelectiveDelete, IPC_CHANNELS.dataDeleteAll,
  ];
  const trusted = (event: IpcMainInvokeEvent): void => { if (event.sender.id !== window.webContents.id) throw new Error("Untrusted IPC sender."); };

  const saveTextFile = async (title: string, defaultPath: string, contents: string): Promise<boolean> => {
    const result = await dialog.showSaveDialog(window, { title, defaultPath, filters: [{ name: "Gideon JSON", extensions: ["json"] }] });
    if (result.canceled || !result.filePath) return false;
    const temporary = `${result.filePath}.tmp`;
    writeFileSync(temporary, contents, { encoding: "utf8", mode: 0o600 });
    renameSync(temporary, result.filePath);
    return true;
  };
  const openTextFile = async (title: string): Promise<string | null> => {
    const result = await dialog.showOpenDialog(window, { title, properties: ["openFile"], filters: [{ name: "Gideon JSON", extensions: ["json"] }] });
    const path = result.filePaths[0];
    if (result.canceled || !path) return null;
    if (statSync(path).size > 200 * 1_048_576) throw new Error("Gideon imports are limited to 200 MB.");
    return readFileSync(path, "utf8");
  };
  const scopedExport = (scope: "conversations" | "settings" | "full"): DataExport => {
    const full = lifecycle.exportAll();
    const tables = scopeTables[scope];
    if (!tables) return full;
    return dataExportSchema.parse({ ...full, tables: Object.fromEntries(tables.map((table) => [table, full.tables[table] ?? []])) });
  };

  ipcMain.handle(IPC_CHANNELS.teamState, (event) => { trusted(event); return team.state(); });
  ipcMain.handle(IPC_CHANNELS.teamSetMode, (event, value: unknown) => { trusted(event); return team.setMode(setModeInputSchema.parse(value).mode); });
  ipcMain.handle(IPC_CHANNELS.teamCreateAccount, (event, value: unknown) => { trusted(event); return team.createAccount(createAccountSchema.parse(value)); });
  ipcMain.handle(IPC_CHANNELS.teamDeleteAccount, (event) => { trusted(event); team.deleteAccount(); });
  ipcMain.handle(IPC_CHANNELS.teamSavePolicy, (event, value: unknown) => { trusted(event); return team.savePolicy(savePolicyInputSchema.parse(value)); });
  ipcMain.handle(IPC_CHANNELS.teamShareWorkspace, (event, value: unknown) => { trusted(event); return team.createSharedWorkspace(shareWorkspaceInputSchema.parse(value).name); });
  ipcMain.handle(IPC_CHANNELS.teamWorkspaceMember, (event, value: unknown) => {
    trusted(event);
    const input = workspaceMemberInputSchema.parse(value);
    return team.upsertMember(input.workspaceId, input.email, input.role, input.action);
  });

  ipcMain.handle(IPC_CHANNELS.remoteApprovalsList, (event) => { trusted(event); return team.listRemoteApprovals(); });
  ipcMain.handle(IPC_CHANNELS.remoteApprovalCreate, (event, value: unknown) => { trusted(event); return team.createRemoteApproval(createRemoteApprovalSchema.parse(value)); });
  ipcMain.handle(IPC_CHANNELS.remoteApprovalDecide, (event, value: unknown) => {
    trusted(event);
    const input = remoteApprovalDecisionSchema.parse(value);
    return team.decideRemoteApproval(input.id, input.decision);
  });

  ipcMain.handle(IPC_CHANNELS.auditList, (event, value: unknown) => {
    trusted(event);
    const limit = Math.min(Math.max(Number((value as { limit?: unknown } | undefined)?.limit ?? 200) || 200, 1), 10_000);
    return team.listAudit(limit);
  });
  ipcMain.handle(IPC_CHANNELS.auditExport, async (event) => {
    trusted(event);
    return saveTextFile("Export Gideon audit log", "gideon-audit.json", team.exportAudit());
  });

  ipcMain.handle(IPC_CHANNELS.syncExport, async (event, value: unknown) => {
    trusted(event);
    const input = syncExportInputSchema.parse(value);
    const envelope = team.encryptSyncEnvelope(input.scope, scopedExport(input.scope), input.passphrase);
    return saveTextFile("Export encrypted Gideon sync envelope", `gideon-sync-${input.scope}.json`, JSON.stringify(envelope));
  });
  ipcMain.handle(IPC_CHANNELS.syncImport, async (event, value: unknown) => {
    trusted(event);
    const input = passphraseInputSchema.parse(value);
    const contents = await openTextFile("Import encrypted Gideon sync envelope");
    if (contents === null) return null;
    const { scope, payload } = team.decryptSyncEnvelope(JSON.parse(contents) as unknown, input.passphrase);
    const data = dataExportSchema.parse(payload);
    if (scope === "full") {
      const result = lifecycle.restore(data);
      team.audit("data", "sync-imported", `Full encrypted sync envelope restored (${result.restoredRows} rows).`);
      return { restoredRows: result.restoredRows };
    }
    const restoredRows = scope === "conversations" ? lifecycle.importConversations(data) : lifecycle.importSettings(data);
    team.audit("data", "sync-imported", `Encrypted ${scope} sync envelope imported (${restoredRows} rows).`);
    return { restoredRows };
  });

  ipcMain.handle(IPC_CHANNELS.dataExport, async (event) => {
    trusted(event);
    const exported = await saveTextFile("Export all Gideon data", "gideon-data-export.json", JSON.stringify(lifecycle.exportAll(), null, 2));
    if (exported) team.audit("data", "data-exported", "Full data export saved in the documented gideon-data-export format.");
    return exported;
  });
  ipcMain.handle(IPC_CHANNELS.backupCreate, async (event, value: unknown) => {
    trusted(event);
    const input = passphraseInputSchema.parse(value);
    const saved = await saveTextFile("Create encrypted Gideon backup", "gideon-backup.json", lifecycle.createEncryptedBackup(input.passphrase));
    if (saved) team.audit("data", "backup-created", "Encrypted local backup created.");
    return saved;
  });
  ipcMain.handle(IPC_CHANNELS.backupRestore, async (event, value: unknown) => {
    trusted(event);
    const input = passphraseInputSchema.parse(value);
    const contents = await openTextFile("Restore encrypted Gideon backup");
    if (contents === null) return null;
    const result = lifecycle.restore(lifecycle.decryptBackup(contents, input.passphrase));
    team.audit("data", "backup-restored", `Encrypted backup restored (${result.restoredRows} rows).`);
    return { restoredRows: result.restoredRows };
  });

  ipcMain.handle(IPC_CHANNELS.dataSelectiveDelete, (event, value: unknown) => {
    trusted(event);
    const input = selectiveDeleteSchema.parse(value);
    if (team.policy().legalHold) throw new Error("A legal hold is active. Data deletion is disabled until an administrator lifts it.");
    if (input.category === "providers") for (const reference of lifecycle.credentialReferences()) vault.delete(reference);
    const deleted = lifecycle.selectiveDelete(input.category);
    team.audit("deletion", "selective-delete", `Deleted the ${input.category} category (${deleted} rows).`);
    return deleted;
  });
  ipcMain.handle(IPC_CHANNELS.dataDeleteAll, (event, value: unknown) => {
    trusted(event);
    deleteAllDataSchema.parse(value);
    if (team.policy().legalHold) throw new Error("A legal hold is active. Data deletion is disabled until an administrator lifts it.");
    lifecycle.deleteAllLocalData();
    vault.clear();
    for (const root of recoveryRoots) { try { if (existsSync(root)) rmSync(root, { recursive: true, force: true }); } catch { /* Directories in use are retried on next deletion. */ } }
    // The wiped audit log restarts with a durable record of the wipe itself.
    team.audit("deletion", "all-data-deleted", `All local Gideon data, credentials, and recovery artifacts were deleted (event ${randomUUID()}).`);
  });

  return () => { for (const channel of channels) ipcMain.removeHandler(channel); };
}
