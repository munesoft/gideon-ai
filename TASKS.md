# Gideon Master Task List

This is the authoritative build checklist for Gideon. Work from top to bottom. A phase is complete only when its implementation, tests, documentation, and failure states are complete.

## Product principles

- Gideon must never claim an action succeeded without a verified result.
- Secrets must never enter renderer state, SQLite, logs, traces, screenshots, or action receipts.
- Every privileged capability must be deny-by-default and explicitly allowlisted.
- Every write or external side effect must have a preview, approval policy, result, and audit receipt.
- Ask, Act, and Automate must remain understandable to nontechnical users.
- Local-first functionality must remain usable without a Gideon cloud account.
- Accessibility, keyboard navigation, reduced motion, and readable contrast are release requirements.

## Eight-step execution plan

Use these eight delivery bundles as the practical project plan. The detailed sections below remain the acceptance criteria. Do not jump to the next bundle until its completion gate passes.

### Step 1 — Stable AI desktop core

Bundle together:

- Remaining Desktop foundation tasks
- Provider and model system
- Ask mode
- Essential data recovery from Data lifecycle

Primary outcome: Gideon is a reliable everyday chatbot with multiple providers, model routing, real streaming, rich responses, attachments, searchable conversations, and crash recovery.

Required work:

- [x] Recover cleanly from main-process and utility-process crashes.
- [x] Test provider credentials before saving them.
- [x] Support multiple providers, model discovery, routing, fallback, limits, local-only mode, streaming, and usage reporting.
- [x] Complete safe Markdown, code, tables, citations, conversation management, branching, attachments, bounded text and image context, basic voice, and temporary chats.
- [x] Add database integrity checking, migration backup, and startup recovery messaging needed by the desktop core.

Completion gate:

- Ask mode survives restart and provider failure.
- Provider secrets never enter renderer state, SQLite, or logs.
- Conversations can be created, searched, edited, exported, and restored.
- Lint, strict TypeScript, unit tests, integration tests, production build, and startup smoke test all pass.

### Step 2 — Safe computer operator

Bundle together:

- Remaining Act workspace safety
- Terminal, browser, and Git
- Core approval and receipt observability

Primary outcome: Gideon can safely inspect and change files, run approved development commands, use Git, and operate allowlisted browser workflows.

Required work:

- [x] Add persistent and revocable workspace scopes.
- [x] Add stale-diff detection, backups, undo, side-by-side diffs, directory operations, safe deletion, search, and ignore-file support.
- [x] Add command risk classification and a sandboxed allowlisted command runner.
- [x] Add test, lint, typecheck, and build command presets.
- [x] Add safe Git inspection, approved add/commit, and high-risk push/release controls.
- [x] Add allowlisted browser navigation, screenshots, page capture, form previews, and final submission approvals.
- [x] Add complete action tracing and secret redaction for every operator tool.

Completion gate:

- Denied, stale, cancelled, or mismatched approvals produce no side effects.
- Every completed, denied, or failed operation has a durable receipt.
- All file, command, browser, and Git operations remain inside explicit scopes.
- Adversarial traversal, symlink, command-composition, replay, and cancellation tests pass.

### Step 3 — Missions, automations, and memory

Bundle together:

- Mission mode
- Automate mode
- Memory and context

Primary outcome: Gideon can turn outcomes into durable plans, complete multi-step missions, remember user-approved context, and convert successful work into reusable automations.

Required work:

- [x] Add Mission, MissionStep, Workflow, and WorkflowRun persistence.
- [x] Add reviewable plans, Mission Constellation, editing, pause, resume, cancel, retry, branching, budgets, parallel safety, and final reports.
- [x] Integrate `WorkflowBuilder`, `Orchestrator`, durable checkpoints, and restart resume.
- [x] Build the visual automation editor with manual, scheduled, folder, and webhook triggers.
- [x] Add dry runs, approval policies, templates, run history, import, and export.
- [x] Add short-term, workspace, and user memory with provenance, consent, expiration, inspection, editing, deletion, and temporary no-memory mode.
- [x] Add local semantic search and visible context-budget controls.

Completion gate:

- A mission can resume safely after application restart.
- A completed mission can become a validated automation.
- Sensitive memory is never saved without explicit consent.
- Budget, checkpoint, workflow validation, and recovery tests pass.

