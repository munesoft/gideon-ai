import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from "electron";
import {
  activateProviderInputSchema, approvalDecisionSchema, chatEventSchema, conversationIdSchema, conversationTransferSchema,
  createConversationInputSchema, discoverProviderModelsInputSchema, IPC_CHANNELS, providerModelDiscoverySchema,
  renameConversationInputSchema, requestIdSchema, saveProviderInputSchema, searchConversationsInputSchema,
  startChatInputSchema, workspaceScopeIdSchema, type ChatEvent, type ProviderConfiguration, type ProviderName, type Workspace,
} from "@shared/contracts";
import type { RuntimeEvent } from "@shared/runtime-protocol";
import { WorkspaceFiles } from "../capabilities/workspace-files";
import { approvalConfirmationMatches } from "../capabilities/approval-confirmation";
import { commandPresetNames, WorkspaceCommandRunner, type CommandPreset } from "../capabilities/workspace-command-runner";
import { WorkspaceGit } from "../capabilities/workspace-git";
import { BrowserCapability } from "../capabilities/browser-capability";
import { ApprovalGrantStore } from "../capabilities/approval-grant-store";
import { redactSensitiveText } from "../security/trace-redaction";
import {
  ActionReceiptRepository, ConversationRepository, MessageRepository, ProviderRepository, WorkspaceScopeRepository,
} from "../data/repositories";
import { AgentRuntimeClient, type AgentRuntimeClientEvent } from "../runtime/agent-runtime-client";
import { SecretVault } from "../security/secret-vault";

type StoredProvider = ProviderConfiguration & { credentialRef: string };
type ActiveRequest = {
  conversationId: string;
  mode: "ask" | "act";
  workspace?: WorkspaceFiles;
  publicWorkspace?: Workspace;
  systemInstruction?: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  provider: StoredProvider;
  attemptedProviderIds: string[];
};
type PendingApproval = {
  requestId: string; conversationId: string; toolName: string; args: Record<string, unknown>;
  signature: string; revision: string; risk: "medium" | "high"; confirmationPhrase?: string;
};

type Dependencies = {
  window: BrowserWindow;
  providers: ProviderRepository;
  conversations: ConversationRepository;
  messages: MessageRepository;
  receipts: ActionReceiptRepository;
  workspaceScopes: WorkspaceScopeRepository;
  vault: SecretVault;
  runtime: AgentRuntimeClient;
  workspaceRecoveryRoot: string;
  browserArtifactRoot: string;
  // Step 5 organization guards: optional policy and quota checks that can only restrict actions.
  guards?: { beforeChat?: () => void; onProviderSave?: (provider: ProviderName) => void };
};

