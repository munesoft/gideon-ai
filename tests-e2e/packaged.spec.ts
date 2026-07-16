import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, _electron as electron } from "@playwright/test";

/**
 * Packaged-application smoke verification (TASKS.md Step 6 gate): the unpacked production build
 * must start its main, preload, renderer, and utility processes without missing modules.
 * Runs against `dist/win-unpacked/Gideon.exe` (build it with `npm run package:dir`); the suite
 * skips itself when no packaged build exists so `npm test`/`test:e2e` stay usable mid-development.
 */

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const packagedExe = process.env.GIDEON_PACKAGED_EXE ?? join(projectRoot, "dist", "win-unpacked", "Gideon.exe");

test.skip(!existsSync(packagedExe), "No packaged build found — run `npm run package:dir` first.");

test("the packaged application starts every process and reaches the onboarding shell", async () => {
  const profile = mkdtempSync(join(tmpdir(), "gideon-packaged-"));
  const app = await electron.launch({
    executablePath: packagedExe,
    env: { ...process.env, GIDEON_USER_DATA: profile, GIDEON_SKIP_SPLASH: "1" },
  });
  try {
    const page = await app.firstWindow();
    await page.waitForSelector(".gideon-shell", { timeout: 45_000 });
    // Renderer + preload: the schema-validated bridge answered and populated the shell.
    await expect(page.locator(".hero h2")).toContainText("What should we move forward?");
    // Main + database: a conversation can be created and persists through SQLite.
    await page.locator("button[aria-label='Start new conversation']").click();
    await expect(page.locator(".thread")).toHaveCount(1);
    // Utility runtime: the runtime pill reports an honest state rather than a crash.
    await expect(page.locator(".runtime-pill")).toBeVisible();
    // No missing modules: the console carries no module-resolution errors.
    const errors: string[] = [];
    page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
    await page.waitForTimeout(1_500);
    expect(errors.filter((text) => /Cannot find module|ERR_MODULE_NOT_FOUND|ERR_FILE_NOT_FOUND/i.test(text))).toEqual([]);
  } finally {
    await app.close().catch(() => undefined);
    rmSync(profile, { recursive: true, force: true });
  }
});

test("the packaged application ships read-only startup media and persists playback history", async () => {
  const resources = join(packagedExe, "..", "resources");
  expect(existsSync(join(resources, "intro"))).toBe(true);
  expect(existsSync(join(resources, "voices"))).toBe(true);
  expect(readFileSync(join(resources, "LICENSE.txt"), "utf8")).toContain("GNU AFFERO GENERAL PUBLIC LICENSE");
  expect(readFileSync(join(resources, "THIRD-PARTY-NOTICES.md"), "utf8")).toContain("@munesoft/agent");
  const profile = mkdtempSync(join(tmpdir(), "gideon-packaged-splash-"));
  const app = await electron.launch({
    executablePath: packagedExe,
    env: { ...process.env, GIDEON_USER_DATA: profile },
  });
  try {
    const page = await app.firstWindow();
    await page.waitForSelector(".gideon-shell, .splash-surface", { timeout: 45_000 });
    // The rotation state is written at selection time, before playback completes.
    await expect.poll(() => existsSync(join(profile, "splash-rotation.json")), { timeout: 30_000 }).toBe(true);
    const state = JSON.parse(readFileSync(join(profile, "splash-rotation.json"), "utf8")) as { schemaVersion: number; played: string[] };
    expect(state.schemaVersion).toBe(1);
    expect(state.played).toEqual(["1"]);
  } finally {
    await app.close().catch(() => undefined);
    rmSync(profile, { recursive: true, force: true });
  }
});
