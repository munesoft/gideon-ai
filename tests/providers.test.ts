import { afterEach, describe, expect, it } from "vitest";
import { CancelledError, createProvider, ProviderError, type ModelMessage, type ProviderConfig, type ToolSpec } from "../src/runtime/providers";
import { parseRetryAfter } from "../src/runtime/providers/http";
import type { ProviderName } from "../src/shared/provider-catalog";
import { json, MockProvider, ndjson, sse, type Handler } from "./provider-harness";

let mock: MockProvider | null = null;
afterEach(async () => { await mock?.stop(); mock = null; });

const key = "test-key-abcdef123456";
const tool: ToolSpec = { name: "read_file", description: "Read a file.", parameters: { type: "object", required: ["path"], properties: { path: { type: "string" } } } };
const ask: ModelMessage[] = [{ role: "user", parts: [{ type: "text", text: "Hello" }] }];
const image: ModelMessage[] = [{ role: "user", parts: [{ type: "text", text: "What is this?" }, { type: "image", mimeType: "image/png", data: "aW1n" }] }];

async function connect(name: ProviderName, handlers: Handler[], overrides: Partial<ProviderConfig> = {}) {
  mock = await MockProvider.start(...handlers);
  const provider = createProvider({ name, model: "test-model", apiKey: key, baseUrl: mock.url, maxTokens: 512, timeoutMs: 5_000, ...overrides }, { retryBaseMs: 5 });
  return { provider, requests: mock.requests };
}
async function failure(promise: Promise<unknown>): Promise<ProviderError> {
  const error = await promise.then(() => null, (reason: unknown) => reason);
  expect(error).toBeInstanceOf(ProviderError);
  return error as ProviderError;
}
/** Runs one tool round trip and returns both results plus what the second request sent back. */
async function roundTrip(name: ProviderName, first: Handler, second: Handler) {
  const { provider, requests } = await connect(name, [first, second]);
  const call = await provider.complete({ system: "S", messages: ask, tools: [tool] });
  const final = await provider.complete({
    system: "S", tools: [tool],
    messages: [...ask, { role: "assistant", text: call.text, toolCalls: call.toolCalls, native: call.native },
      { role: "tool", results: call.toolCalls.map((item) => ({ callId: item.id, name: item.name, content: "file body", isError: false })) }],
  });
  return { call, final, requests };
}

