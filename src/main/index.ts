import { join, resolve } from "node:path";
import { app, BrowserWindow, dialog, protocol, session, shell } from "electron";
import { GideonDatabase } from "./data/database";
import { ActionReceiptRepository, ConversationRepository, MessageRepository, ProviderRepository, TaskConversationRepository, WorkspaceScopeRepository } from "./data/repositories";
import { registerAppIpc, sendChatEvent, setChatEventObserver } from "./ipc/register-app-ipc";
import { registerSystemIpc } from "./ipc/register-system-ipc";
import { registerMissionIpc, webhookSecretReference } from "./ipc/register-mission-ipc";
import { mcpTokenReference, registerExtensionIpc } from "./ipc/register-extension-ipc";
import { agentTools } from "./agent/agent-tools";
import { ChatEngine } from "./agent/chat-engine";
import { mcpAgentTools, skillTool } from "./agent/extension-tools";
import { MissionRunner, type TaskConversations } from "./agent/mission-runner";
import { runsLocally } from "./agent/provider-selection";
import { ProviderService } from "./agent/provider-service";
import { WorkflowRunner } from "./agent/workflow-runner";
import { WorkspaceSession } from "./agent/workspace-session";
import { BrowserCapability } from "./capabilities/browser-capability";
import { McpConnections } from "./capabilities/mcp-connections";
import { MemoryRepository, MissionRepository, WorkflowRepository } from "./data/mission-repositories";
import { McpServerRepository, PluginKeyRepository, PluginRepository, SettingsRepository, TraceRepository } from "./data/extension-repositories";
import { cleanupInterruptedAtomicWrites, LifecycleService } from "./data/lifecycle-service";
import { registerTeamIpc } from "./ipc/register-team-ipc";
import { TeamService } from "./teams/team-service";
import { WorkflowTriggerEngine } from "./capabilities/workflow-triggers";
import { AgentRuntimeClient } from "./runtime/agent-runtime-client";
import { RestartPolicy } from "./runtime/recovery-policy";
import { SecretVault } from "./security/secret-vault";
import { installMainProcessRecovery, MainRecoveryJournal } from "./recovery/main-process-recovery";
import { TraceService } from "./observability/trace-service";
import { OsIntegration } from "./os-integration";
import { describeShutdownActivity, shouldConfirmShutdown } from "./os-integration-policy";
import { SplashController } from "./splash/splash-controller";
import { developmentAppId, gideonAppId, repairShortcuts } from "./windows-identity";

let mainWindow: BrowserWindow | null = null;
let unregisterIpc: (() => void) | null = null;
let database: GideonDatabase | null = null;
const runtime = new AgentRuntimeClient();
const mainRecovery = installMainProcessRecovery(
  new MainRecoveryJournal(join(app.getPath("userData"), "main-recovery.json")),
);
const rendererRecovery = new RestartPolicy(3, 60_000, [300, 1_000, 3_000]);
let rendererRestartTimer: ReturnType<typeof setTimeout> | null = null;
let rendererHealthyTimer: ReturnType<typeof setTimeout> | null = null;
let rendererUnresponsiveTimer: ReturnType<typeof setTimeout> | null = null;
let shuttingDown = false;
let quitConfirmed = false;
const workflowTriggers=new WorkflowTriggerEngine();
let missionRepositoryRef: MissionRepository | null = null;
let workflowRepositoryRef: WorkflowRepository | null = null;
let osIntegration: OsIntegration | null = null;
let splashController: SplashController | null = null;
let traceServiceRef: TraceService | null = null;
let engineRef: ChatEngine | null = null;
let mainWindowReadyToShow = false;

const iconPath = (): string => app.isPackaged
  ? join(process.resourcesPath, "icon.png")
  : join(__dirname, "../../resources/icons/icon-256.png");
const mediaDir = (name: "intro" | "voices"): string => app.isPackaged
  ? join(process.resourcesPath, name)
  : join(__dirname, "../..", name);

// The main window stays hidden until both it and the startup splash experience are ready.
function maybeShowMainWindow(): void {
  if (!mainWindowReadyToShow || !(splashController?.isComplete ?? true)) return;
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) { mainWindow.show(); mainWindow.focus(); }
}

