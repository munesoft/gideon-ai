import type { ChatEvent, ProviderConfiguration } from "@shared/contracts";
import { providerCatalog } from "@shared/provider-catalog";

/** Turns an error from the main process into text for people: no IPC prefix, and no raw validation JSON. */
export function messageFrom(value: unknown): string {
  if (!(value instanceof Error)) return "An unexpected Gideon error occurred.";
  const message = value.message.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, "");
  if (!message.startsWith("[")) return message;
  try {
    const issues = JSON.parse(message) as Array<{ message?: string; path?: Array<string | number> }>;
    return issues.map((issue) => `${issue.path?.length ? `${issue.path.join(".")}: ` : ""}${issue.message ?? "invalid value"}`).join(" ");
  } catch { return message; }
}

export const providerTitle = ({ provider, label }: Pick<ProviderConfiguration, "provider" | "label">): string => label || providerCatalog[provider].label;

export function usageText(event: Extract<ChatEvent, { type: "usage_report" }>): string {
  const tokens = `${event.inputTokens.toLocaleString()} tokens in, ${event.outputTokens.toLocaleString()} out`;
  const cost = `$${event.estimatedCostUsd.toFixed(event.estimatedCostUsd < 0.01 ? 5 : 2)}`;
  switch (event.costSource) {
    case "local": return `${tokens}. Ran on this computer.`;
    case "provider": return `${tokens}. Cost ${cost}, reported by the provider.`;
    case "estimate": return `${tokens}. About ${cost} at list prices.`;
    default: return `${tokens}. Gideon has no price for this model.`;
  }
}
