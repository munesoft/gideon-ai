import { randomUUID } from "node:crypto";
import type { ActionReceipt, ChatEvent, ImageAttachment, Message, PendingApprovalEvent } from "@shared/contracts";
import { usageCost, type CostSource } from "@shared/provider-catalog";
import type { RuntimeEvent } from "@shared/runtime-protocol";
import { ApprovalGrantStore } from "../capabilities/approval-grant-store";
import { approvalConfirmationMatches } from "../capabilities/approval-confirmation";
import type { WorkspaceFiles } from "../capabilities/workspace-files";
import type { ActionReceiptRepository, ConversationRepository, MessageRepository, ProviderRepository, StoredProvider } from "../data/repositories";
import type { AgentRuntimeClient, AgentRuntimeClientEvent } from "../runtime/agent-runtime-client";
import { redactSensitiveText } from "../security/trace-redaction";
import type { AgentToolDefinition, ToolBrowser, ToolContext, ToolReceiptDetails } from "./agent-tools";
import { runsLocally, selectProvider, staysLocal } from "./provider-selection";
import { buildSystemPrompt } from "./system-prompt";

export type EngineWorkspace = { name: string; files: WorkspaceFiles };
export type RunLimits = { tokens?: number; costUsd?: number; tools?: number };
export type RunUsage = { inputTokens: number; outputTokens: number; costUsd: number; costSource: CostSource; tools: number };
/** `acted` means an approved action ran, so repeating the run could repeat its effects. */
export type RunOutcome = { status: "completed" | "failed" | "cancelled"; text: string; usage: RunUsage; acted: boolean };
export type Confirmation = { conversationId: string; origin: string; summary: string; detail: string };
export type RunInput = {
  conversationId: string;
  content: string;
  images?: ImageAttachment[];
  mode: "ask" | "act";
  workspace?: EngineWorkspace | null;
  instruction?: string;
  /** Builds the saved-memory section once the provider is known, so private notes only ever reach a local model. */
  memory?: (provider: { local: boolean }) => string;
  /** Names what started a background run, such as a mission. Shown next to its approval requests. */
  origin?: string;
  limits?: RunLimits;
  /** Start on this saved profile instead of the active one, when it still exists. */
  providerId?: string | null;
};

type Run = {
  input: RunInput;
  tools: Map<string, AgentToolDefinition>;
  history: Array<{ role: "user" | "assistant"; content: string; images?: ImageAttachment[] }>;
  memory: string;
  provider: StoredProvider;
  attempted: string[];
  localOnly: boolean;
  /** A change may have been made, so the request must never be resent from the start. */
  acted: boolean;
  partial: string;
  usage: RunUsage;
  allowedForRun: Set<string>;
  abort: AbortController;
  finish(outcome: RunOutcome): void;
};
type PendingApproval = { event: PendingApprovalEvent; args: Record<string, unknown>; revision: string };

export type EngineDependencies = {
  runtime: Pick<AgentRuntimeClient, "sendChat" | "cancel" | "decideApproval" | "sendToolResult" | "sendToolError" | "onEvent">;
  providers: Pick<ProviderRepository, "list" | "getActive" | "markSuccess" | "markFailure">;
  conversations: Pick<ConversationRepository, "get" | "touch">;
  messages: Pick<MessageRepository, "list" | "create">;
  receipts: Pick<ActionReceiptRepository, "create">;
  browser: ToolBrowser;
  credential(reference: string): string | null;
  /** Every tool available right now. The engine narrows the list to what each run may use. */
  tools(): AgentToolDefinition[];
  emit(event: ChatEvent): void;
  /** Organization guards. They can only restrict. */
  beforeRun?(): void;
  providerAllowed?(provider: StoredProvider): boolean;
};

const historyMessages = 200;
const messagesWithImages = 3;
const costRank: Record<CostSource, number> = { local: 0, provider: 1, estimate: 2, unknown: 3 };

/**
 * Owns every model request, whether it came from the chat box, a mission, or an automation. It
 * picks the provider, decides which tools a run gets, shows previews, checks approvals, runs the
 * tools, writes receipts, and adds up usage. The runtime process only talks to the model.
 */
