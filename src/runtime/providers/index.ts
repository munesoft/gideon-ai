import { providerCatalog, resolveBaseUrl, retiredModelNotice } from "@shared/provider-catalog";
import { AnthropicProvider } from "./anthropic";
import { ProviderError } from "./errors";
import { GeminiProvider } from "./gemini";
import type { HttpContext } from "./http";
import { OllamaProvider } from "./ollama";
import { OpenAiChatProvider } from "./openai-chat";
import { OpenAiResponsesProvider } from "./openai-responses";
import type { ModelProvider, ModelRequest, ModelResult, ProviderConfig } from "./types";

export * from "./types";
export { ProviderError } from "./errors";
export { CancelledError } from "./http";

export type ProviderOptions = Pick<HttpContext, "maxRetries" | "retryBaseMs">;

/** Builds the adapter for a configuration. This is the only place that maps a vendor to a wire protocol. */
export function createProvider(config: ProviderConfig, options: ProviderOptions = {}): ModelProvider {
  const definition = providerCatalog[config.name];
  const baseUrl = resolveBaseUrl(config.name, config.baseUrl);
  const http: HttpContext = { label: definition.label, apiKey: config.apiKey, timeoutMs: config.timeoutMs, ...options };
  const provider = (() => {
    switch (definition.wire) {
      case "openai-chat": return new OpenAiChatProvider(config, baseUrl, http);
      case "openai-responses": return new OpenAiResponsesProvider(config, baseUrl, http);
      case "anthropic": return new AnthropicProvider(config, baseUrl, http);
      case "gemini": return new GeminiProvider(config, baseUrl, http);
      case "ollama": return new OllamaProvider(config, baseUrl, http);
    }
  })();
  return {
    listModels: (signal) => provider.listModels(signal),
    async complete(request: ModelRequest): Promise<ModelResult> {
      try { return await provider.complete(request); }
      catch (error) {
        const notice = error instanceof ProviderError && error.kind === "not-found" ? retiredModelNotice(config.name, config.model) : null;
        if (notice) throw new ProviderError("not-found", definition.label, notice);
        throw error;
      }
    },
  };
}
