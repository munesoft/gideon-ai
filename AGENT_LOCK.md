# Gideon Agent Lock

Cooperative write lock for coding agents. This file is the mechanism: agents edit it to claim and release the repository, and every agent must obey what it says. Read `HANDOVER.md` for the full rules.

## How the lock works

1. **Before editing any source file**, read the `CURRENT LOCK` block below.
2. If `Holder` is `NONE`, claim the lock: set `Holder` to your agent name, `Module` to the TASKS.md Step you are taking, and `Claimed (UTC)` to the current time. Save this file **before** your first source edit.
3. If `Holder` is another agent and the claim is **less than 24 hours old**, the repository is read-only for you. Analyze, plan, and report — do not write. Tell the user who holds the lock.
4. If the claim is **older than 24 hours**, treat it as stale: note the takeover in the lock history, claim the lock, and flag the stale session to the user before changing files the previous holder listed as in-progress.
5. When your module passes its gates (see HANDOVER.md R5), release the lock: set `Holder` back to `NONE`, move your claim to the lock history, and update the ownership registry.
6. One lock, whole repository. Locks are claimed per **Step** (module) of `TASKS.md` — never per section or per file.

An agent that has not claimed the lock may still safely: read files, run read-only commands (lint/typecheck/tests do not count as writes to tracked source but may generate build artifacts — acceptable), and edit **only** this file and `HANDOVER.md` to claim or comment.

## CURRENT LOCK

| Field | Value |
|---|---|
| Holder | NONE |
| Module | — |
| Claimed (UTC) | — |
| Session intent | — |

## Lock history

| Claimed (UTC) | Released (UTC) | Holder | Module | Outcome |
|---|---|---|---|---|
| 2027-01-01 16:02 | 2027-01-01 17:10 | Munesoft | Step 8 + 0.2.0 upgrade (touched Steps 1–4 by explicit owner instruction) | Provider adapters, multi-step agent, missions and automations that run, dependency upgrades, and the first GitHub release (unsigned). Signing, updates, external review, and clean-machine acceptance remain open. |
| 2026-07-16 23:13 | 2026-07-16 23:16 | Munesoft | Published history attribution cleanup | Removed non-human co-author trailers from all commit messages on `main`. Verified nine commits attribute authorship solely to Munesoft and the complete project tree hash remained identical before and after the message-only rewrite. |
| 2026-07-17 00:10 | 2026-07-17 00:20 | Munesoft | Repository attribution cleanup | Removed coding-tool names from contributor-style governance, ownership, history, and README language. Preserved Anthropic Claude only as a supported provider. Verified Git history and shortlog attribute all commits solely to Munesoft; lint, strict typecheck, and 152 tests passed. |
| 2026-07-16 22:40 | 2026-07-16 23:05 | Munesoft | Step 8 — AGPLv3 conversion and GitHub publication | Converted all project, contributor, package, notice, installer, and documentation licensing to AGPL-3.0-only using GNU's canonical text; verified the packaged license and full source/security/Electron gates; committed the publication state; and created the public `munesoft/gideon-ai` repository. Lock released before the final `main` push. |
| 2026-07-16 20:30 | 2026-07-16 21:05 | Munesoft | Step 8 — GitHub and open-source release preparation | Prepared `munesoft/gideon-ai` metadata, detailed human/agent documentation, GitHub CI/community files, and packaged license/notices. The initial GPLv3 choice was superseded by AGPLv3 before publication. Full source, security, packaged Electron, and NSIS installer gates passed. No remote/push or production-release completion was claimed. |
| 2026-07-16 20:10 | 2026-07-16 20:15 | Munesoft | Step 8 — status audit only | Reconciled two packaged-media prerequisites already proven by code and passing packaged e2e tests. Full gates passed: lint, strict typecheck, 152 unit/integration/security tests, production build, and 9 Electron e2e tests. Remaining Step 8 release work stays open. |
| 2026-07-14 13:30 | stale takeover 2026-07-16 20:10 | Munesoft | Step 8 — Build and verify the final working Windows EXE | No Step 8 implementation was committed or left in the worktree; only the lock claim remained. A later session took over after more than 24 hours to reconcile verified status. |
| 2026-07-12 13:00 | 2026-07-12 16:30 | Munesoft | Step 4 — Ecosystem and futuristic product experience | Completed: sections 9, 10, and 11 implemented with 3 new test suites (extension-system, observability, os-integration). Gates green: lint 0 warnings, strict typecheck, 103/103 tests, production build. Lock released. |
| 2026-07-12 17:00 | 2026-07-14 (session end) | Munesoft | Step 5 — Production hardening and mass adoption | Completed sections 12–16 with 5 new unit suites and a Playwright Electron e2e suite (137 unit + 6 e2e tests). Gates green. Items left honestly unchecked: independent third-party review, provider-dependent e2e flows, contrast/display-scale, packaging-dependent install tests (see HANDOVER log; billing later removed from scope — open project). Lock released. |
| 2026-07-14 11:30 | 2026-07-14 (same session) | Munesoft | Step 6 — Windows packaging foundation | Completed: electron-builder config, NSIS installer with data-preservation uninstall prompt, packaging scripts, packaged smoke spec; unpacked app and silent install/uninstall verified on this machine. Gates green. Lock released. |
| 2026-07-14 12:15 | 2026-07-14 (same session) | Munesoft | Step 7 — Gideon startup splash screen and intro audio | Completed: splash controller + secure window, atomic no-repeat voice rotation, gideon-media protocol, bounded fallback, packaged media resources; 15 unit tests + splash/packaged e2e with real media. Gates green. Lock released. |