export class ChatEngine {
  private readonly runs = new Map<string, Run>();
  private readonly approvals = new Map<string, PendingApproval>();
  private readonly confirmations = new Map<string, { event: PendingApprovalEvent; resolve(approved: boolean): void }>();
  private readonly grants = new ApprovalGrantStore();
  private readonly detach: () => void;

  constructor(private readonly dependencies: EngineDependencies) {
    this.detach = dependencies.runtime.onEvent((event) => this.onRuntimeEvent(event));
  }

  start(input: RunInput): { requestId: string; outcome: Promise<RunOutcome> } {
    const { conversations, messages, providers } = this.dependencies;
    this.dependencies.beforeRun?.();
    if (!conversations.get(input.conversationId)) throw new Error("Conversation not found.");
    if ([...this.runs.values()].some((run) => run.input.conversationId === input.conversationId)) throw new Error("Gideon is still working in this conversation. Wait for it to finish, or stop it first.");
    const active = (input.providerId ? providers.list().find((profile) => profile.id === input.providerId) : null) ?? providers.getActive();
    if (!active) throw new Error("Configure an available model provider before starting a chat.");
    const allowed = this.dependencies.providerAllowed ?? (() => true);
    const provider = selectProvider(providers.list(), active, { allowed });
    if (!provider) throw new Error("Organization policy does not allow any of the configured model providers.");
    const memory = input.memory?.({ local: runsLocally(provider) }) ?? "";
    this.credentialFor(provider);

    messages.create({
      conversationId: input.conversationId, role: "user", content: input.content, status: "complete",
      ...(input.images?.length ? { attachments: input.images } : {}),
    });
    conversations.touch(input.conversationId);

    const requestId = randomUUID();
    const tools = input.mode === "act" ? this.dependencies.tools().filter((tool) => !tool.needsWorkspace || input.workspace) : [];
    let finish: (outcome: RunOutcome) => void = () => { /* Replaced below. */ };
    const outcome = new Promise<RunOutcome>((resolve) => { finish = resolve; });
    this.runs.set(requestId, {
      input, memory, provider, tools: new Map(tools.map((tool) => [tool.name, tool])), history: toHistory(messages.list(input.conversationId)),
      attempted: [provider.id], localOnly: staysLocal(active) || (Boolean(memory) && runsLocally(provider)),
      acted: false, partial: "", usage: { inputTokens: 0, outputTokens: 0, costUsd: 0, costSource: "local", tools: 0 },
      allowedForRun: new Set(), abort: new AbortController(), finish,
    });
    // Sent on the next tick, so the caller knows the request ID before the first event arrives.
    setImmediate(() => {
      const run = this.runs.get(requestId);
      if (!run) return;
      if (provider.id !== active.id) this.emitFor(requestId, run, { type: "provider_fallback", provider: provider.provider, model: provider.model, reason: "Your active model failed repeatedly and is cooling down." });
      this.dispatch(requestId, run);
    });
    return { requestId, outcome };
  }

  cancel(requestId: string, reason?: string): void {
    const run = this.runs.get(requestId);
    if (!run) return;
    this.dependencies.runtime.cancel(requestId);
    this.closeApprovals(requestId, run, "denied", "Cancelled");
    if (run.partial.trim()) this.saveReply(run, `${run.partial.trimEnd()}\n\n_${reason ?? "Stopped before it finished."}_`, "complete");
    this.end(requestId, run, { status: "cancelled", text: reason ?? run.partial });
    this.emitFor(requestId, run, { type: "cancelled" });
  }

  cancelConversation(conversationId: string): void {
    for (const [requestId, run] of this.runs) if (run.input.conversationId === conversationId) this.cancel(requestId);
  }

  pendingApprovals(): PendingApprovalEvent[] { return [...this.approvals.values(), ...this.confirmations.values()].map(({ event }) => event); }

  /** Asks the user a yes-or-no question on behalf of an automation, using the same approval card. */
  confirm(input: Confirmation, signal?: AbortSignal): Promise<boolean> {
    return new Promise((resolve) => {
      const id = randomUUID();
      const event: PendingApprovalEvent = {
        type: "approval_requested", requestId: randomUUID(), conversationId: input.conversationId,
        approval: { id, toolName: "workflow_approval", risk: "medium", summary: input.summary.slice(0, 500), relativePath: ".", diff: input.detail.slice(0, 60_000), origin: input.origin.slice(0, 200) },
      };
      this.confirmations.set(id, { event, resolve });
      signal?.addEventListener("abort", () => {
        if (!this.confirmations.delete(id)) return;
        this.dependencies.emit({ type: "cancelled", requestId: event.requestId, conversationId: event.conversationId });
        resolve(false);
      }, { once: true });
      this.dependencies.emit(event);
    });
  }