describe("chat completions providers", () => {
  const chunk = (delta: unknown, finish: string | null = null) => ({ choices: [{ index: 0, delta, finish_reason: finish }] });

  it("streams text, reports real usage and cost, and identifies the app to OpenRouter", async () => {
    const { provider, requests } = await connect("openrouter", [sse([
      ": OPENROUTER PROCESSING\n\n", chunk({ content: "Héllo " }), chunk({ content: "wörld 🌍" }, "stop"),
      { choices: [], usage: { prompt_tokens: 12, completion_tokens: 5, cost: 0.00042 } },
    ])], { temperature: 0.4 });
    const parts: string[] = [];
    const result = await provider.complete({ system: "Be brief.", messages: ask, onText: (text) => parts.push(text) });
    expect(result).toMatchObject({ text: "Héllo wörld 🌍", stop: "end", usage: { inputTokens: 12, outputTokens: 5, costUsd: 0.00042 } });
    expect(parts.join("")).toBe(result.text);
    expect(requests[0]).toMatchObject({ url: "/chat/completions", headers: { authorization: `Bearer ${key}`, "x-openrouter-title": "Gideon AI" } });
    expect(requests[0]?.body).toMatchObject({ model: "test-model", stream: true, max_tokens: 512, temperature: 0.4, messages: [{ role: "system", content: "Be brief." }, { role: "user", content: "Hello" }] });
  });

  it("assembles parallel tool calls and replays reasoning unchanged", async () => {
    const { call, requests } = await roundTrip("openrouter", sse([
      chunk({ reasoning_details: [{ type: "reasoning.text", text: "Let me ", index: 0, id: "r1", signature: null }] }),
      chunk({ reasoning_details: [{ type: "reasoning.text", text: "look.", index: 0, id: "r1", signature: "sig" }] }),
      chunk({ tool_calls: [{ index: 0, id: "a", function: { name: "read_file", arguments: "{\"pa" } }] }),
      chunk({ tool_calls: [{ index: 1, id: "b", function: { name: "read_file", arguments: "{\"path\":\"b.txt\"}" } }, { index: 0, function: { arguments: "th\":\"a.txt\"}" } }] }),
      chunk({}, "tool_calls"),
    ]), sse([chunk({ content: "Done" }, "stop")]));
    expect(call.stop).toBe("tools");
    expect(call.toolCalls).toEqual([{ id: "a", name: "read_file", arguments: { path: "a.txt" } }, { id: "b", name: "read_file", arguments: { path: "b.txt" } }]);
    const sent = requests[1]?.body.messages as Array<Record<string, unknown>>;
    expect(sent[2]).toMatchObject({ role: "assistant", reasoning_details: [{ type: "reasoning.text", text: "Let me look.", index: 0, id: "r1", signature: "sig" }] });
    expect(sent.slice(3)).toEqual([
      { role: "tool", tool_call_id: "a", name: "read_file", content: "file body" }, { role: "tool", tool_call_id: "b", name: "read_file", content: "file body" },
    ]);
  });

  it("returns DeepSeek-style reasoning_content with the tool result", async () => {
    const { requests } = await roundTrip("deepseek", sse([
      chunk({ reasoning_content: "think " }), chunk({ reasoning_content: "hard" }),
      chunk({ tool_calls: [{ index: 0, id: "a", function: { name: "read_file", arguments: "{}" } }] }, "tool_calls"),
    ]), sse([chunk({ content: "ok" }, "stop")]));
    expect((requests[1]?.body.messages as unknown[])[2]).toMatchObject({ reasoning_content: "think hard" });
  });

  it("separates Mistral thinking chunks from the answer", async () => {
    const { provider } = await connect("mistral", [sse([
      chunk({ content: [{ type: "thinking", thinking: [{ type: "text", text: "secret" }] }] }), chunk({ content: [{ type: "text", text: "Answer" }] }, "stop"),
    ])]);
    expect((await provider.complete({ system: "S", messages: ask })).text).toBe("Answer");
  });

  it("sends images as data URLs and accepts servers that ignore streaming", async () => {
    const { provider, requests } = await connect("custom", [json(200, { choices: [{ message: { role: "assistant", content: "A cat" }, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 2 } })], { apiKey: "" });
    expect(await provider.complete({ system: "S", messages: image })).toMatchObject({ text: "A cat", usage: { inputTokens: 3, outputTokens: 2 } });
    expect(requests[0]?.headers.authorization).toBeUndefined();
    expect((requests[0]?.body.messages as unknown[])[1]).toMatchObject({ content: [{ type: "text", text: "What is this?" }, { type: "image_url", image_url: { url: "data:image/png;base64,aW1n" } }] });
  });

  it("drops or renames parameters a server rejects instead of failing", async () => {
    const { provider, requests } = await connect("custom", [
      json(400, { error: { message: "Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead." } }),
      json(400, { error: { message: "`temperature` is not supported with this model." } }),
      sse([chunk({ content: "ok" }, "stop")]),
    ], { temperature: 0.2 });
    expect((await provider.complete({ system: "S", messages: ask })).text).toBe("ok");
    expect(requests[2]?.body).toMatchObject({ max_completion_tokens: 512 });
    expect(requests[2]?.body).not.toHaveProperty("temperature");
    expect(requests[2]?.body).not.toHaveProperty("max_tokens");
  });

  it("surfaces an error that arrives in the middle of a stream", async () => {
    const { provider, requests } = await connect("openrouter", [sse([chunk({ content: "Par" }), { error: { code: 502, message: "Provider disconnected" }, choices: [{ delta: {}, finish_reason: "error" }] }])]);
    const error = await failure(provider.complete({ system: "S", messages: ask }));
    expect(error.kind).toBe("server");
    expect(requests).toHaveLength(1);
  });

  it("never runs truncated tool arguments", async () => {
    const { provider } = await connect("groq", [sse([chunk({ tool_calls: [{ index: 0, id: "a", function: { name: "read_file", arguments: "{\"path\":\"a" } }] }), chunk({}, "length")])]);
    const result = await provider.complete({ system: "S", messages: ask, tools: [tool] });
    expect(result.stop).toBe("length");
    expect(result.toolCalls[0]?.invalid).toMatch(/complete JSON/);
  });

  it("lists models with live OpenRouter prices and capabilities", async () => {
    const { provider } = await connect("openrouter", [json(200, { data: [{
      id: "vendor/model", name: "Model", context_length: 200000, pricing: { prompt: "0.000002", completion: "0.00001" },
      architecture: { input_modalities: ["text", "image"] }, supported_parameters: ["tools"],
    }, { id: "vendor/model" }, { id: "auto", pricing: { prompt: "-1", completion: "-1" } }] })]);
    const models = await provider.listModels();
    expect(models).toHaveLength(2);
    expect(models[0]).toMatchObject({ id: "vendor/model", contextLength: 200000, vision: true, tools: true });
    expect(models[0]?.inputPrice).toBeCloseTo(2);
    expect(models[1]?.inputPrice).toBeUndefined();
  });
});

describe("OpenAI responses provider", () => {
  it("replays every output item, including encrypted reasoning, in a stateless tool round trip", async () => {
    const reasoning = { type: "reasoning", id: "rs_1", encrypted_content: "opaque", summary: [] };
    const fn = { type: "function_call", id: "fc_1", call_id: "call_1", name: "read_file", arguments: "{\"path\":\"a.txt\"}" };
    const { call, final, requests } = await roundTrip("openai", sse([
      { type: "response.created", response: {} }, { type: "response.output_item.done", item: reasoning }, { type: "response.output_item.done", item: fn },
      { type: "response.completed", response: { status: "completed", output: [reasoning, fn], usage: { input_tokens: 20, output_tokens: 9 } } },
    ], { done: false }), sse([
      { type: "response.output_text.delta", delta: "All " }, { type: "response.output_text.delta", delta: "done" },
      { type: "response.completed", response: { status: "completed", output: [], usage: { input_tokens: 30, output_tokens: 2 } } },
    ], { done: false }));
    expect(call).toMatchObject({ stop: "tools", toolCalls: [{ id: "call_1", arguments: { path: "a.txt" } }], usage: { inputTokens: 20, outputTokens: 9 } });
    expect(final).toMatchObject({ text: "All done", stop: "end" });
    expect(requests[0]).toMatchObject({ url: "/responses", body: { store: false, stream: true, tools: [{ type: "function", name: "read_file", strict: false }] } });
    expect(requests[0]?.body).not.toHaveProperty("temperature");
    expect((requests[1]?.body.input as unknown[]).slice(1)).toEqual([reasoning, fn, { type: "function_call_output", call_id: "call_1", output: "file body" }]);
  });

  it("reports refusals and output limits, and uses Azure's key header", async () => {
    const { provider, requests } = await connect("azure", [
      sse([{ type: "response.refusal.delta", delta: "I can't help." }, { type: "response.completed", response: { status: "completed", output: [] } }], { done: false }),
      sse([{ type: "response.incomplete", response: { status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: [] } }], { done: false }),
    ]);
    expect(await provider.complete({ system: "S", messages: image })).toMatchObject({ stop: "refusal", stopDetail: "I can't help." });
    expect((await provider.complete({ system: "S", messages: ask })).stop).toBe("length");
    expect(requests[0]?.headers["api-key"]).toBe(key);
    expect((requests[0]?.body.input as Array<{ content: unknown[] }>)[0]?.content[1]).toEqual({ type: "input_image", image_url: "data:image/png;base64,aW1n" });
  });
});

describe("Anthropic provider", () => {
  it("replays signed thinking and returns tool results in one user turn", async () => {
    const { call, requests } = await roundTrip("claude", sse([
      { type: "message_start", message: { usage: { input_tokens: 10, cache_read_input_tokens: 90, output_tokens: 1 } } },
      { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "signed" } }, { type: "content_block_stop", index: 0 }, { type: "ping" },
      { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "tu_1", name: "read_file", input: {} } },
      { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "{\"path\":" } },
      { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "\"a.txt\"}" } },
      { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 42 } }, { type: "message_stop" },
    ], { done: false }), sse([
      { type: "message_start", message: {} }, { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Done" } },
      { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 3 } }, { type: "message_stop" },
    ], { done: false }));
    expect(call).toMatchObject({ stop: "tools", toolCalls: [{ id: "tu_1", arguments: { path: "a.txt" } }], usage: { inputTokens: 100, outputTokens: 42 } });
    expect(requests[0]).toMatchObject({ url: "/v1/messages", headers: { "x-api-key": key, "anthropic-version": "2026-10-21" }, body: { max_tokens: 512, tools: [{ name: "read_file", input_schema: tool.parameters }] } });
    for (const parameter of ["temperature", "top_p", "top_k", "thinking", "tool_choice"]) expect(requests[0]?.body).not.toHaveProperty(parameter);
    expect((requests[1]?.body.messages as unknown[]).slice(1)).toEqual([
      { role: "assistant", content: [{ type: "thinking", thinking: "", signature: "signed" }, { type: "tool_use", id: "tu_1", name: "read_file", input: { path: "a.txt" } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "tu_1", content: "file body" }] },
    ]);
  });

  it("reports refusals and treats a dropped stream as a failure, not an answer", async () => {
    const start = [{ type: "message_start", message: {} }, { type: "content_block_start", index: 0, content_block: { type: "text", text: "Half" } }];
    const { provider } = await connect("claude", [
      sse([...start, { type: "message_delta", delta: { stop_reason: "refusal", stop_details: { category: "policy" } } }, { type: "message_stop" }], { done: false }), sse(start, { done: false }),
    ]);
    expect(await provider.complete({ system: "S", messages: image })).toMatchObject({ stop: "refusal", stopDetail: "policy" });
    expect((await failure(provider.complete({ system: "S", messages: ask }))).kind).toBe("network");
  });
});

