import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, _electron as electron, type ElectronApplication, type Page } from "@playwright/test";

/**
 * Drives the production build through its main jobs against a local OpenAI-compatible server:
 * connecting a provider in Settings, chatting, editing a file with approval, a mission, and an
 * automation. Set GIDEON_PACKAGED_EXE to run the same flow on a packaged build.
 */
const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const packagedExe = process.env.GIDEON_PACKAGED_EXE;
const screenshots = process.env.GIDEON_E2E_SCREENSHOTS;

type Body = { model: string; messages: Array<{ role: string; content: unknown }>; tools?: unknown[] };
type Reply = { text: string; tool?: { name: string; args: Record<string, unknown> } };
let app: ElectronApplication, page: Page, server: Server, baseUrl: string;
let workspaceFile: string;
const folders: string[] = [], requests: Body[] = [];

function reply(body: Body): Reply {
  const last = body.messages.at(-1)!, text = JSON.stringify(last.content);
  if (last.role === "tool") return { text: text.includes("denied") ? "I left the file alone." : "I changed the greeting." };
  if (text.includes("greeting")) return { text: "", tool: { name: "edit_workspace_file", args: { path: "hello.txt", old_text: "Hello", new_text: "Good morning" } } };
  if (text.includes("Do this step now")) return { text: "Step result: all good." };
  return { text: "**Connected.** How can I help?" };
}

const temporary = (name: string): string => { const path = mkdtempSync(join(tmpdir(), `gideon-${name}-`)); folders.push(path); return path; };
const shot = async (name: string): Promise<void> => { if (screenshots) await page.screenshot({ path: join(screenshots, `${name}.png`) }); };

test.beforeAll(async () => {
  server = createServer((request, response) => {
    if (request.url === "/v1/models") { response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: "demo-large" }, { id: "demo-small" }] })); return; }
    let text = "";
    request.on("data", (chunk: Buffer) => { text += chunk.toString(); });
    request.on("end", () => {
      const body = JSON.parse(text) as Body;
      requests.push(body);
      // Never answers, so the test can cancel it.
      if (JSON.stringify(body.messages.at(-1)).includes("Take your time")) { response.writeHead(200, { "content-type": "text/event-stream" }).flushHeaders(); return; }
      const { text: content, tool } = reply(body);
      const delta = { role: "assistant", content, ...(tool ? { tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: tool.name, arguments: JSON.stringify(tool.args) } }] } : {}) };
      const events = [{ choices: [{ index: 0, delta }] }, { choices: [{ index: 0, delta: {}, finish_reason: tool ? "tool_calls" : "stop" }] }, { choices: [], usage: { prompt_tokens: 12, completion_tokens: 7 } }];
      response.writeHead(200, { "content-type": "text/event-stream" }).end(`${events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("")}data: [DONE]\n\n`);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  app = await electron.launch({
    ...(packagedExe ? { executablePath: packagedExe } : { args: ["."], cwd: projectRoot }),
    env: { ...process.env, GIDEON_USER_DATA: temporary("profile"), NODE_ENV: "production", GIDEON_SKIP_SPLASH: "1" },
  });
  page = await app.firstWindow();
  await page.waitForSelector(".gideon-shell", { timeout: 45_000 });
  // GIDEON_E2E_SIZE=1080x700 checks the smallest window Gideon allows.
  const [width, height] = (process.env.GIDEON_E2E_SIZE ?? "").split("x").map(Number);
  if (width && height) await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows().forEach((window) => window.setSize(size.width, size.height)), { width, height });
});

