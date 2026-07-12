import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BrowserWindow } from "electron";

const maxPageCharacters = 80_000;
const maxFields = 30;
export type FormFields = Record<string, string>;
export type BrowserPreview = { summary: string; diff: string; revision: string; confirmationPhrase?: string };

export function validateBrowserUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== "https:") throw new Error("Browser navigation requires HTTPS.");
  const host = url.hostname.toLocaleLowerCase(), address = host.replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || isPrivateAddress(address)) {
    throw new Error("Local and private-network browser targets are blocked.");
  }
  url.username = ""; url.password = ""; url.hash = "";
  return url;
}

export function validateFormFields(value: unknown): FormFields {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Form fields must be an object.");
  const entries = Object.entries(value as Record<string, unknown>);
  if (!entries.length || entries.length > maxFields) throw new Error(`Form submissions require 1 to ${maxFields} fields.`);
  const result: FormFields = {};
  for (const [name, fieldValue] of entries) {
    if (!name || name.length > 200 || typeof fieldValue !== "string" || fieldValue.length > 4_000) throw new Error("Form field names and values exceed safe limits.");
    result[name] = fieldValue;
  }
  return result;
}

export function redactFormPreview(fields: FormFields): string {
  return Object.entries(fields).map(([name, value]) => `${name}: ${sensitiveField(name) ? "[REDACTED]" : value.slice(0, 500)}`).join("\n");
}

export class BrowserCapability {
  private browser: BrowserWindow | null = null;
  private readonly allowedHosts = new Set<string>();
  constructor(private readonly parent: BrowserWindow, private readonly artifactRoot: string) {}

  previewNavigation(value: string): BrowserPreview {
    const url = validateBrowserUrl(value);
    return { summary: `Allow browser access to ${url.hostname}`, diff: `Domain: ${url.hostname}\nURL: ${url.toString()}\nSession: ephemeral\nCredentials/cookies exposed to model: no`,
      revision: this.hash(url.toString()), confirmationPhrase: url.hostname };
  }
  async navigate(value: string, expectedRevision: string): Promise<{ url: string; title: string; host: string }> {
    const preview = this.previewNavigation(value), url = validateBrowserUrl(value);
    if (preview.revision !== expectedRevision) throw new Error("The browser URL changed after approval.");
    const browser = this.ensureWindow(url.hostname);
    this.allowedHosts.add(url.hostname);
    await withTimeout(browser.loadURL(url.toString()), 30_000, () => browser.webContents.stop());
    const final = validateBrowserUrl(browser.webContents.getURL());
    if (!this.allowedHosts.has(final.hostname)) throw new Error("Browser navigation redirected outside the approved domain.");
    return { url: final.toString(), title: browser.getTitle().slice(0, 500), host: final.hostname };
  }

  async capture(): Promise<{ url: string; title: string; text: string; screenshotId: string; truncated: boolean }> {
    const browser = this.requireAllowedPage();
    const page = await browser.webContents.executeJavaScript(`(() => ({ title: String(document.title || "").slice(0,500), text: String(document.body?.innerText || "").slice(0,${maxPageCharacters + 1}) }))()`, true) as { title: string; text: string };
    const image = await browser.webContents.capturePage();
    const screenshotId = randomUUID(), directory = join(this.artifactRoot, "browser"); mkdirSync(directory, { recursive: true });
    const target = join(directory, `${screenshotId}.png`), temporary = `${target}.tmp`;
    writeFileSync(temporary, image.toPNG(), { mode: 0o600 }); renameSync(temporary, target);
    return { url: browser.webContents.getURL(), title: page.title, text: page.text.slice(0, maxPageCharacters), screenshotId, truncated: page.text.length > maxPageCharacters };
  }