  decide(input: { approvalId: string; decision: "approve" | "deny"; confirmation?: string; allowForRun?: boolean }): void {
    const confirmation = this.confirmations.get(input.approvalId);
    if (confirmation) {
      this.confirmations.delete(input.approvalId);
      const { requestId, conversationId, approval } = confirmation.event, approved = input.decision === "approve";
      const receipt = this.dependencies.receipts.create({
        conversationId, requestId, toolName: approval.toolName, risk: approval.risk, status: approved ? "completed" : "denied",
        summary: `${approved ? "Approved" : "Denied"} ${approval.summary}`,
      });
      this.dependencies.emit({ type: "tool_completed", requestId, conversationId, receipt });
      confirmation.resolve(approved);
      return;
    }
    const pending = this.approvals.get(input.approvalId);
    if (!pending) throw new Error("This approval is no longer active.");
    const { requestId, approval } = pending.event;
    const run = this.runs.get(requestId);
    const tool = run?.tools.get(approval.toolName);
    if (!run || !tool) throw new Error("This approval is no longer active.");
    this.approvals.delete(input.approvalId);
    if (input.decision === "deny") {
      this.receipt(requestId, run, tool, "denied", `Denied ${safeSummary(tool, pending.args)}`);
      this.dependencies.runtime.decideApproval(input.approvalId, false);
      return;
    }
    if (!approvalConfirmationMatches(approval.confirmationPhrase, input.confirmation)) {
      this.receipt(requestId, run, tool, "failed", `Typed confirmation mismatch blocked ${safeSummary(tool, pending.args)}`);
      this.dependencies.runtime.decideApproval(input.approvalId, false, "The user's typed confirmation did not match, so the action was not performed.");
      throw new Error("The typed confirmation did not match the protected path.");
    }
    if (input.allowForRun && tool.canAllowForRun) run.allowedForRun.add(tool.name);
    this.grants.grant(signature(requestId, tool.name, pending.args), pending.revision);
    this.dependencies.runtime.decideApproval(input.approvalId, true);
  }

  dispose(): void {
    this.detach();
    for (const { resolve } of this.confirmations.values()) resolve(false);
    this.confirmations.clear();
    for (const [requestId, run] of [...this.runs]) { run.abort.abort(); this.end(requestId, run, { status: "cancelled", text: "Gideon is closing." }); }
  }

  private dispatch(requestId: string, run: Run): void {
    const { provider, input } = run;
    try {
      this.dependencies.runtime.sendChat({
        type: "chat", requestId, mode: input.mode, messages: run.history,
        provider: {
          name: provider.provider, model: provider.model, baseUrl: provider.baseUrl, apiKey: this.credentialFor(provider),
          temperature: provider.temperature, maxTokens: provider.maxTokens, timeoutMs: provider.timeoutMs,
        },
        systemInstruction: buildSystemPrompt({ mode: input.mode, workspaceName: input.workspace?.name, instruction: input.instruction, memory: run.memory }),
        tools: [...run.tools.values()].map((tool) => ({ name: tool.name, description: tool.description, parameters: tool.parameters, approval: Boolean(tool.preview) })),
      });
    } catch (error) { this.fail(requestId, run, error instanceof Error ? error.message : "Gideon could not start this request."); }
  }

  private credentialFor(provider: StoredProvider): string {
    const apiKey = this.dependencies.credential(provider.credentialRef);
    if (apiKey === null) throw new Error("The provider credential is unavailable. Save it again in Settings.");
    return apiKey;
  }

