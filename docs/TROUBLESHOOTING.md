# Troubleshooting and safe diagnostics

## Safe diagnostics first

System Center → Observability → **Export diagnostics** produces `gideon-diagnostics.json`: aggregate metrics and redacted recent events only — no prompts, file contents, credentials, or usernames. This is the only file support should ever ask for. Never share `secrets.vault.json`, `gideon.sqlite`, or screenshots containing API keys.

## Common issues

**Gideon opens but "Connect a model" persists** — no provider is configured or the test failed. See [PROVIDERS.md](PROVIDERS.md). For Ollama, confirm `ollama serve` is running.

**"Provider test failed" when saving** — wrong key/model, network block, or provider outage. Gideon refuses to store untested keys. Check the provider's status page; try **Discover** to confirm reachability.

**Responses stop with "runtime restarting"** — the isolated model runtime crashed and is recovering; in-flight requests fail safely without replaying side effects. Retry once the runtime pill shows ready. Frequent recurrence: export diagnostics and file an issue.

**A write was rejected as "stale"** — the file changed after you reviewed the diff (editor, formatter, another tool). This is protection, not a bug. Ask Gideon to retry so it re-reads and shows a fresh diff.

**"Blocked approval replay or argument mismatch"** — an action tried to reuse or alter an approval. Deny-by-default worked; re-approve the freshly previewed action if you still want it.

**Database recovery notice at startup** — corruption was quarantined (`gideon.sqlite.corrupt-*`) and a clean database created; pre-migration backups are `gideon.sqlite.backup-*` (see [DATA.md](DATA.md)). Restore your latest encrypted backup via System Center → Data.

**Gideon Lens shortcut does nothing** — another program owns the chord. Gideon auto-falls back (banner shows the active chord); customize it under System Center → System.

**A plugin shows "failed"** — activation crashed, timed out, or exceeded declared capabilities; the status detail says which. The rest of Gideon is unaffected. Roll back or uninstall.

**Quota errors** — an organization daily quota was reached (System Center → Teams shows usage). Quotas reset at midnight UTC.

**Backup restore fails authentication** — wrong passphrase or altered file. There is no recovery without the original passphrase; that is the encryption working.

## Reset paths (escalating)

1. Reload interface: `Ctrl+R`.
2. Restart Gideon (missions resume from checkpoints).
3. Selective deletion of a misbehaving category (System Center → Data).
4. Full reset: **Delete all local data** (typed confirmation) — removes everything including credentials.
