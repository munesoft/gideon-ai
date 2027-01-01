import { describe, expect, it } from "vitest";
import { isLocalProvider, normalizeBaseUrl, providerCatalog, providerNames, providerNameSchema, resolveBaseUrl, usageCost } from "../src/shared/provider-catalog";

describe("provider catalog", () => {
  it("defines every provider with a usable endpoint or an explicit requirement", () => {
    expect(providerNames.sort()).toEqual([...providerNameSchema.options].sort());
    for (const name of providerNames) {
      const definition = providerCatalog[name];
      if (definition.baseUrl) expect(normalizeBaseUrl(definition.baseUrl)).toBe(definition.baseUrl);
      else expect(() => resolveBaseUrl(name)).toThrow(/base URL/);
      if (definition.defaultModel) expect(definition.retired?.[definition.defaultModel]).toBeUndefined();
    }
  });
  it("accepts safe endpoints and rejects ones that could expose a key", () => {
    expect(normalizeBaseUrl(" https://models.example.com/v1/ ")).toBe("https://models.example.com/v1");
    for (const url of ["http://localhost:8000/v1", "http://192.168.1.20:8000/v1", "http://172.20.0.4/v1", "http://[::1]:8080"]) expect(() => normalizeBaseUrl(url)).not.toThrow();
    for (const url of ["http://models.example.com/v1", "http://172.32.0.1/v1", "https://user:pass@example.com", "https://example.com/v1?key=1", "file:///etc/passwd", "nonsense"]) expect(() => normalizeBaseUrl(url)).toThrow();
  });
  it("treats only loopback endpoints and non-cloud models as local", () => {
    expect(isLocalProvider("ollama")).toBe(true);
    expect(isLocalProvider("ollama", null, "gpt-oss:120b-cloud")).toBe(false);
    expect(isLocalProvider("ollama", "http://192.168.1.5:11434")).toBe(false);
    expect(isLocalProvider("custom", "http://127.0.0.1:8000/v1")).toBe(true);
    expect(isLocalProvider("custom", "https://127.0.0.1.example.com")).toBe(false);
    expect(isLocalProvider("openai")).toBe(false);
  });
  it("never invents a price", () => {
    const tokens = { inputTokens: 1_000_000, outputTokens: 100_000 };
    expect(usageCost({ provider: "claude", model: "claude-opus-5-6", ...tokens })).toEqual({ costUsd: 6, source: "estimate" });
    expect(usageCost({ provider: "claude", model: "some-new-model", ...tokens })).toEqual({ costUsd: 0, source: "unknown" });
    expect(usageCost({ provider: "openrouter", model: "x", reportedCostUsd: 0.5, ...tokens })).toEqual({ costUsd: 0.5, source: "provider" });
    expect(usageCost({ provider: "ollama", model: "qwen3", ...tokens }).source).toBe("local");
    expect(usageCost({ provider: "openai", model: "gpt-6-luna", baseUrl: "https://proxy.example.com/v1", ...tokens }).source).toBe("unknown");
  });
});