### Step 4 — Ecosystem and futuristic product experience

Bundle together:

- MCP, plugins, and Skill Dock
- Observability and evaluation
- Gideon Lens and operating-system integration

Primary outcome: Gideon becomes an extensible agent platform with one-click skills, transparent quality controls, and fast operating-system access.

Required work:

- [x] Add MCP configuration, health, discovery, capability review, and scoped enablement.
- [x] Add signed plugin installation, isolation, updates, rollback, disable, uninstall, and private team distribution.
- [x] Build the curated Skill Dock.
- [x] Connect `TraceCollector` and `Evaluator` with privacy-safe local trace and quality views.
- [x] Add latency, token, cost, retry, failure, and tool-usage summaries.
- [x] Add regression fixtures, fallback tests, crash tests, checkpoint recovery tests, and safe diagnostics export.
- [x] Add the global Gideon Lens, shortcut customization, tray, notifications, deep links, startup settings, jump lists, and graceful shutdown.

Completion gate:

- Plugins and MCP tools cannot exceed declared capabilities.
- A broken extension cannot crash the application or access provider credentials.
- Gideon Lens can start and resume work without bypassing permissions.
- Observability contains no secrets or private file content unless explicitly included by the user.

### Step 5 — Production hardening and mass adoption

Bundle together:

- Teams and optional cloud services
- Remaining data lifecycle and recovery
- Security release gate
- Quality and accessibility gate
- Documentation and support

Primary outcome: Gideon is secure, recoverable, accessible, supportable, and ready for real users and organizations.

Required work:

- [x] Finish optional accounts, encrypted sync, shared workspaces, roles, policies, managed providers, remote approvals, audit controls, and quotas. (Billing was removed from scope: Gideon is an open project with no paid service.)
- [x] Complete encrypted backup, restore, export, selective deletion, account deletion, and documented data locations.
- [x] Complete the renderer, preload, main, utility, tool, plugin, browser, and cloud threat model.
- [x] Automate IPC, CSP, dependency, secret-redaction, prompt-injection, replay, cancellation, and race-condition security tests.
- [x] Add Playwright Electron integration coverage with keyboard, screen-reader, reduced-motion, and offline tests. (Contrast, display-scale, and install/upgrade/repair/uninstall tests are blocked on Step 6 packaging; see section 15.)
- [x] Synchronize README, architecture, security, database, provider, approvals, plugin, troubleshooting, privacy, terms, notices, release notes, and known issues.
- [ ] Complete an independent security review. (External third party required; the internal review and THREAT_MODEL.md are complete.)

Completion gate:

- Security, privacy, accessibility, recovery, and documentation release gates are signed off.
- Clean install, upgrade, repair, data export, data deletion, and uninstall flows pass.
- Local-only mode works without an account or cloud dependency.
- Team and cloud features remain optional and cannot weaken local security.

### Step 6 — Windows packaging foundation

Bundle together:

- Packaging configuration and production metadata
- Installer, application executable, shortcuts, and uninstaller foundation

Primary outcome: a packageable Gideon Windows release candidate that contains every required process and production dependency.

Required work:

- [x] Configure Windows packaging and production metadata.
- [x] Bundle the renderer, preload, main process, utility runtime, migrations, icons, and production dependencies.
- [x] Build the Windows installer, installed application executable, shortcuts, and uninstaller.
- [x] Exclude tests, logs, local databases, credentials, development files, and private source maps from artifacts.
- [x] Verify the unpacked application and unsigned test installer start without missing modules.

Completion gate:

- The packaged application starts its main, preload, renderer, and utility processes correctly.
- The test installer creates the intended application, shortcut, and uninstall entries.
- Packaging can be reproduced from a clean checkout with one documented command.

### Step 7 — Gideon startup splash screen and intro audio

Bundle together:

- Official startup video from the project `/intro` folder
- Intro and rotating voice audio from the project `/voices` folder
- Persistent no-repeat playback state
- Startup synchronization, recovery, and tests

Primary outcome: every Gideon launch begins with the official synchronized video and voice experience before revealing the main application.

Required work:

- [x] Discover and validate the official startup video inside `/intro` without hardcoding an unsupported extension.
- [x] Discover and validate `intro` plus numbered voice files `1`, `2`, `3`, `4`, and `5` inside `/voices`.
- [x] Create a dedicated secure splash window that appears on every application launch before the main interface is shown.
- [x] Begin the splash video and the `intro` audio together as the official synchronized startup experience.
- [x] Always play the complete `intro` audio before starting any numbered audio.
- [x] Play exactly one numbered audio file per application launch.
- [x] Force the first launch sequence to be `intro` followed by `1`.
- [x] On later launches, randomly select only from numbered files that have not yet played in the current cycle.
- [x] Never repeat a numbered audio file until all five have played once.
- [x] After all five numbered files have played, atomically reset the cycle and create a new randomized order.
- [x] Persist the cycle, remaining files, played files, and schema version inside Electron `userData` so closing the app does not reset playback history.
- [x] Write playback state atomically so a crash cannot corrupt or prematurely reset the cycle.
- [x] Keep the main window hidden until both the splash video and the `intro` → numbered audio chain finish.
- [x] If the video ends before the audio chain, hold or loop its final visual without replaying audio.
- [x] If audio ends before the video, keep the splash visible until the video completes.
- [x] Close the splash exactly once, reveal the ready main window, and transfer keyboard focus normally.
- [x] Prevent duplicate audio or splash windows during second-instance, reload, crash-recovery, and development hot-reload events.
- [x] Add bounded timeouts and a graceful fallback so a missing, corrupt, or unsupported media file cannot permanently block application startup.
- [x] Record only safe startup diagnostics; never place local usernames or absolute media paths in renderer-visible errors.
- [x] Add deterministic tests for first launch, no-repeat selection, cycle reset, persistence, corruption recovery, missing media, playback completion ordering, and exactly-one numbered file per launch.

Completion gate:

- First launch plays `intro` → `1`.
- The next four launches play each of `2`–`5` exactly once in a random order.
- The following launch begins a newly randomized five-file cycle with no repeat inside that cycle.
- Restarting Gideon preserves the current cycle.
- The main window never appears before the video and audio chain complete, but media failure cannot trap the user on the splash screen.

### Step 8 — Build and verify the final working Windows EXE

Bundle together:

- Final signing, update, release, and clean-machine tasks
- Startup splash and audio assets
- Complete end-to-end acceptance testing

Primary outcome: a signed, installable, updateable, and independently verified Gideon Windows application.

Required work:

- [x] Include the verified `/intro` and `/voices` media assets in the packaged application.
- [x] Confirm the packaged splash uses read-only application resources while playback history uses writable Electron `userData`.
- [ ] Add code signing, signed updates, release channels, rollback protection, checksums, and software bill of materials.
- [ ] Test on a clean Windows machine without Node.js installed.
- [ ] Verify splash playback rotation, provider setup, Ask, Act, approvals, denial, receipts, cancellation, restart, update, repair, and uninstall in the installed build.
- [ ] Scan release artifacts and confirm no missing modules, unsigned child processes, credentials, development files, or startup errors.
- [ ] Record the final installer and executable paths, versions, and SHA-256 hashes in `RELEASE.md`.

Completion gate:

- [ ] A user can install Gideon from the final Windows `.exe`, experience the correct persisted startup sequence, complete the acceptance workflow, update it, and uninstall it successfully on a clean machine.

## Recommended working rhythm

For each step:

1. Implement one vertical feature slice.
2. Add its unit, integration, security, and recovery tests immediately.
3. Update the detailed checklist and documentation in the same change.
4. Run lint, strict TypeScript, all tests, production build, and startup smoke test.
5. Commit only after the bundle completion gate passes.

The eight bundle checklists summarize the work. The detailed checklist below defines exactly what “complete” means.

## 1. Desktop foundation

