import { describe, expect, it } from "vitest";
import { runtimeEventSchema, runtimeRequestSchema } from "../src/shared/runtime-protocol";

describe("runtime protocol", () => {
  it("accepts an isolated provider connection test", () => {
    const requestId = crypto.randomUUID();
    expect(runtimeRequestSchema.parse({
      type: "provider-test",
      requestId,
      provider: { name: "openai", model: "gpt-4.1-mini", apiKey: "secret", temperature: 0, maxTokens: 64, timeoutMs: 20_000 },
    })).toMatchObject({ type: "provider-test", requestId });
    expect(runtimeEventSchema.parse({ type: "provider-tested", requestId })).toEqual({ type: "provider-tested", requestId });
    expect(runtimeEventSchema.parse({ type: "provider-test-failed", requestId })).toEqual({ type: "provider-test-failed", requestId });
  });

  it("accepts a valid isolated model request", () => {
    const request = runtimeRequestSchema.parse({
      type: "chat",
      requestId: crypto.randomUUID(),
      provider: { name: "openai", model: "gpt-4.1-mini", apiKey: "secret", temperature: 0.25, maxTokens: 2048, timeoutMs: 60_000 },
      messages: [{ role: "user", content: "Hello" }],
      mode: "ask",
    });
    expect(request.type).toBe("chat");
  });

  it("rejects malformed utility-process events", () => {
    expect(() => runtimeEventSchema.parse({ type: "delta", requestId: "not-a-uuid", content: 3 })).toThrow();
  });

  it("validates approval requests from the utility process", () => {
    const event = runtimeEventSchema.parse({
      type: "approval-request", requestId: crypto.randomUUID(), approvalId: crypto.randomUUID(),
      toolName: "write_workspace_file", args: { path: "README.md", content: "updated" },
    });
    expect(event.type).toBe("approval-request");
  });
});
