# Security model

Gideon treats the renderer, model output, downloaded content, tools and plugins as separate trust domains.

## Reporting a vulnerability

Do not open a public issue containing exploit details, credentials, prompts, user data, local paths, databases, or diagnostic archives. Use [GitHub private vulnerability reporting](https://github.com/munesoft/gideon-ai/security/advisories/new). If private reporting is unavailable, open a minimal issue requesting a private maintainer contact without including sensitive details.

Include the affected commit or version, boundary, reproduction conditions, impact, and a redacted proof of concept. Maintainers should acknowledge a report before discussing a disclosure timeline. Gideon AI is still a development preview and has not completed the independent third-party review required for production release.

## Foundation invariants

- `contextIsolation` is enabled.
- `nodeIntegration` is disabled.
- Renderer sandboxing and web security are enabled.
- The renderer receives a narrow, frozen API instead of `ipcRenderer`.
- IPC responses are validated at the preload boundary.
- New windows are denied; HTTPS links open in the operating system browser.
- Unexpected top-level navigation is blocked.
- A restrictive Content Security Policy is set in the renderer document.
- Raw provider credentials must never enter renderer state, logs, traces or SQLite.
- Provider credentials cross only the main-to-utility process boundary for the duration of a model request.
- Proposed provider credentials are connection-tested in the utility process before Gideon writes a new encrypted secret or provider configuration.
- Cancelling a model request aborts its network connection, its pending tool calls, and its unused approvals.
- Provider requests never follow redirects, and keys are only sent over HTTPS or to this computer or a private network.
- Application windows are refused every browser permission except microphone input and writing text to the clipboard.
- The packaged executable disables `ELECTRON_RUN_AS_NODE` and `NODE_OPTIONS`, and loads only its own integrity-checked archive.
- A crashed utility process fails in-flight requests and never replays them automatically, preventing duplicate model or tool side effects.
- Recovery journals contain only bounded attempt counters and timestamps; raw errors, prompts, responses, and credentials are not persisted.

## Capability policy

Read-only operations within an approved workspace may be low risk. Writes, tests and allowlisted commands are medium risk. Deletion, publishing, pushing, messaging, payments, account changes and privileged commands are always high risk and require explicit approval.

Remembered workspace paths do not become active capabilities automatically. A user must activate a stored scope in each app session, and revocation immediately prevents new Act-mode requests from receiving that workspace capability.

File-write approvals are single-use and revision-bound. A stale approval cannot overwrite bytes changed by another program after the user reviewed the diff.

Directory creation and rename are medium-risk, single-use operations. Deletion is high-risk, requires the user to type the exact protected relative path, revalidates the target after approval, and moves content into recovery storage instead of permanently erasing it.

The command runner accepts named development presets only. It never accepts a free-form renderer or model command, uses a fixed working-directory scope and reduced environment, and blocks shell composition, redirection, nested shells, downloads, privilege escalation, and destructive command patterns before approval. Output, runtime, exit status, and changed-file reporting are bounded; cancellation terminates the Windows process tree.

Git capability arguments are fixed and passed without an arbitrary shell. Repository inspection is low risk; add and commit are revision-bound medium-risk actions. Normal push is high risk and requires exact typed remote/branch confirmation. Force push, tag publication, and release creation have no executable tool path. Remote URLs are sanitized before entering model or renderer context, and interactive Git credential prompts are disabled.

Browser capability sessions are ephemeral, sandboxed, HTTPS-only, and limited to explicitly approved public domains. Localhost, private network ranges, permission prompts, popup windows, and cross-domain redirects are blocked. Page capture never reads cookie APIs, authorization headers, stored browser credentials, or password-field values. Any form submission—including messaging, purchase, or account-changing forms—uses a redacted field preview and high-risk typed confirmation.

Operator approval grants are single-use and request-bound. Cancellation revokes unused grants, stops command process trees and browser navigation, and creates durable receipts. Central trace redaction removes common API keys, authorization values, URL credentials, and Windows usernames from receipt summaries, command streams, model-facing command results, and tool errors.

Mission budgets are enforced before a step completes, and parallel steps with overlapping workspace paths are rejected. Mission and workflow checkpoints contain structured state, not provider credentials. Unattended workflow triggers only log a dry run unless the user switches on live runs for that automation, and imported automations always arrive as drafts with live runs off. Agent steps use the same tools and approvals as Act mode, and trigger data is passed to the model as labeled, untrusted data. Folder triggers accept only remembered workspace roots, and webhook listeners bind only to loopback with constant-time secret comparison.

Sensitive memories cannot be persisted without explicit consent. Memory scope, provenance, expiration, pinning, editing, export, and deletion remain user-visible. Memories are added to a chat only when the user switches Memory on, and sensitive ones only when the model runs on this computer. Local semantic vectors never leave the device. Untrusted attachments and retrieved memory are data context only and cannot silently replace system instructions or capability policy.

MCP servers are deny-by-default: configuration changes reset approval and enablement, secrets can never be granted as a scope, and discovered tools outside the granted file, network, or command scopes are filtered before they reach the tool registry. Every MCP call asks for approval, bound to the server, tool, and arguments; the user may allow one tool for the rest of a request. Stdio servers are local programs that run with the user's permissions and a reduced environment. Plugins are declarative documents verified by canonical integrity hash and Ed25519 signature from an explicitly trusted publisher key; activation enforces declared capabilities, is crash- and timeout-isolated, and receives a host context with no path to the credential vault or provider repository. A broken or malicious extension can only fail itself.

Traces, summaries, and evaluations are local records that pass centralized redaction before storage and again before diagnostics export; prompt text and file contents never enter traces. Telemetry is opt-in and aggregates locally only. Gideon Lens and `gideon://` deep links are validated against strict schemas and routed into the ordinary composer and approval pipeline, so no operating-system entry point can start privileged work, and shutdown during active missions or automation runs requires explicit confirmation.

Team and cloud features are optional and restrictive-only: local-only mode requires no account, organization policies can narrow providers, enforce local-only routing, and cap daily usage, but nothing in a policy can grant a capability. The account passphrase derives the end-to-end encryption key for sync envelopes and is never stored — only a hash verifier — so plaintext user data never leaves the device even when envelopes do. Backups and envelopes are AES-256-GCM authenticated: tampering or a wrong passphrase fails closed. Restores are transactional. Deletion (selective or complete, including the credential vault and recovery artifacts) is user-initiated with typed confirmation, and is suspended while an administrator legal hold is active; audit retention purges are likewise suspended under hold.

The security release gate is executable: schema fuzzing over privileged IPC inputs, Electron hardening and CSP checks against the actual source, preload-bridge and sender-validation audits, malicious-content fixtures, approval replay and race-condition tests, and high-severity dependency scanning run in CI-equivalent local gates (`npm test`, `npm run security:deps`). `THREAT_MODEL.md` records the boundaries these tests defend and the residual risks awaiting the independent third-party review.
