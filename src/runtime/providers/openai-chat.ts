import { ProviderError } from "./errors";
import { send, streamError, type HttpContext, type ProviderResponse } from "./http";
import type { ModelInfo, ModelMessage, ModelProvider, ModelRequest, ModelResult, ProviderConfig } from "./types";
import { asArray, asNumber, asRecord, asString, isRecord, modelList, partsText, toToolCall, type Json } from "./util";

/** Fields replayed with an assistant turn so reasoning models can continue after a tool call. */
type NativeTurn = { reasoning_content?: string; reasoning_details?: Json[] };

/** Chat Completions: OpenRouter, Mistral, Groq, xAI, DeepSeek, Moonshot, Together, Fireworks, LM Studio, and any compatible server. */
export class OpenAiChatProvider implements ModelProvider {
  /** Optional parameters this server has rejected. Remembered for the life of the provider instance. */
  private readonly rejected = new Set<string>();

  constructor(private readonly config: ProviderConfig, private readonly baseUrl: string, private readonly http: HttpContext) {}

  async complete(request: ModelRequest): Promise<ModelResult> {
    for (;;) {
      try { return await this.attempt(request); }
      catch (error) {
        const parameter = error instanceof ProviderError && error.kind === "invalid-request" ? this.rejectedParameter(error.message) : null;
        if (!parameter) throw error;
        this.rejected.add(parameter);
      }
    }
  }

  async listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
    const response = await send(`${this.baseUrl}/models`, { method: "GET", headers: this.headers(), signal }, this.http);
    const body = await response.json();
    return modelList(asArray(body.data ?? body.models), (model) => {
      const pricing = asRecord(model.pricing), architecture = asRecord(model.architecture), capabilities = asRecord(model.capabilities);
      const parameters = Array.isArray(model.supported_parameters) ? model.supported_parameters : null;
      const inputs = Array.isArray(architecture.input_modalities) ? architecture.input_modalities : null;
      // Only OpenRouter documents per-token string prices, so other vendors' pricing fields are ignored.
      const perMillion = (value: unknown): number | undefined => {
        const price = Number(value);
        return this.config.name === "openrouter" && typeof value === "string" && price >= 0 ? price * 1_000_000 : undefined;
      };
      return {
        id: asString(model.id), name: asString(model.name) || undefined,
        contextLength: asNumber(model.context_length) || asNumber(model.max_context_length) || asNumber(model.context_window) || undefined,
        vision: inputs ? inputs.includes("image") : typeof capabilities.vision === "boolean" ? capabilities.vision : undefined,
        tools: parameters ? parameters.includes("tools") : typeof capabilities.function_calling === "boolean" ? capabilities.function_calling : undefined,
        inputPrice: perMillion(pricing.prompt), outputPrice: perMillion(pricing.completion),
      };
    });
  }

  private rejectedParameter(message: string): string | null {
    const text = message.toLowerCase();
    const candidates = [
      ...(this.config.temperature == null ? [] : ["temperature"]), "stream_options",
      ...(text.includes("max_completion_tokens") ? ["max_tokens"] : []),
    ];
    return candidates.find((name) => text.includes(name) && !this.rejected.has(name)) ?? null;
  }

  private headers(): Record<string, string> {
    return {
      ...(this.config.apiKey ? { authorization: `Bearer ${this.config.apiKey}` } : {}),
      ...(this.config.name === "openrouter" ? { "http-referer": "https://github.com/munesoft/gideon-ai", "x-openrouter-title": "Gideon AI" } : {}),
    };
  }

  private async attempt(request: ModelRequest): Promise<ModelResult> {
    const limit = this.rejected.has("max_tokens") ? "max_completion_tokens" : "max_tokens";
    const response = await send(`${this.baseUrl}/chat/completions`, {
      headers: this.headers(), signal: request.signal,
      body: {
        model: this.config.model, stream: true, [limit]: this.config.maxTokens,
        ...(this.rejected.has("stream_options") ? {} : { stream_options: { include_usage: true } }),
        ...(this.config.temperature == null || this.rejected.has("temperature") ? {} : { temperature: this.config.temperature }),
        ...(request.tools?.length ? { tools: request.tools.map((tool) => ({ type: "function", function: tool })) } : {}),
        messages: [{ role: "system", content: request.system }, ...request.messages.flatMap(toChatMessages)],
      },
    }, this.http);
    return this.read(response, request);
  }

  private async read(response: ProviderResponse, request: ModelRequest): Promise<ModelResult> {
    let text = "", reasoning = "", finish = "", completed = false;
    let usage: Json = {};
    const details: Json[] = [];
    const calls = new Map<number, { id: string; name: string; arguments: string; parsed?: Json }>();
    const consume = (chunk: Json): void => {
      const choice = asArray(chunk.choices)[0];
      if (chunk.error || choice?.error) throw streamError(chunk.error ?? choice?.error, this.http);
      if (isRecord(chunk.usage)) usage = chunk.usage;
      if (!choice) return;
      // Servers that ignore `stream` answer with a full `message`, which has the same fields as a delta.
      const delta = asRecord(choice.delta ?? choice.message);
      const addText = (value: string): void => { if (value) { text += value; request.onText?.(value); } };
      if (typeof delta.content === "string") addText(delta.content);
      // Mistral reasoning models send typed content chunks.
      else for (const part of asArray(delta.content)) { if (part.type === "text") addText(asString(part.text)); else request.onReasoning?.(); }
      const thought = asString(delta.reasoning_content) || asString(delta.reasoning);
      if (thought) { request.onReasoning?.(); if (typeof delta.reasoning_content === "string") reasoning += thought; }
      for (const detail of asArray(delta.reasoning_details)) { request.onReasoning?.(); appendDetail(details, detail); }
      asArray(delta.tool_calls).forEach((call, position) => {
        const index = typeof call.index === "number" ? call.index : position;
        const entry = calls.get(index) ?? { id: "", name: "", arguments: "" };
        const fn = asRecord(call.function);
        entry.id ||= asString(call.id);
        entry.name ||= asString(fn.name);
        if (isRecord(fn.arguments)) entry.parsed = fn.arguments; else entry.arguments += asString(fn.arguments);
        calls.set(index, entry);
      });
      if (asString(choice.finish_reason)) { finish = asString(choice.finish_reason); completed = true; }
    };
    if (response.isJson) consume(await response.json());
    else for await (const event of response.events()) consume(event);
    if (finish === "error") throw new ProviderError("server", this.http.label);
    if (!completed && !text && !calls.size) throw new ProviderError("protocol", this.http.label, "The stream ended without an answer.");
    if (!completed) throw new ProviderError("network", this.http.label, "The answer stopped before it was finished.");

    const toolCalls = [...calls.entries()].sort(([a], [b]) => a - b).map(([, call]) => toToolCall(call.id, call.name, call.parsed ?? call.arguments));
    const native: NativeTurn = { ...(reasoning ? { reasoning_content: reasoning } : {}), ...(details.length ? { reasoning_details: details } : {}) };
    return {
      text, toolCalls,
      stop: finish === "length" ? "length" : finish === "content_filter" ? "refusal" : toolCalls.length ? "tools" : "end",
      usage: {
        inputTokens: asNumber(usage.prompt_tokens), outputTokens: asNumber(usage.completion_tokens),
        ...(this.config.name === "openrouter" && typeof usage.cost === "number" ? { costUsd: usage.cost } : {}),
      },
      native: Object.keys(native).length ? native : undefined,
    };
  }
}