test.afterAll(async () => {
  await app?.close().catch(() => undefined);
  server?.close();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test.describe.configure({ mode: "serial" });

test("connects an OpenAI-compatible provider and chats", async () => {
  await page.getByRole("button", { name: "Provider settings", exact: true }).click();
  const dialog = page.locator("form[role='dialog']");
  await dialog.locator("select[name='provider']").selectOption("custom");
  await dialog.locator("input[name='base-url']").fill(baseUrl);
  await dialog.getByRole("button", { name: "Discover" }).click();
  await expect(dialog.getByText("Found 2 models")).toBeVisible();
  await expect(dialog.locator("input[name='model']")).toHaveValue("demo-large");
  await shot("settings");
  await dialog.getByRole("button", { name: "Test & save" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".lens-card small")).toHaveText("demo-large");

  await page.getByLabel("Message Gideon").fill("Are you there?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator(".message--assistant")).toContainText("Connected.");
  await expect(page.locator(".message")).toHaveCount(2);
  // The side panel with usage and receipts is hidden on small screens, so only check what it holds.
  await expect(page.getByText("12 tokens in, 7 out. Ran on this computer.")).toBeAttached();

  await page.getByRole("button", { name: "Rename" }).click();
  await page.getByRole("textbox", { name: "Rename conversation" }).fill("First chat");
  await page.keyboard.press("Enter");
  await expect(page.locator(".thread strong").first()).toHaveText("First chat");
  await shot("chat");
});

test("edits a workspace file only after approval", async () => {
  const workspace = temporary("workspace"), file = join(workspace, "hello.txt");
  workspaceFile = file;
  writeFileSync(file, "Hello world\n");
  // The first picker is cancelled.
  await app.evaluate(({ app: electronApp, dialog }) => { dialog.showOpenDialog = () => { electronApp.emit("test-picker-opened"); return Promise.resolve({ canceled: true, filePaths: [] }); }; });
  const pickerOpened = app.evaluate(({ app: electronApp }) => new Promise<boolean>((resolve) => electronApp.once("test-picker-opened" as "ready", () => resolve(true))));
  // From Ask, one button switches the mode and opens the folder picker. The draft stays.
  await page.getByLabel("Message Gideon").fill("Change the greeting");
  await shot("ask");
  await page.getByRole("button", { name: "Switch to Act" }).click();
  await expect(page.locator("#gideon-mode-act")).toHaveAttribute("aria-selected", "true");
  expect(await pickerOpened).toBe(true);
  await expect(page.getByText("Act needs a folder to work in.")).toBeVisible();
  await expect(page.getByLabel("Message Gideon")).toHaveValue("Change the greeting");
  await shot("act-without-folder");
  await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] }); }, workspace);
  await page.getByRole("button", { name: "Choose folder" }).click();
  await expect(page.getByText("Scoped to")).toBeVisible();
  await expect(page.locator(".mode-note")).toHaveCount(0);
  await page.getByLabel("Message Gideon").fill("Change the greeting");
  await page.getByRole("button", { name: "Send message" }).click();
  const card = page.locator(".approval-card");
  await expect(card).toContainText("hello.txt");
  expect(readFileSync(file, "utf8")).toBe("Hello world\n");
  await shot("approval");
  await card.getByRole("button", { name: "Approve action" }).click();
  await expect(page.locator(".message--assistant").last()).toContainText("I changed the greeting.");
  await expect(card).toHaveCount(0);
  expect(readFileSync(file, "utf8")).toBe("Good morning world\n");
  await expect(page.locator(".receipt--completed").first()).toBeAttached();
});

test("leaves the file alone when the user denies, and stops when they cancel", async () => {
  writeFileSync(workspaceFile, "Hello again\n");
  const before = await page.locator(".message--assistant").count();
  await page.getByLabel("Message Gideon").fill("Change the greeting again");
  await page.getByRole("button", { name: "Send message" }).click();
  await page.locator(".approval-card").getByRole("button", { name: "Deny action" }).click();
  await expect(page.locator(".message--assistant")).toHaveCount(before + 1);
  await expect(page.locator(".message--assistant").last()).toContainText("I left the file alone.");
  await expect(page.locator(".receipt--denied").first()).toBeAttached();
  expect(readFileSync(workspaceFile, "utf8")).toBe("Hello again\n");

  await page.getByLabel("Message Gideon").fill("Take your time");
  await page.getByRole("button", { name: "Send message" }).click();
  await page.getByRole("button", { name: "Stop response" }).click();
  await expect(page.getByRole("button", { name: "Send message" })).toBeVisible();
  await expect(page.locator(".sidebar").getByText("Runtime ready")).toBeAttached();
});

