import { join } from "node:path";
import { utilityProcess, type UtilityProcess } from "electron";
import {
  runtimeEventSchema, type RuntimeChatRequest, type RuntimeEvent, type RuntimeProviderTestRequest, type RuntimeRequest,
} from "@shared/runtime-protocol";
import { RestartPolicy } from "./recovery-policy";

export type AgentRuntimeLifecycleEvent =
  | { type: "runtime-crashed"; requestIds: string[]; attempt: number; retryInMs: number }
  | { type: "runtime-recovered" }
  | { type: "runtime-unavailable"; requestIds: string[] };

export type AgentRuntimeClientEvent = RuntimeEvent | AgentRuntimeLifecycleEvent;

export class AgentRuntimeClient {
  private child: UtilityProcess | null = null;
  private spawned = false;
  private shuttingDown = false;
  private recoveryPending = false;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly queue: RuntimeRequest[] = [];
  private readonly activeRequestIds = new Set<string>();
  private readonly providerTests = new Map<string, { resolve: () => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private readonly intentionalExits = new WeakSet<UtilityProcess>();
  private readonly listeners = new Set<(event: AgentRuntimeClientEvent) => void>();
  private readonly recovery = new RestartPolicy();

  start(): void {
    if (this.child || this.restartTimer || this.shuttingDown) return;
    let child: UtilityProcess;
    try {
      child = utilityProcess.fork(join(__dirname, "runtime.js"), [], {
        serviceName: "Gideon Agent Runtime",
        stdio: "pipe",
      });
    } catch {
      this.scheduleRecovery();
      return;
    }
    this.child = child;
    child.on("spawn", () => {
      if (this.child !== child) return;
      this.spawned = true;
      while (this.queue.length) {
        const request = this.queue.shift();
        if (request) child.postMessage(request);
      }
    });
    child.on("message", (value: unknown) => {
      const parsed = runtimeEventSchema.safeParse(value);
      if (!parsed.success) return;
      if (parsed.data.type === "ready") {
        this.recovery.markHealthy();
        if (this.recoveryPending) {
          this.recoveryPending = false;
          this.emit({ type: "runtime-recovered" });
        }
      } else if (parsed.data.type === "provider-tested" || parsed.data.type === "provider-test-failed") {
        this.finishProviderTest(parsed.data.requestId, parsed.data.type === "provider-tested");
      } else if (["completed", "failed", "cancelled"].includes(parsed.data.type)) {
        this.activeRequestIds.delete(parsed.data.requestId);
      }
      this.emit(parsed.data);
    });
    child.on("exit", () => {
      const intentional = this.intentionalExits.has(child) || this.shuttingDown;
      if (this.child === child) {
        this.child = null;
        this.spawned = false;
      }
      if (!intentional) this.scheduleRecovery();
    });
    child.on("error", () => {
      // Electron also emits exit after a fatal utility-process error.
      // Recovery is centralized in the exit handler to avoid duplicate restarts.
    });
    child.stderr?.on("data", () => {
      // Drain stderr without logging raw provider or user content.
    });
  }

  onEvent(listener: (event: AgentRuntimeClientEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  sendChat(request: RuntimeChatRequest): void {
    this.activeRequestIds.add(request.requestId);
    this.send(request);
  }

  testProvider(provider: RuntimeProviderTestRequest["provider"]): Promise<void> {
    const requestId = crypto.randomUUID();
    this.activeRequestIds.add(requestId);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.providerTests.delete(requestId);
        this.activeRequestIds.delete(requestId);
        reject(new Error("Provider connection test timed out."));
      }, 25_000);
      this.providerTests.set(requestId, { resolve, reject, timer });
      this.send({ type: "provider-test", requestId, provider });
    });
  }

  decideApproval(approvalId: string, approved: boolean): void {
    this.send({ type: "approval-decision", approvalId, approved });
  }

  sendToolResult(toolCallId: string, result: unknown): void {
    this.send({ type: "tool-result", toolCallId, ok: true, result });
  }

  sendToolError(toolCallId: string, error: string): void {
    this.send({ type: "tool-result", toolCallId, ok: false, error });
  }

  cancel(requestId: string): void {
    this.activeRequestIds.delete(requestId);
    this.queue.splice(0, this.queue.length, ...this.queue.filter((item) => !(item.type === "chat" && item.requestId === requestId)));
    this.restartNow();
  }

  stop(): void {
    this.shuttingDown = true;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    this.queue.length = 0;
    this.activeRequestIds.clear();
    this.rejectProviderTests("The agent runtime stopped during the provider connection test.");
    this.killCurrentChild();
  }

  private restartNow(): void {
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    this.killCurrentChild();
    this.recovery.markHealthy();
    this.recoveryPending = false;
    this.start();
  }

  private killCurrentChild(): void {
    const child = this.child;
    if (!child) return;
    this.intentionalExits.add(child);
    child.kill();
    this.child = null;
    this.spawned = false;
  }

  private scheduleRecovery(): void {
    if (this.shuttingDown || this.restartTimer) return;
    const requestIds = [...this.activeRequestIds];
    this.activeRequestIds.clear();
    this.rejectProviderTests("The agent runtime stopped during the provider connection test.");
    this.queue.length = 0;
    const decision = this.recovery.next();
    if (decision.exhausted) {
      this.emit({ type: "runtime-unavailable", requestIds });
      return;
    }
    this.recoveryPending = true;
    this.emit({
      type: "runtime-crashed",
      requestIds,
      attempt: decision.attempt,
      retryInMs: decision.retryInMs,
    });
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      this.start();
    }, decision.retryInMs);
  }

  private send(request: RuntimeRequest): void {
    this.start();
    if (this.child && this.spawned) this.child.postMessage(request);
    else this.queue.push(request);
  }

  private emit(event: AgentRuntimeClientEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  private finishProviderTest(requestId: string, succeeded: boolean): void {
    const pending = this.providerTests.get(requestId);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.providerTests.delete(requestId);
    this.activeRequestIds.delete(requestId);
    if (succeeded) pending.resolve();
    else pending.reject(new Error("Provider connection test failed. Check the API key, model, and provider availability."));
  }

  private rejectProviderTests(message: string): void {
    for (const pending of this.providerTests.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(message));
    }
    this.providerTests.clear();
  }
}
