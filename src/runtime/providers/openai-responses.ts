import { ProviderError } from "./errors";
import { send, streamError, type HttpContext } from "./http";
import type { ModelInfo, ModelMessage, ModelProvider, ModelRequest, ModelResult, ProviderConfig } from "./types";
import { asArray, asNumber, asRecord, asString, modelList, toToolCall, type Json } from "./util";

/** OpenAI Responses API, also used by Azure OpenAI's v1 endpoint. Always stateless: nothing is stored by the provider. */
export class OpenAiResponsesProvider implements ModelProvider {
  constructor(private readonly config: ProviderConfig, private readonly baseUrl: string, private readonly http: HttpContext) {}

  private headers(): Record<string, string> {
    return this.config.name === "azure" ? { "api-key": this.config.apiKey } : { authorization: `Bearer ${this.config.apiKey}` };
  }

  async complete(request: ModelRequest): Promise<ModelResult> {
    // `temperature` is not sent: current OpenAI models do not support it.
    const response = await send(`${this.baseUrl}/responses`, {
      headers: this.headers(), signal: request.signal,
      body: {
        model: this.config.model, instructions: request.system, stream: true, store: false, max_output_tokens: this.config.maxTokens,
        input: request.messages.flatMap(toInput),
        ...(request.tools?.length ? { tools: request.tools.map((tool) => ({ type: "function", ...tool, strict: false })) } : {}),
      },
    }, this.http);

    let text = "", refusal = "";
    let final: Json | null = null;
    const items: Json[] = [];
    const consume = (event: Json): void => {
      const type = asString(event.type);
      if (type === "response.output_text.delta") { text += asString(event.delta); request.onText?.(asString(event.delta)); }
      else if (type === "response.refusal.delta") refusal += asString(event.delta);
      else if (type.startsWith("response.reasoning")) request.onReasoning?.();
      else if (type === "response.output_item.added" && asRecord(event.item).type === "reasoning") request.onReasoning?.();
      else if (type === "response.output_item.done") items.push(asRecord(event.item));
      else if (type === "response.failed") throw streamError(asRecord(event.response).error ?? event, this.http);
      else if (type === "error") throw streamError(event.error ?? event, this.http);
      else if (type === "response.completed" || type === "response.incomplete") final = asRecord(event.response);
    };
    if (response.isJson) {
      final = await response.json();
      for (const item of asArray(final.output)) for (const part of asArray(item.content)) {
        if (part.type === "output_text") { text += asString(part.text); request.onText?.(asString(part.text)); }
      }
    } else for await (const event of response.events()) consume(event);
    if (!final) throw new ProviderError("network", this.http.label, "The answer stopped before it was finished.");

    const completed: Json = final;
    const listed = asArray(completed.output);
    const output = listed.length ? listed : items;
    const toolCalls = output.filter((item) => item.type === "function_call")
      .map((item) => toToolCall(asString(item.call_id), asString(item.name), item.arguments));
    const usage = asRecord(completed.usage), reason = asString(asRecord(completed.incomplete_details).reason);
    return {
      text, toolCalls,
      stop: reason === "content_filter" || refusal ? "refusal" : completed.status === "incomplete" ? "length" : toolCalls.length ? "tools" : "end",
      stopDetail: refusal || undefined,
      usage: { inputTokens: asNumber(usage.input_tokens), outputTokens: asNumber(usage.output_tokens) },
      native: output.length ? output : undefined,
    };
  }

  async listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
    const response = await send(`${this.baseUrl}/models`, { method: "GET", headers: this.headers(), signal }, this.http);
    return modelList(asArray((await response.json()).data), (model) => ({ id: asString(model.id) }));
  }
}

function toInput(message: ModelMessage): Json[] {
  if (message.role === "user") {
    return [{
      role: "user",
      content: message.parts.map((part) => part.type === "text"
        ? { type: "input_text", text: part.text }
        : { type: "input_image", image_url: `data:${part.mimeType};base64,${part.data}` }),
    }];
  }
  if (message.role === "tool") return message.results.map((result) => ({ type: "function_call_output", call_id: result.callId, output: result.content }));
  // Output items, including encrypted reasoning, go back exactly as received.
  if (Array.isArray(message.native)) return message.native as Json[];
  return [{ role: "assistant", content: message.text }];
}