test("runs a mission to completion", async () => {
  await page.locator("#gideon-mode-mission").click();
  await page.getByLabel("Mission objective").fill("Prepare the release");
  await page.getByLabel("Mission steps, one per line").fill("Look around\nReport");
  await page.getByRole("button", { name: "Create plan" }).click();
  const card = page.locator(".mission-card");
  await card.getByRole("button", { name: "Approve plan" }).click();
  await card.getByRole("button", { name: "Start" }).click();
  await expect(card.locator("header")).toContainText("completed", { timeout: 30_000 });
  await expect(card.locator(".mission-step--completed")).toHaveCount(2);
  await shot("mission");
  await card.getByRole("button", { name: "Open conversation" }).click();
  await expect(page.locator(".message--assistant")).toHaveCount(2);
  await expect(page.locator(".message--assistant").last()).toContainText("Step result");
});

test("runs an automation with a review step", async () => {
  await page.locator("#gideon-mode-automate").click();
  const form = page.locator(".automation-form");
  await form.getByLabel("Name").fill("Morning report");
  await form.getByLabel("What should Gideon do?").fill("Say hello");
  await form.getByLabel("When").selectOption("schedule");
  await form.getByRole("button", { name: "Create automation" }).click();
  const card = page.locator(".workflow-card");
  await expect(card).toContainText("0 9 * * 1-5");
  await card.getByRole("button", { name: "Run now" }).click();
  const approval = page.locator(".approval-card");
  await expect(approval).toContainText("Automation: Morning report");
  await shot("automation");
  await approval.getByRole("button", { name: "Approve action" }).click();
  await expect(card.locator(".run-status--completed")).toBeVisible({ timeout: 15_000 });
  await card.getByRole("button", { name: "Activate" }).click();
  await expect(card).toContainText("active");
});

test("expands the far-left menu to show names, and remembers it", async () => {
  const menu = page.getByRole("complementary", { name: "Primary navigation" });
  await expect(menu.getByText("Missions", { exact: true })).toBeHidden();
  await menu.getByRole("button", { name: "Expand menu" }).click();
  for (const name of ["Conversations", "Missions", "Automations", "System Center", "Settings"]) await expect(menu.getByText(name, { exact: true })).toBeVisible();
  await shot("menu");
  await menu.getByRole("button", { name: "Missions" }).click();
  await expect(page.locator("#gideon-mode-mission")).toHaveAttribute("aria-selected", "true");
  await menu.getByRole("button", { name: "Conversations" }).click();
  await expect(page.locator("#gideon-mode-ask")).toHaveAttribute("aria-selected", "true");
  expect(await page.evaluate(() => localStorage.getItem("gideon.menu-expanded"))).toBe("1");
  await menu.getByRole("button", { name: "Collapse menu" }).click();
  await expect(menu.getByText("Missions", { exact: true })).toBeHidden();
});

test("stops reading aloud when the message goes away", async () => {
  // Silent stand-in that, like Chromium, reports a cancelled reading a moment later.
  await page.evaluate(() => {
    const state = window as unknown as { reading: SpeechSynthesisUtterance | null };
    state.reading = null;
    window.speechSynthesis.speak = (utterance) => { state.reading = utterance; };
    window.speechSynthesis.cancel = () => { const old = state.reading; state.reading = null; if (old) setTimeout(() => old.dispatchEvent(new Event("error")), 20); };
  });
  const reading = (): Promise<boolean> => page.evaluate(() => Boolean((window as unknown as { reading: unknown }).reading));
  const play = page.getByRole("button", { name: "Play latest assistant response" }), stop = page.getByRole("button", { name: "Interrupt voice" });
  await page.locator(".thread", { hasText: "First chat" }).click();
  await play.click();
  await play.click();
  await page.waitForTimeout(100);
  await expect(stop).toBeVisible();
  expect(await reading()).toBe(true);
  await stop.click();
  expect(await reading()).toBe(false);

  await play.click();
  await page.locator("#gideon-mode-mission").click();
  await expect.poll(reading).toBe(false);
  await page.locator("#gideon-mode-ask").click();

  await play.click();
  expect(await reading()).toBe(true);
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.locator(".thread", { hasText: "First chat" })).toHaveCount(0);
  await expect.poll(reading).toBe(false);
  await expect(stop).toHaveCount(0);
});

test("keeps the API key and conversations out of the page and sends no stray tools in Ask mode", async () => {
  expect(requests.find((body) => JSON.stringify(body).includes("Are you there?"))?.tools).toBeUndefined();
  expect(await page.evaluate(() => "require" in window || "process" in window)).toBe(false);
});