  private onRuntimeEvent(event: AgentRuntimeClientEvent): void {
    const { emit } = this.dependencies;
    if (event.type === "runtime-recovered") { emit({ type: "runtime_recovered" }); return; }
    if (event.type === "runtime-crashed") {
      this.failAll(event.requestIds, "The agent runtime stopped unexpectedly. Gideon restarted it; retry this request.");
      emit({ type: "runtime_restarting", attempt: event.attempt, retryInMs: event.retryInMs });
      return;
    }
    if (event.type === "runtime-unavailable") {
      this.failAll(event.requestIds, "The agent runtime could not recover safely. Reload Gideon before retrying.");
      emit({ type: "runtime_unavailable" });
      return;
    }
    if (event.type === "ready") return;
    const run = this.runs.get(event.requestId);
    if (!run) return;
    switch (event.type) {
      case "started": this.emitFor(event.requestId, run, { type: "started" }); return;
      case "delta": run.partial += event.content; this.emitFor(event.requestId, run, { type: "delta", content: event.content }); return;
      case "progress": this.emitFor(event.requestId, run, { type: "progress", step: event.step, phase: event.phase }); return;
      case "usage": this.addUsage(event.requestId, run, event); return;
      case "approval-request": void this.requestApproval(event, run); return;
      case "tool-execute": void this.executeTool(event, run); return;
      case "completed": {
        this.dependencies.providers.markSuccess(run.provider.id);
        const message = this.saveReply(run, event.content, "complete");
        if (run.usage.inputTokens + run.usage.outputTokens === 0) this.estimateUsage(run, event.content);
        this.end(event.requestId, run, { status: "completed", text: event.content });
        this.emitFor(event.requestId, run, { type: "completed", message });
        return;
      }
      case "failed": this.onFailure(event, run); return;
      case "cancelled": this.cancel(event.requestId); return;
      default: return;
    }
  }

  private onFailure(event: Extract<RuntimeEvent, { type: "failed" }>, run: Run): void {
    const { providers, providerAllowed: allowed } = this.dependencies;
    if (event.temporary) providers.markFailure(run.provider.id);
    const next = event.availability && !run.acted
      ? selectProvider(providers.list(), run.provider, { attempted: run.attempted, allowed, localOnly: run.localOnly })
      : null;
    if (!next) { this.fail(event.requestId, run, event.error); return; }
    run.provider = next;
    run.attempted.push(next.id);
    run.partial = "";
    this.emitFor(event.requestId, run, { type: "provider_fallback", provider: next.provider, model: next.model, reason: event.error });
    this.dispatch(event.requestId, run);
  }

  private async requestApproval(event: Extract<RuntimeEvent, { type: "approval-request" }>, run: Run): Promise<void> {
    const { runtime } = this.dependencies;
    const { requestId, approvalId, toolName, args } = event;
    const tool = run.tools.get(toolName);
    if (!tool?.preview || tool.risk === "low") {
      this.blocked(requestId, run, toolName, `Blocked unapproved capability request: ${toolName}`);
      runtime.decideApproval(approvalId, false, "That tool is not available.");
      return;
    }
    try {
      const preview = await tool.preview(args, this.toolContext(requestId, run));
      if (this.runs.get(requestId) !== run) return;
      if (run.allowedForRun.has(tool.name)) {
        this.grants.grant(signature(requestId, tool.name, args), preview.revision);
        runtime.decideApproval(approvalId, true);
        return;
      }
      const approval: PendingApprovalEvent = {
        type: "approval_requested", requestId, conversationId: run.input.conversationId,
        approval: {
          id: approvalId, toolName, risk: tool.risk, summary: preview.summary, relativePath: preview.relativePath || ".", diff: preview.diff,
          before: preview.before, after: preview.after, confirmationPhrase: preview.confirmationPhrase,
          ...(tool.canAllowForRun ? { canAllowForRun: true } : {}), ...(run.input.origin ? { origin: run.input.origin.slice(0, 200) } : {}),
        },
      };
      this.approvals.set(approvalId, { event: approval, args, revision: preview.revision });
      this.dependencies.emit(approval);
    } catch (error) {
      if (this.runs.get(requestId) !== run) return;
      const message = errorText(error, "Approval preview failed.");
      this.receipt(requestId, run, tool, "failed", `Approval preview failed for ${toolName}: ${message}`);
      runtime.decideApproval(approvalId, false, message);
    }
  }