  previewSubmission(fieldsValue: unknown, submitSelector: string): BrowserPreview {
    const browser = this.requireAllowedPage(), fields = validateFormFields(fieldsValue), selector = validateSelector(submitSelector);
    const url = validateBrowserUrl(browser.webContents.getURL());
    const revision = this.hash(`${url.toString()}:${JSON.stringify(fields)}:${selector}`);
    return { summary: `Submit form on ${url.hostname}`, diff: `URL: ${url.toString()}\nSubmit control: ${selector}\nFields:\n${redactFormPreview(fields)}`,
      revision, confirmationPhrase: `SUBMIT ${url.hostname}` };
  }
  async submit(fieldsValue: unknown, submitSelector: string, expectedRevision: string): Promise<{ url: string; submitted: true; fields: string[] }> {
    const preview = this.previewSubmission(fieldsValue, submitSelector);
    if (preview.revision !== expectedRevision) throw new Error("The form submission changed after approval.");
    const browser = this.requireAllowedPage(), fields = validateFormFields(fieldsValue), selector = validateSelector(submitSelector);
    const payload = JSON.stringify({ fields, selector });
    const result = await browser.webContents.executeJavaScript(`((payload) => {
      for (const [name, value] of Object.entries(payload.fields)) {
        const escaped = CSS.escape(name); const element = document.querySelector('[name="' + escaped + '"]');
        if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement)) throw new Error('Approved form field was not found: ' + name);
        element.value = String(value); element.dispatchEvent(new Event('input', { bubbles: true })); element.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const submit = document.querySelector(payload.selector); if (!(submit instanceof HTMLElement)) throw new Error('Approved submit control was not found.'); submit.click(); return true;
    })(${payload})`, true) as boolean;
    if (!result) throw new Error("The approved form was not submitted.");
    return { url: browser.webContents.getURL(), submitted: true, fields: Object.keys(fields) };
  }

  dispose(): void { if (this.browser && !this.browser.isDestroyed()) this.browser.destroy(); this.browser = null; this.allowedHosts.clear(); }
  cancel(): void { if (this.browser && !this.browser.isDestroyed()) this.browser.webContents.stop(); }
  private ensureWindow(host: string): BrowserWindow {
    if (this.browser && !this.browser.isDestroyed()) {
      try { if (validateBrowserUrl(this.browser.webContents.getURL()).hostname === host) return this.browser; } catch { /* Recreate below. */ }
      this.browser.destroy(); this.browser = null;
    }
    const browser = new BrowserWindow({ parent: this.parent, show: false, webPreferences: {
      partition: `gideon-browser-${randomUUID()}`, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
    } });
    browser.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    browser.webContents.on("will-navigate", (event, value) => { try { if (validateBrowserUrl(value).hostname !== host) event.preventDefault(); } catch { event.preventDefault(); } });
    browser.webContents.on("will-redirect", (event, value) => { try { if (validateBrowserUrl(value).hostname !== host) event.preventDefault(); } catch { event.preventDefault(); } });
    browser.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    this.browser = browser; return browser;
  }
  private requireAllowedPage(): BrowserWindow {
    if (!this.browser || this.browser.isDestroyed()) throw new Error("Navigate to an approved site before using browser tools.");
    const url = validateBrowserUrl(this.browser.webContents.getURL());
    if (!this.allowedHosts.has(url.hostname)) throw new Error("The current page is outside the approved browser domain.");
    return this.browser;
  }
  private hash(value: string): string { return `sha256:${createHash("sha256").update(value).digest("hex")}`; }
}

function validateSelector(value: string): string { const selector = value.trim(); if (!selector || selector.length > 500 || /[\0\r\n]/.test(selector)) throw new Error("The submit selector is invalid."); return selector; }
function sensitiveField(name: string): boolean { return /(pass(word)?|secret|token|api.?key|authorization|cookie|card|cvv|cvc|ssn)/i.test(name); }
function isPrivateAddress(host: string): boolean {
  if (/^(127|10|0)\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return true;
  const match = /^172\.(\d+)\./.exec(host); if (match && Number(match[1]) >= 16 && Number(match[1]) <= 31) return true;
  return host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:");
}
async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, onTimeout: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([promise, new Promise<T>((_resolve, reject) => { timer = setTimeout(() => { onTimeout(); reject(new Error("Browser navigation timed out.")); }, timeoutMs); })]); }
  finally { if (timer) clearTimeout(timer); }
}
