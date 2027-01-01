# Gideon architecture

## Repository structure

```text
src/
  main/       Electron lifecycle, permissions and IPC handlers
  preload/    Minimal contextBridge surface
  renderer/   React application with no Node.js privileges
  shared/     Runtime-validated contracts shared across boundaries
tests/        Unit and integration tests
docs/         Decisions, data model and operational guidance
```

## Process boundaries

The renderer is an untrusted presentation layer. It cannot import Node.js modules, read secrets, or invoke arbitrary IPC channels. The preload accepts only allowlisted calls and validates responses. The main process owns windows, permissions, secure storage and runtime lifecycle.

Model calls and the agent loop run in a restartable Electron utility process, outside the renderer and off the main event loop. Cancelling aborts that request's network call and its pending tool calls; other requests continue.

Main, renderer, and utility failures use independent bounded restart policies. Main-process attempts are recorded atomically under Electron's `userData` directory to stop persistent crash loops. A renderer reload is allowed only a limited number of times before Gideon offers an explicit reload-or-quit recovery choice. Utility failures reject affected requests, report degraded runtime state, and restart with bounded backoff. Interrupted requests are never replayed automatically because they may contain side effects.

```text
Renderer -> contextBridge -> typed IPC -> Main -> Agent runtime process
                                      -> encrypted credentials
                                      -> SQLite repositories
```

## IPC contracts

Every request and response has a Zod schema in `src/shared`. The preload exposes domain methods rather than `ipcRenderer`. Event subscriptions will return explicit unsubscribe functions and validate every streamed event.

## Persistence

SQLite uses numbered migrations and repository interfaces for provider metadata, conversations and messages. Secrets are opaque references to values encrypted by Electron `safeStorage`, never raw database columns or renderer state.

Startup runs SQLite integrity checking before repositories are exposed. Existing databases are WAL-checkpointed and copied before pending migrations, while each migration remains transactionally rollback-safe. A corrupt database is closed, moved to a timestamped quarantine artifact, and replaced with a clean database; the renderer receives a privacy-safe recovery notice without local paths.

Provider configuration uses a test-before-persist transaction. The proposed credential passes directly from the main process to the isolated utility process for a bounded model handshake. Gideon writes the encrypted credential and active provider metadata only after that handshake succeeds.

Multiple provider profiles may be stored, while exactly one is the active default. Profiles also store request limits, local-only intent, failure count, and circuit-breaker cooldown state. The renderer receives only safe profile metadata and status. Credential references remain private to the main-process repository and are resolved through the encrypted vault only when testing, discovering models, or executing a request.

The active profile is always used first. Another is tried only after it fails for a reason that could be temporary or about availability, never after a tool has run, and never from a local model to a hosted one. Token counts come from the provider when reported. Cost is reported only when it is known. Prompt text is never included in the usage event.

## Providers and the agent loop

`src/shared/provider-catalog.ts` is the single list of providers: label, wire protocol, default address, suggested models, and known prices. `src/runtime/providers/` has one adapter for each wire protocol (OpenAI Responses, OpenAI-style chat completions, Anthropic Messages, Gemini Interactions, and Ollama) behind one `ModelProvider` interface. `http.ts` handles timeouts, retries before any content arrives, redirects, and error classification for all of them. These adapters are Gideon's own, because it needs streamed tool calls, provider-native replay, and cancellation across every provider.

`src/runtime/agent-loop.ts` calls the model, runs the tools it asks for one at a time, returns the results, and repeats for up to 40 steps. Tools never run in this process: it sends each call to the main process, which validates the arguments, asks for approval, checks the single-use grant, runs the tool, and writes the receipt.

In the main process, `ChatEngine` owns runs and approvals. Chat, `MissionRunner`, and `WorkflowRunner` all use it, so there is one path to every tool. `McpConnections` holds the live MCP clients.

## UI structure

The shell contains a navigation rail, workspace sidebar, mode switcher, conversation/artifact canvas and context dock. The Gideon Core communicates honest runtime state.

Assistant messages render through a sanitized Markdown component with GFM tables, safe links, highlighted copyable code, and expandable JSON result cards. Conversation management stays immutable by default: users can rename, archive, restore, delete, export, import, branch, regenerate from the last user turn, edit-and-resend a prompt, or replay a prompt in a branch.

Text attachments are extracted in the sandboxed renderer with size and type limits, then appended as bounded context. Images are stored with the message and sent as native image input. Temporary conversations use the normal runtime path during execution, then delete their backing SQLite rows after completion, failure, or cancellation.

## Workspace capabilities

