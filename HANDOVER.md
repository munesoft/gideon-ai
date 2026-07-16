# Gideon Agent Handover Protocol

This file governs how coding agents (OpenAI Codex, Claude Code, or any future agent) collaborate on Gideon without destroying each other's work. Read this file and `AGENT_LOCK.md` **before touching any file in this repository**.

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

See the ownership registry in `AGENT_LOCK.md` for the authoritative table. In short: Codex built Steps 1–3 (desktop foundation, provider system, Ask mode, Act workspace/terminal/browser/Git safety, missions, automations, memory). Claude Code picked up at Step 4.

## Handover log

| Date (UTC) | Agent | Module | Summary |
|---|---|---|---|
| 2026-07-11 → 2026-07-12 | OpenAI Codex | Steps 1–3 | Scaffolded the repo and delivered the stable AI desktop core, safe computer operator, and missions/automations/memory. All Steps 1–3 checkboxes in `TASKS.md` ticked. Work left uncommitted (repo has no git history yet). |
| 2026-07-12 | Claude Code | Governance | Created `HANDOVER.md` and `AGENT_LOCK.md`; claimed the lock for Step 4. |
| 2026-07-12 | Claude Code | Step 4 | Ecosystem module: MCP server configuration/health/discovery/scoped enablement, signed declarative plugins with isolation and rollback, curated Skill Dock, TraceCollector/Evaluator observability with redacted local traces and diagnostics export, Gideon Lens + tray/notifications/deep links/jump list/graceful shutdown. Gates: lint, typecheck, tests, build all green. |
| 2026-07-14 | Claude Code | Commits + Step 5 | Created the first two git commits (Steps 1–3 attributed to Codex; Step 4 + governance). Step 5 production hardening: local-first teams (deployment modes, optional account with scrypt-derived E2E sync keys, roles, org policies, managed providers, quotas, remote approvals, audit with retention/legal hold), data lifecycle (documented export, AES-256-GCM backups with transactional restore, selective + complete deletion, interrupted-write recovery), THREAT_MODEL.md + automated security-gate tests + `security:deps`, Playwright Electron e2e suite (`npm run test:e2e`, 6 tests against the production build), and the full `docs/` set (providers, approvals, extensions, data, troubleshooting, privacy, terms, notices, release notes, known issues). Gates: lint, typecheck, 137 unit tests, 6 e2e tests, build, 0 audit vulns. **Honest gaps left unchecked in TASKS.md**: independent third-party security review, Ask/Act/approval e2e flows (need a mock provider harness), high-contrast + display-scale tests, and install/upgrade/repair/uninstall tests (blocked on Step 6 packaging). Billing was later removed from scope entirely by the project owner (2026-07-14): Gideon is an open project with no paid service. |
| 2026-07-14 | Claude Code | Step 6 | Windows packaging foundation: electron-builder with production metadata (`electron-builder.yml`), per-user NSIS installer with start-menu/desktop shortcuts and a keep-or-delete-data uninstall prompt (`build/installer.nsh`), strict artifact exclusions, `npm run package` / `package:dir` / `verify:packaged` scripts, and a packaged-app Playwright smoke spec. Verified end to end on this machine: unpacked `dist/win-unpacked/Gideon.exe` boots all processes with no missing modules; silent install created the app, both shortcuts, and the HKCU uninstall entry; silent uninstall removed everything cleanly. Gates green. Step 8 still owns signing, updates, checksums/SBOM, and clean-machine acceptance. |
| 2026-07-14 | Claude Code | Step 7 | Startup splash and intro audio: `SplashController` with a dedicated secure splash window gating the main window (and Lens/tray/deep links) until the video and intro → numbered-voice chain both finish; pure `selectNextVoice` rotation persisted atomically with corruption recovery (`splash-rotation.json`); media discovery without hardcoded names; `gideon-media` allowlist protocol so absolute paths never reach the renderer; bounded 120s timeout and media-error fallback; duplicate-splash prevention; `/intro` + `/voices` packaged as read-only resources; `GIDEON_SKIP_SPLASH=1` escape hatch for tests/dev. 15 deterministic unit tests plus splash e2e (real media, two launches, no-repeat verified) and packaged-resource e2e. Gates green: lint, typecheck, 152 unit, 9 e2e, build. Remaining §18 item (history across upgrades) is Step 8 scope. |
| 2026-07-16 | OpenAI Codex | Step 8 status audit | Took over Claude Code's stale July 14 lock after no implementation was committed or left in the worktree. Verified the committed baseline with lint, strict typecheck, 152 unit/integration/security tests, production build, and all 9 Electron e2e tests. Reconciled the two Step 8 packaged-media prerequisites already proven by `electron-builder.yml`, packaged-resource checks, and persisted `userData` rotation state. No release-engineering work was claimed complete: signing, signed updates, clean-machine acceptance, full installed-flow acceptance, artifact scanning, and final hashes remain open. |
| 2026-07-16 | OpenAI Codex | Step 8 GitHub/open-source preparation | Prepared the unpublished repository identity as `munesoft/gideon-ai`; the initial GPLv3 choice was superseded by AGPLv3 before publication. Added a detailed human + AI-agent README with prominent Munesoft Agent GitHub/npm attribution and Shield.io badges; expanded contribution and private vulnerability guidance; GitHub Windows CI, issue forms, PR template, and packaged license/notices. Verified JSON/YAML/local README links and whitespace. Gates green: lint, strict typecheck, 152 unit/integration/security tests, zero npm vulnerabilities, production build, unpacked packaging, all 9 Electron e2e tests, and full unsigned NSIS installer creation. No remote was created or pushed in that session, and production signing/updates/clean-machine acceptance remain open. |
| 2026-07-16 | OpenAI Codex | Step 8 AGPLv3 + GitHub publication | Replaced GPLv3 with canonical GNU AGPLv3 throughout package metadata, README badge/obligations, contribution terms, notices, packaged resources, installer license page, release notes, and e2e assertions. Full gates passed again: lint, strict typecheck, 152 unit/integration/security tests, zero npm vulnerabilities, production/unpacked Windows package, and 9 Electron e2e tests. Committed as `7cda5b6` and created the public repository at `https://github.com/munesoft/gideon-ai`; the cooperative lock was released before the final branch push. Production signing, updates, external review, and clean-machine acceptance remain open. |
