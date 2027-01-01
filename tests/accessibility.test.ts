import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { getRovingIndex } from "../src/renderer/src/accessibility";

describe("keyboard navigation", () => {
  it("moves and wraps through a roving tab list", () => {
    expect(getRovingIndex(0, 3, "ArrowRight")).toBe(1);
    expect(getRovingIndex(2, 3, "ArrowRight")).toBe(0);
    expect(getRovingIndex(0, 3, "ArrowLeft")).toBe(2);
  });

  it("supports first and last item shortcuts", () => {
    expect(getRovingIndex(1, 3, "Home")).toBe(0);
    expect(getRovingIndex(1, 3, "End")).toBe(2);
    expect(getRovingIndex(1, 3, "Enter")).toBeNull();
  });
});

describe("renderer accessibility contract", () => {
  const source = ["App.tsx", "components/ProviderSettings.tsx", "components/ApprovalCard.tsx"]
    .map((file) => readFileSync(resolve(__dirname, "../src/renderer/src", file), "utf8")).join("\n");

  it("keeps the skip link and semantic primary content target", () => {
    expect(source).toContain('href="#main-content"');
    expect(source).toContain('id="main-content"');
  });

  it("keeps dialog, live-region, and tab semantics", () => {
    expect(source).toContain('role="dialog"');
    expect(source).toContain('aria-modal="true"');
    expect(source).toContain('aria-live="polite"');
    expect(source).toContain('role="tablist"');
    expect(source).toContain('aria-selected={mode === item.id}');
  });
});
