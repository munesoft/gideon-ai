import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { app, BrowserWindow, clipboard, globalShortcut, ipcMain, Menu, Notification, Tray, type IpcMainInvokeEvent } from "electron";
import { IPC_CHANNELS, type ChatEvent } from "@shared/contracts";
import { lensActionSchema, systemEventSchema, type OsSettings, type SystemEvent } from "@shared/extension-contracts";
import { buildJumpListTasks, lensShortcutFallbacks, normalizeShortcut, parseDeepLink } from "./os-integration-policy";

type Dependencies = {
  getMainWindow(): BrowserWindow | null;
  preloadPath: string;
  iconPath: string;
  artifactRoot: string;
  loadRenderer(window: BrowserWindow, hash: string): Promise<void>;
};

/**
 * Operating-system surface for Gideon: the global Lens shortcut and window, tray, notifications,
 * startup-at-login, Windows jump list, and validated gideon:// deep links. Every Lens action and
 * deep link is routed into the normal renderer flow, so nothing here can bypass approvals.
 */
export class OsIntegration {
  private tray: Tray | null = null;
  private lensWindow: BrowserWindow | null = null;
  private registeredShortcut: string | null = null;
  private settings: OsSettings | null = null;
  private lensHandlerInstalled = false;

  constructor(private readonly dependencies: Dependencies) {}

  apply(settings: OsSettings): void {
    this.settings = settings;
    this.applyShortcut(settings);
    this.applyTray(settings);
    if (process.platform === "win32" || process.platform === "darwin") {
      app.setLoginItemSettings({ openAtLogin: settings.startupAtLogin });
    }
    if (process.platform === "win32") this.applyJumpList();
    if (!this.lensHandlerInstalled) {
      this.lensHandlerInstalled = true;
      ipcMain.handle(IPC_CHANNELS.lensAction, (event, value: unknown) => this.handleLensAction(event, value));
    }
  }

  get activeShortcut(): string | null { return this.registeredShortcut; }

  keepRunningInBackground(): boolean { return Boolean(this.settings?.backgroundRuntime && this.settings.trayEnabled); }

  openLens(): void {
    if (!this.settings?.lensEnabled) return;
    if (this.lensWindow && !this.lensWindow.isDestroyed()) { this.lensWindow.show(); this.lensWindow.focus(); return; }
    this.lensWindow = new BrowserWindow({
      width: 560, height: 240, frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: true,
      show: false, backgroundColor: "#080b12", title: "Gideon Lens", icon: this.dependencies.iconPath,
      webPreferences: { preload: this.dependencies.preloadPath, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true },
    });
    this.lensWindow.once("ready-to-show", () => this.lensWindow?.show());
    this.lensWindow.on("blur", () => this.closeLens());
    this.lensWindow.on("closed", () => { this.lensWindow = null; });
    this.lensWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    void this.dependencies.loadRenderer(this.lensWindow, "lens").catch(() => this.closeLens());
  }

  closeLens(): void {
    if (this.lensWindow && !this.lensWindow.isDestroyed()) this.lensWindow.close();
    this.lensWindow = null;
  }

  /** Validates a gideon:// link and routes it to the renderer; returns false for anything unsafe. */
  handleDeepLink(url: string): boolean {
    const link = parseDeepLink(url);
    if (!link) return false;
    this.focusMain();
    this.sendSystemEvent({ type: "deep-link", target: link.target, id: link.id });
    return true;
  }

  /** Handles second-instance and jump-list argv: deep links and task shortcuts. */
  handleArgv(argv: string[]): void {
    for (const argument of argv) {
      if (argument.startsWith("gideon://")) { this.handleDeepLink(argument); return; }
      if (argument === "--open-lens") { this.openLens(); return; }
      if (argument === "--new-conversation") { this.focusMain(); this.sendSystemEvent({ type: "lens-action", kind: "ask", text: "" }); return; }
      if (argument === "--open-missions") { this.focusMain(); this.sendSystemEvent({ type: "lens-action", kind: "start-mission", text: "" }); return; }
    }
    this.focusMain();
  }

  notify(title: string, body: string): void {
    if (!this.settings?.notificationsEnabled || !Notification.isSupported()) return;
    const notification = new Notification({ title, body: body.slice(0, 240), icon: this.dependencies.iconPath, silent: false });
    notification.on("click", () => this.focusMain());
    notification.show();
  }

  /** Surfaces approvals, completion, failure, and budget events when the window is not focused. */
  notifyChatEvent(event: ChatEvent): void {
    const window = this.dependencies.getMainWindow();
    if (window?.isFocused()) return;
    if (event.type === "approval_requested") this.notify("Gideon needs your approval", event.approval.summary);
    else if (event.type === "completed") this.notify("Gideon finished responding", "The response is ready to review.");
    else if (event.type === "failed") this.notify("A Gideon request failed", event.error);
  }

