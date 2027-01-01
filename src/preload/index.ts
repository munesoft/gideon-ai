import { contextBridge, ipcRenderer } from "electron";
import {
  IPC_CHANNELS,
  actionReceiptSchema,
  activateProviderInputSchema,
  approvalDecisionSchema,
  chatEventSchema,
  conversationSchema,
  conversationIdSchema,
  discoverProviderModelsInputSchema,
  messageSchema,
  pendingApprovalsSchema,
  startChatInputSchema,
  providerModelDiscoverySchema,
  providerConfigurationSchema,
  requestIdSchema,
  renameConversationInputSchema,
  saveProviderInputSchema,
  systemSnapshotSchema,
  searchConversationsInputSchema,
  workspaceSchema,
  workspaceScopeIdSchema,
  type ChatEvent,
  type GideonDesktopApi,
  type ImageAttachment,
  type ProviderName,
  type SaveProviderInput,
} from "@shared/contracts";
import { createMissionSchema, memorySchema, memorySearchSchema, missionCommandSchema, missionSchema, runWorkflowSchema, saveMemorySchema, saveWorkflowSchema, workflowRunSchema, workflowSchema } from "@shared/mission-contracts";
import type { CreateMissionInput, MissionCommandInput, MissionStep, SaveWorkflowInput, RunWorkflowInput, SaveMemoryInput, MemorySearchInput } from "@shared/mission-contracts";
import {
  addPluginKeySchema, installPluginSchema, installSkillSchema, lensActionSchema, mcpServerActionSchema, mcpServerSchema,
  observabilitySummarySchema, osSettingsSchema, pluginActionSchema, pluginKeySchema, pluginRecordSchema,
  saveMcpServerSchema, saveOsSettingsSchema, skillSchema, systemEventSchema, traceEventSchema,
} from "@shared/extension-contracts";
import type {
  InstallPluginInput, LensActionInput, McpServerActionInput, OsSettings, PluginActionInput,
  SaveMcpServerInput, SystemEvent, TraceEvent,
} from "@shared/extension-contracts";
import {
  accountSchema, auditEntrySchema, createAccountSchema, createRemoteApprovalSchema, deleteAllDataSchema, orgPolicySchema,
  passphraseInputSchema, remoteApprovalDecisionSchema, remoteApprovalSchema, savePolicyInputSchema, selectiveDeleteSchema,
  setModeInputSchema, sharedWorkspaceSchema, shareWorkspaceInputSchema, syncExportInputSchema, teamStateSchema, workspaceMemberInputSchema,
} from "@shared/team-contracts";
import type { CreateAccountInput, CreateRemoteApprovalInput, DeploymentMode, OrgPolicy, SelectiveDeleteInput, WorkspaceMemberInput } from "@shared/team-contracts";
import { splashDoneSchema, splashMediaSchema, type SplashDoneInput } from "@shared/splash-contracts";

