import { randomUUID } from "node:crypto";
import {
  providerLimits, providerModelDiscoverySchema, saveProviderInputSchema,
  type ProviderConfiguration, type ProviderModelDiscovery, type ProviderName, type SaveProviderInput,
} from "@shared/contracts";
import { normalizeBaseUrl, providerCatalog, resolveBaseUrl } from "@shared/provider-catalog";
import type { RuntimeProviderTestRequest } from "@shared/runtime-protocol";
import { createProvider } from "../../runtime/providers";
import type { ProviderRepository } from "../data/repositories";
import { redactSensitiveText } from "../security/trace-redaction";
import { runsLocally } from "./provider-selection";

type Vault = { get(reference: string): string | null; set(reference: string, secret: string): void; delete(reference: string): void };
type Dependencies = {
  providers: ProviderRepository;
  vault: Vault;
  test(provider: RuntimeProviderTestRequest["provider"]): Promise<void>;
  /** Throws when organization policy forbids the provider. */
  assertAllowed?(provider: ProviderName, local: boolean): void;
};

/** Saves, tests, and discovers model providers. API keys go in and never come back out. */
export class ProviderService {
  constructor(private readonly dependencies: Dependencies) {}

  async save(value: SaveProviderInput): Promise<ProviderConfiguration> {
    const { providers, vault } = this.dependencies;
    const input = saveProviderInputSchema.parse(value);
    const definition = providerCatalog[input.provider];
    const baseUrl = customBaseUrl(input.provider, input.baseUrl);
    resolveBaseUrl(input.provider, baseUrl);
    const local = runsLocally({ provider: input.provider, baseUrl, model: input.model });
    this.dependencies.assertAllowed?.(input.provider, local);
    if (input.localOnly && !local) throw new Error("Local-only mode needs a model that runs on this computer, such as Ollama or LM Studio.");

    const saved = input.apiKey ? null : this.savedCredential(input.provider, baseUrl);
    const apiKey = input.apiKey ?? saved?.apiKey ?? "";
    if (!apiKey && definition.requiresKey) throw new Error(`Enter an API key for ${definition.label}.`);
    await this.dependencies.test({
      name: input.provider, model: input.model, baseUrl, apiKey, temperature: input.temperature,
      maxTokens: Math.min(input.maxTokens, providerLimits.maxTokens.default), timeoutMs: Math.min(input.timeoutMs, 55_000),
    });

    const before = new Set(providers.list().map((provider) => provider.credentialRef));
    const reference = saved?.reference ?? `provider:${randomUUID()}`;
    if (!saved) vault.set(reference, apiKey);
    const profile = providers.save({ ...input, baseUrl }, reference);
    const used = new Set(providers.list().map((provider) => provider.credentialRef));
    for (const old of before) if (!used.has(old)) vault.delete(old);
    return profile;
  }

  activate(id: string): ProviderConfiguration {
    const stored = this.dependencies.providers.get(id);
    if (stored) this.dependencies.assertAllowed?.(stored.provider, runsLocally(stored));
    return this.dependencies.providers.activate(id);
  }

  delete(id: string): void {
    const { orphanedCredentialRef } = this.dependencies.providers.delete(id);
    if (orphanedCredentialRef) this.dependencies.vault.delete(orphanedCredentialRef);
  }

  async discover(input: { provider: ProviderName; apiKey?: string; baseUrl?: string | null }): Promise<ProviderModelDiscovery> {
    const definition = providerCatalog[input.provider];
    const fallback = (error: string): ProviderModelDiscovery => ({ provider: input.provider, models: definition.suggestedModels, details: [], source: "fallback", error });
    try {
      const baseUrl = customBaseUrl(input.provider, input.baseUrl);
      const apiKey = input.apiKey || this.savedCredential(input.provider, baseUrl)?.apiKey || "";
      if (!apiKey && definition.requiresKey && input.provider !== "openrouter") return fallback(`Enter an API key to list the models your ${definition.label} account can use.`);
      const adapter = createProvider({ name: input.provider, model: "", apiKey, baseUrl, temperature: null, maxTokens: 64, timeoutMs: 20_000 }, { maxRetries: 1 });
      const details = (await adapter.listModels(AbortSignal.timeout(30_000))).slice(0, 2_000).sort((a, b) => a.id.localeCompare(b.id));
      if (!details.length) return fallback("The provider answered but listed no models.");
      return providerModelDiscoverySchema.parse({ provider: input.provider, models: details.map((model) => model.id), details, source: "provider", error: null });
    } catch (error) {
      return fallback(redactSensitiveText(error instanceof Error ? error.message : "The provider did not answer.", 1_000));
    }
  }

  /** A saved key is only reused for the same provider at the same address, so it can never reach another server. */
  private savedCredential(provider: ProviderName, baseUrl: string | null): { reference: string; apiKey: string } | null {
    const match = this.dependencies.providers.list().find((profile) => profile.provider === provider && profile.baseUrl === baseUrl);
    const apiKey = match ? this.dependencies.vault.get(match.credentialRef) : null;
    return match && apiKey !== null ? { reference: match.credentialRef, apiKey } : null;
  }
}

/** Null means the provider's built-in address, including when the user typed that address out. */
function customBaseUrl(provider: ProviderName, value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = normalizeBaseUrl(value), builtIn = providerCatalog[provider].baseUrl;
  return builtIn && normalized === normalizeBaseUrl(builtIn) ? null : normalized;
}