describe("Gemini provider", () => {
  it("keeps the key out of the URL and replays signed steps", async () => {
    const event = (type: string, value: object) => ({ event_type: type, ...value });
    const { call, final, requests } = await roundTrip("gemini", sse([
      event("step.start", { index: 0, step: { type: "thought" } }), event("step.delta", { index: 0, delta: { type: "thought_signature", signature: "sig" } }), event("step.stop", { index: 0 }),
      event("step.start", { index: 1, step: { type: "function_call", id: "g1", name: "read_file", arguments: {} } }),
      event("step.delta", { index: 1, delta: { type: "arguments_delta", arguments: "{\"path\":\"a.txt\"}" } }),
      event("interaction.completed", { interaction: { status: "requires_action", usage: { total_input_tokens: 50, total_output_tokens: 5, total_thought_tokens: 20 } } }),
    ]), sse([
      event("step.start", { index: 0, step: { type: "model_output" } }), event("step.delta", { index: 0, delta: { type: "text", text: "Fin" } }), event("step.delta", { index: 0, delta: { type: "text", text: "ished" } }),
      event("interaction.completed", { interaction: { status: "completed", usage: {} } }),
    ]));
    expect(call).toMatchObject({ stop: "tools", toolCalls: [{ id: "g1", arguments: { path: "a.txt" } }], usage: { inputTokens: 50, outputTokens: 25 } });
    expect(final.text).toBe("Finished");
    expect(requests[0]?.url).toBe("/interactions?alt=sse");
    expect(requests[0]?.headers["x-goog-api-key"]).toBe(key);
    expect(requests[0]?.body).toMatchObject({ store: false, system_instruction: "S", generation_config: { max_output_tokens: 512 } });
    expect((requests[1]?.body.input as unknown[]).slice(1)).toEqual([
      { type: "thought", signature: "sig" }, { type: "function_call", id: "g1", name: "read_file", arguments: { path: "a.txt" } },
      { type: "function_result", name: "read_file", call_id: "g1", result: [{ type: "text", text: "file body" }] },
    ]);
  });
});