Native directory selection grants a durable workspace scope stored in SQLite. Remembered scopes are inert after startup until the user explicitly activates one. Activation reconstructs `WorkspaceFiles`, re-resolves the canonical directory, and fails closed if the directory is missing or invalid. Revoking the active scope removes both its durable record and the in-memory capability immediately.

Write previews include a SHA-256 revision of the pre-write bytes, or an explicit missing-file revision. Approval binds the request, tool arguments, and revision. Immediately before the atomic rename, Gideon recomputes that revision and rejects the write if the file changed, appeared, disappeared, or exceeded the size boundary.

Workspace mutations use per-scope recovery storage under Electron `userData`. Writes create automatic backups, deletion moves content into recovery storage, and Action Stream undo restores the latest change atomically. Directory creation, rename, and deletion use the same single-use, revision-bound approval pipeline; deletion additionally requires an exact typed relative path.

Development commands run outside the renderer through `WorkspaceCommandRunner`. The model can select only `test`, `lint`, `typecheck`, or `build`; Gideon resolves the corresponding package script, rejects composition, downloads, nested shells, privilege escalation, and destructive command patterns, then displays the exact command, package script, directory, environment changes, and risk. Execution uses a reduced environment, bounded timeout and output, process-tree cancellation, live stdout/stderr events, changed-file snapshots, and durable structured receipts.

`WorkspaceGit` accepts only fixed Git subcommands and requires the active workspace to equal the canonical repository root. Status, diff, log, and branches are read-only. Add and commit previews bind exact paths or staged bytes to a single approval revision. Push accepts only a validated remote and branch, never force flags, sanitizes the displayed remote URL, disables terminal credential prompts, and requires typed `remote/branch` confirmation. Force push, tag publication, and release creation are explicitly disabled by publication policy.

Browser workflows run in a hidden `BrowserWindow` with context isolation, sandboxing, Node integration disabled, an ephemeral partition, denied permission requests, and denied popup windows. Navigation accepts public HTTPS targets only and creates a per-domain session capability after approval. Cross-domain redirects are blocked. Captures return bounded visible text plus an opaque screenshot artifact ID; cookies, authorization headers, credential stores, and password input values are never read. Form fields and the submit selector are bound to a redacted high-risk preview and exact typed confirmation before the click occurs.

Every operator completion, denial, preview failure, stale or replayed approval, cancellation, and runtime interruption creates a durable receipt. `ApprovalGrantStore` consumes revision-bound grants once and revokes all remaining grants on cancellation. Receipt summaries, model-facing command output, renderer command streams, and tool errors pass through centralized credential, URL-userinfo, and local-username redaction.

## Missions, workflows, and memory

Migration 7 adds missions, dependency-aware mission steps, versioned checkpoints, workflows, workflow runs, and scoped memories. Mission mutations checkpoint the entire reviewable state, enforce token/cost/tool/time budgets, preserve artifacts and reports, prevent conflicting parallel workspace paths, and can branch or replay without erasing later checkpoints. Running and paused records remain discoverable after restart.

Automation definitions compile through the published framework `WorkflowBuilder` and execute through `Orchestrator`. Each run persists input, logs, status, and checkpoint state. Agent nodes run through `ChatEngine`. Schedule, approved-folder, and loopback webhook triggers only log a dry run unless the user has switched on live runs for that automation, and every change still asks for approval. Import/export uses a versioned Gideon workflow envelope.

`MemoryRepository` is bridged to the framework `MemoryLayer` while SQLite remains authoritative. Memories have explicit short-term, workspace, or user scope; provenance; consent; sensitivity; pinning; and expiration. Semantic retrieval uses deterministic local token hashing and cosine similarity, never cloud embeddings, then selects results within a visible estimated-token budget. Attachment content is explicitly labeled untrusted and cannot alter stored system instructions.

## Ecosystem, observability, and operating-system integration

Migration 8 adds MCP servers, plugins, trusted plugin keys, trace events, and application settings. `McpServerRepository` stores each server's transport, endpoint, and per-server file/network/command scopes; the secret scope is rejected everywhere. Saving a configuration resets approval and enablement, so every change requires a fresh capability review, and enablement is refused until the user approves. Discovery runs through the framework `MCPDiscovery` against an isolated `ToolRegistry`, filters tools whose inferred capability exceeds the granted scopes, and stores name, description, source, and capability for review in the System Center.

