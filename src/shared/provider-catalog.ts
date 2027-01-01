import { z } from "zod";

/**
 * The single source of truth for model providers. The runtime, the main process, and the settings
 * UI all read this catalog, so adding a vendor that speaks one of the supported wire protocols is a
 * data change. Model identifiers here are only starting suggestions: every provider accepts any
 * model name, and live discovery lists whatever the account can use today.
 */
export const providerWireSchema = z.enum(["openai-chat", "openai-responses", "anthropic", "gemini", "ollama"]);
export type ProviderWire = z.infer<typeof providerWireSchema>;

export const providerNameSchema = z.enum([
  "openai", "claude", "gemini", "mistral", "openrouter", "ollama",
  "azure", "groq", "xai", "deepseek", "together", "fireworks", "moonshot", "lmstudio", "custom",
]);
export type ProviderName = z.infer<typeof providerNameSchema>;

export type ModelPrice = { input: number; output: number };
export type ProviderDefinition = {
  label: string;
  wire: ProviderWire;
  /** Built-in endpoint. Null means the user must supply one. */
  baseUrl: string | null;
  /** An example shown in the base URL field. */
  baseUrlHint: string;
  requiresKey: boolean;
  /** True when the built-in endpoint runs on this computer. */
  local: boolean;
  defaultModel: string;
  suggestedModels: string[];
  /** USD per million tokens, from the vendor's published price list on `pricesCheckedOn`. */
  prices?: Record<string, ModelPrice>;
  /** Models the vendor has retired or scheduled for shutdown, with the suggested replacement. */
  retired?: Record<string, { note: string; replacement: string }>;
  keyUrl?: string;
  note?: string;
};

export const pricesCheckedOn = "2027-01-01";

const gpt4Shutdown = "OpenAI shuts this model down on January 14, 2027.";