describe("Ollama provider", () => {
  it("streams locally, calls tools with object arguments, and sends raw base64 images", async () => {
    const { call, requests } = await roundTrip("ollama", ndjson([
      { message: { thinking: "hmm" }, done: false }, { message: { content: "", tool_calls: [{ function: { name: "read_file", arguments: { path: "a.txt" } } }] }, done: false },
      { message: { content: "" }, done: true, done_reason: "stop", prompt_eval_count: 7, eval_count: 3 },
    ]), ndjson([{ message: { content: "ok" }, done: true, done_reason: "stop" }]));
    expect(call).toMatchObject({ stop: "tools", toolCalls: [{ name: "read_file", arguments: { path: "a.txt" } }], usage: { inputTokens: 7, outputTokens: 3 } });
    expect((requests[1]?.body.messages as unknown[]).slice(2)).toEqual([
      { role: "assistant", content: "", thinking: "hmm", tool_calls: [{ type: "function", function: { name: "read_file", arguments: { path: "a.txt" } } }] },
      { role: "tool", tool_name: "read_file", content: "file body" },
    ]);
  });
  it("does not send the legacy placeholder as a credential", async () => {
    const { provider, requests } = await connect("ollama", [ndjson([{ message: { content: "cat" }, done: true }])], { apiKey: "local" });
    await provider.complete({ system: "S", messages: image });
    expect(requests[0]?.headers.authorization).toBeUndefined();
    expect((requests[0]?.body.messages as unknown[])[1]).toEqual({ role: "user", content: "What is this?", images: ["aW1n"] });
  });
});

