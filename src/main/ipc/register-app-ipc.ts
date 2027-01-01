import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from "electron";
import {
  activateProviderInputSchema, approvalDecisionSchema, chatEventSchema, conversationIdSchema, conversationTransferSchema,
  createConversationInputSchema, discoverProviderModelsInputSchema, IPC_CHANNELS, providerConfigurationSchema,
  renameConversationInputSchema, requestIdSchema, saveProviderInputSchema, searchConversationsInputSchema,
  startChatInputSchema, workspaceScopeIdSchema, type ChatEvent,
} from "@shared/contracts";
import type { ChatEngine } from "../agent/chat-engine";
import { memoryContext } from "../agent/memory-context";
import type { ProviderService } from "../agent/provider-service";
import type { WorkspaceSession } from "../agent/workspace-session";
import {
  ActionReceiptRepository, ConversationRepository, MessageRepository, ProviderRepository, WorkspaceScopeRepository,
} from "../data/repositories";
import type { MemoryRepository } from "../data/mission-repositories";

type Dependencies = {
  window: BrowserWindow;
  providers: ProviderRepository;
  providerService: ProviderService;
  conversations: ConversationRepository;
  messages: MessageRepository;
  receipts: ActionReceiptRepository;
  memories: MemoryRepository;
  workspaceScopes: WorkspaceScopeRepository;
  workspaceSession: WorkspaceSession;
  engine: ChatEngine;
  /** Folder triggers only watch approved workspaces, so they restart when the list changes. */
  onWorkspacesChanged(): void;
};

