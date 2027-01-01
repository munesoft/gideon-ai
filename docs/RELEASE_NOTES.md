# Release notes

Version 0.2.0 and later are described in the [changelog](../CHANGELOG.md).

## 0.1.0 (development preview, source only)

First feature-complete development build of the Gideon AI desktop core. A working unsigned development package and NSIS installer are available locally; the production release is not yet signed or independently accepted. See [KNOWN_ISSUES.md](KNOWN_ISSUES.md).

### Open-source and GitHub preparation

The project is prepared for publication as **Gideon AI** at `munesoft/gideon-ai` under GNU Affero General Public License version 3.0 only. The repository includes the canonical license, AGPL-compatible terms and notices, a detailed human and AI-agent README, contributor guidance, private security-reporting links, issue forms, a pull-request template, and Windows CI. Packaged builds include readable AGPLv3 and third-party notice resources, the assisted installer displays the license, and Munesoft Agent framework attribution links to both [GitHub](https://github.com/munesoft/agent) and [npm](https://www.npmjs.com/package/@munesoft/agent).

### Ask
Multi-provider chat (OpenAI, Claude, Gemini, Mistral, OpenRouter, Ollama) with encrypted credentials, pre-save connection testing, model discovery, routing with fallback and circuit breakers, local-only mode, streaming, safe Markdown, attachments, voice controls, searchable/branchable/exportable conversations, and temporary chats.

### Act
Explicitly granted, revocable workspace scopes; previewed and revision-bound approvals for every mutation; automatic backups with undo; development command presets; safe Git inspection with approved add/commit and typed-confirmation push; allowlisted sandboxed browser workflows; durable redacted receipts for everything.

### Missions, Automate, Memory
Dependency-aware mission plans with budgets, checkpoints, branching, replay, and final reports; a visual automation editor with manual/scheduled/folder/webhook triggers, dry runs, and versioned import/export; consent-aware local memory with semantic search and visible context budgets.

### Ecosystem (Step 4)
MCP servers with scoped, approval-gated enablement and tool discovery; signed declarative plugins with rollback and crash isolation; curated Skill Dock; local observability (traces, latency/token/cost summaries, quality evaluation, secret-free diagnostics export); Gideon Lens global shortcut, tray, notifications, deep links, jump lists, graceful shutdown.

### Production hardening (Step 5)
Optional local accounts with deployment modes (local-only / personal-sync / team); end-to-end encrypted sync envelopes and backups (AES-256-GCM, scrypt, passphrase never stored); shared workspaces with role enforcement; managed provider policies, daily quotas, remote approvals, audit log with retention and legal hold; full documented data export, selective deletion, complete local deletion, interrupted-write recovery; threat model and automated security gate tests; documentation set (providers, approvals, extensions, data, privacy, terms, notices, troubleshooting).

### Windows packaging foundation (Step 6)
`npm run package` builds the unpacked application and an unsigned per-user NSIS installer with start-menu/desktop shortcuts and an uninstaller that offers to keep or delete local data. The packaged build is smoke-verified by `npm run verify:packaged`. Signing and auto-update follow in Step 8.

### Startup experience (Step 7)
Every launch begins with the official splash: the `/intro` video and the intro voice start together, followed by exactly one numbered voice per launch in a persisted no-repeat rotation (first launch is always intro → 1; a new randomized cycle begins after all five have played). The main window stays hidden until the experience completes, broken media falls back to instant startup, and the media ships as read-only application resources. Set `GIDEON_SKIP_SPLASH=1` to bypass it in development.

### Upgrade notes
Database migrates automatically (schema v9) after creating a checkpointed backup. No manual steps.