export function registerAppIpc(dependencies: Dependencies): () => void {
  const { window, providers, conversations, messages, receipts, workspaceScopes, vault, runtime, workspaceRecoveryRoot, browserArtifactRoot } = dependencies;
  const activeRequests = new Map<string, ActiveRequest>();
  const pendingApprovals = new Map<string, PendingApproval>();
  const approvedSignatures = new ApprovalGrantStore();
  const commandRunners = new Map<string, WorkspaceCommandRunner>();
  const browser = new BrowserCapability(window, browserArtifactRoot);
  let activeWorkspace: { publicValue: Workspace; files: WorkspaceFiles } | null = null;
  const channels = [
    IPC_CHANNELS.providerGet, IPC_CHANNELS.providersList, IPC_CHANNELS.providerSave, IPC_CHANNELS.providerActivate,
    IPC_CHANNELS.providerModelsDiscover, IPC_CHANNELS.conversationsList,
    IPC_CHANNELS.conversationsArchivedList, IPC_CHANNELS.conversationCreate, IPC_CHANNELS.conversationRename, IPC_CHANNELS.conversationArchive,
    IPC_CHANNELS.conversationUnarchive,
    IPC_CHANNELS.conversationDelete, IPC_CHANNELS.conversationSearch, IPC_CHANNELS.conversationBranch,
    IPC_CHANNELS.conversationExport, IPC_CHANNELS.conversationImport, IPC_CHANNELS.messagesList, IPC_CHANNELS.chatStart,
    IPC_CHANNELS.chatCancel, IPC_CHANNELS.workspaceSelect, IPC_CHANNELS.workspaceScopesList,
    IPC_CHANNELS.workspaceScopeActivate, IPC_CHANNELS.workspaceScopeRevoke,
    IPC_CHANNELS.workspaceUndoLast,
    IPC_CHANNELS.approvalDecide, IPC_CHANNELS.receiptsList,
  ];
  const trusted = (event: IpcMainInvokeEvent): void => {
    if (event.sender.id !== window.webContents.id) throw new Error("Untrusted IPC sender.");
  };

  ipcMain.handle(IPC_CHANNELS.providerGet, (event) => { trusted(event); return publicProvider(providers.getActive()); });
  ipcMain.handle(IPC_CHANNELS.providersList, (event) => { trusted(event); return providers.list().map(publicProvider); });
  ipcMain.handle(IPC_CHANNELS.providerSave, async (event, value: unknown) => {
    trusted(event);
    const input = saveProviderInputSchema.parse(value);
    dependencies.guards?.onProviderSave?.(input.provider);
    const existing = providers.getActive();
    const reference = input.apiKey ? `provider:${randomUUID()}` : existing?.provider === input.provider ? existing.credentialRef : undefined;
    if (!reference) throw new Error("An API key is required for the first provider configuration.");
    const apiKey = input.apiKey ?? vault.get(reference);
    if (apiKey === null) throw new Error("The provider credential is unavailable. Enter it again.");
    if (input.localOnly && input.provider !== "ollama") throw new Error("Local-only mode can only use local providers such as Ollama.");
    await runtime.testProvider({
      name: input.provider, model: input.model, apiKey,
      temperature: 0, maxTokens: 64, timeoutMs: Math.min(input.timeoutMs, 25_000),
    });
    if (input.apiKey) vault.set(reference, input.apiKey);
    return providers.save(input, reference);
  });
  ipcMain.handle(IPC_CHANNELS.providerActivate, (event, value: unknown) => {
    trusted(event);
    return providers.activate(activateProviderInputSchema.parse(value).id);
  });
  ipcMain.handle(IPC_CHANNELS.providerModelsDiscover, async (event, value: unknown) => {
    trusted(event);
    const input = discoverProviderModelsInputSchema.parse(value);
    const active = providers.getActive();
    const apiKey = input.apiKey || (active?.provider === input.provider ? vault.get(active.credentialRef) ?? undefined : undefined);
    return providerModelDiscoverySchema.parse(await discoverProviderModels(input.provider, apiKey));
  });

  ipcMain.handle(IPC_CHANNELS.conversationsList, (event) => { trusted(event); return conversations.list(); });
  ipcMain.handle(IPC_CHANNELS.conversationsArchivedList, (event) => { trusted(event); return conversations.listArchived(); });
  ipcMain.handle(IPC_CHANNELS.conversationCreate, (event, value: unknown) => {
    trusted(event); return conversations.create(createConversationInputSchema.parse(value ?? {}).title);
  });
  ipcMain.handle(IPC_CHANNELS.conversationRename, (event, value: unknown) => {
    trusted(event);
    const input = renameConversationInputSchema.parse(value);
    return conversations.rename(input.conversationId, input.title);
  });
  ipcMain.handle(IPC_CHANNELS.conversationArchive, (event, value: unknown) => {
    trusted(event);
    if (!conversations.archive(conversationIdSchema.parse(value).conversationId)) throw new Error("Conversation not found.");
  });
  ipcMain.handle(IPC_CHANNELS.conversationUnarchive, (event, value: unknown) => {
    trusted(event);
    return conversations.unarchive(conversationIdSchema.parse(value).conversationId);
  });
  ipcMain.handle(IPC_CHANNELS.conversationDelete, (event, value: unknown) => {
    trusted(event);
    if (!conversations.delete(conversationIdSchema.parse(value).conversationId)) throw new Error("Conversation not found.");
  });
  ipcMain.handle(IPC_CHANNELS.conversationSearch, (event, value: unknown) => {
    trusted(event);
    return conversations.search(searchConversationsInputSchema.parse(value).query);
  });
  ipcMain.handle(IPC_CHANNELS.conversationBranch, (event, value: unknown) => {
    trusted(event);
    const sourceId = conversationIdSchema.parse(value).conversationId;
    const source = conversations.get(sourceId);
    if (!source) throw new Error("Conversation not found.");
    const branch = conversations.create(`${source.title} branch`, source.id);
    try {
      for (const message of messages.list(source.id)) {
        messages.create({ conversationId: branch.id, role: message.role, content: message.content, status: message.status });
      }
      return branch;
    } catch (error) {
      conversations.delete(branch.id);
      throw error;
    }
  });
  ipcMain.handle(IPC_CHANNELS.conversationExport, async (event, value: unknown) => {
    trusted(event);
    const id = conversationIdSchema.parse(value).conversationId;
    const conversation = conversations.get(id);
    if (!conversation) throw new Error("Conversation not found.");
    const result = await dialog.showSaveDialog(window, {
      title: "Export Gideon conversation",
      defaultPath: `${safeFilename(conversation.title)}.gideon.json`,
      filters: [{ name: "Gideon conversation", extensions: ["json"] }],
    });
    if (result.canceled || !result.filePath) return false;
    const transfer = conversationTransferSchema.parse({
      format: "gideon-conversation", version: 1, exportedAt: new Date().toISOString(),
      conversation: { title: conversation.title },
      messages: messages.list(id).map(({ role, content, status }) => ({ role, content, status })),
    });
    const temporary = `${result.filePath}.tmp`;
    writeFileSync(temporary, JSON.stringify(transfer, null, 2), { encoding: "utf8", mode: 0o600 });
    renameSync(temporary, result.filePath);
    return true;
  });
  ipcMain.handle(IPC_CHANNELS.conversationImport, async (event) => {
    trusted(event);
    const result = await dialog.showOpenDialog(window, {
      title: "Import Gideon conversation", properties: ["openFile"],
      filters: [{ name: "Gideon conversation", extensions: ["json"] }],
    });
    const path = result.filePaths[0];
    if (result.canceled || !path) return null;
    if (statSync(path).size > 20 * 1_048_576) throw new Error("Conversation imports are limited to 20 MB.");
    const transfer = conversationTransferSchema.parse(JSON.parse(readFileSync(path, "utf8")) as unknown);
    const imported = conversations.create(transfer.conversation.title);
    try {
      for (const message of transfer.messages) messages.create({ conversationId: imported.id, ...message });
      return imported;
    } catch (error) {
      conversations.delete(imported.id);
      throw error;
    }
  });
  ipcMain.handle(IPC_CHANNELS.messagesList, (event, value: unknown) => {
    trusted(event); return messages.list(conversationIdSchema.parse(value).conversationId);
  });
  ipcMain.handle(IPC_CHANNELS.receiptsList, (event, value: unknown) => {
    trusted(event); return receipts.list(conversationIdSchema.parse(value).conversationId);
  });

  ipcMain.handle(IPC_CHANNELS.workspaceSelect, async (event) => {
    trusted(event);
    const result = await dialog.showOpenDialog(window, { title: "Choose Gideon's workspace", properties: ["openDirectory", "createDirectory"] });
    const path = result.filePaths[0];
    if (result.canceled || !path) return null;
    const candidate = new WorkspaceFiles(path, workspaceRecoveryRoot);
    const publicValue = workspaceScopes.grant(candidate.root, basename(candidate.root));
    const files = new WorkspaceFiles(candidate.root, resolve(workspaceRecoveryRoot, publicValue.id));
    activeWorkspace = { publicValue, files };
    return publicValue;
  });
  ipcMain.handle(IPC_CHANNELS.workspaceScopesList, (event) => {
    trusted(event);
    return workspaceScopes.list();
  });
  ipcMain.handle(IPC_CHANNELS.workspaceScopeActivate, (event, value: unknown) => {
    trusted(event);
    const { id } = workspaceScopeIdSchema.parse(value);
    const scope = workspaceScopes.get(id);
    if (!scope) throw new Error("Workspace scope not found.");
    const files = new WorkspaceFiles(scope.path, resolve(workspaceRecoveryRoot, scope.id));
    const publicValue = workspaceScopes.touch(id);
    activeWorkspace = { publicValue, files };
    return publicValue;
  });
  ipcMain.handle(IPC_CHANNELS.workspaceScopeRevoke, (event, value: unknown) => {
    trusted(event);
    const { id } = workspaceScopeIdSchema.parse(value);
    if (!workspaceScopes.revoke(id)) throw new Error("Workspace scope not found.");
    if (activeWorkspace?.publicValue.id === id) activeWorkspace = null;
  });
  ipcMain.handle(IPC_CHANNELS.workspaceUndoLast, (event, value: unknown) => {
    trusted(event);
    const { conversationId } = conversationIdSchema.parse(value);
    if (!conversations.get(conversationId)) throw new Error("Conversation not found.");
    if (!activeWorkspace) throw new Error("Choose and activate a workspace before undoing a change.");
    const requestId = randomUUID();
    try {
      const result = activeWorkspace.files.undoLastChange();
      return receipts.create({ conversationId, requestId, toolName: "undo_workspace_change", risk: "medium", status: "completed", summary: `Undid ${result.kind} for ${result.path}` });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Workspace undo failed.";
      receipts.create({ conversationId, requestId, toolName: "undo_workspace_change", risk: "medium", status: "failed", summary: `Undo failed: ${message}` });
      throw new Error(message);
    }
  });

  ipcMain.handle(IPC_CHANNELS.chatStart, (event, value: unknown) => {
    trusted(event);
    const input = startChatInputSchema.parse(value);
    dependencies.guards?.beforeChat?.();
    if (!conversations.get(input.conversationId)) throw new Error("Conversation not found.");
    if (input.mode === "act" && !activeWorkspace) throw new Error("Choose a workspace before using Act mode.");
    const provider = selectProvider(providers.list());
    if (!provider) throw new Error("Configure an available model provider before starting a chat.");
    messages.create({ conversationId: input.conversationId, role: "user", content: input.content, status: "complete" });
    conversations.touch(input.conversationId);
    const requestMessages = messages.list(input.conversationId).map(({ role, content }) => ({ role, content }));
    const requestId = randomUUID();
    activeRequests.set(requestId, {
      conversationId: input.conversationId, mode: input.mode, workspace: activeWorkspace?.files,
      publicWorkspace: input.mode === "act" ? activeWorkspace?.publicValue : undefined,
      systemInstruction: input.systemInstruction, messages: requestMessages, provider, attemptedProviderIds: [provider.id],
    });
    sendRuntimeChat(runtime, requestId, input.mode, input.mode === "act" ? activeWorkspace?.publicValue : undefined, provider, requestMessages, vault, input.systemInstruction);
    return { requestId };
  });

  ipcMain.handle(IPC_CHANNELS.chatCancel, (event, value: unknown) => {
    trusted(event);
    const { requestId } = requestIdSchema.parse(value);
    const request = activeRequests.get(requestId);
    runtime.cancel(requestId);
    commandRunners.get(requestId)?.cancel();
    commandRunners.delete(requestId);
    browser.cancel();
    activeRequests.delete(requestId);
    for (const [approvalId, approval] of pendingApprovals) if (approval.requestId === requestId) {
      pendingApprovals.delete(approvalId);
      const receipt = receipts.create({ conversationId: approval.conversationId, requestId, toolName: approval.toolName,
        risk: approval.risk, status: "denied", summary: `Cancelled ${safeToolSummary(approval.toolName, approval.args)}` });
      send(window, { type: "tool_completed", requestId, conversationId: approval.conversationId, receipt });
    }
    approvedSignatures.revokeRequest(requestId);
    if (request) send(window, { type: "cancelled", requestId, conversationId: request.conversationId });
  });

  ipcMain.handle(IPC_CHANNELS.approvalDecide, (event, value: unknown) => {
    trusted(event);
    const input = approvalDecisionSchema.parse(value);
    const approval = pendingApprovals.get(input.approvalId);
    if (!approval) throw new Error("This approval is no longer active.");
    if (input.decision === "approve" && !approvalConfirmationMatches(approval.confirmationPhrase, input.confirmation)) {
      pendingApprovals.delete(input.approvalId);
      runtime.decideApproval(input.approvalId, false);
      const receipt = receipts.create({ conversationId: approval.conversationId, requestId: approval.requestId, toolName: approval.toolName,
        risk: approval.risk, status: "failed", summary: `Typed confirmation mismatch blocked ${safeToolSummary(approval.toolName, approval.args)}` });
      send(window, { type: "tool_completed", requestId: approval.requestId, conversationId: approval.conversationId, receipt });
      throw new Error("The typed confirmation did not match the protected path.");
    }
    pendingApprovals.delete(input.approvalId);
    if (input.decision === "approve") approvedSignatures.grant(approval.signature, approval.revision);
    else {
      const receipt = receipts.create({
        conversationId: approval.conversationId, requestId: approval.requestId, toolName: approval.toolName,
        risk: approval.risk, status: "denied", summary: `Denied ${toolSummary(approval.toolName, approval.args)}`,
      });
      send(window, { type: "tool_completed", requestId: approval.requestId, conversationId: approval.conversationId, receipt });
    }
    runtime.decideApproval(input.approvalId, input.decision === "approve");
  });

  const detachRuntime = runtime.onEvent((runtimeEvent) => {
    handleRuntimeEvent(runtimeEvent, { window, activeRequests, pendingApprovals, approvedSignatures, commandRunners, browser, conversations, messages, receipts, runtime, providers, vault });
  });

  return () => { detachRuntime(); browser.dispose(); for (const channel of channels) ipcMain.removeHandler(channel); };
}

