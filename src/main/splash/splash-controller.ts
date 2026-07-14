import { pathToFileURL } from "node:url";
import { BrowserWindow, ipcMain, net, protocol, type IpcMainInvokeEvent } from "electron";
import { IPC_CHANNELS } from "@shared/contracts";
import { splashDoneSchema, type SplashMedia } from "@shared/splash-contracts";
import { discoverStartupMedia, VoiceRotationStore, type StartupMedia, type VoiceName } from "./startup-media";

type Dependencies = {
  introDir: string;
  voicesDir: string;
  rotationStatePath: string;
  preloadPath: string;
  iconPath: string;
  loadRenderer(window: BrowserWindow, hash: string): Promise<void>;
  recordDiagnostic(name: string, detail: string): void;
  maxSplashMs?: number;
};

/**
 * Owns the official startup experience: a dedicated secure splash window that plays the intro
 * video and the intro → numbered-voice audio chain before the main window is revealed. The
 * controller runs at most once per application launch (reloads, crash recovery, and second
 * instances cannot create duplicates), persists the no-repeat voice rotation atomically before
 * playback, streams media through the `gideon-media` protocol so absolute paths never reach the
 * renderer, and enforces a bounded timeout so broken media cannot block startup.
 */
export class SplashController {
  private started = false;
  private finished = false;
  private splashWindow: BrowserWindow | null = null;
  private media: StartupMedia | null = null;
  private voice: VoiceName | null = null;
  private timeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly completionListeners: Array<() => void> = [];
  private handlersInstalled = false;

  constructor(private readonly dependencies: Dependencies) {}

  get isComplete(): boolean { return this.finished; }

  onComplete(listener: () => void): void {
    if (this.finished) { listener(); return; }
    this.completionListeners.push(listener);
  }

  /** Registers the media protocol; must be called once after app ready, before start(). */
  installProtocol(): void {
    protocol.handle("gideon-media", (request) => {
      const url = new URL(request.url);
      const key = `${url.host}${url.pathname}`.replace(/\/$/, "");
      const path = this.media && key === "startup/video" ? this.media.videoPath
        : this.media && key === "startup/intro" ? this.media.introPath
          : this.media && this.voice && key === "startup/voice" ? this.media.voicePaths[this.voice]
            : null;
      if (!path) return new Response("Not found", { status: 404 });
      return net.fetch(pathToFileURL(path).toString());
    });
  }

  /** Starts the splash exactly once per launch. Every failure path degrades to instant startup. */
  start(): void {
    if (this.started) return;
    this.started = true;
    if (process.env.GIDEON_SKIP_SPLASH === "1") { this.finish("skipped"); return; }
    const { media, reason } = discoverStartupMedia(this.dependencies.introDir, this.dependencies.voicesDir);
    if (!media) {
      this.dependencies.recordDiagnostic("splash-media-unavailable", reason ?? "Startup media validation failed.");
      this.finish("media-error");
      return;
    }
    this.media = media;
    try {
      // The rotation advances and persists before playback so a crash mid-splash counts the
      // launch and can never corrupt or prematurely reset the cycle.
      this.voice = new VoiceRotationStore(this.dependencies.rotationStatePath).advance();
    } catch {
      this.dependencies.recordDiagnostic("splash-rotation-error", "The voice rotation state could not be updated; using the first voice.");
      this.voice = "1";
    }
    this.installIpc();
    this.splashWindow = new BrowserWindow({
      width: 960, height: 540, frame: false, resizable: false, alwaysOnTop: true, center: true,
      show: false, backgroundColor: "#04060b", title: "Gideon", icon: this.dependencies.iconPath, skipTaskbar: false,
      webPreferences: {
        preload: this.dependencies.preloadPath, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
      },
    });
    this.splashWindow.once("ready-to-show", () => this.splashWindow?.show());
    this.splashWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    this.splashWindow.on("closed", () => { this.splashWindow = null; this.finish("window-closed"); });
    this.timeoutTimer = setTimeout(() => {
      this.dependencies.recordDiagnostic("splash-timeout", "The startup experience exceeded its time limit and was skipped.");
      this.finish("timeout");
    }, this.dependencies.maxSplashMs ?? 120_000);
    void this.dependencies.loadRenderer(this.splashWindow, "splash").catch(() => {
      this.dependencies.recordDiagnostic("splash-load-error", "The splash window failed to load.");
      this.finish("media-error");
    });
  }

  dispose(): void { this.finish("disposed"); this.removeIpc(); }

  private installIpc(): void {
    if (this.handlersInstalled) return;
    this.handlersInstalled = true;
    const trusted = (event: IpcMainInvokeEvent): void => {
      if (!this.splashWindow || this.splashWindow.isDestroyed() || event.sender.id !== this.splashWindow.webContents.id) {
        throw new Error("Untrusted IPC sender.");
      }
    };
    ipcMain.handle(IPC_CHANNELS.splashMedia, (event): SplashMedia => {
      trusted(event);
      return { available: true, video: "gideon-media://startup/video", intro: "gideon-media://startup/intro", voice: "gideon-media://startup/voice" };
    });
    ipcMain.handle(IPC_CHANNELS.splashDone, (event, value: unknown) => {
      trusted(event);
      const input = splashDoneSchema.parse(value);
      if (input.reason !== "completed") this.dependencies.recordDiagnostic("splash-playback-fallback", `Splash playback ended early: ${input.reason}.`);
      this.finish(input.reason);
    });
  }

  private removeIpc(): void {
    if (!this.handlersInstalled) return;
    this.handlersInstalled = false;
    ipcMain.removeHandler(IPC_CHANNELS.splashMedia);
    ipcMain.removeHandler(IPC_CHANNELS.splashDone);
  }

  /** Completes exactly once: closes the splash, then reveals the main window via listeners. */
  private finish(reason: string): void {
    if (this.finished) return;
    this.finished = true;
    void reason;
    if (this.timeoutTimer) { clearTimeout(this.timeoutTimer); this.timeoutTimer = null; }
    this.removeIpc();
    const window = this.splashWindow;
    this.splashWindow = null;
    if (window && !window.isDestroyed()) window.close();
    for (const listener of this.completionListeners.splice(0)) {
      try { listener(); } catch { /* Listener failures never re-open the splash. */ }
    }
  }
}