- [x] Create an independent Gideon Git repository.
- [x] Scaffold Electron, React, TypeScript, Vite, Zustand, Zod, Vitest, and ESLint.
- [x] Separate renderer, preload, main, shared, and utility-process responsibilities.
- [x] Enable `contextIsolation`.
- [x] Disable renderer Node integration.
- [x] Enable renderer sandboxing and web security.
- [x] Add a restrictive Content Security Policy.
- [x] Block unexpected navigation and new Electron windows.
- [x] Create a minimal frozen `contextBridge` API.
- [x] Validate IPC requests, responses, and events with Zod.
- [x] Add the Gideon Core visual state indicator.
- [x] Add Ask, Act, and Automate mode navigation.
- [x] Add the conversation canvas, sidebar, context dock, and action stream.
- [x] Add responsive and reduced-motion behavior.
- [x] Add application icons for development, installer, taskbar, shortcuts, and uninstall entry.
- [x] Add dark, light, and operating-system theme modes.
- [x] Complete keyboard navigation and screen-reader labels for every interactive control.
- [x] Add an error boundary and renderer recovery screen.
- [x] Add crash recovery for the main and utility processes.

## 2. Provider and model system

- [x] Install published `@munesoft/agent` instead of a local directory dependency.
- [x] Detect the installed framework version and provider count.
- [x] Add OpenAI, Claude, Gemini, Mistral, OpenRouter, and Ollama configuration.
- [x] Encrypt provider credentials with Electron `safeStorage`.
- [x] Store only opaque credential references in SQLite.
- [x] Keep credentials outside renderer state.
- [x] Run provider calls in a restartable utility process.
- [x] Terminate the utility process when cancelling an active request.
- [x] Add provider connection tests before saving configuration.
- [x] Add provider-specific model discovery where APIs support it.
- [x] Add multiple saved provider configurations.
- [x] Add an explicit default provider.
- [x] Add a per-mission provider override.
- [x] Connect `ModelRouter` to automatic cost, speed, privacy, and capability routing.
- [x] Add provider fallback and circuit-breaker status to the UI.
- [x] Add configurable request timeout, temperature, and output-token limits.
- [x] Add local-only mode that prevents all cloud-provider calls.
- [x] Add real token streaming to framework provider adapters.
- [x] Add usage and estimated-cost reporting without exposing prompt content.

## 3. Ask mode

- [x] Create persistent conversations.
- [x] Persist user and assistant messages in SQLite.
- [x] Restore conversations after application restart.
- [x] Add optimistic user-message rendering.
- [x] Add active, completed, failed, and cancelled response states.
- [x] Add utility-process response events.
- [x] Add conversation history to model requests.
- [x] Render safe Markdown.
- [x] Add syntax-highlighted code blocks with copy controls.
- [x] Add tables, citations, expandable details, and structured result cards.
- [x] Add conversation rename, archive, delete, search, export, and import.
- [x] Add editable system instructions per workspace.
- [x] Add regenerate, edit-and-resend, branch, and replay controls.
- [x] Add file and image attachments.
- [x] Add attachment extraction with file-size and content-type limits.
- [x] Add multimodal provider support. (Image input — 0.2.0.)
- [ ] Add voice input, interruption, playback, and device selection.
- [x] Add temporary conversations that do not persist.

## 4. Act mode: workspace safety

- [x] Select a workspace through the native directory picker.
- [x] Require relative tool paths.
- [x] Block path traversal and absolute paths.
- [x] Resolve canonical paths and block symbolic-link escapes.
- [x] Exclude `.git`, dependencies, build output, and coverage from recursive listing.
- [x] Cap recursive listing depth and result count.
- [x] Cap text reads and writes at 1 MB.
- [x] Reject binary reads.
- [x] List workspace files as a low-risk tool.
- [x] Read workspace text files as a low-risk tool.
- [x] Generate unified write diffs without changing the file.
- [x] Pause writes through `ApprovalPolicy`.
- [x] Bind approval to the exact request, tool, and arguments.
- [x] Consume each approval once.
- [x] Perform approved writes through a temporary file and atomic rename.
- [x] Record completed, denied, and failed action receipts.
- [x] Display diff approval cards and receipt history.
- [x] Store recently approved workspace scopes.
- [x] Allow users to revoke a workspace scope.
- [x] Add file-change detection before applying an approved diff.
- [x] Add automatic backups and one-click undo for changed files.
- [x] Add a side-by-side diff viewer with line-level changes.
- [x] Add create-directory and rename tools with approval.
- [x] Add an explicit high-risk delete tool with preview, typed confirmation, and recovery support.
- [x] Add safe file search using literal and regular-expression modes.
- [x] Add ignore-file support using `.gitignore` and `.gideonignore`.

