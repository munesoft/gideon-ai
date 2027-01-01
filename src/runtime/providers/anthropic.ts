import { ProviderError } from "./errors";
import { send, streamError, type HttpContext } from "./http";
import type { ModelInfo, ModelMessage, ModelProvider, ModelRequest, ModelResult, ProviderConfig } from "./types";
import { asArray, asNumber, asRecord, asString, modelList, toToolCall, type Json } from "./util";

const apiVersion = "2026-10-21";

/** Anthropic Messages API. Sampling parameters are never sent because this API version rejects them. */
export class AnthropicProvider implements ModelProvider {
  constructor(private readonly config: ProviderConfig, private readonly baseUrl: string, private readonly http: HttpContext) {}

  private headers(): Record<string, string> { return { "x-api-key": this.config.apiKey, "anthropic-version": apiVersion }; }

  async complete(request: ModelRequest): Promise<ModelResult> {
    const response = await send(`${this.baseUrl}/v1/messages`, {
      headers: this.headers(), signal: request.signal,
      body: {
        model: this.config.model, max_tokens: this.config.maxTokens, stream: true, system: request.system,
        cache_control: { type: "ephemeral" },
        messages: request.messages.map(toAnthropicMessage),
        ...(request.tools?.length ? {
          tools: request.tools.map((tool) => ({ name: tool.name, description: tool.description, input_schema: tool.parameters, eager_input_streaming: true })),
        } : {}),
      },
    }, this.http);

    let text = "", stopReason = "", finished = false;
    let stopDetails: Json = {};
    const usage: Json = {};
    const blocks = new Map<number, { block: Json; json: string }>();
    for await (const event of response.events()) {
      const type = asString(event.type), index = asNumber(event.index);
      if (type === "error") throw streamError(event, this.http);
      else if (type === "message_start") Object.assign(usage, asRecord(asRecord(event.message).usage));
      else if (type === "content_block_start") {
        const block = { ...asRecord(event.content_block) };
        blocks.set(index, { block, json: "" });
        if (block.type === "thinking" || block.type === "redacted_thinking") request.onReasoning?.();
        if (block.type === "text" && block.text) { text += asString(block.text); request.onText?.(asString(block.text)); }
      } else if (type === "content_block_delta") {
        const entry = blocks.get(index), delta = asRecord(event.delta);
        if (!entry) continue;
        if (delta.type === "text_delta") {
          entry.block.text = asString(entry.block.text) + asString(delta.text);
          text += asString(delta.text); request.onText?.(asString(delta.text));
        } else if (delta.type === "input_json_delta") entry.json += asString(delta.partial_json);
        else if (delta.type === "thinking_delta") { entry.block.thinking = asString(entry.block.thinking) + asString(delta.thinking); request.onReasoning?.(); }
        else if (delta.type === "signature_delta") entry.block.signature = asString(entry.block.signature) + asString(delta.signature);
      } else if (type === "message_delta") {
        const delta = asRecord(event.delta);
        stopReason = asString(delta.stop_reason) || stopReason;
        stopDetails = asRecord(delta.stop_details);
        Object.assign(usage, asRecord(event.usage));
      } else if (type === "message_stop") finished = true;
    }
    if (!finished) throw new ProviderError("network", this.http.label, "The answer stopped before it was finished.");

    const content: Json[] = [];
    const calls = [];
    for (const [, { block, json }] of [...blocks.entries()].sort(([a], [b]) => a - b)) {
      if (block.type === "tool_use") {
        const call = toToolCall(asString(block.id), asString(block.name), json || block.input);
        calls.push(call);
        block.input = call.arguments;
      }
      if (block.type !== "text" || block.text) content.push(block);
    }
    if (stopReason === "schema_enforcement_failed") throw new ProviderError("server", this.http.label, "The model's output did not match the tool schema.");
    return {
      text, toolCalls: calls,
      stop: stopReason === "tool_use" ? "tools" : stopReason === "refusal" ? "refusal" : ["max_tokens", "model_context_window_exceeded"].includes(stopReason) ? "length" : "end",
      stopDetail: asString(stopDetails.explanation) || asString(stopDetails.category) || undefined,
      usage: {
        inputTokens: asNumber(usage.input_tokens) + asNumber(usage.cache_creation_input_tokens) + asNumber(usage.cache_read_input_tokens),
        outputTokens: asNumber(usage.output_tokens),
      },
      native: content.length ? content : undefined,
    };
  }

  async listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
    const response = await send(`${this.baseUrl}/v1/models?limit=1000`, { method: "GET", headers: this.headers(), signal }, this.http);
    return modelList(asArray((await response.json()).data), (model) => ({
      id: asString(model.id), name: asString(model.display_name) || undefined, contextLength: asNumber(model.max_input_tokens) || undefined, vision: true, tools: true,
    }));
  }
}

function toAnthropicMessage(message: ModelMessage): Json {
  if (message.role === "user") {
    return {
      role: "user",
      content: message.parts.map((part) => part.type === "text"
        ? { type: "text", text: part.text }
        : { type: "image", source: { type: "base64", media_type: part.mimeType, data: part.data } }),
    };
  }
  if (message.role === "tool") {
    return {
      role: "user",
      content: message.results.map((result) => ({ type: "tool_result", tool_use_id: result.callId, content: result.content, ...(result.isError ? { is_error: true } : {}) })),
    };
  }
  // Thinking blocks are signed, so a turn from this run is replayed exactly as it arrived.
  return { role: "assistant", content: Array.isArray(message.native) ? message.native : [{ type: "text", text: message.text }] };
}
