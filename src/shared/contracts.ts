import { z } from "zod";
import type { Mission, WorkflowDefinition, WorkflowRun, MemoryRecord, CreateMissionInput, MissionCommandInput, SaveWorkflowInput, RunWorkflowInput, SaveMemoryInput, MemorySearchInput } from "./mission-contracts";
import type {
  InstallPluginInput, LensActionInput, McpServer, McpServerActionInput, ObservabilitySummary, OsSettings,
  PluginActionInput, PluginKey, PluginRecord, SaveMcpServerInput, SkillDockEntry, SystemEvent, TraceEvent,
} from "./extension-contracts";
import type {
  Account, AuditEntry, CreateAccountInput, CreateRemoteApprovalInput, DeploymentMode, OrgPolicy, RemoteApproval,
  SelectiveDeleteInput, SharedWorkspace, TeamState, WorkspaceMemberInput,
} from "./team-contracts";
import type { SplashDoneInput, SplashMedia } from "./splash-contracts";
import { providerNameSchema, type ProviderName } from "./provider-catalog";

export { providerNameSchema, type ProviderName };

export const IPC_CHANNELS = {
  systemSnapshot: "system:get-snapshot",
  providerGet: "provider:get",
  providersList: "providers:list",
  providerSave: "provider:save",
  providerActivate: "provider:activate",
  providerDelete: "provider:delete",
  providerModelsDiscover: "provider-models:discover",
  conversationsList: "conversations:list",
  conversationsArchivedList: "conversations:archived-list",
  conversationCreate: "conversation:create",
  conversationRename: "conversation:rename",
  conversationArchive: "conversation:archive",
  conversationUnarchive: "conversation:unarchive",
  conversationDelete: "conversation:delete",
  conversationSearch: "conversation:search",
  conversationBranch: "conversation:branch",
  conversationExport: "conversation:export",
  conversationImport: "conversation:import",
  messagesList: "messages:list",
  chatStart: "chat:start",
  chatCancel: "chat:cancel",
  chatEvent: "chat:event",
  workspaceSelect: "workspace:select",
  workspaceScopesList: "workspace-scopes:list",
  workspaceScopeActivate: "workspace-scope:activate",
  workspaceScopeRevoke: "workspace-scope:revoke",
  workspaceUndoLast: "workspace:undo-last",
  approvalDecide: "approval:decide",
  approvalsPending: "approvals:pending",
  receiptsList: "receipts:list",
  missionsList: "missions:list", missionCreate: "mission:create", missionCommand: "mission:command", missionPlanUpdate: "mission:plan-update",
  workflowsList: "workflows:list", workflowSave: "workflow:save", workflowRun: "workflow:run", workflowRunsList: "workflow-runs:list",
  workflowExport: "workflow:export", workflowImport: "workflow:import", workflowDelete: "workflow:delete", workflowWebhookDetails: "workflow:webhook-details",
  taskConversationGet: "task-conversation:get",
  memoriesList: "memories:list", memorySave: "memory:save", memoryDelete: "memory:delete", memorySearch: "memory:search",
  memoryUpdate: "memory:update", memoryExport: "memory:export",
  mcpServersList: "mcp-servers:list", mcpServerSave: "mcp-server:save", mcpServerAction: "mcp-server:action",
  pluginsList: "plugins:list", pluginInstall: "plugin:install", pluginAction: "plugin:action",
  pluginKeysList: "plugin-keys:list", pluginKeyAdd: "plugin-key:add",
  skillsList: "skills:list", skillInstall: "skill:install",
  tracesList: "traces:list", observabilitySummary: "observability:summary", diagnosticsExport: "diagnostics:export",
  osSettingsGet: "os-settings:get", osSettingsSave: "os-settings:save",
  lensAction: "lens:action", systemEvent: "system:event",
  teamState: "team:state", teamSetMode: "team:set-mode", teamCreateAccount: "team:create-account", teamDeleteAccount: "team:delete-account",
  teamSavePolicy: "team:save-policy", teamShareWorkspace: "team:share-workspace", teamWorkspaceMember: "team:workspace-member",
  remoteApprovalsList: "remote-approvals:list", remoteApprovalCreate: "remote-approval:create", remoteApprovalDecide: "remote-approval:decide",
  auditList: "audit:list", auditExport: "audit:export",
  syncExport: "sync:export", syncImport: "sync:import",
  dataExport: "data:export", backupCreate: "backup:create", backupRestore: "backup:restore",
  dataSelectiveDelete: "data:selective-delete", dataDeleteAll: "data:delete-all",
  splashMedia: "splash:media", splashDone: "splash:done",
} as const;

