import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, _electron as electron, type ElectronApplication, type Page } from "@playwright/test";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));

/**
 * Playwright Electron integration coverage. Each test drives the real production build
 * (`out/main/index.js`) with an isolated userData profile and no provider configured, so the
 * suite also proves offline startup: nothing here has network access to a model provider.
 */

let app: ElectronApplication;
let page: Page;
let profile: string;

async function launch(existingProfile?: string): Promise<void> {
  profile = existingProfile ?? mkdtempSync(join(tmpdir(), "gideon-e2e-"));
  app = await electron.launch({
    args: ["."],
    cwd: projectRoot,
    env: { ...process.env, GIDEON_USER_DATA: profile, NODE_ENV: "production", GIDEON_SKIP_SPLASH: "1" },
  });
  page = await app.firstWindow();
  await page.waitForSelector(".gideon-shell", { timeout: 30_000 });
}

test.afterEach(async () => {
  await app?.close().catch(() => undefined);
  if (profile) rmSync(profile, { recursive: true, force: true });
});

test("onboarding starts offline with honest state and no provider", async () => {
  await launch();
  expect(await app.evaluate(({ app: electronApp }) => electronApp.getName())).toContain("gideon");
  await expect(page.locator(".hero h2")).toContainText("What should we move forward?");
  await expect(page.locator(".lens-card strong")).toContainText("Connect a model");
  await expect(page.locator(".runtime-pill")).toBeVisible();
  const composer = page.locator("textarea[aria-label='Message Gideon']");
  await expect(composer).toHaveAttribute("placeholder", /Connect a provider/);
});

test("keyboard-only navigation reaches modes, settings, and the skip link", async () => {
  await launch();
  await page.keyboard.press("Tab");
  await expect(page.locator(".skip-link")).toBeFocused();
  await page.keyboard.press("Alt+2");
  await expect(page.locator("#gideon-mode-act")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Alt+1");
  await expect(page.locator("#gideon-mode-ask")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Control+,");
  const dialog = page.locator("form[role='dialog']");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("#settings-title")).toContainText("Connect a model");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("screen-reader landmarks and labels are present", async () => {
  await launch();
  await expect(page.locator("aside[aria-label='Primary navigation']")).toBeVisible();
  await expect(page.locator("aside[aria-label='Conversation navigation']")).toBeVisible();
  await expect(page.locator("[role='tablist'][aria-label='Gideon mode']")).toBeVisible();
  await expect(page.locator("main#main-content")).toBeVisible();
  const unlabeledButtons = await page.locator("button:not([aria-label])").evaluateAll((buttons) =>
    buttons.filter((button) => !(button.textContent ?? "").trim()).length);
  expect(unlabeledButtons).toBe(0);
});

test("reduced motion preference disables long animations", async () => {
  await launch();
  await page.emulateMedia({ reducedMotion: "reduce" });
  const duration = await page.locator(".core__light").evaluate((element) => getComputedStyle(element).animationDuration);
  expect(parseFloat(duration)).toBeLessThanOrEqual(0.01);
});

test("System Center opens with Skill Dock, Teams, and Data controls", async () => {
  await launch();
  await page.locator("button[aria-label='Open System Center']").click();
  const dialog = page.locator(".system-center");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".system-row strong").first()).toBeVisible();
  await dialog.getByRole("tab", { name: "Teams" }).click();
  await expect(dialog.locator("[aria-label='Teams and deployment']")).toContainText("local-first");
  await dialog.getByRole("tab", { name: "Data" }).click();
  await expect(dialog.getByRole("button", { name: "Export all data (JSON)" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("conversations persist across an application restart", async () => {
  await launch();
  await page.locator("button[aria-label='Start new conversation']").click();
  await expect(page.locator(".thread")).toHaveCount(1);
  const keepProfile = profile;
  await app.close();
  await launch(keepProfile);
  await expect(page.locator(".thread")).toHaveCount(1);
  await expect(page.locator(".thread strong").first()).toContainText("New mission");
});