  notifyMissionUpdate(status: string, report: string | null): void {
    if (status === "paused" && report?.toLowerCase().includes("budget")) this.notify("Mission budget reached", report);
    else if (status === "completed") this.notify("Mission completed", report ?? "The mission finished with a final report.");
    else if (status === "failed") this.notify("Mission failed", report ?? "Review the mission for details.");
  }

  dispose(): void {
    if (this.registeredShortcut) globalShortcut.unregister(this.registeredShortcut);
    this.registeredShortcut = null;
    globalShortcut.unregisterAll();
    this.tray?.destroy();
    this.tray = null;
    this.closeLens();
    if (this.lensHandlerInstalled) { ipcMain.removeHandler(IPC_CHANNELS.lensAction); this.lensHandlerInstalled = false; }
  }

  private applyShortcut(settings: OsSettings): void {
    if (this.registeredShortcut) { globalShortcut.unregister(this.registeredShortcut); this.registeredShortcut = null; }
    if (!settings.lensEnabled) return;
    const requested = normalizeShortcut(settings.lensShortcut) ?? lensShortcutFallbacks[0];
    const candidates = [requested, ...lensShortcutFallbacks.filter((candidate) => candidate !== requested)];
    for (const candidate of candidates) {
      let registered: boolean;
      try { registered = globalShortcut.register(candidate, () => this.openLens()); } catch { registered = false; }
      if (registered) {
        this.registeredShortcut = candidate;
        if (candidate !== requested) this.sendSystemEvent({ type: "shortcut-conflict", requested, registered: candidate });
        return;
      }
    }
    this.sendSystemEvent({ type: "shortcut-conflict", requested, registered: null });
  }

  private applyTray(settings: OsSettings): void {
    if (!settings.trayEnabled) { this.tray?.destroy(); this.tray = null; return; }
    if (this.tray) return;
    this.tray = new Tray(this.dependencies.iconPath);
    this.tray.setToolTip("Gideon");
    this.tray.setContextMenu(Menu.buildFromTemplate([
      { label: "Open Gideon", click: () => this.focusMain() },
      { label: "Open Gideon Lens", click: () => this.openLens() },
      { label: "New conversation", click: () => { this.focusMain(); this.sendSystemEvent({ type: "lens-action", kind: "ask", text: "" }); } },
      { type: "separator" },
      { label: "Quit Gideon", click: () => app.quit() },
    ]));
    this.tray.on("double-click", () => this.focusMain());
  }

  private applyJumpList(): void {
    try {
      app.setJumpList([{
        type: "tasks",
        items: buildJumpListTasks().map((task) => ({
          type: "task", program: process.execPath, args: task.args, title: task.title, description: task.description,
          iconPath: process.execPath, iconIndex: 0,
        })),
      }]);
    } catch { /* Jump lists are a convenience; failure must not affect startup. */ }
  }

  private async handleLensAction(event: IpcMainInvokeEvent, value: unknown): Promise<void> {
    const mainWindow = this.dependencies.getMainWindow();
    const fromLens = this.lensWindow && !this.lensWindow.isDestroyed() && event.sender.id === this.lensWindow.webContents.id;
    const fromMain = mainWindow && !mainWindow.isDestroyed() && event.sender.id === mainWindow.webContents.id;
    if (!fromLens && !fromMain) throw new Error("Untrusted IPC sender.");
    const input = lensActionSchema.parse(value);
    let attachmentName: string | undefined;
    let attachmentContent: string | undefined;
    if (input.kind === "attach-clipboard") {
      attachmentName = "clipboard.txt";
      // Electron 45 made clipboard reads asynchronous.
      attachmentContent = (await clipboard.readText()).slice(0, 100_000);
    } else if (input.kind === "attach-screenshot" && mainWindow && !mainWindow.isDestroyed()) {
      attachmentName = `lens-screenshot-${Date.now()}.png`;
      void mainWindow.webContents.capturePage().then((image) => {
        mkdirSync(this.dependencies.artifactRoot, { recursive: true });
        writeFileSync(join(this.dependencies.artifactRoot, attachmentName!), image.toPNG());
      }).catch(() => { /* A failed capture only skips the attachment. */ });
      attachmentContent = `A window screenshot was captured to the Gideon artifacts folder as ${attachmentName}.`;
    }
    this.focusMain();
    this.sendSystemEvent({ type: "lens-action", kind: input.kind, text: input.text, attachmentName, attachmentContent });
    if (fromLens) this.closeLens();
  }

  private focusMain(): void {
    const window = this.dependencies.getMainWindow();
    if (!window || window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  }

  private sendSystemEvent(event: SystemEvent): void {
    const window = this.dependencies.getMainWindow();
    if (!window || window.isDestroyed()) return;
    window.webContents.send(IPC_CHANNELS.systemEvent, systemEventSchema.parse(event));
  }
}