export const runtimeStateSchema = z.enum(["ready", "degraded", "unavailable"]);

export const systemSnapshotSchema = z.object({
  appVersion: z.string().min(1),
  platform: z.enum(["win32", "darwin", "linux"]),
  capturedAt: z.iso.datetime(),
  security: z.object({
    contextIsolation: z.literal(true),
    nodeIntegration: z.literal(false),
    sandbox: z.literal(true),
  }),
  runtime: z.object({
    state: runtimeStateSchema,
    frameworkVersion: z.string().nullable(),
    providerCount: z.number().int().nonnegative(),
    detail: z.string(),
  }),
  database: z.object({
    state: z.enum(["healthy", "migrated", "recovered"]),
    notice: z.string().nullable(),
    hasRecoveryArtifact: z.boolean(),
  }),
});

export type SystemSnapshot = z.infer<typeof systemSnapshotSchema>;

export const providerLimits = {
  maxTokens: { min: 64, max: 128_000, default: 8_192 },
  timeoutMs: { min: 5_000, max: 600_000, default: 120_000 },
} as const;
const maxTokensSchema = z.number().int().min(providerLimits.maxTokens.min).max(providerLimits.maxTokens.max);
const timeoutMsSchema = z.number().int().min(providerLimits.timeoutMs.min).max(providerLimits.timeoutMs.max);

export const providerConfigurationSchema = z.object({
  id: z.uuid(),
  provider: providerNameSchema,
  label: z.string().trim().max(60).nullable().default(null),
  model: z.string().trim().min(1).max(200),
  /** Null uses the provider's built-in endpoint. */
  baseUrl: z.string().max(500).nullable().default(null),
  hasCredential: z.boolean(),
  /** Null leaves the sampling temperature to the provider. */
  temperature: z.number().min(0).max(2).nullable(),
  maxTokens: maxTokensSchema,
  timeoutMs: timeoutMsSchema,
  localOnly: z.boolean(),
  failureCount: z.number().int().nonnegative(),
  circuitOpenUntil: z.iso.datetime().nullable(),
  updatedAt: z.iso.datetime(),
});

export const saveProviderInputSchema = z.object({
  provider: providerNameSchema,
  label: z.string().trim().max(60).nullish(),
  model: z.string().trim().min(1).max(200),
  baseUrl: z.string().trim().max(500).nullish(),
  apiKey: z.string().trim().max(500).optional(),
  temperature: z.number().min(0).max(2).nullable().default(null),
  maxTokens: maxTokensSchema.default(providerLimits.maxTokens.default),
  timeoutMs: timeoutMsSchema.default(providerLimits.timeoutMs.default),
  localOnly: z.boolean().default(false),
});

export const activateProviderInputSchema = z.object({ id: z.uuid() });
export const discoverProviderModelsInputSchema = z.object({
  provider: providerNameSchema,
  apiKey: z.string().trim().max(500).optional(),
  baseUrl: z.string().trim().max(500).nullish(),
});
export const modelDetailsSchema = z.object({
  id: z.string().min(1).max(200), name: z.string().max(200).optional(), contextLength: z.number().int().positive().optional(),
  vision: z.boolean().optional(), tools: z.boolean().optional(),
  inputPrice: z.number().nonnegative().optional(), outputPrice: z.number().nonnegative().optional(),
});
export const providerModelDiscoverySchema = z.object({
  provider: providerNameSchema,
  models: z.array(z.string().min(1)).max(2_000),
  source: z.enum(["provider", "fallback"]),
  details: z.array(modelDetailsSchema).max(2_000).default([]),
  /** Why live discovery failed, when it did. */
  error: z.string().max(1_000).nullable().default(null),
});

export const conversationSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1).max(120),
  archived: z.boolean(),
  parentId: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const messageRoleSchema = z.enum(["user", "assistant"]);

export const attachmentLimits = { perMessage: 6, maxBytes: 5 * 1_048_576 } as const;
export const imageAttachmentSchema = z.object({
  name: z.string().trim().min(1).max(200),
  mimeType: z.enum(["image/png", "image/jpeg", "image/webp", "image/gif"]),
  /** Base64 image bytes without a data URL prefix. */
  data: z.string().min(4).max(Math.ceil(attachmentLimits.maxBytes / 3) * 4).regex(/^[A-Za-z0-9+/]+={0,2}$/),
});