export const providerCatalog: Record<ProviderName, ProviderDefinition> = {
  openai: {
    label: "OpenAI", wire: "openai-responses", baseUrl: "https://api.openai.com/v1", baseUrlHint: "https://api.openai.com/v1",
    requiresKey: true, local: false, defaultModel: "gpt-6.2-sol",
    suggestedModels: ["gpt-6.2-sol", "gpt-6.3-astra", "gpt-6.1-terra", "gpt-6-luna"],
    prices: {
      "gpt-6.3-astra": { input: 8, output: 40 }, "gpt-6.2-sol": { input: 2, output: 10 },
      "gpt-6.1-terra": { input: 1, output: 5 }, "gpt-6-luna": { input: 0.1, output: 0.5 },
    },
    retired: {
      "gpt-4o": { note: gpt4Shutdown, replacement: "gpt-6-luna" }, "gpt-4o-mini": { note: gpt4Shutdown, replacement: "gpt-6-luna" },
      "gpt-4.1": { note: gpt4Shutdown, replacement: "gpt-6-luna" }, "gpt-4.1-mini": { note: gpt4Shutdown, replacement: "gpt-6-luna" },
    },
    keyUrl: "https://platform.openai.com/api-keys",
  },
  claude: {
    label: "Anthropic Claude", wire: "anthropic", baseUrl: "https://api.anthropic.com", baseUrlHint: "https://api.anthropic.com",
    requiresKey: true, local: false, defaultModel: "claude-opus-5-6",
    suggestedModels: ["claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5", "claude-fable-5-2"],
    prices: {
      "claude-opus-5-6": { input: 4, output: 20 }, "claude-sonnet-5-6": { input: 2, output: 10 },
      "claude-haiku-5-5": { input: 0.1, output: 0.5 }, "claude-fable-5-2": { input: 8, output: 40 },
    },
    keyUrl: "https://platform.claude.com/keys/api-keys",
    note: "Claude Opus 5.6 requires 30-day data retention on the Anthropic organization.",
  },
  gemini: {
    label: "Google Gemini", wire: "gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    baseUrlHint: "https://generativelanguage.googleapis.com/v1beta", requiresKey: true, local: false, defaultModel: "gemini-helium",
    suggestedModels: ["gemini-helium", "gemini-4-neon", "gemini-4-carbon", "gemini-3.5-flash-lite"],
    prices: { "gemini-helium": { input: 1.5, output: 7.5 }, "gemini-4-neon": { input: 3, output: 15 } },
    retired: {
      "gemini-2.0-flash": { note: "Google has retired this model.", replacement: "gemini-helium" },
      "gemini-2.5-flash": { note: "Google has retired this model.", replacement: "gemini-helium" },
      "gemini-2.5-pro": { note: "Google has retired this model.", replacement: "gemini-4-neon" },
    },
    keyUrl: "https://aistudio.google.com/apikey",
  },
  openrouter: {
    label: "OpenRouter", wire: "openai-chat", baseUrl: "https://openrouter.ai/api/v1", baseUrlHint: "https://openrouter.ai/api/v1",
    requiresKey: true, local: false, defaultModel: "openrouter/auto",
    suggestedModels: ["openrouter/auto", "~openai/gpt-sol-latest", "~anthropic/claude-sonnet-latest"],
    keyUrl: "https://openrouter.ai/settings/keys",
    note: "One key for hundreds of models. Discover lists them all, with live prices.",
  },
  mistral: {
    label: "Mistral", wire: "openai-chat", baseUrl: "https://api.mistral.ai/v1", baseUrlHint: "https://api.mistral.ai/v1",
    requiresKey: true, local: false, defaultModel: "mistral-large-latest",
    suggestedModels: ["mistral-large-latest", "mistral-5-flash", "mistral-small-latest", "mistral-5-nano"],
    prices: { "mistral-large-latest": { input: 0.7, output: 2.1 }, "mistral-large-4-0": { input: 0.7, output: 2.1 } },
    keyUrl: "https://console.mistral.ai/api-keys",
  },
  groq: {
    label: "Groq", wire: "openai-chat", baseUrl: "https://api.groq.com/openai/v1", baseUrlHint: "https://api.groq.com/openai/v1",
    requiresKey: true, local: false, defaultModel: "openai/gpt-oss-120b", suggestedModels: ["openai/gpt-oss-120b"],
    keyUrl: "https://console.groq.com/keys",
  },
  xai: {
    label: "xAI Grok", wire: "openai-chat", baseUrl: "https://api.x.ai/v1", baseUrlHint: "https://api.x.ai/v1",
    requiresKey: true, local: false, defaultModel: "grok-4.7", suggestedModels: ["grok-4.7"],
    prices: { "grok-4.7": { input: 2, output: 6 } }, keyUrl: "https://console.x.ai",
  },
  deepseek: {
    label: "DeepSeek", wire: "openai-chat", baseUrl: "https://api.deepseek.com", baseUrlHint: "https://api.deepseek.com",
    requiresKey: true, local: false, defaultModel: "deepseek-flash", suggestedModels: ["deepseek-flash", "deepseek-v4-pro"],
    keyUrl: "https://platform.deepseek.com/api_keys",
  },
  moonshot: {
    label: "Moonshot Kimi", wire: "openai-chat", baseUrl: "https://api.moonshot.ai/v1", baseUrlHint: "https://api.moonshot.ai/v1",
    requiresKey: true, local: false, defaultModel: "kimi-k3.1-pro", suggestedModels: ["kimi-k3.1-pro"],
    keyUrl: "https://platform.kimi.ai/console/api-keys",
  },
  together: {
    label: "Together AI", wire: "openai-chat", baseUrl: "https://api.together.ai/v1", baseUrlHint: "https://api.together.ai/v1",
    requiresKey: true, local: false, defaultModel: "", suggestedModels: [], keyUrl: "https://api.together.ai/settings/api-keys",
    note: "Enter a model ID, or paste your key and choose Discover.",
  },
  fireworks: {
    label: "Fireworks AI", wire: "openai-chat", baseUrl: "https://api.fireworks.ai/inference/v1", baseUrlHint: "https://api.fireworks.ai/inference/v1",
    requiresKey: true, local: false, defaultModel: "", suggestedModels: [], keyUrl: "https://app.fireworks.ai/settings/users/api-keys",
    note: "Enter a model ID, or paste your key and choose Discover.",
  },
  azure: {
    label: "Azure OpenAI", wire: "openai-responses", baseUrl: null, baseUrlHint: "https://RESOURCE.openai.azure.com/openai/v1",
    requiresKey: true, local: false, defaultModel: "", suggestedModels: [],
    note: "The model is the deployment name you chose in Azure.",
  },
  ollama: {
    label: "Ollama (this computer)", wire: "ollama", baseUrl: "http://127.0.0.1:11434", baseUrlHint: "http://127.0.0.1:11434",
    requiresKey: false, local: true, defaultModel: "qwen3", suggestedModels: ["qwen3", "gemma4", "gpt-oss"],
    note: "Act mode needs a tool-capable model. Ollama recommends a context length of at least 64000 tokens for agents.",
  },
  lmstudio: {
    label: "LM Studio (this computer)", wire: "openai-chat", baseUrl: "http://127.0.0.1:1234/v1", baseUrlHint: "http://127.0.0.1:1234/v1",
    requiresKey: false, local: true, defaultModel: "", suggestedModels: [], note: "Load a model in LM Studio, start its server, then choose Discover.",
  },
  custom: {
    label: "Custom (OpenAI-compatible)", wire: "openai-chat", baseUrl: null, baseUrlHint: "http://127.0.0.1:8000/v1",
    requiresKey: false, local: false, defaultModel: "", suggestedModels: [],
    note: "Any server with an OpenAI-style /chat/completions endpoint, such as vLLM, llama.cpp, or LiteLLM.",
  },
};

