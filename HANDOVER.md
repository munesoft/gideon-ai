# Gideon Agent Handover Protocol

This file governs how automated development sessions collaborate on Gideon without destroying existing work. Read this file and `AGENT_LOCK.md` **before touching any file in this repository**.

## Source of truth

1. `TASKS.md` is the authoritative build checklist. The eight-step execution plan defines module boundaries.
2. `AGENT_LOCK.md` records which agent currently owns the repository's write lock and which modules each agent completed.
3. This file records the rules and the session-by-session handover log.

## Non-negotiable rules

### R1 — One module, one agent, in its entirety
Work is divided by the **eight delivery bundles ("Steps") in TASKS.md**, not by their inner sections. An agent picks the next incomplete Step and completes **all** of it — implementation, tests, documentation, and completion gate — before the module is considered done. Never leave a Step half-finished for another agent to complete, and never start a Step while another agent holds the lock on it.

### R2 — Never overwrite completed work
A module marked complete in `TASKS.md` and attributed in the ownership registry (`AGENT_LOCK.md`) is **frozen for rewrites**. You may:
- Read it, and build on top of it through its public interfaces.
- Extend it additively when a later module genuinely requires it (new IPC channel, new migration, new prop).
- Fix an objective bug in it, documented in the handover log with file, line, and reason.

You may **not** refactor, restyle, reformat, rename, or "improve" another agent's completed module without an explicit instruction from the user naming that module.

### R3 — Claim the lock before writing
Follow the claim procedure in `AGENT_LOCK.md` before editing source. If another agent holds an unexpired lock, do read-only analysis only and tell the user.

### R4 — Match the house style
This codebase has a deliberate style set by the original agent:
- Zod-first contracts in `src/shared/`; every IPC boundary parses inputs and outputs.
- Dense, pragmatic TypeScript; repositories over `node:sqlite` with STRICT tables and versioned migrations in `src/main/data/database.ts` (append a new migration version — never edit an applied one).
- IPC registrars in `src/main/ipc/` that validate the sender (`trusted()`), a frozen `contextBridge` API in `src/preload/index.ts`.
- Pure, electron-free logic goes in separate modules so Vitest can cover it; Electron glue stays in `src/main/index.ts` or dedicated integration modules.
- Secrets never enter renderer state, SQLite, logs, traces, or receipts. Every mutation gets preview → approval → receipt.

New code must be indistinguishable in convention from existing code.

### R5 — Quality gates before "done"
A module is complete only when all of these pass locally:

```
npm run lint        # zero errors, zero warnings
npm run typecheck   # strict, both tsconfigs
npm test            # all Vitest suites
npm run build       # production electron-vite build
```

Do not tick a `TASKS.md` checkbox the gates do not support.

### R6 — Update the ledger in the same session
When finishing (or abandoning) work you must, in the same session:
1. Tick the completed checkboxes in `TASKS.md` (and only those).
2. Update the ownership registry and release the lock in `AGENT_LOCK.md`.
3. Append a handover log entry below (agent, date, module, what was done, gate results, known gaps).
4. Keep `README.md`, `ARCHITECTURE.md`, and `SECURITY.md` synchronized with what you shipped.

### R7 — Commit discipline
The repository history is part of the handover. If the user permits commits, commit at module boundaries with the module name in the subject (e.g. `Step 4: ecosystem — MCP, plugins, observability, Lens`). Never rewrite or amend commits authored by another agent.

### R8 — Conflicts
If you find uncommitted changes you did not make and the lock says they belong to another agent's unfinished session, **stop and ask the user**. Never "clean up" another agent's work in progress.

## Module ownership summary

See the ownership registry in `AGENT_LOCK.md` for the authoritative table. Munesoft owns the completed delivery bundles and their published Git history.

## Handover log