export const messageSchema = z.object({
  id: z.uuid(),
  conversationId: z.uuid(),
  role: messageRoleSchema,
  content: z.string(),
  status: z.enum(["complete", "failed"]),
  createdAt: z.iso.datetime(),
  attachments: z.array(imageAttachmentSchema).max(attachmentLimits.perMessage).optional(),
});

export const createConversationInputSchema = z.object({
  title: z.string().trim().min(1).max(120).default("New mission"),
});

export const conversationIdSchema = z.object({ conversationId: z.uuid() });
export const renameConversationInputSchema = z.object({ conversationId: z.uuid(), title: z.string().trim().min(1).max(120) });
export const searchConversationsInputSchema = z.object({ query: z.string().trim().max(200) });

export const conversationTransferSchema = z.object({
  format: z.literal("gideon-conversation"),
  version: z.literal(1),
  exportedAt: z.iso.datetime(),
  conversation: z.object({ title: z.string().trim().min(1).max(120) }),
  messages: z.array(z.object({
    role: messageRoleSchema,
    content: z.string().max(200_000),
    status: z.enum(["complete", "failed"]),
    attachments: z.array(imageAttachmentSchema).max(attachmentLimits.perMessage).optional(),
  })).max(10_000),
});

export const startChatInputSchema = z.object({
  conversationId: z.uuid(),
  content: z.string().trim().min(1).max(200_000),
  mode: z.enum(["ask", "act"]).default("ask"),
  systemInstruction: z.string().trim().max(8_000).optional(),
  images: z.array(imageAttachmentSchema).max(attachmentLimits.perMessage).default([]),
  /** Opt-in: adds relevant saved memories to the request. */
  useMemory: z.boolean().default(false),
});

export const requestIdSchema = z.object({ requestId: z.uuid() });

export const workspaceSchema = z.object({
  id: z.uuid(),
  path: z.string().min(1),
  name: z.string().min(1),
  lastUsedAt: z.iso.datetime(),
});

export const workspaceScopeIdSchema = z.object({ id: z.uuid() });

export const approvalDecisionSchema = z.object({
  approvalId: z.uuid(),
  decision: z.enum(["approve", "deny"]),
  confirmation: z.string().max(1_000).optional(),
  /** Also allow this tool for the rest of the current run. Only honored when the request offered it. */
  allowForRun: z.boolean().optional(),
});

export const actionReceiptSchema = z.object({
  id: z.uuid(),
  conversationId: z.uuid(),
  requestId: z.uuid(),
  toolName: z.string().min(1),
  risk: z.enum(["low", "medium", "high"]),
  status: z.enum(["completed", "denied", "failed"]),
  summary: z.string(),
  exitCode: z.number().int().nullable().optional(),
  durationMs: z.number().int().nonnegative().optional(),
  changedFiles: z.array(z.string()).max(500).optional(),
  outputTruncated: z.boolean().optional(),
  createdAt: z.iso.datetime(),
});

export const approvalRequestSchema = z.object({
  id: z.uuid(),
  toolName: z.string().min(1),
  risk: z.enum(["medium", "high"]),
  summary: z.string().min(1),
  relativePath: z.string().min(1),
  diff: z.string(),
  before: z.string().optional(),
  after: z.string().optional(),
  confirmationPhrase: z.string().min(1).optional(),
  canAllowForRun: z.boolean().optional(),
  /** What asked for this action when it is not the open conversation, such as a mission. */
  origin: z.string().max(200).optional(),
});

const approvalRequestedEventSchema = z.object({
  type: z.literal("approval_requested"), requestId: z.uuid(), conversationId: z.uuid(), approval: approvalRequestSchema,
});
export const pendingApprovalsSchema = z.array(approvalRequestedEventSchema);