type RuntimeContext = {
  window: BrowserWindow;
  activeRequests: Map<string, ActiveRequest>;
  pendingApprovals: Map<string, PendingApproval>;
  approvedSignatures: ApprovalGrantStore;
  commandRunners: Map<string, WorkspaceCommandRunner>;
  browser: BrowserCapability;
  conversations: ConversationRepository;
  messages: MessageRepository;
  receipts: ActionReceiptRepository;
  runtime: AgentRuntimeClient;
  providers: ProviderRepository;
  vault: SecretVault;
};

function handleRuntimeEvent(event: AgentRuntimeClientEvent, context: RuntimeContext): void {
  if (event.type === "runtime-recovered") {
    send(context.window, { type: "runtime_recovered" });
    return;
  }
  if (event.type === "runtime-crashed") {
    failRuntimeRequests(event.requestIds, "The agent runtime stopped unexpectedly. Gideon restarted it; retry this request.", context);
    send(context.window, { type: "runtime_restarting", attempt: event.attempt, retryInMs: event.retryInMs });
    return;
  }
  if (event.type === "runtime-unavailable") {
    failRuntimeRequests(event.requestIds, "The agent runtime could not recover safely. Reload Gideon before retrying.", context);
    send(context.window, { type: "runtime_unavailable" });
    return;
  }
  if (event.type === "ready") return;
  const request = context.activeRequests.get(event.requestId);
  if (!request) return;
  const base = { requestId: event.requestId, conversationId: request.conversationId };
  if (event.type === "started" || event.type === "delta") { send(context.window, { ...event, ...base }); return; }
  if (event.type === "approval-request") { handleApprovalRequest(event, request, context); return; }
  if (event.type === "tool-execute") { void handleToolExecution(event, request, context); return; }
  if (event.type === "completed") {
    context.activeRequests.delete(event.requestId);
    context.providers.markSuccess(request.provider.id);
    const message = context.messages.create({ conversationId: request.conversationId, role: "assistant", content: event.content, status: "complete" });
    context.conversations.touch(request.conversationId);
    send(context.window, { type: "completed", ...base, message });
    send(context.window, usageReport(event.requestId, request.conversationId, request.provider, request.messages, event.content));
  } else if (event.type === "failed") {
    context.providers.markFailure(request.provider.id);
    const fallback = selectProvider(context.providers.list(), request.attemptedProviderIds, request.provider.localOnly);
    if (fallback) {
      request.provider = fallback;
      request.attemptedProviderIds.push(fallback.id);
      send(context.window, { type: "provider_fallback", ...base, provider: fallback.provider, model: fallback.model });
      try {
        sendRuntimeChat(context.runtime, event.requestId, request.mode, request.publicWorkspace, fallback, request.messages, context.vault, request.systemInstruction);
      } catch (error) {
        context.activeRequests.delete(event.requestId);
        const message = error instanceof Error ? error.message : event.error;
        context.messages.create({ conversationId: request.conversationId, role: "assistant", content: message, status: "failed" });
        send(context.window, { type: "failed", ...base, error: message });
      }
      return;
    }
    context.activeRequests.delete(event.requestId);
    context.messages.create({ conversationId: request.conversationId, role: "assistant", content: event.error, status: "failed" });
    send(context.window, { type: "failed", ...base, error: event.error });
  } else {
    context.activeRequests.delete(event.requestId);
    send(context.window, { type: "cancelled", ...base });
  }
}