export const providerNames = Object.keys(providerCatalog) as ProviderName[];

function hostnameOf(url: string): string | null {
  try { return new URL(url).hostname.replace(/^\[|\]$/g, "").toLowerCase(); } catch { return null; }
}

export function isLoopbackHost(hostname: string): boolean {
  return hostname === "localhost" || hostname.endsWith(".localhost") || hostname === "::1" || /^127(?:\.\d{1,3}){3}$/.test(hostname);
}

function isPrivateNetworkHost(hostname: string): boolean {
  const octets = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(hostname);
  if (!octets) return hostname.endsWith(".local") || hostname.endsWith(".lan") || hostname.endsWith(".internal");
  const first = Number(octets[1]), second = Number(octets[2]);
  return first === 10 || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168);
}

/** Plain HTTP would expose keys and prompts on the way to an internet server. */
export function assertEncryptedOrPrivate(url: URL): void {
  if (url.protocol === "https:") return;
  if (url.protocol !== "http:") throw new Error("The address must start with https:// or http://.");
  const hostname = hostnameOf(url.href) ?? "";
  if (!isLoopbackHost(hostname) && !isPrivateNetworkHost(hostname)) {
    throw new Error("Use https:// for servers on the internet, so your key and prompts are encrypted in transit.");
  }
}

/** Validates and normalizes a user-supplied endpoint. Plain HTTP is only accepted on this computer or a private network. */
export function normalizeBaseUrl(value: string): string {
  let url: URL;
  try { url = new URL(value.trim()); } catch { throw new Error("The base URL is not a valid web address."); }
  if (url.username || url.password) throw new Error("Do not put credentials in the base URL. Use the API key field.");
  if (url.search || url.hash) throw new Error("The base URL cannot contain a query string or fragment.");
  assertEncryptedOrPrivate(url);
  return url.href.replace(/\/+$/, "");
}

export function resolveBaseUrl(provider: ProviderName, baseUrl?: string | null): string {
  const resolved = baseUrl?.trim() ? normalizeBaseUrl(baseUrl) : providerCatalog[provider].baseUrl;
  if (!resolved) throw new Error(`${providerCatalog[provider].label} needs a base URL.`);
  return resolved;
}

/** True only when prompts stay on this computer: a loopback endpoint and not an Ollama cloud model. */
export function isLocalProvider(provider: ProviderName, baseUrl?: string | null, model = ""): boolean {
  if (provider === "ollama" && /[:-]cloud$/i.test(model.trim())) return false;
  const endpoint = baseUrl?.trim() || providerCatalog[provider].baseUrl;
  const hostname = endpoint ? hostnameOf(endpoint) : null;
  return hostname !== null && isLoopbackHost(hostname);
}

export function retiredModelNotice(provider: ProviderName, model: string): string | null {
  const entry = providerCatalog[provider].retired?.[model.trim()];
  return entry ? `${entry.note} Suggested replacement: ${entry.replacement}.` : null;
}

export type CostSource = "provider" | "estimate" | "local" | "unknown";

/** Prefers the cost the provider reported, then the published price list. Unknown prices are never guessed. */
export function usageCost(input: {
  provider: ProviderName; model: string; baseUrl?: string | null; inputTokens: number; outputTokens: number; reportedCostUsd?: number;
}): { costUsd: number; source: CostSource } {
  if (input.reportedCostUsd !== undefined) return { costUsd: input.reportedCostUsd, source: "provider" };
  if (isLocalProvider(input.provider, input.baseUrl, input.model)) return { costUsd: 0, source: "local" };
  const price = input.baseUrl?.trim() ? undefined : providerCatalog[input.provider].prices?.[input.model];
  if (!price) return { costUsd: 0, source: "unknown" };
  return { costUsd: Number(((input.inputTokens * price.input + input.outputTokens * price.output) / 1_000_000).toFixed(8)), source: "estimate" };
}
