# Known issues and limitations

_Updated 2026-07-12 for 0.1.0 (development preview)._

## Not yet available (planned in TASKS.md Step 8)

- **The installer is unsigned.** `npm run package` produces a working Windows installer (see [PACKAGING.md](PACKAGING.md)), but code signing, signed auto-update, checksums, and SBOM land in Step 8 — expect a SmartScreen warning until then.
- Clean-machine acceptance testing, upgrade, and repair verification land in Step 8 (install/uninstall and the packaged splash experience are verified on the development machine).
- Playback-history preservation **across upgrades** awaits the Step 8 update flow (it is verified across launches).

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