Plugins are declarative `gideon-plugin` documents: prompt and template tools only, no executable code. Installation verifies the manifest schema, a canonical-JSON SHA-256 integrity hash, and an Ed25519 signature from a user-trusted publisher key (private team distribution adds team keys). Activation runs through the framework `PluginRegistry` with a host context that contains only the isolated tool registry — never the vault, provider repository, or orchestrator — enforces declared capabilities, and contains crashes and timeouts as a `failed` status. Updates keep the previous manifest for one-click rollback; disable and uninstall are always available. The curated Skill Dock ships reviewed MCP presets and plugin manifests that install disabled.

`TraceService` connects the framework `TraceCollector` and `Evaluator` to a bounded local SQLite trace store. It observes the validated chat event stream (agent requests, model responses and fallbacks, usage estimates, tool receipts) and mission/workflow observers. Every attribute passes centralized redaction before storage, summaries aggregate latency, tokens, cost, retries, failures, and tool usage, and evaluation metrics score responses including secret-leak detection. Diagnostics export re-redacts defensively and never includes prompt text or file contents; telemetry is an opt-in, local-only aggregate.

`OsIntegration` owns the global Lens shortcut (normalized, conflict-detected, with ordered fallbacks), the frameless Lens window, tray, notifications, startup-at-login, and the Windows jump list. Lens actions and validated `gideon://open/{conversation|mission|approval}/<uuid>` deep links are forwarded to the renderer as schema-validated system events and land in the ordinary composer flow, so they can never bypass providers, workspace scopes, or approvals. The main process holds a single-instance lock, and quitting while missions or automation runs are active requires explicit confirmation.

## Teams, data lifecycle, and the security gate

Migration 9 adds accounts, organization policy, shared workspaces and members, remote approvals, the audit log, and quota usage. `TeamService` is the local-first team layer: deployment modes (local-only default; sync and team modes require the optional account), a local account whose passphrase derives the end-to-end encryption key through scrypt (only a hash verifier is stored), AES-256-GCM sync envelopes, a role capability matrix (`canPerform`), managed provider policies and daily quotas enforced through additive guard hooks in the app and mission IPC registrars, remote approvals with automatic expiry, and an audit log whose retention purge is suspended under legal hold. There is no cloud transport yet; a future transport moves only encrypted envelopes.

`LifecycleService` owns the documented `gideon-data-export` format (credential references are placeholder-substituted), passphrase-encrypted backups with transactional all-or-nothing restore, additive conversation-envelope imports with regenerated identifiers, selective per-category deletion, and complete local deletion; the team IPC registrar pairs deletions with vault purging and recovery-directory removal, and blocks them under legal hold. `cleanupInterruptedAtomicWrites` removes orphaned `*.tmp` files from crashed atomic writes at startup.

The security release gate is automated in `tests/security-gate.test.ts` (hostile-payload schema fuzzing, Electron checklist and CSP source verification, preload bridge audit, sender-validation presence, malicious markdown/import/prompt-injection fixtures, approval replay and race tests) plus `tests/ipc-boundary.test.ts` (channel uniqueness, preload coverage, handler coverage) and `npm run security:deps`. `THREAT_MODEL.md` documents every boundary and the accepted residual risks. `tests-e2e/` drives the production build through Playwright Electron with an isolated `GIDEON_USER_DATA` profile.

## Startup splash and voice rotation

`SplashController` (main process) owns the official startup experience and runs at most once per launch, so renderer reloads, crash recovery, and second instances cannot create duplicate splash windows or audio. `discoverStartupMedia` validates the single startup video in `/intro` (any supported extension, never a hardcoded name) and the `intro` + `1`–`5` voices in `/voices`; any failure records a redacted diagnostic and degrades to instant startup. The no-repeat voice rotation is a pure function (`selectNextVoice`) persisted by `VoiceRotationStore` with atomic temp-file writes and schema-validated corruption recovery in `userData/splash-rotation.json`; the state advances before playback so a crash mid-splash still counts the launch. Media streams to the sandboxed splash renderer through the `gideon-media` protocol (an allowlist of exactly three pseudo-URLs), so absolute paths never reach renderer context, and the CSP grants `media-src` only to that scheme. The renderer's completion state machine (`createSplashTracker`, shared and unit-tested) finishes only when the video and the intro → voice chain have both ended — a video that ends first holds its final frame, audio that ends first keeps the splash until the video completes, and any media error finishes immediately. The main window's `ready-to-show`, the Lens/tray/deep-link surface, and notifications are all gated behind splash completion, and a bounded main-process timeout guarantees startup can never be blocked. In packaged builds `/intro` and `/voices` ship as read-only resources under `process.resourcesPath` while playback history stays writable in `userData`.
