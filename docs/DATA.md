# Data locations, formats, and lifecycle

## Where Gideon stores data

All Gideon data lives inside Electron's per-user `userData` directory:

| Platform | Location |
|---|---|
| Windows | `%APPDATA%\gideon-ai-desktop` |
| macOS | `~/Library/Application Support/gideon-ai-desktop` |
| Linux | `~/.config/gideon-ai-desktop` |

Inside that directory:

- `gideon.sqlite` (+ `-wal`, `-shm`) — conversations, messages, receipts, missions, workflows, memories, extensions, traces, settings, teams, audit.
- `secrets.vault.json` — provider credentials encrypted by the operating system (`safeStorage`). Never leaves the device and is excluded from every export.
- `workspace-recovery/` — per-scope backups that power deletion recovery and undo.
- `artifacts/` — browser screenshots and Lens captures.
- `main-recovery.json` — crash-recovery journal.
- `gideon.sqlite.backup-*` — automatic pre-migration backups. `gideon.sqlite.corrupt-*` — quarantined damaged databases.

Workspace files stay wherever the user granted a scope; Gideon never copies them elsewhere except into `workspace-recovery` before a mutation.

## Documented formats

- **Full export** — `gideon-data-export` v1: JSON with a `tables` object mirroring the SQLite tables. Credential references are replaced with `[ENCRYPTED-REFERENCE-NOT-EXPORTED]`.
- **Encrypted backup** — `gideon-backup` v1: the full export encrypted with AES-256-GCM; the key is derived from your passphrase with scrypt. Without the passphrase the file is unreadable, and any modification fails authentication.
- **Sync envelope** — `gideon-sync` v1: same encryption, scoped to `full`, `conversations`, or `settings`; requires a Gideon account whose passphrase derives the key.
- **Conversation transfer** — `gideon-conversation` v1. **Workflow envelope** — `gideon-workflow` v1. **Memory export** — `gideon-memory` v1. **Audit export** — `gideon-audit` v1. **Diagnostics** — `gideon-diagnostics` v1 (redacted; no prompts or file contents).

## Deletion

System Center → Data offers: selective deletion per category (conversations, missions, workflows, memories, receipts, traces, providers, extensions — providers also purge their encrypted credentials), and complete local deletion (typed confirmation `DELETE ALL GIDEON DATA`), which wipes every table, clears the credential vault, and removes recovery artifacts. Deleting the account returns Gideon to local-only mode. All deletion is blocked while an organization legal hold is active.

## Recovery

- Startup integrity-checks the database, quarantines corruption, and restores a clean database with a notice.
- Pending migrations are preceded by a checkpointed file backup.
- Interrupted atomic writes (orphaned `*.tmp` files) are cleaned at startup after a grace period.
- Encrypted backups restore transactionally: either the whole backup applies or nothing changes.
