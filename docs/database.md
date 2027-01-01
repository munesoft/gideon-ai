# Database approach

Gideon will use SQLite in the application's user-data directory, with numbered forward migrations and foreign-key enforcement.

The database stores durable product state, not secrets. Provider configurations contain provider name, model preferences and an opaque credential reference. Electron `safeStorage` encrypts the corresponding secret using operating-system facilities.

Repositories hide SQL from IPC handlers and return domain entities validated against shared schemas. Migration, foreign-key enforcement, conversation ordering and credential-reference separation are covered by automated tests.

## Migrations and recovery procedures

Migrations are numbered and forward-only in `src/main/data/database.ts`; each applies in its own transaction and is recorded in `schema_migrations`. Never edit an applied migration — append a new version.

Startup order: open with WAL and foreign keys → `PRAGMA integrity_check` → quarantine on failure (`gideon.sqlite.corrupt-<timestamp>`, sidecars included) and start clean → WAL-checkpointed file backup (`gideon.sqlite.backup-<timestamp>`) if migrations are pending → apply pending migrations transactionally. The renderer receives a privacy-safe notice for migrated or recovered states.

Recovery procedures:

1. **Corrupted database**: Gideon quarantines automatically. To recover content, restore your latest encrypted backup (System Center → Data → Restore backup). The quarantined file remains for manual inspection.
2. **Failed migration**: the transaction rolls back and startup aborts with the pre-migration backup intact; restore it by replacing `gideon.sqlite` with the backup file while Gideon is closed.
3. **Interrupted writes**: orphaned `*.tmp` files from crashed atomic writes are removed automatically at startup after a grace period.
4. **Full restore**: encrypted backups (`gideon-backup` v1) restore transactionally through the app; a wrong passphrase or tampered file fails authentication and changes nothing.

Current schema version: 10 (v8 added extensions/observability/settings; v9 added accounts, org policy, shared workspaces, remote approvals, audit log, quota usage; v10 rebuilt provider connections with a name and base URL, and added message attachments).