| Date (UTC) | Agent | Module | Summary |
|---|---|---|---|
| 2026-07-11 → 2026-07-12 | Munesoft | Steps 1–3 | Scaffolded the repo and delivered the stable AI desktop core, safe computer operator, and missions/automations/memory. All Steps 1–3 checkboxes in `TASKS.md` ticked. Work left uncommitted (repo had no git history yet). |
| 2026-07-12 | Munesoft | Governance | Created `HANDOVER.md` and `AGENT_LOCK.md`; claimed the lock for Step 4. |
| 2026-07-12 | Munesoft | Step 4 | Ecosystem module: MCP server configuration/health/discovery/scoped enablement, signed declarative plugins with isolation and rollback, curated Skill Dock, TraceCollector/Evaluator observability with redacted local traces and diagnostics export, Gideon Lens + tray/notifications/deep links/jump list/graceful shutdown. Gates: lint, typecheck, tests, build all green. |
| 2026-07-14 | Munesoft | Commits + Step 5 | Created the initial module commits. Step 5 production hardening: local-first teams (deployment modes, optional account with scrypt-derived E2E sync keys, roles, org policies, managed providers, quotas, remote approvals, audit with retention/legal hold), data lifecycle (documented export, AES-256-GCM backups with transactional restore, selective + complete deletion, interrupted-write recovery), THREAT_MODEL.md + automated security-gate tests + `security:deps`, Playwright Electron e2e suite (`npm run test:e2e`, 6 tests against the production build), and the full `docs/` set (providers, approvals, extensions, data, troubleshooting, privacy, terms, notices, release notes, known issues). Gates: lint, typecheck, 137 unit tests, 6 e2e tests, build, 0 audit vulns. **Honest gaps left unchecked in TASKS.md**: independent third-party review, provider-dependent e2e flows, contrast/display-scale, and install/upgrade/repair/uninstall tests. Billing was later removed from scope: Gideon is an open project with no paid service. |
| 2026-07-14 | Munesoft | Step 6 | Windows packaging foundation: electron-builder with production metadata (`electron-builder.yml`), per-user NSIS installer with start-menu/desktop shortcuts and a keep-or-delete-data uninstall prompt (`build/installer.nsh`), strict artifact exclusions, `npm run package` / `package:dir` / `verify:packaged` scripts, and a packaged-app Playwright smoke spec. Verified end to end on this machine: unpacked `dist/win-unpacked/Gideon.exe` boots all processes with no missing modules; silent install created the app, both shortcuts, and the HKCU uninstall entry; silent uninstall removed everything cleanly. Gates green. Step 8 still owns signing, updates, checksums/SBOM, and clean-machine acceptance. |
| 2026-07-14 | Munesoft | Step 7 | Startup splash and intro audio: `SplashController` with a dedicated secure splash window gating the main window (and Lens/tray/deep links) until the video and intro → numbered-voice chain both finish; pure `selectNextVoice` rotation persisted atomically with corruption recovery (`splash-rotation.json`); media discovery without hardcoded names; `gideon-media` allowlist protocol so absolute paths never reach the renderer; bounded 120s timeout and media-error fallback; duplicate-splash prevention; `/intro` + `/voices` packaged as read-only resources; `GIDEON_SKIP_SPLASH=1` escape hatch for tests/dev. 15 deterministic unit tests plus splash e2e and packaged-resource e2e. Gates green: lint, typecheck, 152 unit, 9 e2e, build. Remaining §18 item (history across upgrades) is Step 8 scope. |
| 2026-07-16 | Munesoft | Step 8 status audit | Took over a stale July 14 lock after no implementation was committed or left in the worktree. Verified the committed baseline with lint, strict typecheck, 152 unit/integration/security tests, production build, and all 9 Electron e2e tests. Reconciled two packaged-media prerequisites already proven by code and tests. Remaining release-engineering work stayed open. |
| 2026-07-16 | Munesoft | Step 8 GitHub/open-source preparation | Prepared `munesoft/gideon-ai`; the initial GPLv3 choice was superseded by AGPLv3 before publication. Added detailed human + AI-agent documentation, Munesoft Agent GitHub/npm attribution, Shield.io badges, contribution and vulnerability guidance, GitHub Windows CI, issue forms, PR template, and packaged license/notices. All source, security, package, and Electron gates passed. |
| 2026-07-16 | Munesoft | Step 8 AGPLv3 + GitHub publication | Replaced GPLv3 with canonical GNU AGPLv3 throughout package metadata, README obligations, contribution terms, notices, packaged resources, installer license page, release notes, and e2e assertions. Full gates passed again. Committed the publication state and created the public repository at `https://github.com/munesoft/gideon-ai`. Production signing, updates, external review, and clean-machine acceptance remain open. |
| 2026-07-17 | Munesoft | Repository attribution cleanup | Removed coding-tool names from contributor-style ownership, lock history, handover history, and README language. Anthropic Claude remains documented only as a supported model provider. Git shortlog confirms every published commit is authored solely by Munesoft. Lint, strict typecheck, and all 152 tests passed. |
| 2026-07-16 | Munesoft | Published history attribution cleanup | Removed non-human co-author trailers from every commit message on `main`. Verified all nine commits attribute authorship solely to Munesoft and the project tree hash is unchanged; publication uses an exact remote lease to prevent overwriting concurrent remote work. |
| 2027-01-01 | Munesoft | 0.2.0 upgrade and release | The owner asked for a full upgrade, so completed modules were changed as well as extended. New: a provider catalog with five protocol adapters, a multi-step agent loop, `ChatEngine` as the one path to every tool, mission and workflow runners, MCP through the official client, image input, migration 10. Bug fixes in frozen modules, with reasons, are listed under Fixed in `CHANGELOG.md`; the main ones are `framework-workflow.ts` (conditions, retries, and failed runs), `workflow-triggers.ts` (cron and webhooks), `workspace-git.ts` (short Windows paths failed CI), `lifecycle-service.ts` (settings import broke credential references), and `register-app-ipc.ts` (one tool per request, lost history). Gates: lint, typecheck, 227 unit tests, 15 e2e tests, build, and the audit gate passed. An upgrade from a 0.1.0 profile and the packaged build from its extracted zip were also tested. **Gaps:** nothing was run against a real paid provider, nothing is signed, and no clean machine or external review. |
| 2027-01-01 | Munesoft | 0.2.1 | Owner requests: a Switch to Act button, an expandable far-left menu, and reading aloud that stops when its message goes away. The Electron taskbar icon came from a Start menu shortcut that Electron creates for notifications. Source builds used the same app ID as the release, so Windows showed that shortcut's icon for both. They now have their own ID, and `windows-identity.ts` repairs leftover shortcuts. Gates: lint, typecheck, 231 unit tests, 17 e2e tests, build. |