// Integration tests isolate their profile; production always uses the default userData path.
if (process.env.GIDEON_USER_DATA) app.setPath("userData", process.env.GIDEON_USER_DATA);

protocol.registerSchemesAsPrivileged([{ scheme: "gideon-media", privileges: { stream: true } }]);

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) app.quit();
// A test profile must not take over the user's gideon:// links.
if (process.env.GIDEON_USER_DATA) { /* Leave the system registration alone. */ }
else if (process.defaultApp && process.argv[1]) app.setAsDefaultProtocolClient("gideon", process.execPath, [resolve(process.argv[1])]);
else app.setAsDefaultProtocolClient("gideon");

function createWindow(): void {
  const icon = iconPath();
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    backgroundColor: "#080b12",
    title: "Gideon",
    icon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, "../preload/index.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  mainWindow.once("ready-to-show", () => { mainWindowReadyToShow = true; maybeShowMainWindow(); });

  mainWindow.webContents.on("did-finish-load", () => {
    if (rendererHealthyTimer) clearTimeout(rendererHealthyTimer);
    rendererHealthyTimer = setTimeout(() => {
      rendererRecovery.markHealthy();
      mainRecovery.markHealthy();
      rendererHealthyTimer = null;
    }, 10_000);
  });

  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    void _event;
    void details;
    if (!shuttingDown && mainWindow) recoverRenderer(mainWindow);
  });

  mainWindow.webContents.on("did-fail-load", (_event, errorCode, description, url, isMainFrame) => {
    void _event;
    void description;
    void url;
    if (!shuttingDown && isMainFrame && errorCode !== -3 && mainWindow) recoverRenderer(mainWindow);
  });

  mainWindow.webContents.on("unresponsive", () => {
    if (rendererUnresponsiveTimer) return;
    rendererUnresponsiveTimer = setTimeout(() => {
      rendererUnresponsiveTimer = null;
      if (!shuttingDown && mainWindow && !mainWindow.isDestroyed()) recoverRenderer(mainWindow);
    }, 8_000);
  });

  mainWindow.webContents.on("responsive", () => {
    if (rendererUnresponsiveTimer) clearTimeout(rendererUnresponsiveTimer);
    rendererUnresponsiveTimer = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    const currentUrl = mainWindow?.webContents.getURL();
    if (currentUrl && url !== currentUrl) event.preventDefault();
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  void loadRenderer(mainWindow).catch(() => {
    if (!shuttingDown && mainWindow) recoverRenderer(mainWindow);
  });
}

function loadRenderer(window: BrowserWindow, hash = ""): Promise<void> {
  return process.env.ELECTRON_RENDERER_URL
    ? window.loadURL(hash ? `${process.env.ELECTRON_RENDERER_URL}#${hash}` : process.env.ELECTRON_RENDERER_URL)
    : window.loadFile(join(__dirname, "../renderer/index.html"), hash ? { hash } : undefined);
}

function recoverRenderer(window: BrowserWindow): void {
  if (window.isDestroyed() || rendererRestartTimer) return;
  if (rendererHealthyTimer) clearTimeout(rendererHealthyTimer);
  rendererHealthyTimer = null;
  const decision = rendererRecovery.next();
  if (decision.exhausted) {
    void dialog.showMessageBox(window, {
      type: "error",
      title: "Gideon interface recovery",
      message: "Gideon's interface could not recover safely.",
      detail: "Your local data remains intact. You can attempt one fresh reload or close Gideon.",
      buttons: ["Reload interface", "Close Gideon"],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    }).then(({ response }) => {
      if (response === 0 && !window.isDestroyed()) {
        rendererRecovery.markHealthy();
        void loadRenderer(window).catch(() => recoverRenderer(window));
      } else app.quit();
    });
    return;
  }
  rendererRestartTimer = setTimeout(() => {
    rendererRestartTimer = null;
    if (!window.isDestroyed()) void loadRenderer(window).catch(() => recoverRenderer(window));
  }, decision.retryInMs);
}

// Gideon's own pages only copy text and listen to the microphone for dictation. Everything else is refused.
const allowedPermissions = new Set(["clipboard-sanitized-write", "media"]);
function restrictPermissions(): void {
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
    const usesCamera = "mediaTypes" in details && (details.mediaTypes?.includes("video") ?? false);
    callback(allowedPermissions.has(permission) && !usesCamera);
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission) => allowedPermissions.has(permission));
}

