import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createRendererIncident, publicIncidentSummary } from "../src/renderer/src/renderer-incident";

describe("renderer incident privacy", () => {
  it("creates a stable public reference without exception content", () => {
    const incident = createRendererIncident(
      "render",
      () => "12345678-abcd-secret-message",
      () => new Date("2026-07-11T12:00:00.000Z"),
    );
    expect(incident).toEqual({
      id: "GDN-12345678AB",
      kind: "render",
      occurredAt: "2026-07-11T12:00:00.000Z",
    });
    expect(publicIncidentSummary(incident)).not.toContain("secret-message");
  });

  it("classifies global renderer failures without serializing rejection values", () => {
    const incident = createRendererIncident("unhandled-rejection", () => "safe-id");
    expect(Object.keys(incident).sort()).toEqual(["id", "kind", "occurredAt"]);
  });
});

describe("renderer recovery contract", () => {
  const boundary = readFileSync(resolve(__dirname, "../src/renderer/src/components/ErrorBoundary.tsx"), "utf8");
  const entrypoint = readFileSync(resolve(__dirname, "../src/renderer/src/main.tsx"), "utf8");
  const mainProcess = readFileSync(resolve(__dirname, "../src/main/index.ts"), "utf8");
  const buildConfiguration = readFileSync(resolve(__dirname, "../electron.vite.config.ts"), "utf8");

  it("wraps the application in the error boundary", () => {
    expect(entrypoint).toContain("<ErrorBoundary>");
    expect(entrypoint).toContain("</ErrorBoundary>");
  });

  it("covers render, error, and unhandled-rejection failures", () => {
    expect(boundary).toContain("getDerivedStateFromError");
    expect(boundary).toContain('addEventListener("error"');
    expect(boundary).toContain('addEventListener("unhandledrejection"');
  });

  it("provides accessible retry and reload controls", () => {
    expect(boundary).toContain('role="alert"');
    expect(boundary).toContain("Try interface again");
    expect(boundary).toContain("Reload Gideon");
  });

  it("loads a bundled CommonJS preload that is compatible with renderer sandboxing", () => {
    expect(mainProcess).toContain('preload: join(__dirname, "../preload/index.cjs")');
    expect(buildConfiguration).toContain('format: "cjs"');
    expect(buildConfiguration).toContain('entryFileNames: "[name].cjs"');
    expect(buildConfiguration).toContain('noExternal: ["zod"]');
    expect(buildConfiguration).toContain('exclude: ["zod"]');
    expect(buildConfiguration).not.toContain("preload: {\n    plugins: [externalizeDepsPlugin()]");
  });
});
