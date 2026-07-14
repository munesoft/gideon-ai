# Known issues and limitations

_Updated 2026-07-12 for 0.1.0 (development preview)._

## Not yet available (planned in TASKS.md Steps 6–8)

- **No installer yet.** Gideon runs from source (`npm run dev`); Windows packaging, code signing, and auto-update land in Steps 6 and 8.
- **Startup splash video and voice intro** (`/intro`, `/voices`) are not wired in yet (Step 7).
- Clean-machine install/upgrade/repair/uninstall verification depends on packaging (Step 6/8).

## Known limitations

- **Multimodal input**: image attachments are described to the model, not yet sent as native multimodal content for capable providers.
- **Voice**: dictation and playback rely on runtime speech APIs; availability varies by platform. There is no wake word.
- **Playwright Electron end-to-end tests** are not yet part of the suite; boundary coverage is source-validated and unit/integration level. Independent third-party security review is still pending (tracked in TASKS.md §14/§15 and THREAT_MODEL.md residual risks).
- **Cloud sync transport**: sync is end-to-end encrypted file envelopes today; no hosted relay exists yet, so syncing means moving the envelope file yourself.
- **Remote approvals** are recorded and decided inside the app; push delivery to a second device requires the future cloud transport.
- **Stdio MCP servers** can be configured and health-checked, but tool discovery currently requires the HTTP transport.
- **safeStorage scope**: on Windows, credentials are protected per OS user; other software running as the same user could request decryption (see THREAT_MODEL.md).
- Cost figures are estimates from public price tables, not provider invoices.

## Reporting

Export safe diagnostics (System Center → Observability) and attach `gideon-diagnostics.json` — never `secrets.vault.json` or screenshots with keys.