/** Joins streamed fragments of one reasoning block while leaving every other field exactly as received. */
function appendDetail(details: Json[], fragment: Json): void {
  const last = details.at(-1);
  const sameBlock = last && last.type === fragment.type && last.index === fragment.index && fragment.index !== undefined
    && (fragment.id == null || last.id == null || last.id === fragment.id);
  if (!sameBlock) { details.push({ ...fragment }); return; }
  for (const [key, value] of Object.entries(fragment)) {
    if (["text", "summary", "data"].includes(key) && typeof value === "string") last[key] = asString(last[key]) + value;
    else if (value != null) last[key] = value;
  }
}

function toChatMessages(message: ModelMessage): Json[] {
  if (message.role === "user") {
    const onlyText = message.parts.every((part) => part.type === "text");
    return [{
      role: "user",
      content: onlyText ? partsText(message.parts) : message.parts.map((part) => part.type === "text"
        ? { type: "text", text: part.text }
        : { type: "image_url", image_url: { url: `data:${part.mimeType};base64,${part.data}` } }),
    }];
  }
  if (message.role === "tool") return message.results.map((result) => ({ role: "tool", tool_call_id: result.callId, name: result.name, content: result.content }));
  return [{
    role: "assistant", content: message.text || (message.toolCalls?.length ? null : ""),
    ...(message.toolCalls?.length ? {
      tool_calls: message.toolCalls.map((call) => ({ id: call.id, type: "function", function: { name: call.name, arguments: JSON.stringify(call.arguments) } })),
    } : {}),
    ...asRecord(message.native),
  }];
}
