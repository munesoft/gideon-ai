# Gideon threat model

This document records the trust boundaries, assets, adversaries, and mitigations for every Gideon process and capability. It is a release-gate artifact: a change that adds a boundary or capability must update this file in the same change.

## Assets

1. Provider credentials (API keys) — highest value; encrypted by Electron `safeStorage`, referenced opaquely.
2. User content — conversations, attachments, memories, mission artifacts, workspace files.
3. Capability authority — the ability to write files, run commands, use Git, drive the browser, or call providers.
4. Audit integrity — receipts and the audit log must reflect what actually happened.

## Adversaries

- A malicious or compromised model producing hostile tool calls or output (prompt injection).
- Malicious content entering as attachments, imported files, web pages, MCP tool output, or plugin documents.
- A compromised renderer (XSS-class) attempting to escalate through IPC.
- A local attacker with the user's session but not their OS credential store.
- A malicious extension author (MCP server or plugin publisher).
- A hostile network for any cloud/sync transport.

## Boundaries and mitigations

### Renderer (untrusted UI)
Sandboxed, `contextIsolation` on, Node integration off, restrictive CSP, navigation and window-open blocked. It holds no secrets and no capability objects; it can only call the frozen preload API. Malicious Markdown is sanitized (`rehype-sanitize`) before rendering; code blocks never execute.

### Preload (validated bridge)
Exposes domain methods only — never `ipcRenderer`. Every request and response is parsed against Zod schemas from `src/shared`; malformed values throw before crossing the boundary. Event payloads are `safeParse`d and dropped when invalid.

### Main process (capability holder)
Every IPC handler validates the sender (`event.sender.id`) against the owning window and re-parses inputs. Capabilities (files, commands, Git, browser) are constructed per approved scope and never handed to the renderer. Approvals are single-use, revision-bound, and revoked on cancellation; replayed or mismatched approvals fail closed with receipts. Deep links and jump-list arguments pass `parseDeepLink`/argv validation before any action, and only reach the ordinary composer flow.

### Utility process (model runtime)
Provider calls run in a restartable utility process. Credentials pass main→utility per request and are never persisted there; a crashed runtime fails active requests without replaying side effects. Runtime messages are schema-validated in both directions.

### Tools (files, commands, Git, browser)
Path traversal, absolute paths, and symlink escapes are blocked by canonical resolution inside the active scope. Commands are preset-only with pattern blocking, reduced environment, bounded output, and process-tree cancellation. Git uses fixed subcommands, no shell, sanitized remotes, disabled credential prompts. The browser capability is ephemeral, HTTPS/public-host only, permissioned per domain, and never reads cookies, credentials, or password fields. All outputs pass central secret redaction before model, renderer, trace, or receipt use.

### Extensions (MCP servers and plugins)
MCP: deny-by-default scopes (files/network/commands; secrets are unrepresentable), approval required before enablement, approval reset on any config change, discovered tools filtered by scope, and every call approved. A stdio server is a local program with the user's own permissions, so approving one is equivalent to running it. Plugins: declarative documents only (no executable code), canonical SHA-256 integrity + Ed25519 signature from a user-trusted key, capability enforcement at activation, crash/timeout isolation, and a host context without vault, providers, or orchestrator. Worst case is a failed plugin, never a capability escalation.

### Data lifecycle and sync (cloud boundary)
There is no cloud transport today. Sync envelopes and backups are AES-256-GCM encrypted with a scrypt key derived from a passphrase that is never stored (only a hash verifier). Any future transport moves only these envelopes, so a hostile network learns nothing beyond size and timing. Restores are transactional and authenticated; a tampered envelope fails closed. Exports substitute credential references with a placeholder. Team policies (managed providers, quotas, legal hold) can only restrict local behavior, never extend it, and local-only mode requires no account.

### Observability
Trace attributes are redacted at write time and re-redacted at export. Prompt text and file contents never enter traces. Telemetry is opt-in and local-only.

## Residual risks (accepted, tracked)

- `safeStorage` on Windows protects secrets per-OS-user; malware running as the same user can request decryption. Mitigation is OS-level, out of scope.
- A user can approve a harmful action; previews, risk labels, and typed confirmations reduce but cannot eliminate this.
- Curated Skill Dock manifests ship inside the application and are trusted by build provenance rather than runtime signature.
- The independent (third-party) security review required before public release has not yet been performed.