describe("transport reliability", () => {
  const ok = sse([{ choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] }]);

  it("retries temporary failures before any content arrives", async () => {
    const { provider, requests } = await connect("custom", [json(503, { error: "busy" }), json(429, { error: { message: "slow down" } }, { "retry-after": "0" }), ok]);
    expect((await provider.complete({ system: "S", messages: ask })).text).toBe("ok");
    expect(requests).toHaveLength(3);
  });
  it("gives up after bounded retries and does not retry permanent errors", async () => {
    const { provider, requests } = await connect("custom", [json(500, { error: "boom" })]);
    expect((await failure(provider.complete({ system: "S", messages: ask }))).kind).toBe("server");
    expect(requests).toHaveLength(3);
    await mock?.stop();
    const permanent = await connect("custom", [json(401, { error: { message: `Bad key ${key}` } })]);
    const error = await failure(permanent.provider.complete({ system: "S", messages: ask }));
    expect(error.kind).toBe("auth");
    expect(error.message).not.toContain(key);
    expect(permanent.requests).toHaveLength(1);
  });
  it("does not wait for a long Retry-After", async () => {
    const { provider, requests } = await connect("custom", [json(429, { error: "quota" }, { "retry-after": "3600" })]);
    expect((await failure(provider.complete({ system: "S", messages: ask }))).kind).toBe("rate-limit");
    expect(requests).toHaveLength(1);
  });
  it("refuses redirects so a key cannot follow one to another host", async () => {
    const { provider, requests } = await connect("custom", [(_request, response) => { response.writeHead(307, { location: "http://127.0.0.1:9/steal" }).end(); }]);
    expect((await failure(provider.complete({ system: "S", messages: ask }))).message).toMatch(/redirect/);
    expect(requests).toHaveLength(1);
  });
  it("times out on silence, including silence after the first words", async () => {
    const { provider } = await connect("custom", [(_request, response) => {
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.write("data: {\"choices\":[{\"delta\":{\"content\":\"a\"}}]}\n\n");
    }], { timeoutMs: 150 });
    expect((await failure(provider.complete({ system: "S", messages: ask }))).kind).toBe("timeout");
  });
  it("cancels promptly while streaming and while waiting to retry", async () => {
    const controller = new AbortController();
    const { provider } = await connect("custom", [(_request, response) => {
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.write("data: {\"choices\":[{\"delta\":{\"content\":\"a\"}}]}\n\n");
    }]);
    await expect(provider.complete({ system: "S", messages: ask, signal: controller.signal, onText: () => controller.abort() })).rejects.toBeInstanceOf(CancelledError);
    await expect(provider.complete({ system: "S", messages: ask, signal: controller.signal })).rejects.toBeInstanceOf(CancelledError);
  });
  it("explains unreachable servers and pages that are not an API", async () => {
    const offline = createProvider({ name: "lmstudio", model: "m", apiKey: "", baseUrl: "http://127.0.0.1:9", maxTokens: 64, timeoutMs: 2_000 }, { maxRetries: 0 });
    expect((await failure(offline.complete({ system: "S", messages: ask }))).kind).toBe("network");
    const { provider } = await connect("custom", [(_request, response) => { response.writeHead(200, { "content-type": "text/html" }).end("<html>Sign in</html>"); }]);
    expect((await failure(provider.complete({ system: "S", messages: ask }))).kind).toBe("protocol");
  });
  it("classifies billing, context, and retired-model errors", async () => {
    const { provider } = await connect("openai", [
      json(429, { error: { message: "You exceeded your current quota", code: "insufficient_quota" } }),
      json(400, { error: { message: "maximum context length is 8192 tokens", code: "context_length_exceeded" } }),
      json(404, { error: { message: "The model does not exist", code: "model_not_found" } }),
    ], { model: "gpt-4.1-mini" });
    expect((await failure(provider.complete({ system: "S", messages: ask }))).kind).toBe("billing");
    expect((await failure(provider.complete({ system: "S", messages: ask }))).kind).toBe("context-length");
    expect((await failure(provider.complete({ system: "S", messages: ask }))).message).toMatch(/gpt-6-luna/);
  });
  it("reads both Retry-After formats", () => {
    expect(parseRetryAfter("2")).toBe(2_000);
    expect(parseRetryAfter(new Date(10_000).toUTCString(), 4_000)).toBe(6_000);
    expect(parseRetryAfter("soon")).toBeUndefined();
  });
});
