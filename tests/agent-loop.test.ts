import { describe, expect, it, vi } from "vitest";
import { runAgent, toModelMessages, type AgentRun, type AgentTool } from "../src/runtime/agent-loop";
import { CancelledError, type ModelProvider, type ModelRequest, type ModelResult } from "../src/runtime/providers";

const usage = { inputTokens: 10, outputTokens: 5 };
const answer = (text: string): ModelResult => ({ text, toolCalls: [], stop: "end", usage });
const calls = (...names: string[]): ModelResult => ({
  text: "", stop: "tools", usage, native: [{ opaque: names.join() }],
  toolCalls: names.map((name, index) => ({ id: `${name}-${index}`, name, arguments: { path: `${name}.txt` } })),
});
const tool = (name: string, approval = false): AgentTool => ({
  name, description: name, approval, parameters: { type: "object", required: ["path"], properties: { path: { type: "string" } } },
});

function scripted(...results: ModelResult[]): { provider: ModelProvider; seen: ModelRequest["messages"][] } {
  const seen: ModelRequest["messages"][] = [];
  return { seen, provider: {
    listModels: async () => [],
    complete: async (request) => {
      seen.push(structuredClone(request.messages));
      const next = results[Math.min(seen.length, results.length) - 1]!;
      if (next.text) request.onText?.(next.text);
      return next;
    },
  } };
}

function start(provider: ModelProvider, overrides: Partial<AgentRun> = {}): { result: Promise<string>; streamed: () => string } {
  let text = "";
  return { streamed: () => text, result: runAgent({
    provider, system: "system", history: [{ role: "user", content: "go" }], tools: [], signal: new AbortController().signal,
    approve: async () => ({ approved: true }), execute: async () => "ok", onText: (chunk) => { text += chunk; }, ...overrides,
  }) };
}

describe("agent loop", () => {
  it("runs several tools over several steps and returns every result to the model", async () => {
    const { provider, seen } = scripted(calls("read", "list"), { ...calls("write"), text: "Now writing." }, answer("Finished."));
    const order: string[] = [];
    const run = start(provider, {
      tools: [tool("read"), tool("list"), tool("write", true)],
      approve: async (name) => { order.push(`approve ${name}`); return { approved: true }; },
      execute: async (name) => { order.push(`run ${name}`); return { from: name }; },
    });
    expect(await run.result).toBe("Now writing.\n\nFinished.");
    expect(run.streamed()).toBe("Now writing.\n\nFinished.");
    expect(order).toEqual(["run read", "run list", "approve write", "run write"]);
    expect(seen[1]?.slice(1)).toEqual([
      { role: "assistant", text: "", toolCalls: calls("read", "list").toolCalls, native: [{ opaque: "read,list" }] },
      { role: "tool", results: [
        { callId: "read-0", name: "read", content: "{\"from\":\"read\"}", isError: false },
        { callId: "list-1", name: "list", content: "{\"from\":\"list\"}", isError: false },
      ] },
    ]);
    // Later requests only ever append to earlier ones.
    expect(seen[2]?.slice(0, 3)).toEqual(seen[1]);
  });

  it("never runs a denied, unknown, malformed, or incomplete call and lets the model recover", async () => {
    const bad: ModelResult = { text: "", stop: "tools", usage, toolCalls: [
      { id: "1", name: "write", arguments: { path: "a" } }, { id: "2", name: "format_disk", arguments: {} },
      { id: "3", name: "read", arguments: {}, invalid: "The tool arguments were not a complete JSON object." }, { id: "4", name: "read", arguments: {} },
    ] };
    const { provider, seen } = scripted(bad, answer("Understood."));
    const execute = vi.fn(async () => "ran");
    expect(await start(provider, { tools: [tool("write", true), tool("read")], approve: async () => ({ approved: false }), execute }).result).toBe("Understood.");
    expect(execute).not.toHaveBeenCalled();
    const last = seen[1]?.at(-1);
    const results = last?.role === "tool" ? last.results : [];
    expect(results.every((result) => result.isError)).toBe(true);
    expect(results.map((result) => result.content)).toEqual([
      expect.stringMatching(/user denied/i), expect.stringMatching(/no tool named format_disk/i),
      expect.stringMatching(/complete JSON object/i), "Missing required arguments: path.",
    ]);
  });

  it("passes on why an action could not be previewed, and reports tool failures", async () => {
    const { provider, seen } = scripted(calls("write"), calls("read"), answer("Done."));
    await start(provider, {
      tools: [tool("write", true), tool("read")], approve: async () => ({ approved: false, reason: "Path does not exist." }),
      execute: async () => { throw new Error("Binary file."); },
    }).result;
    expect(seen[1]?.at(-1)).toMatchObject({ results: [{ content: "Path does not exist.", isError: true }] });
    expect(seen[2]?.at(-1)).toMatchObject({ results: [{ content: "Binary file.", isError: true }] });
  });

  it("does not run calls from a reply that was cut off", async () => {
    const { provider, seen } = scripted({ ...calls("write"), stop: "length" }, answer("Smaller."));
    const execute = vi.fn(async () => "ran");
    await start(provider, { tools: [tool("write")], execute }).result;
    expect(execute).not.toHaveBeenCalled();
    expect(seen[1]?.at(-1)).toMatchObject({ results: [{ isError: true, content: expect.stringMatching(/cut off/) as string }] });
  });

  it("stops at the step limit, truncates large results, and reports usage for each step", async () => {
    const { provider, seen } = scripted(calls("read"));
    const onUsage = vi.fn();
    const text = await start(provider, { tools: [tool("read")], maxSteps: 3, onUsage, execute: async () => "x".repeat(100_000) }).result;
    expect(text).toMatch(/stopped after 3 steps/);
    expect(seen).toHaveLength(3);
    expect(onUsage).toHaveBeenCalledTimes(3);
    const last = seen[1]?.at(-1);
    expect(last?.role === "tool" && last.results[0]!.content.length).toBeLessThan(41_000);
  });

  it("cancels while waiting for approval without running the action", async () => {
    const controller = new AbortController();
    const execute = vi.fn(async () => "ran");
    const run = start(scripted(calls("write")).provider, {
      tools: [tool("write", true)], signal: controller.signal, execute,
      approve: async () => { controller.abort(); return { approved: true }; },
    });
    await expect(run.result).rejects.toBeInstanceOf(CancelledError);
    expect(execute).not.toHaveBeenCalled();
  });

  it("explains refusals, empty replies, and output limits", async () => {
    await expect(start(scripted({ ...answer(""), stop: "refusal", stopDetail: "Category: cyber." }).provider).result).rejects.toThrow(/declined this request. Category: cyber/);
    await expect(start(scripted(answer("")).provider).result).rejects.toThrow(/empty response/);
    expect(await start(scripted({ ...answer("Part"), stop: "length" }).provider).result).toMatch(/^Part\n\n_The reply reached the output limit/);
  });

  it("builds alternating history with images and drops leading or empty assistant turns", () => {
    expect(toModelMessages([
      { role: "assistant", content: "hello" }, { role: "user", content: "one" },
      { role: "user", content: "two", images: [{ mimeType: "image/png", data: "AAAA" }] },
      { role: "assistant", content: " " }, { role: "assistant", content: "reply" }, { role: "user", content: "three" },
    ])).toEqual([
      { role: "user", parts: [{ type: "text", text: "one" }, { type: "image", mimeType: "image/png", data: "AAAA" }, { type: "text", text: "two" }] },
      { role: "assistant", text: "reply" }, { role: "user", parts: [{ type: "text", text: "three" }] },
    ]);
  });
});
