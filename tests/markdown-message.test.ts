import { describe, expect, it } from "vitest";
import { safeMarkdownUrl } from "../src/renderer/src/markdown-safety";

describe("Markdown message rendering safety", () => {
  it("keeps safe external links and blocks script-style links", () => {
    expect(safeMarkdownUrl("https://example.com/reference")).toBe("https://example.com/reference");
    expect(safeMarkdownUrl("mailto:support@example.com")).toBe("mailto:support@example.com");
    expect(safeMarkdownUrl("javascript:alert(1)")).toBe("");
    expect(safeMarkdownUrl("data:text/html,hello")).toBe("");
  });
});