app.whenReady().then(() => {
  app.setAppUserModelId(app.isPackaged ? gideonAppId : developmentAppId);
  if (process.platform === "win32") {
    if (!app.isPackaged) app.on("browser-window-created", (_event, window) => window.setAppDetails({ appId: `${developmentAppId}.window` }));
    else if (!process.env.GIDEON_USER_DATA) repairShortcuts(join(app.getPath("appData"), "Microsoft/Windows/Start Menu/Programs"), process.execPath, shell);
  }
  restrictPermissions();
  splashController = new SplashController({
    introDir: mediaDir("intro"), voicesDir: mediaDir("voices"),
    rotationStatePath: join(app.getPath("userData"), "splash-rotation.json"),
    preloadPath: join(__dirname, "../preload/index.cjs"),
    iconPath: iconPath(),
    loadRenderer: (window, hash) => loadRenderer(window, hash),
    recordDiagnostic: (name, detail) => traceServiceRef?.record({ category: "agent", name, status: "error", attributes: { detail } }),
  });
  splashController.installProtocol();
  splashController.start();
  splashController.onComplete(() => maybeShowMainWindow());
  createWindow();
  if (!mainWindow) throw new Error("Gideon window could not be created.");
  database = new GideonDatabase(join(app.getPath("userData"), "gideon.sqlite"));
  const workspaceScopeRepository=new WorkspaceScopeRepository(database.connection);
  const vault = new SecretVault(join(app.getPath("userData"), "secrets.vault.json"));
  const teamService = new TeamService(database.connection);
  const lifecycleService = new LifecycleService(database.connection);
  const workspaceRecoveryRoot = join(app.getPath("userData"), "workspace-recovery");
  const browserArtifactRoot = join(app.getPath("userData"), "artifacts");
  // Recover from interrupted atomic writes left behind by a crash before repositories are used.
  cleanupInterruptedAtomicWrites([app.getPath("userData"), workspaceRecoveryRoot]);
  const unregisterSystem = registerSystemIpc(database.startupStatus);
  const window = mainWindow;
  const providers = new ProviderRepository(database.connection), conversations = new ConversationRepository(database.connection);
  const messages = new MessageRepository(database.connection), receipts = new ActionReceiptRepository(database.connection);
  const taskConversationRepository = new TaskConversationRepository(database.connection);
  const missionRepository=new MissionRepository(database.connection),workflowRepository=new WorkflowRepository(database.connection),memoryRepository=new MemoryRepository(database.connection);
  missionRepositoryRef = missionRepository; workflowRepositoryRef = workflowRepository;
  const mcpServers = new McpServerRepository(database.connection), plugins = new PluginRepository(database.connection);
  const mcpConnections = new McpConnections({ version: app.getVersion(), accessToken: (serverId) => vault.get(mcpTokenReference(serverId)) });
  const browser = new BrowserCapability(window, browserArtifactRoot);
  const workspaceSession = new WorkspaceSession(workspaceScopeRepository, workspaceRecoveryRoot);
  const engine = new ChatEngine({
    runtime, providers, conversations, messages, receipts, browser,
    credential: (reference) => vault.get(reference),
    tools: () => [
      ...agentTools, ...mcpAgentTools(mcpServers.list(), mcpConnections),
      ...skillTool(plugins.list().filter((plugin) => plugin.status === "enabled").flatMap((plugin) => plugins.manifest(plugin.id) ?? [])),
    ],
    emit: (event) => sendChatEvent(window, event),
    beforeRun: () => teamService.assertWithinQuota("request"),
    providerAllowed: (provider) => {
      try { teamService.assertProviderAllowed(provider.provider, runsLocally(provider)); return true; } catch { return false; }
    },
  });
  engineRef = engine;
  const providerService = new ProviderService({
    providers, vault, test: (provider) => runtime.testProvider(provider),
    assertAllowed: (provider, local) => teamService.assertProviderAllowed(provider, local),
  });
  const taskConversations: TaskConversations = {
    open: (ownerId, title) => {
      const existing = taskConversationRepository.get(ownerId);
      if (existing) return existing;
      const { id } = conversations.create(title);
      taskConversationRepository.set(ownerId, id);
      return id;
    },
  };
  const missionRunner = new MissionRunner({
    missions: missionRepository, engine, conversations: taskConversations, workspace: () => workspaceSession.current,
    onUpdate: ({ status, report }) => {
      if (status === "running") return;
      traceServiceRef?.record({ category: "workflow", name: "mission", status: status === "failed" ? "error" : "ok", attributes: { status } });
      osIntegration?.notifyMissionUpdate(status, report);
    },
  });
  const workflowRunner = new WorkflowRunner({
    workflows: workflowRepository, engine, conversations: taskConversations,
    workspace: (path) => path ? workspaceSession.forPath(path) : workspaceSession.current,
    notify: (title, body) => osIntegration?.notify(title, body),
    onFinished: ({ status }, workflow) => {
      traceServiceRef?.record({ category: "workflow", name: "run", status: status === "failed" ? "error" : "ok", attributes: { status, workflow: workflow.name } });
      osIntegration?.notify(status === "completed" ? "Automation completed" : "Automation failed", workflow.name);
    },
  });
  missionRunner.recover();
  workflowRepository.recoverInterruptedRuns();
  const unregisterApp = registerAppIpc({
    window, providers, providerService, conversations, messages, receipts, memories: memoryRepository,
    workspaceScopes: workspaceScopeRepository, workspaceSession, engine, onWorkspacesChanged: () => refreshWorkflowTriggers(),
  });
  const unregisterTeam = registerTeamIpc({
    window: mainWindow, team: teamService, lifecycle: lifecycleService, vault,
    recoveryRoots: [workspaceRecoveryRoot, browserArtifactRoot],
  });
  const settingsRepository = new SettingsRepository(database.connection);
  const traceService = new TraceService(new TraceRepository(database.connection));
  traceServiceRef = traceService;
  osIntegration = new OsIntegration({
    // The main window is unreachable for Lens, tray, deep links, and notifications until the
    // startup splash completes, so nothing can reveal it early.
    getMainWindow: () => ((splashController?.isComplete ?? true) ? mainWindow : null),
    preloadPath: join(__dirname, "../preload/index.cjs"),
    iconPath: iconPath(),
    artifactRoot: join(app.getPath("userData"), "artifacts"),
    loadRenderer: (window, hash) => loadRenderer(window, hash),
  });
  osIntegration.apply(settingsRepository.getOsSettings());
  const unregisterExtension = registerExtensionIpc({
    window: mainWindow,
    mcpServers, plugins, mcpConnections, vault,
    pluginKeys: new PluginKeyRepository(database.connection),
    settings: settingsRepository, traces: traceService, osIntegration,
    appVersion: app.getVersion(),
  });
  // Connect the trace collector and notifications to the validated chat event stream.
  const requestStarts = new Map<string, number>();
  setChatEventObserver((event) => {
    osIntegration?.notifyChatEvent(event);
    if (event.type === "started") { requestStarts.set(event.requestId, Date.now()); traceService.record({ category: "agent", name: "request", attributes: { requestId: event.requestId } }); }
    else if (event.type === "completed") {
      const startedAt = requestStarts.get(event.requestId); requestStarts.delete(event.requestId);
      traceService.record({ category: "model", name: "response", attributes: { requestId: event.requestId }, durationMs: startedAt ? Date.now() - startedAt : null });
      void traceService.evaluateResponse("", event.message.content, { requestId: event.requestId });
    }
    else if (event.type === "failed") { requestStarts.delete(event.requestId); traceService.record({ category: "model", name: "response", status: "error", attributes: { requestId: event.requestId, error: event.error } }); }
    else if (event.type === "provider_fallback") traceService.record({ category: "model", name: "fallback", attributes: { provider: event.provider, model: event.model } });
    else if (event.type === "usage_report") {
      traceService.recordUsage({ provider: event.provider, model: event.model, inputTokens: event.inputTokens, outputTokens: event.outputTokens, estimatedCostUsd: event.estimatedCostUsd });
      teamService.recordUsage(event.inputTokens + event.outputTokens, event.estimatedCostUsd);
    }
    else if (event.type === "tool_completed") {
      traceService.record({ category: "tool", name: event.receipt.toolName, status: event.receipt.status === "completed" ? "ok" : "error", attributes: { risk: event.receipt.risk, status: event.receipt.status }, durationMs: event.receipt.durationMs ?? null });
      if (event.receipt.risk !== "low") teamService.audit("approval", `tool-${event.receipt.status}`, `${event.receipt.toolName}: ${event.receipt.summary}`);
    }
  });
  const refreshWorkflowTriggers = (): void => workflowTriggers.start(
    workflowRepository.list(), (workflow, input) => workflowRunner.trigger(workflow, input), workspaceScopeRepository.list().map((scope) => scope.path),
    {
      webhookSecret: (workflow) => vault.get(webhookSecretReference(workflow.id)),
      onError: (workflow, message) => {
        traceService.record({ category: "workflow", name: "trigger", status: "error", attributes: { workflow: workflow.name, detail: message } });
        osIntegration?.notify("An automation trigger could not start", `${workflow.name}: ${message}`);
      },
    },
  );
  const unregisterMission = registerMissionIpc(mainWindow,missionRepository,workflowRepository,memoryRepository,refreshWorkflowTriggers,{
    missionRunner, workflowRunner, vault, taskConversation: (ownerId) => taskConversationRepository.get(ownerId),
    beforeMissionCreate: () => { teamService.assertWithinQuota("mission"); teamService.recordUsage(0, 0, 1); },
  });
  refreshWorkflowTriggers();
  runtime.start();
  unregisterIpc = () => { unregisterSystem(); unregisterApp(); unregisterMission(); unregisterExtension(); unregisterTeam(); engine.dispose(); workflowRunner.stop(); browser.dispose(); void mcpConnections.closeAll(); setChatEventObserver(null); };
  osIntegration.handleArgv(process.argv.slice(1));

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("second-instance", (_event, argv) => { osIntegration?.handleArgv(argv.slice(1)); });
app.on("open-url", (event, url) => { event.preventDefault(); osIntegration?.handleDeepLink(url); });

app.on("before-quit", (event) => {
  if (quitConfirmed || shuttingDown || !mainWindow || mainWindow.isDestroyed()) return;
  const runningMissions = missionRepositoryRef?.list().filter((mission) => mission.status === "running").length ?? 0;
  const activeWorkflowRuns = workflowRepositoryRef?.list()
    .flatMap((workflow) => workflowRepositoryRef?.listRuns(workflow.id) ?? [])
    .filter((run) => run.status === "running").length ?? 0;
  const activity = { runningMissions, activeWorkflowRuns, pendingApprovals: engineRef?.pendingApprovals().length ?? 0 };
  if (!shouldConfirmShutdown(activity)) return;
  event.preventDefault();
  void dialog.showMessageBox(mainWindow, {
    type: "warning", title: "Gideon is still working",
    message: "Quit while work is in progress?",
    detail: `Gideon still has ${describeShutdownActivity(activity)}. Missions and automations resume from their last durable checkpoint on the next launch.`,
    buttons: ["Keep working", "Quit anyway"], defaultId: 0, cancelId: 0, noLink: true,
  }).then(({ response }) => {
    if (response === 1) { quitConfirmed = true; app.quit(); }
  });
});

app.on("window-all-closed", () => {
  if (osIntegration?.keepRunningInBackground()) return;
  if (process.platform !== "darwin") app.quit();
});

app.on("will-quit", () => {
  shuttingDown = true;
  mainRecovery.markShuttingDown();
  splashController?.dispose();
  splashController = null;
  traceServiceRef = null;
  osIntegration?.dispose();
  osIntegration = null;
  unregisterIpc?.();
  unregisterIpc = null;
  engineRef = null;
  runtime.stop();
  workflowTriggers.stop();
  database?.close();
  database = null;
  missionRepositoryRef = null;
  workflowRepositoryRef = null;
  if (rendererRestartTimer) clearTimeout(rendererRestartTimer);
  if (rendererHealthyTimer) clearTimeout(rendererHealthyTimer);
  if (rendererUnresponsiveTimer) clearTimeout(rendererUnresponsiveTimer);
  mainRecovery.dispose();
});
