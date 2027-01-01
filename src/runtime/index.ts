import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { runtimeRequestSchema, type RuntimeChatRequest, type RuntimeEvent, type RuntimeProviderTestRequest } from "@shared/runtime-protocol";
import { runAgent, type ApprovalOutcome } from "./agent-loop";
import { CancelledError, createProvider, ProviderError } from "./providers";

const parentPort = (process as NodeJS.Process & { parentPort?: Electron.ParentPort }).parentPort;
if (!parentPort) throw new Error("Gideon runtime requires an Electron utility-process parent port.");

// Node gives each address only 250 ms by default, which makes slow connections fail outright.
setDefaultAutoSelectFamilyAttemptTimeout(3_000);

type Pending<T> = { requestId: string; resolve: (value: T) => void; reject: (error: Error) => void };
const active = new Map<string, AbortController>();
const approvals = new Map<string, Pending<ApprovalOutcome>>();
const toolCalls = new Map<string, Pending<unknown>>();

function send(event: RuntimeEvent): void { parentPort?.postMessage(event); }

function take<T>(pending: Map<string, Pending<T>>, id: string): Pending<T> | undefined {
  const entry = pending.get(id);
  pending.delete(id);
  return entry;
}

parentPort.on("message", (messageEvent) => {
  const parsed = runtimeRequestSchema.safeParse(messageEvent.data);
  if (!parsed.success) {
    // Never leave the sender waiting for a request this process could not read.
    const requestId = (messageEvent.data as { requestId?: unknown } | null)?.requestId;
    const event = { type: "failed", requestId, error: "Gideon could not read its own request. Check the model settings.", availability: false, temporary: false };
    if (typeof requestId === "string") send(event as RuntimeEvent);
    return;
  }
  const message = parsed.data;
  switch (message.type) {
    case "cancel": cancel(message.requestId); return;
    case "approval-decision": take(approvals, message.approvalId)?.resolve({ approved: message.approved, reason: message.reason }); return;
    case "tool-result": {
      const pending = take(toolCalls, message.toolCallId);
      if (message.ok) pending?.resolve(message.result);
      else pending?.reject(new Error(message.error ?? "The tool failed."));
      return;
    }
    case "provider-test": void testProvider(message); return;
    case "chat": void runChat(message);
  }
});

function cancel(requestId: string): void {
  active.get(requestId)?.abort();
  for (const pending of [approvals, toolCalls] as Array<Map<string, Pending<never>>>) {
    for (const [id, entry] of pending) if (entry.requestId === requestId) { pending.delete(id); entry.reject(new CancelledError()); }
  }
  send({ type: "cancelled", requestId });
}

async function testProvider(request: RuntimeProviderTestRequest): Promise<void> {
  try {
    const provider = createProvider(request.provider, { maxRetries: 0 });
    await provider.complete({ system: "This is a connection test.", messages: [{ role: "user", parts: [{ type: "text", text: "Reply with OK." }] }] });
    send({ type: "provider-tested", requestId: request.requestId });
  } catch (error) {
    send({ type: "provider-test-failed", requestId: request.requestId, error: errorMessage(error) });
  }
}

async function runChat(request: RuntimeChatRequest): Promise<void> {
  const { requestId } = request;
  const controller = new AbortController();
  active.set(requestId, controller);
  send({ type: "started", requestId });
  try {
    const content = await runAgent({
      provider: createProvider(request.provider),
      system: request.systemInstruction ?? "You are Gideon, a precise and capable AI operator.",
      history: request.messages, tools: request.tools, signal: controller.signal,
      approve: (toolName, args) => {
        const approvalId = crypto.randomUUID();
        send({ type: "approval-request", requestId, approvalId, toolName, args });
        return new Promise((resolve, reject) => approvals.set(approvalId, { requestId, resolve, reject }));
      },
      execute: (toolName, args) => {
        const toolCallId = crypto.randomUUID();
        send({ type: "tool-execute", requestId, toolCallId, toolName, args });
        return new Promise((resolve, reject) => toolCalls.set(toolCallId, { requestId, resolve, reject }));
      },
      onText: (text) => send({ type: "delta", requestId, content: text }),
      onProgress: (step, phase) => send({ type: "progress", requestId, step, phase }),
      onUsage: (usage) => send({
        type: "usage", requestId, inputTokens: Math.max(0, Math.round(usage.inputTokens)), outputTokens: Math.max(0, Math.round(usage.outputTokens)),
        ...(usage.costUsd !== undefined && usage.costUsd >= 0 ? { costUsd: usage.costUsd } : {}),
      }),
    });
    send({ type: "completed", requestId, content });
  } catch (error) {
    if (controller.signal.aborted) return;
    const provider = error instanceof ProviderError ? error : null;
    send({ type: "failed", requestId, error: errorMessage(error), availability: provider?.availability ?? false, temporary: provider?.retryable ?? false });
  } finally {
    active.delete(requestId);
  }
}

// Provider errors are already redacted where they are created.
function errorMessage(error: unknown): string { return error instanceof Error && error.message ? error.message : "Model execution failed."; }

send({ type: "ready" });