  private async executeTool(event: Extract<RuntimeEvent, { type: "tool-execute" }>, run: Run): Promise<void> {
    const { runtime } = this.dependencies;
    const { requestId, toolCallId, toolName, args } = event;
    const tool = run.tools.get(toolName);
    if (!tool) {
      this.blocked(requestId, run, toolName, `Blocked a tool that is not available: ${toolName}`);
      runtime.sendToolError(toolCallId, "The requested tool is not allowlisted.");
      return;
    }
    const limit = run.input.limits?.tools;
    if (limit !== undefined && run.usage.tools >= limit) { this.cancel(requestId, "Stopped: the tool budget was reached."); return; }
    // The approval is checked here, in the main process, no matter what the runtime says.
    const revision = tool.preview ? this.grants.consume(signature(requestId, toolName, args)) : "";
    if (revision === undefined) {
      this.receipt(requestId, run, tool, "failed", `Blocked approval replay or argument mismatch for ${toolName}.`);
      runtime.sendToolError(toolCallId, "The action did not match an unused approval.");
      return;
    }
    run.usage.tools += 1;
    if (tool.preview) run.acted = true;
    const summary = safeSummary(tool, args);
    this.emitFor(requestId, run, { type: "tool_started", toolName, summary: summary || toolName });
    let details: ToolReceiptDetails = {};
    try {
      const result = await tool.execute(args, this.toolContext(requestId, run, (value) => { details = value; }), revision);
      // The action happened even if the run was cancelled meanwhile, so it always gets a receipt.
      this.receipt(requestId, run, tool, "completed", summary, details);
      runtime.sendToolResult(toolCallId, result ?? null);
    } catch (error) {
      const message = errorText(error, "The tool failed.");
      this.receipt(requestId, run, tool, "failed", `${summary}: ${message.split("\n")[0]}`, details);
      runtime.sendToolError(toolCallId, message);
    }
  }

  private toolContext(requestId: string, run: Run, onReceiptDetails: (details: ToolReceiptDetails) => void = () => { /* Previews produce no receipt. */ }): ToolContext {
    return {
      workspace: run.input.workspace?.files ?? null, browser: this.dependencies.browser, signal: run.abort.signal,
      onReceiptDetails: ({ exitCode, durationMs, changedFiles, outputTruncated }) => onReceiptDetails({ exitCode, durationMs, changedFiles, outputTruncated }),
      onOutput: (stream, content) => {
        for (let offset = 0; offset < content.length; offset += 16_384) {
          this.emitFor(requestId, run, { type: "tool_output", stream, content: redactSensitiveText(content.slice(offset, offset + 16_384), 16_384) });
        }
      },
    };
  }

  private addUsage(requestId: string, run: Run, usage: { inputTokens: number; outputTokens: number; costUsd?: number }): void {
    const { provider, usage: total } = run;
    const cost = usageCost({ provider: provider.provider, model: provider.model, baseUrl: provider.baseUrl, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, reportedCostUsd: usage.costUsd });
    total.inputTokens += usage.inputTokens;
    total.outputTokens += usage.outputTokens;
    total.costUsd = Number((total.costUsd + cost.costUsd).toFixed(8));
    if (costRank[cost.source] > costRank[total.costSource]) total.costSource = cost.source;
    const { tokens, costUsd } = run.input.limits ?? {};
    if (tokens !== undefined && total.inputTokens + total.outputTokens > tokens) this.cancel(requestId, "Stopped: the token budget was reached.");
    else if (costUsd !== undefined && total.costUsd > costUsd) this.cancel(requestId, "Stopped: the cost budget was reached.");
  }

  /** Some compatible servers report no usage. A rough count keeps quotas and budgets working. */
  private estimateUsage(run: Run, output: string): void {
    const tokens = (length: number): number => Math.max(1, Math.ceil(length / 4));
    const inputTokens = tokens(run.history.reduce((total, message) => total + message.content.length, 0)), outputTokens = tokens(output.length);
    const cost = usageCost({ provider: run.provider.provider, model: run.provider.model, baseUrl: run.provider.baseUrl, inputTokens, outputTokens });
    Object.assign(run.usage, { inputTokens, outputTokens, costUsd: cost.costUsd, costSource: cost.source });
  }