## 5. Act mode: terminal, browser, and Git

- [x] Design a command risk classifier with low, medium, and high-risk categories.
- [x] Create an allowlisted command runner outside the renderer.
- [x] Run commands with a scoped working directory, timeout, output limit, and cancellation.
- [x] Block shell composition, privilege escalation, hidden downloads, and destructive commands by default.
- [x] Show the exact command, directory, environment changes, and risk before approval.
- [x] Stream bounded stdout and stderr into an inspectable tool card.
- [x] Record command exit code, duration, and changed files in the receipt.
- [x] Add test, lint, typecheck, and build presets.
- [x] Add Git status, diff, log, and branch inspection as read-only tools.
- [x] Add approved Git add and commit actions.
- [x] Keep push, force operations, tag publication, and release creation high-risk.
- [x] Add browser navigation with a domain allowlist.
- [x] Add screenshot and page-content capture with explicit site permission.
- [x] Add form filling with field previews.
- [x] Require final approval before submission, purchase, messaging, or account changes.
- [x] Never expose stored browser credentials or cookies to model context.

## 6. Mission mode

- [x] Add a Mission entity with objective, status, owner, budget, and timestamps.
- [x] Add MissionStep dependencies, status, progress, retries, and artifacts.
- [x] Turn an outcome into a reviewable plan before execution.
- [x] Add Mission Constellation visualization.
- [x] Allow plan editing before and during execution.
- [x] Integrate `WorkflowBuilder` and `Orchestrator`.
- [x] Persist workflow checkpoints.
- [x] Resume missions after application or utility-process restart.
- [x] Add pause, resume, cancel, retry, and branch controls.
- [x] Add per-mission token, cost, tool, and time budgets.
- [x] Stop missions safely when a budget is reached.
- [x] Add parallel steps only when file and capability scopes do not conflict.
- [x] Add artifact collection and a final mission report.
- [x] Add replay from any durable checkpoint.

## 7. Automate mode

- [x] Add Workflow and WorkflowRun database migrations.
- [x] Convert a completed conversation or mission into a workflow draft.
- [x] Build a visual trigger-action workflow editor.
- [x] Support manual triggers.
- [x] Support scheduled triggers with timezone handling.
- [x] Support watched-folder and approved webhook triggers.
- [x] Add condition, transform, agent, approval, delay, parallel, retry, and notification nodes.
- [x] Validate workflows before saving or running.
- [x] Require approval policies for sensitive unattended actions.
- [x] Add dry-run mode with simulated side effects.
- [x] Add run history, logs, receipts, retry, and checkpoint resume.
- [x] Add workflow import and export with versioned schemas.
- [x] Add starter templates for research, content, code review, reporting, and support.

## 8. Memory and context

- [x] Add explicit short-term, workspace, and user memory scopes.
- [x] Integrate framework memory and session history.
- [x] Record memory provenance and the conversation or artifact that created it.
- [x] Ask before saving sensitive or inferred personal information.
- [x] Add memory expiration and retention policies.
- [x] Add a searchable Memory Graph.
- [x] Let users inspect, edit, pin, export, and delete memories.
- [x] Add a temporary no-memory session mode.
- [x] Add local embeddings and semantic search without requiring cloud upload.
- [x] Add context-budget calculation and visible context selection.
- [x] Prevent untrusted file content from silently changing system instructions.

## 9. MCP, plugins, and Skill Dock

- [x] Add MCP server configuration and connection health checks.
- [x] Integrate `MCPDiscovery` with the scoped tool registry.
- [x] Display every discovered tool, schema, source, and requested capability.
- [x] Require approval before enabling a new MCP server or plugin.
- [x] Add per-server file, network, secret, and command scopes.
- [x] Integrate `PluginRegistry` installation and removal.
- [x] Verify plugin manifests, versions, integrity hashes, and signatures.
- [x] Add plugin crash isolation and timeouts.
- [x] Add a curated Skill Dock.
- [x] Add private plugin installation for teams.
- [x] Add updates, rollback, disable, and uninstall controls.
- [x] Never allow plugins to access provider credentials directly.

## 10. Observability and evaluation