/** Validates every renderer request and hands it to the service that does the work. */
export function registerAppIpc(dependencies: Dependencies): () => void {
  const { window, providers, providerService, conversations, messages, receipts, memories, workspaceScopes, workspaceSession, engine } = dependencies;
  const channels = [
    IPC_CHANNELS.providerGet, IPC_CHANNELS.providersList, IPC_CHANNELS.providerSave, IPC_CHANNELS.providerActivate,
    IPC_CHANNELS.providerDelete, IPC_CHANNELS.providerModelsDiscover, IPC_CHANNELS.conversationsList,
    IPC_CHANNELS.conversationsArchivedList, IPC_CHANNELS.conversationCreate, IPC_CHANNELS.conversationRename, IPC_CHANNELS.conversationArchive,
    IPC_CHANNELS.conversationUnarchive,
    IPC_CHANNELS.conversationDelete, IPC_CHANNELS.conversationSearch, IPC_CHANNELS.conversationBranch,
    IPC_CHANNELS.conversationExport, IPC_CHANNELS.conversationImport, IPC_CHANNELS.messagesList, IPC_CHANNELS.chatStart,
    IPC_CHANNELS.chatCancel, IPC_CHANNELS.workspaceSelect, IPC_CHANNELS.workspaceScopesList,
    IPC_CHANNELS.workspaceScopeActivate, IPC_CHANNELS.workspaceScopeRevoke,
    IPC_CHANNELS.workspaceUndoLast,
    IPC_CHANNELS.approvalDecide, IPC_CHANNELS.approvalsPending, IPC_CHANNELS.receiptsList,
  ];
  const trusted = (event: IpcMainInvokeEvent): void => {
    if (event.sender.id !== window.webContents.id) throw new Error("Untrusted IPC sender.");
  };

  ipcMain.handle(IPC_CHANNELS.providerGet, (event) => {
    trusted(event);
    const active = providers.getActive();
    return active && providerConfigurationSchema.parse(active);
  });
  // Parsing with the public schema drops the credential reference.
  ipcMain.handle(IPC_CHANNELS.providersList, (event) => { trusted(event); return providers.list().map((provider) => providerConfigurationSchema.parse(provider)); });
  ipcMain.handle(IPC_CHANNELS.providerSave, (event, value: unknown) => { trusted(event); return providerService.save(saveProviderInputSchema.parse(value)); });
  ipcMain.handle(IPC_CHANNELS.providerActivate, (event, value: unknown) => { trusted(event); return providerService.activate(activateProviderInputSchema.parse(value).id); });
  ipcMain.handle(IPC_CHANNELS.providerDelete, (event, value: unknown) => { trusted(event); providerService.delete(activateProviderInputSchema.parse(value).id); });
  ipcMain.handle(IPC_CHANNELS.providerModelsDiscover, (event, value: unknown) => { trusted(event); return providerService.discover(discoverProviderModelsInputSchema.parse(value)); });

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
    const { conversationId } = conversationIdSchema.parse(value);
    engine.cancelConversation(conversationId);
    if (!conversations.delete(conversationId)) throw new Error("Conversation not found.");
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
        messages.create({ conversationId: branch.id, role: message.role, content: message.content, status: message.status, attachments: message.attachments });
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
      messages: messages.list(id).map(({ role, content, status, attachments }) => ({ role, content, status, ...(attachments?.length ? { attachments } : {}) })),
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
    if (statSync(path).size > 100 * 1_048_576) throw new Error("Conversation imports are limited to 100 MB.");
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
    const scope = workspaceSession.grant(path);
    dependencies.onWorkspacesChanged();
    return scope;
  });
  ipcMain.handle(IPC_CHANNELS.workspaceScopesList, (event) => {
    trusted(event);
    return workspaceScopes.list();
  });
  ipcMain.handle(IPC_CHANNELS.workspaceScopeActivate, (event, value: unknown) => {
    trusted(event);
    return workspaceSession.activate(workspaceScopeIdSchema.parse(value).id);
  });
  ipcMain.handle(IPC_CHANNELS.workspaceScopeRevoke, (event, value: unknown) => {
    trusted(event);
    workspaceSession.revoke(workspaceScopeIdSchema.parse(value).id);
    dependencies.onWorkspacesChanged();
  });
  ipcMain.handle(IPC_CHANNELS.workspaceUndoLast, (event, value: unknown) => {
    trusted(event);
    const { conversationId } = conversationIdSchema.parse(value);
    if (!conversations.get(conversationId)) throw new Error("Conversation not found.");
    const workspace = workspaceSession.current;
    if (!workspace) throw new Error("Choose and activate a workspace before undoing a change.");
    const requestId = randomUUID();
    try {
      const result = workspace.files.undoLastChange();
      return receipts.create({ conversationId, requestId, toolName: "undo_workspace_change", risk: "medium", status: "completed", summary: `Undid ${result.kind} for ${result.path}` });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Workspace undo failed.";
      receipts.create({ conversationId, requestId, toolName: "undo_workspace_change", risk: "medium", status: "failed", summary: `Undo failed: ${message}` });
      throw new Error(message, { cause: error });
    }
  });

  ipcMain.handle(IPC_CHANNELS.chatStart, (event, value: unknown) => {
    trusted(event);
    const input = startChatInputSchema.parse(value);
    const workspace = input.mode === "act" ? workspaceSession.current : null;
    if (input.mode === "act" && !workspace) throw new Error("Choose a workspace before using Act mode.");
    const { requestId } = engine.start({
      conversationId: input.conversationId, content: input.content, images: input.images, mode: input.mode, workspace, instruction: input.systemInstruction,
      ...(input.useMemory ? { memory: ({ local }) => memoryContext(memories, input.content, { workspaceId: workspace?.scope.id, local }) } : {}),
    });
    return { requestId };
  });
  ipcMain.handle(IPC_CHANNELS.chatCancel, (event, value: unknown) => { trusted(event); engine.cancel(requestIdSchema.parse(value).requestId); });
  ipcMain.handle(IPC_CHANNELS.approvalDecide, (event, value: unknown) => { trusted(event); engine.decide(approvalDecisionSchema.parse(value)); });
  ipcMain.handle(IPC_CHANNELS.approvalsPending, (event) => { trusted(event); return engine.pendingApprovals(); });

  return () => { for (const channel of channels) ipcMain.removeHandler(channel); };
}

// Step 4 observability/notification tap: observes the already-validated chat event stream without
// changing its behavior. Set from main/index.ts; failures in the observer never affect delivery.
let chatEventObserver: ((event: ChatEvent) => void) | null = null;
export function setChatEventObserver(observer: ((event: ChatEvent) => void) | null): void { chatEventObserver = observer; }

export function sendChatEvent(window: BrowserWindow, event: ChatEvent): void {
  const parsed = chatEventSchema.parse(event);
  try { chatEventObserver?.(parsed); } catch { /* Observability must never break the chat stream. */ }
  if (!window.isDestroyed()) window.webContents.send(IPC_CHANNELS.chatEvent, parsed);
}

function safeFilename(value: string): string {
  const forbidden = '<>:"/\\|?*';
  const sanitized = [...value].map((character) => character.charCodeAt(0) < 32 || forbidden.includes(character) ? "-" : character).join("");
  return sanitized.trim().slice(0, 80) || "conversation";
}
