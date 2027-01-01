import { CancelledError, type ContentPart, type ModelMessage, type ModelProvider, type ModelUsage, type ToolCall, type ToolResult, type ToolSpec } from "./providers";

export type AgentTool = ToolSpec & { approval: boolean };
export type ApprovalOutcome = { approved: boolean; reason?: string };
export type HistoryMessage = { role: "user" | "assistant"; content: string; images?: Array<{ mimeType: string; data: string }> };
export type AgentPhase = "thinking" | "writing" | "tools";

export type AgentRun = {
  provider: ModelProvider;
  system: string;
  history: HistoryMessage[];
  tools: AgentTool[];
  signal: AbortSignal;
  maxSteps?: number;
  /** Asks the user. Rejects only when the run is cancelled. */
  approve(tool: string, args: Record<string, unknown>): Promise<ApprovalOutcome>;
  execute(tool: string, args: Record<string, unknown>): Promise<unknown>;
  onText(text: string): void;
  onProgress?(step: number, phase: AgentPhase): void;
  onUsage?(usage: ModelUsage): void;
};

export const defaultMaxSteps = 40;
const maxToolResultChars = 40_000;

/**
 * The provider-neutral agent loop: ask the model, run the tools it requests one at a time, return
 * the results, and repeat until it answers. Every problem with a tool call (unknown name, bad
 * arguments, a denial, a failure) goes back to the model as an error result, so it can correct
 * itself or explain. Messages are only ever appended, which keeps provider prompt caches valid and
 * satisfies providers that verify their own earlier output blocks.
 */
export async function runAgent(run: AgentRun): Promise<string> {
  const maxSteps = run.maxSteps ?? defaultMaxSteps;
  const messages = toModelMessages(run.history);
  const tools = new Map(run.tools.map((tool) => [tool.name, tool]));
  const specs = run.tools.map(({ name, description, parameters }) => ({ name, description, parameters }));
  let output = "";
  const write = (text: string): void => { output += text; run.onText(text); };

  for (let step = 1; step <= maxSteps; step++) {
    throwIfCancelled(run.signal);
    run.onProgress?.(step, "thinking");
    let wroteText = false;
    const result = await run.provider.complete({
      system: run.system, messages, ...(specs.length ? { tools: specs } : {}), signal: run.signal,
      onText: (text) => {
        if (!text) return;
        if (!wroteText) {
          wroteText = true;
          run.onProgress?.(step, "writing");
          if (output) write("\n\n");
        }
        write(text);
      },
    });
    throwIfCancelled(run.signal);
    run.onUsage?.(result.usage);

    if (result.stop === "refusal") {
      throw new Error(`The model declined this request.${result.stopDetail ? ` ${result.stopDetail}` : ""} Rephrase it, or choose another model in Settings.`);
    }
    if (!result.toolCalls.length) {
      if (result.stop === "length") write(`${output ? "\n\n" : ""}_The reply reached the output limit. Ask Gideon to continue, or raise the output limit in Settings._`);
      if (!output.trim()) throw new Error("The model returned an empty response. Try again, or choose another model.");
      return output;
    }

    messages.push({ role: "assistant", text: result.text, toolCalls: result.toolCalls, native: result.native });
    run.onProgress?.(step, "tools");
    const results: ToolResult[] = [];
    for (const call of result.toolCalls) {
      throwIfCancelled(run.signal);
      results.push(result.stop === "length"
        ? failure(call, "The reply was cut off by the output limit before this call was complete, so it was not run. Use smaller steps.")
        : await runTool(call, tools.get(call.name), run));
    }
    messages.push({ role: "tool", results });
  }
  write(`${output ? "\n\n" : ""}_Gideon stopped after ${maxSteps} steps in one request. Review the results, then ask it to continue._`);
  return output;
}

async function runTool(call: ToolCall, tool: AgentTool | undefined, run: AgentRun): Promise<ToolResult> {
  if (!tool) return failure(call, `There is no tool named ${call.name}. Use only the tools provided.`);
  if (call.invalid) return failure(call, call.invalid);
  const missing = missingArguments(tool, call.arguments);
  if (missing.length) return failure(call, `Missing required arguments: ${missing.join(", ")}.`);
  try {
    if (tool.approval) {
      const outcome = await run.approve(call.name, call.arguments);
      if (!outcome.approved) {
        return failure(call, outcome.reason ?? "The user denied this action, so it was not performed. Do not try it again unless they ask. Continue without it, or explain what is needed.");
      }
    }
    throwIfCancelled(run.signal);
    return { callId: call.id, name: call.name, content: toolContent(await run.execute(call.name, call.arguments)), isError: false };
  } catch (error) {
    if (error instanceof CancelledError || run.signal.aborted) throw new CancelledError();
    return failure(call, error instanceof Error ? error.message : "The tool failed.");
  }
}

const failure = (call: ToolCall, content: string): ToolResult => ({ callId: call.id, name: call.name, content, isError: true });

function missingArguments(tool: AgentTool, args: Record<string, unknown>): string[] {
  const required = tool.parameters.required;
  return Array.isArray(required) ? required.filter((key): key is string => typeof key === "string" && args[key] === undefined) : [];
}

function toolContent(value: unknown): string {
  const text = typeof value === "string" ? value : JSON.stringify(value) ?? "Done.";
  if (text.length <= maxToolResultChars) return text;
  return `${text.slice(0, maxToolResultChars)}\n[Truncated: ${text.length - maxToolResultChars} more characters. Ask for a smaller range if you need them.]`;
}

/** Converts saved messages, merging neighbours with the same role because some providers require strict alternation. */
export function toModelMessages(history: HistoryMessage[]): ModelMessage[] {
  const messages: ModelMessage[] = [];
  for (const entry of history) {
    const previous = messages.at(-1);
    if (entry.role === "assistant") {
      if (!previous || !entry.content.trim()) continue;
      if (previous.role === "assistant") previous.text += `\n\n${entry.content}`;
      else messages.push({ role: "assistant", text: entry.content });
      continue;
    }
    const parts: ContentPart[] = [
      ...(entry.images ?? []).map((image): ContentPart => ({ type: "image", mimeType: image.mimeType, data: image.data })),
      ...(entry.content ? [{ type: "text", text: entry.content } as const] : []),
    ];
    if (previous?.role === "user") previous.parts.push(...parts);
    else messages.push({ role: "user", parts });
  }
  return messages;
}

function throwIfCancelled(signal: AbortSignal): void { if (signal.aborted) throw new CancelledError(); }