- [x] Connect `TraceCollector` to agent, workflow, model, and tool events.
- [x] Redact credentials, authorization headers, personal data, and file contents from traces.
- [x] Add a local trace viewer.
- [x] Add latency, token, cost, retry, failure, and tool-usage summaries.
- [x] Integrate `Evaluator` for configurable response and mission quality checks.
- [x] Add regression fixtures for Ask, Act, and Automate.
- [x] Add provider-failure and fallback tests.
- [x] Add utility-process crash and restart tests.
- [x] Add checkpoint corruption and recovery tests.
- [x] Add approval replay and stale-diff tests.
- [x] Add opt-in, privacy-preserving product telemetry.
- [x] Add a diagnostics export that excludes secrets and private content.

## 11. Gideon Lens and operating-system integration

- [x] Add the global `Alt+Space` Gideon Lens shortcut.
- [x] Add shortcut conflict detection and customization.
- [x] Add quick Ask, attach clipboard, attach screenshot, and start mission actions.
- [x] Add tray behavior and background-runtime settings.
- [x] Add notifications for approvals, completion, failure, and budget limits.
- [x] Add protocol links for opening conversations, missions, and approvals.
- [x] Add startup-at-login as an opt-in setting.
- [x] Add Windows jump-list actions.
- [x] Add deep-link validation and single-instance locking.
- [x] Add graceful shutdown when missions or writes are active.

## 12. Teams and optional cloud services

- [x] Define local-only, personal-sync, and team deployment modes.
- [x] Add account authentication without making it mandatory for local use.
- [x] Add end-to-end encrypted conversation and settings sync.
- [x] Add shared workspaces and missions.
- [x] Add role-based permissions and organization policies.
- [x] Add managed provider and model policies.
- [x] Add team-approved MCP servers, plugins, tools, and workflow templates.
- [x] Add remote mission monitoring and approval.
- [x] Add audit export, retention, legal hold, and administrative controls.
- [x] Add quotas, budgets, and rate limits. (Billing was removed from scope by the project owner: Gideon is an open project with no paid service.)
- [x] Complete threat modeling and privacy review before enabling cloud sync.

## 13. Data lifecycle and recovery

- [x] Add migration backup and rollback handling.
- [x] Add automatic database integrity checks.
- [x] Add encrypted user-controlled backup and restore.
- [x] Add full data export in documented formats.
- [x] Add selective deletion for conversations, memories, files, receipts, and provider configuration.
- [x] Add complete local-data deletion and account deletion flows.
- [x] Add recovery for interrupted atomic file operations.
- [x] Add corruption-safe write-ahead logging and startup recovery messaging.
- [x] Document every data location used on Windows, macOS, and Linux.

## 14. Security release gate

- [x] Complete a documented threat model for renderer, preload, main, utility, tools, plugins, files, browser, and cloud boundaries.
- [x] Review every IPC channel for sender validation and schema validation.
- [x] Review every capability for path, network, command, and secret scope.
- [x] Add automated secret-redaction tests.
- [x] Add dependency vulnerability scanning.
- [x] Add Electron security checklist automation.
- [x] Add Content Security Policy tests.
- [x] Add malicious Markdown, attachment, prompt-injection, and plugin fixtures.
- [x] Add stale approval, duplicate approval, replay, cancellation, and race-condition tests.
- [x] Verify that denied and cancelled actions have no side effects.
- [ ] Complete an independent security review before public release. (External third party required; internal review and residual risks recorded in THREAT_MODEL.md.)

## 15. Quality and accessibility gate

- [x] Maintain zero ESLint errors and warnings.
- [x] Maintain strict TypeScript with no unchecked production errors.
- [x] Maintain unit tests for contracts, repositories, capabilities, and policies.
- [x] Add integration tests across renderer, preload, main, and utility boundaries.
- [x] Add Playwright Electron tests for Ask, Act, approval, denial, and cancellation flows. (`tests-e2e/agent.spec.ts` uses a local mock provider, and also runs on the packaged build.)
- [x] Add Playwright Electron tests for onboarding and restart recovery.
- [x] Add keyboard-only test coverage.
- [x] Add screen-reader and focus-order testing.
- [ ] Add high-contrast testing. (Reduced-motion is covered in `tests-e2e/`.)
- [x] Add reduced-motion testing.
- [ ] Test supported Windows display scales and resolutions.
- [x] Test offline startup and provider-network failure.
- [ ] Test clean install, upgrade, downgrade rejection, repair, and uninstall. (Install and uninstall are verified on the development machine — Step 6; upgrade, downgrade rejection, repair, and a clean machine are Step 8 scope.)