## Ownership registry

Modules listed here are complete and frozen for rewrites (HANDOVER.md R2). Extend additively; never refactor without an explicit user instruction.

| Module (TASKS.md Step) | Owner | Status | Primary files |
|---|---|---|---|
| Step 1 — Stable AI desktop core | Munesoft | Complete | `src/main/index.ts`, `src/main/data/database.ts`, `src/main/data/repositories.ts`, `src/main/runtime/*`, `src/main/recovery/*`, `src/main/security/secret-vault.ts`, `src/preload/index.ts`, `src/renderer/src/App.tsx`, `src/shared/contracts.ts`, `src/runtime/index.ts` |
| Step 2 — Safe computer operator | Munesoft | Complete | `src/main/capabilities/workspace-*.ts`, `src/main/capabilities/command-risk.ts`, `src/main/capabilities/browser-capability.ts`, `src/main/capabilities/approval-*.ts`, `src/main/ipc/register-app-ipc.ts`, `src/main/security/trace-redaction.ts` |
| Step 3 — Missions, automations, and memory | Munesoft | Complete | `src/shared/mission-contracts.ts`, `src/main/data/mission-repositories.ts`, `src/main/ipc/register-mission-ipc.ts`, `src/main/capabilities/framework-workflow.ts`, `src/main/capabilities/workflow-triggers.ts`, `src/renderer/src/components/MissionWorkspace.tsx` |
| Step 4 — Ecosystem and futuristic product experience | Munesoft | Complete | `src/shared/extension-contracts.ts`, `src/main/data/extension-repositories.ts`, `src/main/capabilities/extension-manager.ts`, `src/main/observability/trace-service.ts`, `src/main/os-integration-policy.ts`, `src/main/os-integration.ts`, `src/main/ipc/register-extension-ipc.ts`, `src/renderer/src/components/SystemCenter.tsx`, `src/renderer/src/components/LensSurface.tsx`, `tests/extension-system.test.ts`, `tests/observability.test.ts`, `tests/os-integration.test.ts` |
| Step 5 — Production hardening and mass adoption | Munesoft | Complete | `src/shared/team-contracts.ts`, `src/main/teams/team-service.ts`, `src/main/data/lifecycle-service.ts`, `src/main/ipc/register-team-ipc.ts`, `THREAT_MODEL.md`, `tests/team-system.test.ts`, `tests/data-lifecycle.test.ts`, `tests/security-gate.test.ts`, `tests/ipc-boundary.test.ts`, `tests-e2e/app.spec.ts`, `playwright.config.ts`, `docs/*` |
| Step 6 — Windows packaging foundation | Munesoft | Complete | `electron-builder.yml`, `build/installer.nsh`, `tests-e2e/packaged.spec.ts`, `docs/PACKAGING.md`, packaging scripts in `package.json` |
| Step 7 — Gideon startup splash screen and intro audio | Munesoft | Complete | `src/main/splash/splash-controller.ts`, `src/main/splash/startup-media.ts`, `src/shared/splash-contracts.ts`, `src/renderer/src/components/SplashSurface.tsx`, `tests/splash-system.test.ts`, `tests-e2e/splash.spec.ts` |
| 0.2.0 — Providers, agent engine, and task runners | Munesoft | Complete | `src/shared/provider-catalog.ts`, `src/runtime/agent-loop.ts`, `src/runtime/providers/*`, `src/main/agent/*`, `src/main/capabilities/mcp-connections.ts`, `src/main/capabilities/cron-schedule.ts`, `tests/providers.test.ts`, `tests/chat-engine.test.ts`, `tests/task-runners.test.ts`, `tests-e2e/agent.spec.ts` |
| Step 8 — Build and verify the final working Windows EXE | Unclaimed | Pending — unsigned 0.2.0 preview published; signing, updates, and clean-machine acceptance remain | `electron-builder.yml`, `tests-e2e/packaged.spec.ts`, `TASKS.md` |

## Shared files (no single owner — additive edits only)

`src/shared/contracts.ts`, `src/preload/index.ts`, `src/main/index.ts`, `src/main/data/database.ts` (append migrations only), `src/renderer/src/App.tsx`, `TASKS.md`, `README.md`, `ARCHITECTURE.md`, `SECURITY.md`, `package.json`. Any agent may extend these while holding the lock, but only in the additive style described in HANDOVER.md R2/R4.
