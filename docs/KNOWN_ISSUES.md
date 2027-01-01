# Known issues and limitations

_Updated 2027-01-01 for 0.2.0._

## Release status

- **Nothing is code-signed.** Windows SmartScreen will warn about the installer and the portable app. Check the published SHA-256 first.
- There are no automatic updates. Download new versions from the releases page.
- Automated tests install and run it on a fresh GitHub Windows machine. Nobody has accepted it by hand on a clean personal computer, and there has been no independent security review.

## Providers

- The adapters are tested against local mock servers built from each provider's documentation. They have not been run against the paid services with real keys.
- Cost is unknown for models that have no published price in Gideon and no cost in the provider's reply.

## Agent, missions, and automations

- Commands are limited to the workspace's `test`, `lint`, `typecheck`, and `build` scripts.
- A `git push` blocks the window until Git finishes.
- Automations run only while Gideon is open. The tray icon keeps it running.
- "Parallel" steps in an automation are logged but do nothing. Steps run one at a time.
- Temporary chats are deleted after each reply, so a second message starts fresh.

## Other

- Dictation uses Chromium's speech service, which is usually unavailable in Electron. Playback uses Windows voices.
- Sync is an encrypted file you move yourself. There is no hosted service, and remote approvals do not reach a second device.
- Windows protects saved keys per user account. Other software running as you could ask Windows to decrypt them (see [THREAT_MODEL.md](../THREAT_MODEL.md)).

## Reporting

Export diagnostics from System Center → Observability and attach `gideon-diagnostics.json`. Never share `secrets.vault.json` or a screenshot that shows a key.