export const chatEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("started"), requestId: z.uuid(), conversationId: z.uuid() }),
  z.object({ type: z.literal("delta"), requestId: z.uuid(), conversationId: z.uuid(), content: z.string() }),
  z.object({ type: z.literal("completed"), requestId: z.uuid(), conversationId: z.uuid(), message: messageSchema }),
  z.object({ type: z.literal("cancelled"), requestId: z.uuid(), conversationId: z.uuid() }),
  z.object({ type: z.literal("failed"), requestId: z.uuid(), conversationId: z.uuid(), error: z.string() }),
  z.object({
    type: z.literal("progress"), requestId: z.uuid(), conversationId: z.uuid(),
    step: z.number().int().positive(), phase: z.enum(["thinking", "writing", "tools"]),
  }),
  approvalRequestedEventSchema,
  z.object({ type: z.literal("tool_started"), requestId: z.uuid(), conversationId: z.uuid(), toolName: z.string(), summary: z.string() }),
  z.object({ type: z.literal("tool_output"), requestId: z.uuid(), conversationId: z.uuid(), stream: z.enum(["stdout", "stderr"]), content: z.string().max(16_384) }),
  z.object({ type: z.literal("tool_completed"), requestId: z.uuid(), conversationId: z.uuid(), receipt: actionReceiptSchema }),
  z.object({
    type: z.literal("usage_report"), requestId: z.uuid(), conversationId: z.uuid(),
    provider: providerNameSchema, model: z.string(), inputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(), estimatedCostUsd: z.number().nonnegative(),
    /** Where the cost came from. "unknown" means no published price was available, not that it was free. */
    costSource: z.enum(["provider", "estimate", "local", "unknown"]).default("unknown"),
  }),
  z.object({ type: z.literal("provider_fallback"), requestId: z.uuid(), conversationId: z.uuid(), provider: providerNameSchema, model: z.string(), reason: z.string().optional() }),
  z.object({ type: z.literal("runtime_restarting"), attempt: z.number().int().positive(), retryInMs: z.number().int().nonnegative() }),
  z.object({ type: z.literal("runtime_recovered") }),
  z.object({ type: z.literal("runtime_unavailable") }),
]);

export type ProviderConfiguration = z.infer<typeof providerConfigurationSchema>;
export type SaveProviderInput = z.input<typeof saveProviderInputSchema>;
export type ModelDetails = z.infer<typeof modelDetailsSchema>;
export type ImageAttachment = z.infer<typeof imageAttachmentSchema>;
export type PendingApprovalEvent = z.infer<typeof approvalRequestedEventSchema>;
export type ProviderModelDiscovery = z.infer<typeof providerModelDiscoverySchema>;
export type Conversation = z.infer<typeof conversationSchema>;
export type Message = z.infer<typeof messageSchema>;
export type ChatEvent = z.infer<typeof chatEventSchema>;
export type Workspace = z.infer<typeof workspaceSchema>;
export type ApprovalRequest = z.infer<typeof approvalRequestSchema>;
export type ActionReceipt = z.infer<typeof actionReceiptSchema>;

