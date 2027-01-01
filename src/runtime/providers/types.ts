import type { ProviderName } from "@shared/provider-catalog";

export type ImagePart = { type: "image"; mimeType: string; data: string };
export type TextPart = { type: "text"; text: string };
export type ContentPart = TextPart | ImagePart;

export type ToolCall = {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  /** Set when the model produced arguments that are not a JSON object. Such a call must never run. */
  invalid?: string;
};

export type ToolResult = { callId: string; name: string; content: string; isError: boolean };

export type ModelMessage =
  | { role: "user"; parts: ContentPart[] }
  | {
    role: "assistant"; text: string; toolCalls?: ToolCall[];
    /** The provider's own output blocks. Reasoning models require them back unchanged within a run. */
    native?: unknown;
  }
  | { role: "tool"; results: ToolResult[] };

export type ToolSpec = { name: string; description: string; parameters: Record<string, unknown> };

export type ModelUsage = { inputTokens: number; outputTokens: number; costUsd?: number };

export type ModelRequest = {
  system: string;
  messages: ModelMessage[];
  tools?: ToolSpec[];
  signal?: AbortSignal;
  onText?: (text: string) => void;
  onReasoning?: () => void;
};

export type ModelResult = {
  text: string;
  toolCalls: ToolCall[];
  stop: "end" | "tools" | "length" | "refusal";
  stopDetail?: string;
  usage: ModelUsage;
  native?: unknown;
};

export type ModelInfo = {
  id: string; name?: string; contextLength?: number; vision?: boolean; tools?: boolean;
  inputPrice?: number; outputPrice?: number;
};

export type ProviderConfig = {
  name: ProviderName;
  model: string;
  apiKey: string;
  baseUrl?: string | null;
  temperature?: number | null;
  maxTokens: number;
  /** Longest silence allowed from the server, in milliseconds. */
  timeoutMs: number;
};

export interface ModelProvider {
  complete(request: ModelRequest): Promise<ModelResult>;
  listModels(signal?: AbortSignal): Promise<ModelInfo[]>;
}