function failRuntimeRequests(requestIds: string[], message: string, context: RuntimeContext): void {
  for (const requestId of requestIds) {
    const request = context.activeRequests.get(requestId);
    if (!request) continue;
    context.activeRequests.delete(requestId);
    context.messages.create({
      conversationId: request.conversationId,
      role: "assistant",
      content: message,
      status: "failed",
    });
    for (const [approvalId, approval] of context.pendingApprovals) if (approval.requestId === requestId) {
      context.pendingApprovals.delete(approvalId);
      const receipt = context.receipts.create({ conversationId: approval.conversationId, requestId, toolName: approval.toolName,
        risk: approval.risk, status: "failed", summary: `Runtime stopped before ${safeToolSummary(approval.toolName, approval.args)}` });
      send(context.window, { type: "tool_completed", requestId, conversationId: approval.conversationId, receipt });
    }
    context.approvedSignatures.revokeRequest(requestId);
    send(context.window, { type: "failed", requestId, conversationId: request.conversationId, error: message });
  }
}

function handleApprovalRequest(
  event: Extract<RuntimeEvent, { type: "approval-request" }>,
  request: ActiveRequest,
  context: RuntimeContext,
): void {
  const approvedTools = new Set(["write_workspace_file", "create_workspace_directory", "rename_workspace_path", "delete_workspace_path", "run_workspace_command", "git_add", "git_commit", "git_push", "browser_navigate", "browser_submit_form"]);
  if (!request.workspace || !approvedTools.has(event.toolName)) {
    const receipt = context.receipts.create({ conversationId: request.conversationId, requestId: event.requestId, toolName: event.toolName,
      risk: toolRisk(event.toolName), status: "failed", summary: `Blocked unapproved capability request: ${event.toolName}` });
    send(context.window, { type: "tool_completed", requestId: event.requestId, conversationId: request.conversationId, receipt });
    context.runtime.decideApproval(event.approvalId, false);
    return;
  }
  try {
    if (event.toolName === "run_workspace_command") {
      const preset = requiredPreset(event.args);
      const command = new WorkspaceCommandRunner(request.workspace.root).preview(preset);
      const signature = toolSignature(event.requestId, event.toolName, event.args);
      context.pendingApprovals.set(event.approvalId, {
        requestId: event.requestId, conversationId: request.conversationId, toolName: event.toolName,
        args: event.args, signature, revision: command.revision, risk: "medium",
      });
      send(context.window, {
        type: "approval_requested", requestId: event.requestId, conversationId: request.conversationId,
        approval: {
          id: event.approvalId, toolName: event.toolName, risk: "medium", summary: `Run ${preset} preset`, relativePath: ".",
          diff: `Command: ${command.displayCommand}\nDirectory: ${command.workingDirectory}\nEnvironment changes: none\nRisk: ${command.risk}\nPackage script: ${command.script}`,
        },
      });
      return;
    }
    if (["git_add", "git_commit", "git_push"].includes(event.toolName)) {
      const git = new WorkspaceGit(request.workspace.root);
      const preview = event.toolName === "git_add"
        ? git.previewAdd(requiredStringArray(event.args, "paths"))
        : event.toolName === "git_commit"
          ? git.previewCommit(requiredString(event.args, "message"))
          : git.previewPush(requiredString(event.args, "remote"), requiredString(event.args, "branch"));
      const signature = toolSignature(event.requestId, event.toolName, event.args), risk = toolRisk(event.toolName);
      if (risk === "low") throw new Error("Git mutations must require approval.");
      context.pendingApprovals.set(event.approvalId, {
        requestId: event.requestId, conversationId: request.conversationId, toolName: event.toolName, args: event.args,
        signature, revision: preview.revision, risk, confirmationPhrase: preview.confirmationPhrase,
      });
      send(context.window, { type: "approval_requested", requestId: event.requestId, conversationId: request.conversationId,
        approval: { id: event.approvalId, toolName: event.toolName, risk, summary: preview.summary, relativePath: ".", diff: preview.diff, confirmationPhrase: preview.confirmationPhrase } });
      return;
    }
    if (event.toolName === "browser_navigate" || event.toolName === "browser_submit_form") {
      const preview = event.toolName === "browser_navigate"
        ? context.browser.previewNavigation(requiredString(event.args, "url"))
        : context.browser.previewSubmission(requiredRecord(event.args, "fields"), requiredString(event.args, "submitSelector"));
      const signature = toolSignature(event.requestId, event.toolName, event.args), risk = toolRisk(event.toolName);
      if (risk === "low") throw new Error("Browser side effects must require approval.");
      context.pendingApprovals.set(event.approvalId, {
        requestId: event.requestId, conversationId: request.conversationId, toolName: event.toolName, args: event.args,
        signature, revision: preview.revision, risk, confirmationPhrase: preview.confirmationPhrase,
      });
      send(context.window, { type: "approval_requested", requestId: event.requestId, conversationId: request.conversationId,
        approval: { id: event.approvalId, toolName: event.toolName, risk, summary: preview.summary, relativePath: "browser", diff: preview.diff, confirmationPhrase: preview.confirmationPhrase } });
      return;
    }
    const path = requiredString(event.args, "path");
    const preview = event.toolName === "write_workspace_file"
      ? request.workspace.previewWrite(path, requiredString(event.args, "content"))
      : event.toolName === "create_workspace_directory"
        ? request.workspace.previewCreateDirectory(path)
        : event.toolName === "rename_workspace_path"
          ? request.workspace.previewRename(path, requiredString(event.args, "destination"))
          : request.workspace.previewDelete(path);
    const risk = toolRisk(event.toolName);
    if (risk === "low") throw new Error("Low-risk tools must not request mutation approval.");
    const confirmationPhrase = "confirmationPhrase" in preview ? preview.confirmationPhrase : undefined;
    const signature = toolSignature(event.requestId, event.toolName, event.args);
    context.pendingApprovals.set(event.approvalId, {
      requestId: event.requestId, conversationId: request.conversationId,
      toolName: event.toolName, args: event.args, signature, revision: preview.revision, risk,
      confirmationPhrase,
    });
    send(context.window, {
      type: "approval_requested", requestId: event.requestId, conversationId: request.conversationId,
      approval: {
        id: event.approvalId, toolName: event.toolName, risk, summary: preview.summary,
        relativePath: preview.path, diff: preview.diff,
        before: "before" in preview ? preview.before : undefined,
        after: "after" in preview ? preview.after : undefined,
        confirmationPhrase,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Approval preview failed.";
    const receipt = context.receipts.create({ conversationId: request.conversationId, requestId: event.requestId, toolName: event.toolName,
      risk: toolRisk(event.toolName), status: "failed", summary: `Approval preview failed for ${event.toolName}: ${message}` });
    send(context.window, { type: "tool_completed", requestId: event.requestId, conversationId: request.conversationId, receipt });
    context.runtime.decideApproval(event.approvalId, false);
  }
}

async function handleToolExecution(
  event: Extract<RuntimeEvent, { type: "tool-execute" }>,
  request: ActiveRequest,
  context: RuntimeContext,
): Promise<void> {
  if (!request.workspace) {
    const receipt = context.receipts.create({ conversationId: request.conversationId, requestId: event.requestId, toolName: event.toolName,
      risk: toolRisk(event.toolName), status: "failed", summary: "Blocked tool execution without an active workspace scope." });
    context.runtime.sendToolError(event.toolCallId, "No approved workspace is active.");
    send(context.window, { type: "tool_completed", requestId: event.requestId, conversationId: request.conversationId, receipt }); return;
  }
  const risk = toolRisk(event.toolName);
  const signature = toolSignature(event.requestId, event.toolName, event.args);
  const expectedRevision = risk === "low" ? undefined : context.approvedSignatures.consume(signature);
  if (risk !== "low") {
    if (expectedRevision === undefined) {
      const receipt = context.receipts.create({ conversationId: request.conversationId, requestId: event.requestId, toolName: event.toolName,
        risk, status: "failed", summary: `Blocked approval replay or argument mismatch for ${event.toolName}.` });
      context.runtime.sendToolError(event.toolCallId, "The action did not match an unused approval.");
      send(context.window, { type: "tool_completed", requestId: event.requestId, conversationId: request.conversationId, receipt });
      return;
    }
  }
  const summary = toolSummary(event.toolName, event.args);
  send(context.window, { type: "tool_started", requestId: event.requestId, conversationId: request.conversationId, toolName: event.toolName, summary });
  let commandReceipt: { exitCode: number; durationMs: number; changedFiles: string[]; outputTruncated: boolean } | undefined;
  try {
    let result: unknown;
    if (event.toolName === "list_workspace_files") result = request.workspace.listFiles(optionalString(event.args, "path") ?? ".");
    else if (event.toolName === "read_workspace_file") result = request.workspace.readFile(requiredString(event.args, "path"));
    else if (event.toolName === "search_workspace_files") result = request.workspace.searchFiles(
      requiredString(event.args, "query"), optionalSearchMode(event.args), optionalString(event.args, "path") ?? ".",
    );
    else if (event.toolName === "git_status") result = new WorkspaceGit(request.workspace.root).status();
    else if (event.toolName === "git_diff") result = new WorkspaceGit(request.workspace.root).diff(optionalString(event.args, "path"), event.args.staged === true);
    else if (event.toolName === "git_log") result = new WorkspaceGit(request.workspace.root).log(optionalNumber(event.args, "count") ?? 20);
    else if (event.toolName === "git_branches") result = new WorkspaceGit(request.workspace.root).branches();
    else if (event.toolName === "browser_capture") result = await context.browser.capture();
    else if (event.toolName === "write_workspace_file") result = request.workspace.writeFile(
      requiredString(event.args, "path"), requiredString(event.args, "content"), expectedRevision,
    );
    else if (event.toolName === "create_workspace_directory") result = request.workspace.createDirectory(requiredString(event.args, "path"), expectedRevision);
    else if (event.toolName === "rename_workspace_path") result = request.workspace.renamePath(
      requiredString(event.args, "path"), requiredString(event.args, "destination"), expectedRevision,
    );
    else if (event.toolName === "delete_workspace_path") result = request.workspace.deletePath(requiredString(event.args, "path"), expectedRevision);
    else if (event.toolName === "git_add") result = new WorkspaceGit(request.workspace.root).add(requiredStringArray(event.args, "paths"), expectedRevision ?? "");
    else if (event.toolName === "git_commit") result = new WorkspaceGit(request.workspace.root).commit(requiredString(event.args, "message"), expectedRevision ?? "");
    else if (event.toolName === "git_push") result = new WorkspaceGit(request.workspace.root).push(
      requiredString(event.args, "remote"), requiredString(event.args, "branch"), expectedRevision ?? "",
    );
    else if (event.toolName === "browser_navigate") result = await context.browser.navigate(requiredString(event.args, "url"), expectedRevision ?? "");
    else if (event.toolName === "browser_submit_form") result = await context.browser.submit(
      requiredRecord(event.args, "fields"), requiredString(event.args, "submitSelector"), expectedRevision ?? "",
    );
    else if (event.toolName === "run_workspace_command") {
      const runner = new WorkspaceCommandRunner(request.workspace.root);
      const preview = runner.preview(requiredPreset(event.args));
      if (preview.revision !== expectedRevision) throw new Error("The package script changed after approval.");
      context.commandRunners.set(event.requestId, runner);
      const commandResult = await runner.run(preview, { onOutput: (stream, content) => {
        for (let offset = 0; offset < content.length; offset += 16_384) {
          send(context.window, { type: "tool_output", requestId: event.requestId, conversationId: request.conversationId, stream, content: redactSensitiveText(content.slice(offset, offset + 16_384), 16_384) });
        }
      } });
      context.commandRunners.delete(event.requestId);
      result = { ...commandResult, stdout: redactSensitiveText(commandResult.stdout, 256 * 1024), stderr: redactSensitiveText(commandResult.stderr, 256 * 1024) };
      commandReceipt = commandResult;
      if (commandResult.exitCode !== 0) throw new Error(`The ${commandResult.preset} preset exited with code ${commandResult.exitCode}.`);
    }
    else throw new Error("The requested tool is not allowlisted.");
    const receipt = context.receipts.create({
      conversationId: request.conversationId, requestId: event.requestId, toolName: event.toolName,
      risk, status: "completed", summary,
      exitCode: commandReceipt?.exitCode, durationMs: commandReceipt?.durationMs,
      changedFiles: commandReceipt?.changedFiles, outputTruncated: commandReceipt?.outputTruncated,
    });
    context.runtime.sendToolResult(event.toolCallId, result);
    send(context.window, { type: "tool_completed", requestId: event.requestId, conversationId: request.conversationId, receipt });
  } catch (error) {
    context.commandRunners.delete(event.requestId);
    const message = redactSensitiveText(error instanceof Error ? error.message : "Workspace tool failed.", 2_000);
    const receipt = context.receipts.create({
      conversationId: request.conversationId, requestId: event.requestId, toolName: event.toolName,
      risk, status: "failed", summary: `${summary}: ${message}`,
      exitCode: commandReceipt?.exitCode, durationMs: commandReceipt?.durationMs,
      changedFiles: commandReceipt?.changedFiles, outputTruncated: commandReceipt?.outputTruncated,
    });
    context.runtime.sendToolError(event.toolCallId, message);
    send(context.window, { type: "tool_completed", requestId: event.requestId, conversationId: request.conversationId, receipt });
  }
}

function requiredString(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== "string" || !value.length) throw new Error(`${key} must be a non-empty string.`);
  return value;
}
function optionalString(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  return typeof value === "string" && value.length ? value : undefined;
}
function requiredStringArray(args: Record<string, unknown>, key: string): string[] {
  const value = args[key];
  if (!Array.isArray(value) || !value.length || value.length > 100 || value.some((item) => typeof item !== "string" || !item.length)) {
    throw new Error(`${key} must contain 1 to 100 non-empty strings.`);
  }
  return value as string[];
}
function requiredRecord(args: Record<string, unknown>, key: string): Record<string, unknown> {
  const value = args[key];
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${key} must be an object.`);
  return value as Record<string, unknown>;
}
function optionalNumber(args: Record<string, unknown>, key: string): number | undefined { return typeof args[key] === "number" ? args[key] : undefined; }
function optionalSearchMode(args: Record<string, unknown>): "literal" | "regex" {
  return args.mode === "regex" ? "regex" : "literal";
}
function requiredPreset(args: Record<string, unknown>): CommandPreset {
  const value = requiredString(args, "preset");
  if (!commandPresetNames.includes(value as CommandPreset)) throw new Error("Only test, lint, typecheck, and build presets are allowlisted.");
  return value as CommandPreset;
}
function toolSignature(requestId: string, toolName: string, args: Record<string, unknown>): string {
  return `${requestId}:${toolName}:${JSON.stringify(args)}`;
}
function toolRisk(toolName: string): "low" | "medium" | "high" {
  if (toolName === "delete_workspace_path" || toolName === "git_push" || toolName === "browser_submit_form") return "high";
  if (["write_workspace_file", "create_workspace_directory", "rename_workspace_path"].includes(toolName)) return "medium";
  if (toolName === "run_workspace_command") return "medium";
  if (toolName === "git_add" || toolName === "git_commit") return "medium";
  if (toolName === "browser_navigate") return "medium";
  return "low";
}
function toolSummary(toolName: string, args: Record<string, unknown>): string {
  const path = optionalString(args, "path") ?? ".";
  if (toolName === "list_workspace_files") return `Listed files in ${path}`;
  if (toolName === "read_workspace_file") return `Read ${path}`;
  if (toolName === "search_workspace_files") return `Searched files in ${path}`;
  if (toolName === "write_workspace_file") return `Wrote ${path}`;
  if (toolName === "create_workspace_directory") return `Created directory ${path}`;
  if (toolName === "rename_workspace_path") return `Renamed ${path} to ${optionalString(args, "destination") ?? "unknown"}`;
  if (toolName === "delete_workspace_path") return `Moved ${path} to recovery storage`;
  if (toolName === "run_workspace_command") return `Ran ${optionalString(args, "preset") ?? "development"} preset`;
  if (toolName === "git_status") return "Inspected Git status";
  if (toolName === "git_diff") return `Inspected ${args.staged === true ? "staged" : "unstaged"} Git diff`;
  if (toolName === "git_log") return "Inspected Git log";
  if (toolName === "git_branches") return "Inspected Git branches";
  if (toolName === "git_add") return `Staged ${requiredStringArray(args, "paths").join(", ")}`;
  if (toolName === "git_commit") return "Committed approved staged changes";
  if (toolName === "git_push") return `Pushed HEAD to ${optionalString(args, "remote") ?? "remote"}/${optionalString(args, "branch") ?? "branch"}`;
  if (toolName === "browser_navigate") return "Navigated approved browser domain";
  if (toolName === "browser_capture") return "Captured approved page text and screenshot";
  if (toolName === "browser_submit_form") return "Submitted approved browser form";
  return `Ran ${toolName}`;
}
function safeToolSummary(toolName: string, args: Record<string, unknown>): string { try { return toolSummary(toolName, args); } catch { return toolName; } }

// Step 4 observability/notification tap: observes the already-validated chat event stream without
// changing its behavior. Set from main/index.ts; failures in the observer never affect delivery.
let chatEventObserver: ((event: ChatEvent) => void) | null = null;
export function setChatEventObserver(observer: ((event: ChatEvent) => void) | null): void { chatEventObserver = observer; }

function send(window: BrowserWindow, event: ChatEvent): void {
  const parsed = chatEventSchema.parse(event);
  try { chatEventObserver?.(parsed); } catch { /* Observability must never break the chat stream. */ }
  if (!window.isDestroyed()) window.webContents.send(IPC_CHANNELS.chatEvent, parsed);
}

function sendRuntimeChat(
  runtime: AgentRuntimeClient,
  requestId: string,
  mode: "ask" | "act",
  workspace: Workspace | undefined,
  provider: StoredProvider,
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  vault: SecretVault,
  systemInstruction?: string,
): void {
  const apiKey = vault.get(provider.credentialRef);
  if (apiKey === null) throw new Error("The provider credential is unavailable. Save it again in Settings.");
  runtime.sendChat({
    type: "chat", requestId, mode, workspace,
    provider: {
      name: provider.provider, model: provider.model, apiKey,
      temperature: provider.temperature, maxTokens: provider.maxTokens, timeoutMs: provider.timeoutMs,
    },
    messages,
    systemInstruction,
  });
}

function selectProvider(providers: StoredProvider[], attemptedProviderIds: string[] = [], forceLocal = false): StoredProvider | null {
  const now = Date.now();
  const available = providers.filter((provider) => {
    if (attemptedProviderIds.includes(provider.id)) return false;
    if ((forceLocal || provider.localOnly) && provider.provider !== "ollama") return false;
    if (provider.circuitOpenUntil && Date.parse(provider.circuitOpenUntil) > now) return false;
    return true;
  });
  return available.find((provider) => provider.localOnly)
    ?? available.find((provider) => provider.provider === "ollama")
    ?? available[0]
    ?? null;
}

function usageReport(
  requestId: string,
  conversationId: string,
  provider: StoredProvider,
  inputMessages: Array<{ content: string }>,
  output: string,
): ChatEvent {
  const inputTokens = estimateTokens(inputMessages.map((message) => message.content).join("\n"));
  const outputTokens = estimateTokens(output);
  return {
    type: "usage_report", requestId, conversationId, provider: provider.provider, model: provider.model,
    inputTokens, outputTokens, estimatedCostUsd: estimateCost(provider.provider, inputTokens, outputTokens),
  };
}

function estimateTokens(content: string): number {
  return Math.max(1, Math.ceil(content.length / 4));
}

function estimateCost(provider: ProviderName, inputTokens: number, outputTokens: number): number {
  const perMillion: Partial<Record<ProviderName, { input: number; output: number }>> = {
    openai: { input: 0.4, output: 1.6 },
    claude: { input: 3, output: 15 },
    gemini: { input: 0.35, output: 1.05 },
    mistral: { input: 0.2, output: 0.6 },
    openrouter: { input: 0.5, output: 1.5 },
    ollama: { input: 0, output: 0 },
  };
  const price = perMillion[provider] ?? { input: 0, output: 0 };
  return Number((((inputTokens / 1_000_000) * price.input) + ((outputTokens / 1_000_000) * price.output)).toFixed(6));
}

async function discoverProviderModels(provider: ProviderName, apiKey?: string): Promise<{ provider: ProviderName; models: string[]; source: "provider" | "fallback" }> {
  try {
    const models = await fetchProviderModels(provider, apiKey);
    if (models.length) return { provider, models: [...new Set(models)].sort(), source: "provider" };
  } catch {
    // Model discovery is a convenience. Keep failures opaque and use curated defaults.
  }
  return { provider, models: fallbackModels(provider), source: "fallback" };
}

async function fetchProviderModels(provider: ProviderName, apiKey?: string): Promise<string[]> {
  if (provider !== "ollama" && !apiKey) return [];
  if (provider === "openai") {
    const json = await fetchJson("https://api.openai.com/v1/models", { Authorization: `Bearer ${apiKey}` });
    return readModelIds(json, "id");
  }
  if (provider === "claude") {
    const json = await fetchJson("https://api.anthropic.com/v1/models", { "x-api-key": apiKey ?? "", "anthropic-version": "2023-06-01" });
    return readModelIds(json, "id");
  }
  if (provider === "gemini") {
    const json = await fetchJson(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey ?? "")}`, {});
    return readModelIds(json, "name").map((name) => name.replace(/^models\//, ""));
  }
  if (provider === "mistral") {
    const json = await fetchJson("https://api.mistral.ai/v1/models", { Authorization: `Bearer ${apiKey}` });
    return readModelIds(json, "id");
  }
  if (provider === "openrouter") {
    const json = await fetchJson("https://openrouter.ai/api/v1/models", { Authorization: `Bearer ${apiKey}` });
    return readModelIds(json, "id");
  }
  const json = await fetchJson("http://127.0.0.1:11434/api/tags", {});
  return readModelIds(json, "name", "models");
}

async function fetchJson(url: string, headers: Record<string, string>): Promise<unknown> {
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error("Model discovery failed.");
  return response.json() as Promise<unknown>;
}

function readModelIds(json: unknown, key: string, collection = "data"): string[] {
  if (!json || typeof json !== "object") return [];
  const rows = (json as Record<string, unknown>)[collection];
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => {
    if (!row || typeof row !== "object") return null;
    const value = (row as Record<string, unknown>)[key];
    return typeof value === "string" ? value : null;
  }).filter((value): value is string => Boolean(value));
}

function fallbackModels(provider: ProviderName): string[] {
  const defaults: Record<ProviderName, string[]> = {
    openai: ["gpt-4.1-mini", "gpt-4.1", "gpt-4o-mini"],
    claude: ["claude-sonnet-4-5", "claude-3-5-haiku-latest"],
    gemini: ["gemini-2.5-flash", "gemini-2.5-pro"],
    mistral: ["mistral-small-latest", "mistral-large-latest"],
    openrouter: ["openai/gpt-4.1-mini", "anthropic/claude-sonnet-4"],
    ollama: ["llama3.2", "qwen2.5-coder", "mistral"],
  };
  return defaults[provider];
}

function publicProvider(provider: ReturnType<ProviderRepository["getActive"]>): ProviderConfiguration | null {
  if (!provider) return null;
  return {
    id: provider.id, provider: provider.provider, model: provider.model, hasCredential: provider.hasCredential,
    temperature: provider.temperature, maxTokens: provider.maxTokens, timeoutMs: provider.timeoutMs,
    localOnly: provider.localOnly, failureCount: provider.failureCount, circuitOpenUntil: provider.circuitOpenUntil,
    updatedAt: provider.updatedAt,
  };
}
function safeFilename(value: string): string {
  const forbidden = '<>:"/\\|?*';
  const sanitized = [...value].map((character) => character.charCodeAt(0) < 32 || forbidden.includes(character) ? "-" : character).join("");
  return sanitized.trim().slice(0, 80) || "conversation";
}
