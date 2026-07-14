import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { IPC_CHANNELS } from "../src/shared/contracts";

const read = (path: string): string => readFileSync(join(__dirname, "..", path), "utf8");

describe("renderer, preload, and main boundary integration", () => {
  it("keeps every IPC channel name unique", () => {
    const names = Object.values(IPC_CHANNELS);
    expect(new Set(names).size).toBe(names.length);
  });
  it("routes every declared channel through the preload bridge or main-process events", () => {
    const preload = read("src/preload/index.ts");
    const mainSources = ["src/main/os-integration.ts", "src/main/ipc/register-app-ipc.ts"].map(read).join("\n");
    for (const [key, channel] of Object.entries(IPC_CHANNELS)) {
      const covered = preload.includes(`IPC_CHANNELS.${key}`) || mainSources.includes(`IPC_CHANNELS.${key}`);
      expect(covered, `channel ${channel} (${key}) must be reachable through the preload bridge`).toBe(true);
    }
  });
  it("registers a main-process handler for every invokable channel", () => {
    const registrars = [
      "src/main/ipc/register-app-ipc.ts", "src/main/ipc/register-system-ipc.ts", "src/main/ipc/register-mission-ipc.ts",
      "src/main/ipc/register-extension-ipc.ts", "src/main/ipc/register-team-ipc.ts", "src/main/os-integration.ts",
      "src/main/splash/splash-controller.ts",
    ].map(read).join("\n");
    const eventOnly = new Set(["chatEvent", "systemEvent"]);
    for (const key of Object.keys(IPC_CHANNELS)) {
      if (eventOnly.has(key)) continue;
      expect(registrars.includes(`IPC_CHANNELS.${key}`), `channel key ${key} must have a main-process handler`).toBe(true);
    }
  });
});