  private fail(requestId: string, run: Run, error: string): void {
    this.closeApprovals(requestId, run, "failed", "Request failed before");
    this.saveReply(run, run.partial.trim() ? `${run.partial.trimEnd()}\n\n${error}` : error, "failed");
    this.end(requestId, run, { status: "failed", text: error });
    this.emitFor(requestId, run, { type: "failed", error });
  }

  private failAll(requestIds: string[], error: string): void {
    for (const requestId of requestIds) {
      const run = this.runs.get(requestId);
      if (run) this.fail(requestId, run, error);
    }
  }

  private closeApprovals(requestId: string, run: Run, status: "denied" | "failed", prefix: string): void {
    for (const [approvalId, { event, args }] of this.approvals) {
      if (event.requestId !== requestId) continue;
      this.approvals.delete(approvalId);
      const tool = run.tools.get(event.approval.toolName);
      if (tool) this.receipt(requestId, run, tool, status, `${prefix} ${safeSummary(tool, args)}`);
    }
  }

  /** Removes the run, stops its tools, reports usage, and resolves its outcome. */
  private end(requestId: string, run: Run, outcome: Omit<RunOutcome, "usage" | "acted">): void {
    this.runs.delete(requestId);
    run.abort.abort();
    this.grants.revokeRequest(requestId);
    const { usage } = run;
    if (usage.inputTokens + usage.outputTokens > 0) {
      this.emitFor(requestId, run, {
        type: "usage_report", provider: run.provider.provider, model: run.provider.model, inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens, estimatedCostUsd: usage.costUsd, costSource: usage.costSource,
      });
    }
    run.finish({ ...outcome, usage: { ...usage }, acted: run.acted });
  }

  private saveReply(run: Run, content: string, status: Message["status"]): Message {
    const message = this.dependencies.messages.create({ conversationId: run.input.conversationId, role: "assistant", content, status });
    this.dependencies.conversations.touch(run.input.conversationId);
    return message;
  }

  private receipt(requestId: string, run: Run, tool: AgentToolDefinition, status: ActionReceipt["status"], summary: string, details: ToolReceiptDetails = {}): void {
    this.writeReceipt(requestId, run, { toolName: tool.name, risk: tool.risk, status, summary: redactSensitiveText(summary, 2_000) || tool.name, ...details });
  }

  private blocked(requestId: string, run: Run, toolName: string, summary: string): void {
    this.writeReceipt(requestId, run, { toolName, risk: "low", status: "failed", summary });
  }

  private writeReceipt(requestId: string, run: Run, value: Pick<ActionReceipt, "toolName" | "risk" | "status" | "summary"> & ToolReceiptDetails): void {
    const receipt = this.dependencies.receipts.create({ conversationId: run.input.conversationId, requestId, ...value });
    this.emitFor(requestId, run, { type: "tool_completed", receipt });
  }

  private emitFor(requestId: string, run: Run, event: RunEvent): void {
    this.dependencies.emit({ ...event, requestId, conversationId: run.input.conversationId });
  }
}

type WithoutIds<T> = T extends { requestId: string; conversationId: string } ? Omit<T, "requestId" | "conversationId"> : never;
type RunEvent = WithoutIds<ChatEvent>;

/** Failed replies hold an error message, not an answer, so the model never sees them. Only recent images are resent. */
export function toHistory(messages: Message[]): Run["history"] {
  const recent = messages.filter((message) => message.status === "complete").slice(-historyMessages);
  const withImages = new Set(recent.filter((message) => message.attachments?.length).slice(-messagesWithImages).map((message) => message.id));
  return recent.map(({ id, role, content, attachments }) => {
    if (role !== "user" || !attachments?.length) return { role, content };
    if (withImages.has(id)) return { role, content, images: attachments };
    return { role, content: `${content}\n\n[Earlier images no longer attached: ${attachments.map((item) => item.name).join(", ")}]` };
  });
}

const signature = (requestId: string, toolName: string, args: Record<string, unknown>): string => `${requestId}:${toolName}:${JSON.stringify(args)}`;
const errorText = (error: unknown, fallback: string): string => redactSensitiveText(error instanceof Error && error.message ? error.message : fallback, 36_000);
function safeSummary(tool: AgentToolDefinition, args: Record<string, unknown>): string { try { return tool.summarize(args); } catch { return tool.name; } }
