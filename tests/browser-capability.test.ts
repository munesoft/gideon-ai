import { describe, expect, it } from "vitest";
import { redactFormPreview, validateBrowserUrl, validateFormFields } from "../src/main/capabilities/browser-capability";

describe("browser capability policy", () => {
  it("allows public HTTPS while stripping credentials and fragments", () => {
    const url = validateBrowserUrl("https://user:pass@example.com/path#private");
    expect(url.toString()).toBe("https://example.com/path");
  });
  it("blocks HTTP, localhost, private IPv4, and private IPv6", () => {
    for (const value of ["http://example.com", "https://localhost", "https://127.0.0.1", "https://10.0.0.1", "https://192.168.1.1", "https://[::1]"]) {
      expect(() => validateBrowserUrl(value)).toThrow();
    }
  });
  it("bounds form fields and redacts sensitive preview values", () => {
    const fields = validateFormFields({ email: "hello@example.com", password: "never-show", apiToken: "secret" });
    const preview = redactFormPreview(fields);
    expect(preview).toContain("hello@example.com"); expect(preview).not.toContain("never-show"); expect(preview).not.toContain("secret");
  });
});
