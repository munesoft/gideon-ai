import { ProviderError } from "./errors";
import { send, streamError, type HttpContext } from "./http";
import type { ModelInfo, ModelMessage, ModelProvider, ModelRequest, ModelResult, ProviderConfig } from "./types";
import { asArray, asNumber, asRecord, asString, isRecord, modelList, toToolCall, type Json } from "./util";

/** Gemini Interactions API in stateless mode (`store: false`), so the full history is sent and nothing is retained for replay. */
export class GeminiProvider implements ModelProvider {
  constructor(private readonly config: ProviderConfig, private readonly baseUrl: string, private readonly http: HttpContext) {}

  // The key travels in a header. A query parameter would leak it into proxy and server logs.
  private headers(): Record<string, string> { return { "x-goog-api-key": this.config.apiKey }; }

  async complete(request: ModelRequest): Promise<ModelResult> {
    const response = await send(`${this.baseUrl}/interactions?alt=sse`, {
      headers: { ...this.headers(), "api-revision": "2026-05-20" }, signal: request.signal,
      body: {
        model: this.config.model, stream: true, store: false, system_instruction: request.system,
        input: request.messages.flatMap(toSteps),
        generation_config: {
          max_output_tokens: this.config.maxTokens,
          ...(this.config.temperature == null ? {} : { temperature: this.config.temperature }),
        },
        ...(request.tools?.length ? { tools: request.tools.map((tool) => ({ type: "function", ...tool })) } : {}),
      },
    }, this.http);

    let text = "";
    let interaction: Json | null = null;
    const steps = new Map<number, { step: Json; json: string }>();
    const addText = (value: string): void => { if (value) { text += value; request.onText?.(value); } };
    for await (const event of response.events()) {
      const type = asString(event.event_type), index = asNumber(event.index);
      if (type === "error") throw streamError(event, this.http);
      if (type === "step.start") {
        const step = { ...asRecord(event.step) };
        steps.set(index, { step, json: typeof step.arguments === "string" ? step.arguments : "" });
        if (step.type === "thought") request.onReasoning?.();
        if (step.type === "model_output") for (const part of asArray(step.content)) addText(asString(part.text));
      } else if (type === "step.delta") {
        const entry = steps.get(index), delta = asRecord(event.delta);
        if (!entry) continue;
        const { step } = entry;
        if (delta.type === "text") {
          addText(asString(delta.text));
          const content = asArray(step.content), last = content.at(-1);
          if (last?.type === "text") last.text = asString(last.text) + asString(delta.text);
          else content.push({ type: "text", text: asString(delta.text) });
          step.content = content;
        } else if (delta.type === "arguments_delta" || delta.type === "arguments") {
          entry.json += asString(delta.arguments) || asString(delta.partial_arguments);
        } else if (delta.type === "thought_signature") step.signature = delta.signature;
        else if (delta.type === "thought_summary") { request.onReasoning?.(); step.summary = [...asArray(step.summary), ...(isRecord(delta.content) ? [delta.content] : [])]; }
      } else if (type === "interaction.completed") interaction = asRecord(event.interaction);
    }
    if (!interaction) throw new ProviderError("network", this.http.label, "The answer stopped before it was finished.");

    const native: Json[] = [];
    const toolCalls = [];
    for (const [, { step, json }] of [...steps.entries()].sort(([a], [b]) => a - b)) {
      if (step.type === "function_call") {
        const call = toToolCall(asString(step.id), asString(step.name), json || step.arguments);
        toolCalls.push(call);
        step.arguments = call.arguments;
      }
      native.push(step);
    }
    const completed: Json = interaction, usage = asRecord(completed.usage), status = asString(completed.status);
    if (status === "failed") throw streamError(completed.error ?? { message: "The interaction failed." }, this.http);
    return {
      text, toolCalls,
      stop: status === "incomplete" ? "length" : toolCalls.length ? "tools" : "end",
      usage: { inputTokens: asNumber(usage.total_input_tokens), outputTokens: asNumber(usage.total_output_tokens) + asNumber(usage.total_thought_tokens) },
      native: native.length ? native : undefined,
    };
  }

  async listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
    const response = await send(`${this.baseUrl}/models?pageSize=1000`, { method: "GET", headers: this.headers(), signal }, this.http);
    return modelList(asArray((await response.json()).models), (model) => ({
      id: asString(model.name).replace(/^models\//, ""), name: asString(model.displayName) || undefined, contextLength: asNumber(model.inputTokenLimit) || undefined,
    }));
  }
}

function toSteps(message: ModelMessage): Json[] {
  if (message.role === "user") {
    return [{
      type: "user_input",
      content: message.parts.map((part) => part.type === "text" ? { type: "text", text: part.text } : { type: "image", data: part.data, mime_type: part.mimeType }),
    }];
  }
  if (message.role === "tool") {
    return message.results.map((result) => ({
      type: "function_result", name: result.name, call_id: result.callId, result: [{ type: "text", text: result.content }],
    }));
  }
  // Thought signatures must come back unchanged, so steps from this run are replayed as received.
  return Array.isArray(message.native) ? message.native as Json[] : [{ type: "model_output", content: [{ type: "text", text: message.text }] }];
}
