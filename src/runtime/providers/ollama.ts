import { ProviderError } from "./errors";
import { send, streamError, type HttpContext } from "./http";
import type { ModelInfo, ModelMessage, ModelProvider, ModelRequest, ModelResult, ProviderConfig, ToolCall } from "./types";
import { asArray, asNumber, asRecord, asString, modelList, partsText, toToolCall, type Json } from "./util";

/** Ollama's native API, which exposes local tool calling, images, and thinking without an API key. */
export class OllamaProvider implements ModelProvider {
  constructor(private readonly config: ProviderConfig, private readonly baseUrl: string, private readonly http: HttpContext) {}

  private headers(): Record<string, string> {
    // Older Gideon versions stored the placeholder "local" for Ollama; it is not a credential.
    return this.config.apiKey && this.config.apiKey !== "local" ? { authorization: `Bearer ${this.config.apiKey}` } : {};
  }

  async complete(request: ModelRequest): Promise<ModelResult> {
    const response = await send(`${this.baseUrl}/api/chat`, {
      headers: this.headers(), signal: request.signal,
      body: {
        model: this.config.model, stream: true,
        messages: [{ role: "system", content: request.system }, ...request.messages.flatMap(toOllamaMessages)],
        options: { num_predict: this.config.maxTokens, ...(this.config.temperature == null ? {} : { temperature: this.config.temperature }) },
        ...(request.tools?.length ? { tools: request.tools.map((tool) => ({ type: "function", function: tool })) } : {}),
      },
    }, this.http);

    let text = "", thinking = "";
    let final: Json | null = null;
    const toolCalls: ToolCall[] = [];
    for await (const chunk of response.jsonLines()) {
      if (chunk.error) throw streamError(chunk.error, this.http);
      const message = asRecord(chunk.message), content = asString(message.content);
      if (content) { text += content; request.onText?.(content); }
      if (message.thinking) { thinking += asString(message.thinking); request.onReasoning?.(); }
      for (const call of asArray(message.tool_calls)) {
        const fn = asRecord(call.function);
        toolCalls.push(toToolCall(asString(call.id), asString(fn.name), fn.arguments));
      }
      if (chunk.done === true) { final = chunk; break; }
    }
    if (!final) throw new ProviderError("network", this.http.label, "The answer stopped before it was finished.");
    return {
      text, toolCalls,
      stop: final.done_reason === "length" ? "length" : toolCalls.length ? "tools" : "end",
      usage: { inputTokens: asNumber(final.prompt_eval_count), outputTokens: asNumber(final.eval_count) },
      native: thinking ? { thinking } : undefined,
    };
  }

  async listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
    const response = await send(`${this.baseUrl}/api/tags`, { method: "GET", headers: this.headers(), signal }, this.http);
    return modelList(asArray((await response.json()).models), (model) => {
      const capabilities = Array.isArray(model.capabilities) ? model.capabilities : null;
      return { id: asString(model.name), vision: capabilities?.includes("vision"), tools: capabilities?.includes("tools") };
    });
  }
}

function toOllamaMessages(message: ModelMessage): Json[] {
  if (message.role === "user") {
    const images = message.parts.flatMap((part) => part.type === "image" ? [part.data] : []);
    return [{ role: "user", content: partsText(message.parts), ...(images.length ? { images } : {}) }];
  }
  if (message.role === "tool") return message.results.map((result) => ({ role: "tool", tool_name: result.name, content: result.content }));
  return [{
    role: "assistant", content: message.text, ...asRecord(message.native),
    ...(message.toolCalls?.length ? { tool_calls: message.toolCalls.map((call) => ({ type: "function", function: { name: call.name, arguments: call.arguments } })) } : {}),
  }];
}
