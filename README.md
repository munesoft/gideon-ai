# Gideon

Gideon is a secure, local-first AI agent desktop workspace. It turns conversations into inspectable missions, approved actions, and repeatable automations using [`@munesoft/agent`](https://www.npmjs.com/package/@munesoft/agent).

## Current milestone

- Electron, React, TypeScript, Vite, Zustand and Zod
- Isolated, sandboxed renderer with Node integration disabled
- Minimal `contextBridge` API and schema-validated IPC
- Real runtime inspection for `@munesoft/agent`
- Restartable Electron utility process for isolated model execution
- Encrypted provider credentials using Electron `safeStorage`
- Pre-save provider and model connection testing in the isolated agent runtime
- Multiple encrypted provider profiles with explicit default switching, model discovery, fallback, circuit-breaker status, local-only mode, request limits, and usage-cost estimates
- Safe Markdown responses with tables, sanitized links, copyable highlighted code blocks, and expandable structured JSON cards
- Searchable, renameable, branchable, archivable, restorable, exportable, and importable conversations
- Editable per-workspace system instructions
- Regenerate, edit-and-resend, and replay-in-branch conversation controls
- Temporary conversations that are deleted after the active request finishes
- Bounded text and image attachments in Ask mode with file-size and content-type checks
- Basic voice dictation, assistant playback, and voice interruption controls where the runtime exposes browser speech APIs
- Persistent, explicitly activated, and revocable Act-mode workspace scopes
- Cryptographically bound write approvals that reject stale diffs without changing files
- Line-numbered side-by-side write reviews before approval
- Bounded Act-mode workspace search with literal and guarded regular-expression modes
- `.gitignore` and `.gideonignore` filtering before workspace content enters model context
- Per-workspace recovery storage with tested backup, recoverable deletion, and undo foundations
- One-click Action Stream undo with atomic restoration and durable success or failure receipts
- Approved directory creation and path rename tools with stale-target protection
- High-risk recoverable deletion with exact typed-path confirmation enforced by the main process
- Approved test, lint, typecheck, and build presets with exact command previews
- Scoped command execution with risk classification, forbidden-pattern blocking, timeouts, bounded live output, cancellation, changed-file detection, and detailed receipts
- Scoped Git status, diff, log, and branch inspection with revision-bound add and commit approvals
- High-risk typed-confirmation push controls; force push, tag publication, and release creation remain explicitly blocked
- Ephemeral sandboxed browser navigation with HTTPS/public-host enforcement and per-domain approval
- Bounded page-text and screenshot capture, redacted form previews, and high-risk typed confirmation before every submission
- Complete operator receipts with centralized secret redaction, cancellation traces, and single-use replay-resistant approval grants
- Durable Mission Constellation with editable dependency plans, lifecycle controls, budgets, provider overrides, checkpoints, artifacts, branching, replay, and final reports
- Automation Studio powered by framework `WorkflowBuilder` and `Orchestrator`, with visual nodes, manual/schedule/folder/webhook triggers, dry runs, history, templates, and versioned import/export
- Local Memory Graph with short-term, workspace, and user scopes, explicit sensitive-data consent, provenance, retention, pin/edit/export/delete controls, local semantic retrieval, and visible context budgets
- Startup SQLite integrity checks, checkpointed migration backups, and corruption quarantine with recovery messaging
- SQLite migrations, persistent conversations and messages
- Live response events, cancellation and recovery states
- Ask, Act and Automate shell modes
- Gideon Core, Action Stream and context dock
- Original Gideon desktop identity with Windows ICO and responsive PNG icon assets
- Persistent dark, light, and operating-system-following appearance modes
- Keyboard-first navigation, focus-managed dialogs, live announcements, and screen-reader landmarks
- Privacy-safe renderer error boundary with retry and reload recovery
- Bounded main, renderer, and utility-process crash recovery without automatic side-effect replay
- MCP server configuration with health checks, framework `MCPDiscovery` tool review, per-server file/network/command scopes, secrets always denied, and approval-gated scoped enablement
- Ed25519-signed declarative plugins with canonical integrity hashes, trusted publisher keys for private team distribution, capability enforcement, crash-isolated activation with timeouts, enable/disable, versioned rollback, and uninstall
- Curated Skill Dock that installs reviewed MCP servers and plugins disabled and deny-by-default
- Framework `TraceCollector` connected to agent, workflow, model, and tool events with centralized redaction, a local trace viewer, and latency/token/cost/retry/failure/tool-usage summaries
- Framework `Evaluator` response-quality checks, including secret-leak detection, with visible pass rates
- Secret-free diagnostics export and local-only, opt-in aggregate telemetry
- Global Gideon Lens (`Alt+Space` with conflict fallback and customization) for quick Ask, clipboard/screenshot attachment, and mission starts through the normal approval pipeline
- Tray, background runtime, approval/completion/failure/budget notifications, opt-in startup at login, and Windows jump-list actions
- Validated `gideon://` deep links, single-instance locking, and graceful shutdown confirmation while missions or automations are active
- Optional local accounts with local-only, personal-sync, and team deployment modes — local-first always works without an account
- End-to-end encrypted sync envelopes and backups (AES-256-GCM with scrypt passphrase keys that are never stored)
- Shared workspaces with role-based permissions, managed provider policies, daily quotas, remote approvals with expiry, and an audit log with retention and legal hold
- Full documented data export, selective per-category deletion, complete local deletion with typed confirmation, and interrupted-write recovery
- Documented threat model (`THREAT_MODEL.md`) with automated security-gate tests: IPC schema fuzzing, Electron checklist and CSP verification, malicious-content fixtures, approval replay/race tests, and dependency scanning (`npm run security:deps`)
- Playwright Electron integration suite (`npm run test:e2e`) covering onboarding, keyboard-only navigation, screen-reader landmarks, reduced motion, System Center, offline startup, and restart recovery
- Complete documentation set under `docs/`: providers, approvals, extensions, data locations, troubleshooting, privacy, terms, notices, release notes, and known issues
- Official startup experience: a dedicated secure splash window plays the `/intro` video and the `intro` → numbered voice chain from `/voices` before the main window appears, with a persisted atomic no-repeat rotation (first launch always `intro` → `1`, then random without repeats until all five voices play), bounded timeouts so broken media can never block startup, duplicate-splash prevention, and media streamed through a validated `gideon-media` protocol so absolute paths never reach the renderer
- Unit tests for IPC contracts and security invariants

Ask mode supports real provider-backed conversations. Act mode can safely operate scoped files, development presets, Git, and approved browser workflows with previews and durable receipts. Automate remains intentionally locked until its trigger and permission boundaries are implemented. The interface never pretends an agent action succeeded.

## Development

Requirement: Node.js 22.12 or newer. Gideon installs the published `@munesoft/agent` package from npm.

```powershell
npm install
npm run dev
```

Verification:

```powershell
npm run lint
npm run typecheck
npm test
npm run test:e2e
npm run build
npm run security:deps
```

Windows packaging (see [docs/PACKAGING.md](docs/PACKAGING.md)):

```powershell
npm run package          # unpacked app + NSIS installer in dist/
npm run verify:packaged  # smoke-test the packaged executable
```

See [ARCHITECTURE.md](ARCHITECTURE.md) and [SECURITY.md](SECURITY.md) before adding privileged capabilities.