## 16. Documentation and support

- [x] Keep `README.md` synchronized with implemented features.
- [x] Keep `ARCHITECTURE.md` synchronized with actual process boundaries.
- [x] Keep `SECURITY.md` synchronized with capability policies.
- [x] Document database migrations and recovery procedures.
- [x] Add provider setup guides without requesting secrets in screenshots or support logs.
- [x] Add an Act-mode permissions and approvals guide.
- [x] Add MCP and plugin development documentation.
- [x] Add troubleshooting and safe diagnostics instructions.
- [x] Add a privacy policy, terms, third-party notices, and license inventory.
- [x] Add release notes and a public known-issues list.

## 17. Windows packaging and release

- [x] Choose and configure the Windows packaging tool.
- [x] Add package scripts for unpacked, installer, and release builds.
- [x] Add a production application ID, product name, company name, description, and version metadata.
- [x] Bundle renderer, preload, main, utility runtime, migrations, icons, and required production dependencies.
- [x] Verify `@munesoft/agent` and provider adapters are included in the packaged application.
- [x] Ensure development files, tests, logs, local databases, credentials, and source maps are excluded from release artifacts.
- [x] Create a Windows installer with start-menu and optional desktop shortcuts.
- [x] Add uninstall behavior that clearly offers to preserve or delete user data.
- [ ] Acquire and configure a Windows code-signing certificate.
- [ ] Sign the application executable, installer, and update artifacts.
- [ ] Add signed automatic updates with release channels and rollback protection.
- [x] Generate checksums and a software bill of materials. (Published with the 0.2.0 release.)
- [ ] Run the packaged application on a clean Windows machine without Node.js installed.
- [ ] Verify provider setup, Ask mode, workspace selection, Act-mode read, approved write, denied write, receipts, cancellation, restart, update, and uninstall in the packaged build.
- [ ] Scan the installer and executable with Windows Defender and a multi-engine malware scanner.
- [ ] Confirm there are no startup errors, missing modules, unsigned child processes, or credential-storage warnings.
- [x] Publish release notes, checksums, privacy documentation, known issues, and recovery instructions. (0.2.0 preview release.)
- [ ] Produce and verify the final working Windows `.exe` installer and installed Gideon executable; record their exact paths and SHA-256 hashes in `RELEASE.md`.

## 18. Gideon startup splash screen and intro audio

- [x] Load the official startup video from `/intro` into a dedicated splash window on every application launch.
- [x] Keep the main window hidden until startup media completes or the bounded recovery timeout is reached.
- [x] Start the splash video and `intro` audio together.
- [x] Always finish `intro` before playing a numbered voice.
- [x] Play exactly one numbered voice (`1`–`5`) per launch.
- [x] On the first launch, play `intro` followed by `1`.
- [x] Randomize only the remaining unplayed voices `2`–`5` during the first cycle.
- [x] Prevent numbered voice repetition until all five have played.
- [x] Start a newly randomized five-voice cycle after completing the previous cycle.
- [x] Persist versioned rotation history in Electron `userData` using atomic writes.
- [x] Recover safely from missing, corrupt, unsupported, or incomplete state and media.
- [x] Synchronize completion so the splash remains until both the video and audio chain finish.
- [x] Prevent duplicate splash windows and duplicate playback during reload, recovery, or second-instance handling.
- [x] Package `/intro` and `/voices` as read-only application resources.
- [x] Add deterministic rotation, persistence, synchronization, failure, and packaged-resource tests.
- [ ] Verify the installed Windows application preserves playback history across launches and upgrades. (Across launches is verified in the packaged and dev e2e suites; across upgrades needs the Step 8 update flow.)

## Definition of done

Gideon is ready for public release only when every applicable task above is complete and the final `.exe` passes a clean-machine installation and end-to-end acceptance test. A successful development server or `electron-vite build` alone does not satisfy the final requirement.
