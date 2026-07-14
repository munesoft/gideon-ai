import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, _electron as electron } from "@playwright/test";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));

/**
 * Startup splash integration: launches with the real /intro and /voices media (no skip flag)
 * and verifies the main window stays hidden until the synchronized experience completes, then
 * appears exactly once with persisted rotation history. The controller's bounded timeout
 * guarantees this test terminates even if media playback stalls in the test environment.
 */
test("the splash gates the main window and persists the voice rotation", async () => {
  test.setTimeout(240_000);
  const profile = mkdtempSync(join(tmpdir(), "gideon-splash-e2e-"));
  const app = await electron.launch({
    args: ["."],
    cwd: projectRoot,
    env: { ...process.env, GIDEON_USER_DATA: profile, NODE_ENV: "production" },
  });
  try {
    const windowStates = (): Promise<Array<{ visible: boolean; splash: boolean }>> =>
      app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((window) => ({
        visible: window.isVisible(),
        splash: window.webContents.getURL().includes("splash"),
      })));

    await expect.poll(async () => (await windowStates()).some((state) => state.splash), { timeout: 30_000 }).toBe(true);
    const during = await windowStates();
    for (const state of during.filter((candidate) => !candidate.splash)) expect(state.visible).toBe(false);

    await expect.poll(async () => {
      const states = await windowStates();
      return states.length === 1 && !states[0]!.splash && states[0]!.visible;
    }, { timeout: 200_000, intervals: [2_000] }).toBe(true);

    const shell = await app.firstWindow();
    await shell.waitForSelector(".gideon-shell", { timeout: 30_000 });

    const rotationPath = join(profile, "splash-rotation.json");
    expect(existsSync(rotationPath)).toBe(true);
    const state = JSON.parse(readFileSync(rotationPath, "utf8")) as { schemaVersion: number; cycle: number; played: string[] };
    expect(state.schemaVersion).toBe(1);
    expect(state.cycle).toBe(1);
    expect(state.played).toEqual(["1"]);

    // Second launch on the same profile: the cycle survives the restart and never repeats voice 1.
    await app.close();
    const second = await electron.launch({
      args: ["."], cwd: projectRoot,
      env: { ...process.env, GIDEON_USER_DATA: profile, NODE_ENV: "production" },
    });
    try {
      await expect.poll(async () => {
        const states = await second.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((window) => ({
          visible: window.isVisible(), splash: window.webContents.getURL().includes("splash"),
        })));
        return states.length === 1 && !states[0]!.splash && states[0]!.visible;
      }, { timeout: 200_000, intervals: [2_000] }).toBe(true);
      const after = JSON.parse(readFileSync(rotationPath, "utf8")) as { cycle: number; played: string[] };
      expect(after.cycle).toBe(1);
      expect(after.played).toHaveLength(2);
      expect(after.played[0]).toBe("1");
      expect(["2", "3", "4", "5"]).toContain(after.played[1]);
    } finally { await second.close().catch(() => undefined); }
  } finally {
    await app.close().catch(() => undefined);
    rmSync(profile, { recursive: true, force: true });
  }
});
