import { describe, expect, it } from "vitest";
import { ApprovalGrantStore } from "../src/main/capabilities/approval-grant-store";
import { redactSensitiveText } from "../src/main/security/trace-redaction";

describe("operator action tracing security", () => {
  it("redacts authorization, API keys, URL credentials, and local usernames", () => {
    const value = redactSensitiveText("Authorization: Bearer abc.def.ghi api_key=super-secret-value https://user:pass@example.com C:\\Users\\PrivateName\\file.txt");
    expect(value).not.toContain("abc.def.ghi"); expect(value).not.toContain("super-secret-value");
    expect(value).not.toContain("user:pass"); expect(value).not.toContain("PrivateName");
  });
  it("consumes approval grants once and rejects replay", () => {
    const store = new ApprovalGrantStore(); store.grant("request:tool:args", "revision");
    expect(store.consume("request:tool:args")).toBe("revision");
    expect(store.consume("request:tool:args")).toBeUndefined(); expect(store.size).toBe(0);
  });
  it("revokes every unconsumed grant for a cancelled request", () => {
    const store = new ApprovalGrantStore(); store.grant("one:write:a", "a"); store.grant("one:git:b", "b"); store.grant("two:write:c", "c");
    store.revokeRequest("one"); expect(store.consume("one:write:a")).toBeUndefined(); expect(store.consume("two:write:c")).toBe("c");
  });
});