const api: GideonDesktopApi = Object.freeze({
  async getSystemSnapshot() {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.systemSnapshot);
    return systemSnapshotSchema.parse(value);
  },
  async getProvider() {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.providerGet);
    return value === null ? null : providerConfigurationSchema.parse(value);
  },
  async listProviders() {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.providersList);
    return providerConfigurationSchema.array().parse(value);
  },
  async saveProvider(input: SaveProviderInput) {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.providerSave, saveProviderInputSchema.parse(input));
    return providerConfigurationSchema.parse(value);
  },
  async activateProvider(id: string) {
    const input = activateProviderInputSchema.parse({ id });
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.providerActivate, input);
    return providerConfigurationSchema.parse(value);
  },
  async deleteProvider(id: string) { await ipcRenderer.invoke(IPC_CHANNELS.providerDelete, activateProviderInputSchema.parse({ id })); },
  async discoverProviderModels(provider: ProviderName, apiKey?: string, baseUrl?: string | null) {
    const input = discoverProviderModelsInputSchema.parse({ provider, apiKey, baseUrl });
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.providerModelsDiscover, input);
    return providerModelDiscoverySchema.parse(value);
  },
  async listConversations() {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.conversationsList);
    return conversationSchema.array().parse(value);
  },
  async listArchivedConversations() {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.conversationsArchivedList);
    return conversationSchema.array().parse(value);
  },
  async createConversation(title = "New mission") {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.conversationCreate, { title });
    return conversationSchema.parse(value);
  },
  async renameConversation(conversationId: string, title: string) {
    const input = renameConversationInputSchema.parse({ conversationId, title });
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.conversationRename, input);
    return conversationSchema.parse(value);
  },
  async archiveConversation(conversationId: string) {
    await ipcRenderer.invoke(IPC_CHANNELS.conversationArchive, conversationIdSchema.parse({ conversationId }));
  },
  async unarchiveConversation(conversationId: string) {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.conversationUnarchive, conversationIdSchema.parse({ conversationId }));
    return conversationSchema.parse(value);
  },
  async deleteConversation(conversationId: string) {
    await ipcRenderer.invoke(IPC_CHANNELS.conversationDelete, conversationIdSchema.parse({ conversationId }));
  },
  async searchConversations(query: string) {
    const input = searchConversationsInputSchema.parse({ query });
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.conversationSearch, input);
    return conversationSchema.array().parse(value);
  },
  async branchConversation(conversationId: string) {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.conversationBranch, conversationIdSchema.parse({ conversationId }));
    return conversationSchema.parse(value);
  },
  async exportConversation(conversationId: string) {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.conversationExport, conversationIdSchema.parse({ conversationId }));
    return value === true;
  },
  async importConversation() {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.conversationImport);
    return value === null ? null : conversationSchema.parse(value);
  },
  async listMessages(conversationId: string) {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.messagesList, { conversationId });
    return messageSchema.array().parse(value);
  },
  async startChat(conversationId: string, content: string, mode: "ask" | "act" = "ask", systemInstruction?: string, options?: { images?: ImageAttachment[]; useMemory?: boolean }) {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.chatStart, startChatInputSchema.parse({ conversationId, content, mode, systemInstruction, ...options }));
    return requestIdSchema.parse(value);
  },
  async cancelChat(requestId: string) {
    await ipcRenderer.invoke(IPC_CHANNELS.chatCancel, { requestId });
  },
  async selectWorkspace() {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.workspaceSelect);
    return value === null ? null : workspaceSchema.parse(value);
  },
  async listWorkspaceScopes() {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.workspaceScopesList);
    return workspaceSchema.array().parse(value);
  },
  async activateWorkspaceScope(id: string) {
    const input = workspaceScopeIdSchema.parse({ id });
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.workspaceScopeActivate, input);
    return workspaceSchema.parse(value);
  },
  async revokeWorkspaceScope(id: string) {
    await ipcRenderer.invoke(IPC_CHANNELS.workspaceScopeRevoke, workspaceScopeIdSchema.parse({ id }));
  },
  async undoLastWorkspaceChange(conversationId: string) {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.workspaceUndoLast, conversationIdSchema.parse({ conversationId }));
    return actionReceiptSchema.parse(value);
  },
  async decideApproval(approvalId: string, decision: "approve" | "deny", confirmation?: string, allowForRun?: boolean) {
    await ipcRenderer.invoke(IPC_CHANNELS.approvalDecide, approvalDecisionSchema.parse({ approvalId, decision, confirmation, allowForRun }));
  },
  async listPendingApprovals() { return pendingApprovalsSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.approvalsPending)); },
  async getTaskConversation(ownerId: string) {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.taskConversationGet, { ownerId });
    return typeof value === "string" ? value : null;
  },
  async deleteWorkflow(workflowId: string) { await ipcRenderer.invoke(IPC_CHANNELS.workflowDelete, { workflowId }); },
  async getWorkflowWebhook(workflowId: string) {
    const value = await ipcRenderer.invoke(IPC_CHANNELS.workflowWebhookDetails, { workflowId }) as Record<string, unknown>;
    return { url: String(value.url), header: String(value.header), secret: String(value.secret) };
  },
  async listReceipts(conversationId: string) {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.receiptsList, { conversationId });
    return actionReceiptSchema.array().parse(value);
  },
  async listMissions() { return missionSchema.array().parse(await ipcRenderer.invoke(IPC_CHANNELS.missionsList)); },
  async createMission(input:CreateMissionInput) { return missionSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.missionCreate, createMissionSchema.parse(input))); },
  async commandMission(input:MissionCommandInput) { return missionSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.missionCommand, missionCommandSchema.parse(input))); },
  async updateMissionPlan(missionId:string, steps:MissionStep[]) { return missionSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.missionPlanUpdate, { missionId, steps: missionSchema.shape.steps.parse(steps) })); },
  async listWorkflows() { return workflowSchema.array().parse(await ipcRenderer.invoke(IPC_CHANNELS.workflowsList)); },
  async saveWorkflow(input:SaveWorkflowInput) { return workflowSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.workflowSave, saveWorkflowSchema.parse(input))); },
  async runWorkflow(input:RunWorkflowInput) { return workflowRunSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.workflowRun, runWorkflowSchema.parse(input))); },
  async listWorkflowRuns(workflowId:string) { return workflowRunSchema.array().parse(await ipcRenderer.invoke(IPC_CHANNELS.workflowRunsList, { workflowId })); },
  async exportWorkflow(workflowId:string) { return String(await ipcRenderer.invoke(IPC_CHANNELS.workflowExport,{workflowId})); },
  async importWorkflow(value:string) { return workflowSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.workflowImport,{value})); },
  async listMemories() { return memorySchema.array().parse(await ipcRenderer.invoke(IPC_CHANNELS.memoriesList)); },
  async saveMemory(input:SaveMemoryInput) { return memorySchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.memorySave, saveMemorySchema.parse(input))); },
  async deleteMemory(id:string) { await ipcRenderer.invoke(IPC_CHANNELS.memoryDelete, { id }); },
  async updateMemory(id:string,input:{content?:string;pinned?:boolean;expiresAt?:string|null}) { return memorySchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.memoryUpdate,{id,input})); },
  async exportMemories() { return String(await ipcRenderer.invoke(IPC_CHANNELS.memoryExport)); },
  async searchMemories(input:MemorySearchInput) { const value=await ipcRenderer.invoke(IPC_CHANNELS.memorySearch,memorySearchSchema.parse(input)); return { memories:memorySchema.array().parse(value.memories),estimatedTokens:Number(value.estimatedTokens),truncated:Boolean(value.truncated) }; },
  async listMcpServers() { return mcpServerSchema.array().parse(await ipcRenderer.invoke(IPC_CHANNELS.mcpServersList)); },
  async saveMcpServer(input: SaveMcpServerInput) { return mcpServerSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.mcpServerSave, saveMcpServerSchema.parse(input))); },
  async mcpServerAction(input: McpServerActionInput) {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.mcpServerAction, mcpServerActionSchema.parse(input));
    return value === null ? null : mcpServerSchema.parse(value);
  },
  async listPlugins() { return pluginRecordSchema.array().parse(await ipcRenderer.invoke(IPC_CHANNELS.pluginsList)); },
  async installPlugin(input: InstallPluginInput) { return pluginRecordSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.pluginInstall, installPluginSchema.parse(input))); },
  async pluginAction(input: PluginActionInput) {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.pluginAction, pluginActionSchema.parse(input));
    return value === null ? null : pluginRecordSchema.parse(value);
  },
  async listPluginKeys() { return pluginKeySchema.array().parse(await ipcRenderer.invoke(IPC_CHANNELS.pluginKeysList)); },
  async addPluginKey(name: string, publicKey: string) { return pluginKeySchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.pluginKeyAdd, addPluginKeySchema.parse({ name, publicKey }))); },
  async listSkills() { return skillSchema.array().parse(await ipcRenderer.invoke(IPC_CHANNELS.skillsList)); },
  async installSkill(id: string) { return skillSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.skillInstall, installSkillSchema.parse({ id }))); },
  async listTraces(limit?: number, category?: TraceEvent["category"]) { return traceEventSchema.array().parse(await ipcRenderer.invoke(IPC_CHANNELS.tracesList, { limit: limit ?? 100, category })); },
  async getObservabilitySummary() { return observabilitySummarySchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.observabilitySummary)); },
  async exportDiagnostics() { return (await ipcRenderer.invoke(IPC_CHANNELS.diagnosticsExport)) === true; },
  async getOsSettings() {
    const value = await ipcRenderer.invoke(IPC_CHANNELS.osSettingsGet) as Record<string, unknown>;
    return { ...osSettingsSchema.parse(value), activeLensShortcut: typeof value.activeLensShortcut === "string" ? value.activeLensShortcut : null };
  },
  async saveOsSettings(patch: Partial<OsSettings>) {
    const value = await ipcRenderer.invoke(IPC_CHANNELS.osSettingsSave, saveOsSettingsSchema.parse(patch)) as Record<string, unknown>;
    return { ...osSettingsSchema.parse(value), activeLensShortcut: typeof value.activeLensShortcut === "string" ? value.activeLensShortcut : null };
  },
  async sendLensAction(input: LensActionInput) { await ipcRenderer.invoke(IPC_CHANNELS.lensAction, lensActionSchema.parse(input)); },
  async getTeamState() { return teamStateSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.teamState)); },
  async setDeploymentMode(mode: DeploymentMode) { return teamStateSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.teamSetMode, setModeInputSchema.parse({ mode }))); },
  async createAccount(input: CreateAccountInput) { return accountSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.teamCreateAccount, createAccountSchema.parse(input))); },
  async deleteAccount() { await ipcRenderer.invoke(IPC_CHANNELS.teamDeleteAccount); },
  async saveOrgPolicy(patch: Partial<OrgPolicy>) { return orgPolicySchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.teamSavePolicy, savePolicyInputSchema.parse(patch))); },
  async shareWorkspace(name: string) { return sharedWorkspaceSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.teamShareWorkspace, shareWorkspaceInputSchema.parse({ name }))); },
  async updateWorkspaceMember(input: WorkspaceMemberInput) { return sharedWorkspaceSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.teamWorkspaceMember, workspaceMemberInputSchema.parse(input))); },
  async listRemoteApprovals() { return remoteApprovalSchema.array().parse(await ipcRenderer.invoke(IPC_CHANNELS.remoteApprovalsList)); },
  async createRemoteApproval(input: CreateRemoteApprovalInput) { return remoteApprovalSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.remoteApprovalCreate, createRemoteApprovalSchema.parse(input))); },
  async decideRemoteApproval(id: string, decision: "approve" | "deny") { return remoteApprovalSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.remoteApprovalDecide, remoteApprovalDecisionSchema.parse({ id, decision }))); },
  async listAudit(limit?: number) { return auditEntrySchema.array().parse(await ipcRenderer.invoke(IPC_CHANNELS.auditList, { limit: limit ?? 200 })); },
  async exportAudit() { return (await ipcRenderer.invoke(IPC_CHANNELS.auditExport)) === true; },
  async exportEncryptedSync(passphrase: string, scope: "conversations" | "settings" | "full" = "full") {
    return (await ipcRenderer.invoke(IPC_CHANNELS.syncExport, syncExportInputSchema.parse({ passphrase, scope }))) === true;
  },
  async importEncryptedSync(passphrase: string) {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.syncImport, passphraseInputSchema.parse({ passphrase }));
    return value === null ? null : { restoredRows: Number((value as { restoredRows?: unknown }).restoredRows) || 0 };
  },
  async exportAllData() { return (await ipcRenderer.invoke(IPC_CHANNELS.dataExport)) === true; },
  async createEncryptedBackup(passphrase: string) { return (await ipcRenderer.invoke(IPC_CHANNELS.backupCreate, passphraseInputSchema.parse({ passphrase }))) === true; },
  async restoreEncryptedBackup(passphrase: string) {
    const value: unknown = await ipcRenderer.invoke(IPC_CHANNELS.backupRestore, passphraseInputSchema.parse({ passphrase }));
    return value === null ? null : { restoredRows: Number((value as { restoredRows?: unknown }).restoredRows) || 0 };
  },
  async selectiveDelete(input: SelectiveDeleteInput) { return Number(await ipcRenderer.invoke(IPC_CHANNELS.dataSelectiveDelete, selectiveDeleteSchema.parse(input))) || 0; },
  async deleteAllLocalData(confirmation: string) { await ipcRenderer.invoke(IPC_CHANNELS.dataDeleteAll, deleteAllDataSchema.parse({ confirmation })); },
  async getSplashMedia() { return splashMediaSchema.parse(await ipcRenderer.invoke(IPC_CHANNELS.splashMedia)); },
  async reportSplashDone(reason: SplashDoneInput["reason"]) { await ipcRenderer.invoke(IPC_CHANNELS.splashDone, splashDoneSchema.parse({ reason })); },
  onChatEvent(listener: (event: ChatEvent) => void) {
    const handler = (_event: Electron.IpcRendererEvent, value: unknown) => {
      const parsed = chatEventSchema.safeParse(value);
      if (parsed.success) listener(parsed.data);
    };
    ipcRenderer.on(IPC_CHANNELS.chatEvent, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.chatEvent, handler);
  },
  onSystemEvent(listener: (event: SystemEvent) => void) {
    const handler = (_event: Electron.IpcRendererEvent, value: unknown) => {
      const parsed = systemEventSchema.safeParse(value);
      if (parsed.success) listener(parsed.data);
    };
    ipcRenderer.on(IPC_CHANNELS.systemEvent, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.systemEvent, handler);
  },
});

contextBridge.exposeInMainWorld("gideon", api);