export interface GideonDesktopApi {
  getSystemSnapshot(): Promise<SystemSnapshot>;
  getProvider(): Promise<ProviderConfiguration | null>;
  listProviders(): Promise<ProviderConfiguration[]>;
  saveProvider(input: SaveProviderInput): Promise<ProviderConfiguration>;
  activateProvider(id: string): Promise<ProviderConfiguration>;
  deleteProvider(id: string): Promise<void>;
  discoverProviderModels(provider: ProviderName, apiKey?: string, baseUrl?: string | null): Promise<ProviderModelDiscovery>;
  listConversations(): Promise<Conversation[]>;
  listArchivedConversations(): Promise<Conversation[]>;
  createConversation(title?: string): Promise<Conversation>;
  renameConversation(conversationId: string, title: string): Promise<Conversation>;
  archiveConversation(conversationId: string): Promise<void>;
  unarchiveConversation(conversationId: string): Promise<Conversation>;
  deleteConversation(conversationId: string): Promise<void>;
  searchConversations(query: string): Promise<Conversation[]>;
  branchConversation(conversationId: string): Promise<Conversation>;
  exportConversation(conversationId: string): Promise<boolean>;
  importConversation(): Promise<Conversation | null>;
  listMessages(conversationId: string): Promise<Message[]>;
  startChat(conversationId: string, content: string, mode?: "ask" | "act", systemInstruction?: string, options?: { images?: ImageAttachment[]; useMemory?: boolean }): Promise<{ requestId: string }>;
  cancelChat(requestId: string): Promise<void>;
  selectWorkspace(): Promise<Workspace | null>;
  listWorkspaceScopes(): Promise<Workspace[]>;
  activateWorkspaceScope(id: string): Promise<Workspace>;
  revokeWorkspaceScope(id: string): Promise<void>;
  undoLastWorkspaceChange(conversationId: string): Promise<ActionReceipt>;
  decideApproval(approvalId: string, decision: "approve" | "deny", confirmation?: string, allowForRun?: boolean): Promise<void>;
  listPendingApprovals(): Promise<PendingApprovalEvent[]>;
  /** The conversation that holds a mission's or automation's work, when it has run. */
  getTaskConversation(ownerId: string): Promise<string | null>;
  listReceipts(conversationId: string): Promise<ActionReceipt[]>;
  listMissions(): Promise<Mission[]>;
  createMission(input: CreateMissionInput): Promise<Mission>;
  commandMission(input: MissionCommandInput): Promise<Mission>;
  updateMissionPlan(missionId: string, steps: Mission["steps"]): Promise<Mission>;
  listWorkflows(): Promise<WorkflowDefinition[]>;
  saveWorkflow(input: SaveWorkflowInput): Promise<WorkflowDefinition>;
  runWorkflow(input: RunWorkflowInput): Promise<WorkflowRun>;
  listWorkflowRuns(workflowId: string): Promise<WorkflowRun[]>;
  exportWorkflow(workflowId:string):Promise<string>;
  importWorkflow(value:string):Promise<WorkflowDefinition>;
  deleteWorkflow(workflowId: string): Promise<void>;
  getWorkflowWebhook(workflowId: string): Promise<{ url: string; header: string; secret: string }>;
  listMemories(): Promise<MemoryRecord[]>;
  saveMemory(input: SaveMemoryInput): Promise<MemoryRecord>;
  deleteMemory(id: string): Promise<void>;
  updateMemory(id:string,input:{content?:string;pinned?:boolean;expiresAt?:string|null}):Promise<MemoryRecord>;
  exportMemories():Promise<string>;
  searchMemories(input: MemorySearchInput): Promise<{ memories: MemoryRecord[]; estimatedTokens: number; truncated: boolean }>;
  listMcpServers(): Promise<McpServer[]>;
  saveMcpServer(input: SaveMcpServerInput): Promise<McpServer>;
  mcpServerAction(input: McpServerActionInput): Promise<McpServer | null>;
  listPlugins(): Promise<PluginRecord[]>;
  installPlugin(input: InstallPluginInput): Promise<PluginRecord>;
  pluginAction(input: PluginActionInput): Promise<PluginRecord | null>;
  listPluginKeys(): Promise<PluginKey[]>;
  addPluginKey(name: string, publicKey: string): Promise<PluginKey>;
  listSkills(): Promise<SkillDockEntry[]>;
  installSkill(id: string): Promise<SkillDockEntry>;
  listTraces(limit?: number, category?: TraceEvent["category"]): Promise<TraceEvent[]>;
  getObservabilitySummary(): Promise<ObservabilitySummary>;
  exportDiagnostics(): Promise<boolean>;
  getOsSettings(): Promise<OsSettings & { activeLensShortcut: string | null }>;
  saveOsSettings(patch: Partial<OsSettings>): Promise<OsSettings & { activeLensShortcut: string | null }>;
  sendLensAction(input: LensActionInput): Promise<void>;
  getTeamState(): Promise<TeamState>;
  setDeploymentMode(mode: DeploymentMode): Promise<TeamState>;
  createAccount(input: CreateAccountInput): Promise<Account>;
  deleteAccount(): Promise<void>;
  saveOrgPolicy(patch: Partial<OrgPolicy>): Promise<OrgPolicy>;
  shareWorkspace(name: string): Promise<SharedWorkspace>;
  updateWorkspaceMember(input: WorkspaceMemberInput): Promise<SharedWorkspace>;
  listRemoteApprovals(): Promise<RemoteApproval[]>;
  createRemoteApproval(input: CreateRemoteApprovalInput): Promise<RemoteApproval>;
  decideRemoteApproval(id: string, decision: "approve" | "deny"): Promise<RemoteApproval>;
  listAudit(limit?: number): Promise<AuditEntry[]>;
  exportAudit(): Promise<boolean>;
  exportEncryptedSync(passphrase: string, scope?: "conversations" | "settings" | "full"): Promise<boolean>;
  importEncryptedSync(passphrase: string): Promise<{ restoredRows: number } | null>;
  exportAllData(): Promise<boolean>;
  createEncryptedBackup(passphrase: string): Promise<boolean>;
  restoreEncryptedBackup(passphrase: string): Promise<{ restoredRows: number } | null>;
  selectiveDelete(input: SelectiveDeleteInput): Promise<number>;
  deleteAllLocalData(confirmation: string): Promise<void>;
  getSplashMedia(): Promise<SplashMedia>;
  reportSplashDone(reason: SplashDoneInput["reason"]): Promise<void>;
  onChatEvent(listener: (event: ChatEvent) => void): () => void;
  onSystemEvent(listener: (event: SystemEvent) => void): () => void;
}
