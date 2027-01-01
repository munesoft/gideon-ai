import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentTools, type AgentToolDefinition, type ToolBrowser } from "../src/main/agent/agent-tools";
import { ChatEngine, type EngineDependencies, type EngineWorkspace } from "../src/main/agent/chat-engine";
import type { TaskConversations } from "../src/main/agent/mission-runner";
import { WorkspaceFiles } from "../src/main/capabilities/workspace-files";
import { GideonDatabase } from "../src/main/data/database";
import { ActionReceiptRepository, ConversationRepository, MessageRepository, ProviderRepository, TaskConversationRepository } from "../src/main/data/repositories";
import type { ChatEvent, PendingApprovalEvent } from "../src/shared/contracts";
import { InProcessRuntime } from "./in-process-runtime";
import { MockProvider, sse, type Handler } from "./provider-harness";

/** One scripted answer from an OpenAI-compatible server. */
export function answer(text: string, tools: Array<{ name: string; args: Record<string, unknown> }> = [], usage = { prompt_tokens: 10, completion_tokens: 5 }): Handler {
  return sse([
    { choices: [{ index: 0, delta: { role: "assistant", content: text, ...(tools.length ? { tool_calls: tools.map((tool, index) => ({ index, id: `call_${index}`, type: "function", function: { name: tool.name, arguments: JSON.stringify(tool.args) } })) } : {}) } }] },
    { choices: [{ index: 0, delta: {}, finish_reason: tools.length ? "tool_calls" : "stop" }] },
    { choices: [], usage },
  ]);
}
export const callTool = (name: string, args: Record<string, unknown>, text = ""): Handler => answer(text, [{ name, args }]);

const cleanups: Array<() => void | Promise<void>> = [];
export async function cleanUp(): Promise<void> { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); }
export const onCleanUp = (cleanup: () => void | Promise<void>): void => { cleanups.push(cleanup); };
export function temporaryFolder(): string {
  const path = mkdtempSync(join(tmpdir(), "gideon-agent-"));
  onCleanUp(() => rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  return path;
}

const noBrowser: ToolBrowser = {
  previewNavigation: () => { throw new Error("No browser in tests."); }, navigate: () => Promise.reject(new Error("No browser in tests.")),
  capture: () => Promise.reject(new Error("No browser in tests.")), previewSubmission: () => { throw new Error("No browser in tests."); },
  submit: () => Promise.reject(new Error("No browser in tests.")), cancel: () => { /* Nothing to stop. */ },
};

/** The real engine, agent loop, adapters, repositories, and file tools, with only the model and the window replaced. */
export class AgentHarness {
  readonly database = new GideonDatabase(":memory:");
  readonly providers = new ProviderRepository(this.database.connection);
  readonly conversations = new ConversationRepository(this.database.connection);
  readonly messages = new MessageRepository(this.database.connection);
  readonly receipts = new ActionReceiptRepository(this.database.connection);
  readonly runtime = new InProcessRuntime();
  readonly events: ChatEvent[] = [];
  readonly folder = temporaryFolder();
  readonly workspace: EngineWorkspace = { name: "project", files: new WorkspaceFiles(this.folder, join(temporaryFolder(), "recovery")) };
  extraTools: AgentToolDefinition[] = [];
  /** Decides approvals as they arrive. Return null to leave one pending. */
  onApproval: (event: PendingApprovalEvent) => "approve" | "deny" | null = () => "approve";
  allowForRun = false;
  providerAllowed: EngineDependencies["providerAllowed"] = () => true;
  readonly engine: ChatEngine;

  constructor() {
    this.engine = new ChatEngine({
      runtime: this.runtime, providers: this.providers, conversations: this.conversations, messages: this.messages, receipts: this.receipts, browser: noBrowser,
      credential: (reference) => reference === "missing" ? null : "test-key-123456", tools: () => [...agentTools, ...this.extraTools],
      providerAllowed: (provider) => this.providerAllowed?.(provider) ?? true,
      emit: (event) => {
        this.events.push(event);
        if (event.type !== "approval_requested") return;
        const decision = this.onApproval(event);
        if (decision) setImmediate(() => this.engine.decide({ approvalId: event.approval.id, decision, confirmation: event.approval.confirmationPhrase, allowForRun: this.allowForRun }));
      },
    });
    onCleanUp(() => { this.engine.dispose(); this.database.close(); });
  }

  async model(...answers: Handler[]): Promise<MockProvider> {
    const server = await MockProvider.start(...answers);
    onCleanUp(() => server.stop());
    return server;
  }
  /** Saves and activates a profile for a mock server. Loopback "custom" servers count as local. */
  use(server: MockProvider, options: { model?: string; provider?: "custom" | "openrouter"; credentialRef?: string } = {}): string {
    return this.providers.save({ provider: options.provider ?? "custom", model: options.model ?? "test-model", baseUrl: `${server.url}/v1` }, options.credentialRef ?? "key").id;
  }
  conversation(): string { return this.conversations.create("Test").id; }
  taskConversations(): TaskConversations {
    const repository = new TaskConversationRepository(this.database.connection);
    return { open: (ownerId, title) => {
      const id = repository.get(ownerId) ?? this.conversations.create(title).id;
      repository.set(ownerId, id);
      return id;
    } };
  }
  types(): string[] { return this.events.map((event) => event.type); }
}
