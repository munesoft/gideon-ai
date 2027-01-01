import { randomUUID } from "node:crypto";
import type { AgentRuntimeClientEvent } from "../src/main/runtime/agent-runtime-client";
import type { EngineDependencies } from "../src/main/agent/chat-engine";
import { runAgent } from "../src/runtime/agent-loop";
import { createProvider, CancelledError, ProviderError } from "../src/runtime/providers";
import type { RuntimeChatRequest } from "../src/shared/runtime-protocol";

/** Runs the real agent loop and provider adapters in the test process, in place of Electron's utility process. */
export class InProcessRuntime {
  readonly requests: RuntimeChatRequest[] = [];
  private listener: (event: AgentRuntimeClientEvent) => void = () => { /* Attached by the engine. */ };
  private readonly controllers = new Map<string, AbortController>();
  private readonly waiting = new Map<string, { resolve(value: never): void; reject(error: Error): void }>();

  onEvent: EngineDependencies["runtime"]["onEvent"] = (listener) => { this.listener = listener; return () => { this.listener = () => { /* Detached. */ }; }; };
  emit(event: AgentRuntimeClientEvent): void { this.listener(event); }
  cancel(requestId: string): void { this.controllers.get(requestId)?.abort(); }
  decideApproval(approvalId: string, approved: boolean, reason?: string): void { this.waiting.get(approvalId)?.resolve({ approved, reason } as never); }
  sendToolResult(toolCallId: string, result: unknown): void { this.waiting.get(toolCallId)?.resolve(result as never); }
  sendToolError(toolCallId: string, error: string): void { this.waiting.get(toolCallId)?.reject(new Error(error)); }

  sendChat(request: RuntimeChatRequest): void {
    this.requests.push(structuredClone(request));
    void this.run(request);
  }

  private async run(request: RuntimeChatRequest): Promise<void> {
    const { requestId } = request, controller = new AbortController();
    this.controllers.set(requestId, controller);
    const ask = <T>(send: (id: string) => void): Promise<T> => new Promise<T>((resolve, reject) => {
      const id = randomUUID();
      this.waiting.set(id, { resolve, reject });
      controller.signal.addEventListener("abort", () => reject(new CancelledError()), { once: true });
      send(id);
    });
    this.emit({ type: "started", requestId });
    try {
      const content = await runAgent({
        provider: createProvider(request.provider, { maxRetries: 0 }), system: request.systemInstruction ?? "", history: request.messages, tools: request.tools, signal: controller.signal,
        approve: (toolName, args) => ask((approvalId) => this.emit({ type: "approval-request", requestId, approvalId, toolName, args })),
        execute: (toolName, args) => ask((toolCallId) => this.emit({ type: "tool-execute", requestId, toolCallId, toolName, args })),
        onText: (delta) => this.emit({ type: "delta", requestId, content: delta }),
        onProgress: (step, phase) => this.emit({ type: "progress", requestId, step, phase }),
        onUsage: (usage) => this.emit({ type: "usage", requestId, ...usage }),
      });
      if (!controller.signal.aborted) this.emit({ type: "completed", requestId, content });
    } catch (error) {
      if (controller.signal.aborted) return;
      const failure = error instanceof ProviderError ? error : null;
      this.emit({ type: "failed", requestId, error: error instanceof Error ? error.message : "failed", availability: failure?.availability ?? false, temporary: failure?.retryable ?? false });
    }
  }
}
