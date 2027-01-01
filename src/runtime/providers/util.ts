import type { ContentPart, ModelInfo, ToolCall } from "./types";

export type Json = Record<string, unknown>;

export const isRecord = (value: unknown): value is Json => Boolean(value) && typeof value === "object" && !Array.isArray(value);
export const asRecord = (value: unknown): Json => isRecord(value) ? value : {};
export const asArray = (value: unknown): Json[] => Array.isArray(value) ? value.filter(isRecord) : [];
export const asString = (value: unknown): string => typeof value === "string" ? value : "";
export const asNumber = (value: unknown): number => typeof value === "number" && Number.isFinite(value) ? value : 0;

export const partsText = (parts: ContentPart[]): string => parts.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n");

/** Parses streamed tool arguments. Anything other than a complete JSON object is flagged so it can never run. */
export function toToolCall(id: string, name: string, rawArguments: unknown): ToolCall {
  const callId = id || `call_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
  if (isRecord(rawArguments)) return { id: callId, name, arguments: rawArguments };
  const text = asString(rawArguments).trim();
  if (!text) return { id: callId, name, arguments: {} };
  try {
    const parsed = JSON.parse(text) as unknown;
    if (isRecord(parsed)) return { id: callId, name, arguments: parsed };
  } catch { /* Flagged below. */ }
  return { id: callId, name, arguments: {}, invalid: "The tool arguments were not a complete JSON object." };
}

export function modelList(values: Json[], read: (value: Json) => ModelInfo): ModelInfo[] {
  const seen = new Set<string>();
  return values.map(read).filter((model) => model.id && !seen.has(model.id) && Boolean(seen.add(model.id)));
}
