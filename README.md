# Gideon AI

<p align="center">
  <img src="build/icon.png" width="128" alt="Gideon AI application icon" />
</p>

<p align="center">
  <strong>A secure, local-first AI agent desktop workspace for conversations, approved computer actions, durable missions, and reusable automations.</strong>
</p>

<p align="center">
  <a href="https://github.com/munesoft/agent"><img alt="Powered by Munesoft Agent" src="https://img.shields.io/badge/Powered%20by-Munesoft%20Agent-7c3aed?style=for-the-badge" /></a>
  <a href="https://www.npmjs.com/package/@munesoft/agent"><img alt="Munesoft Agent npm version" src="https://img.shields.io/npm/v/@munesoft/agent?style=for-the-badge&label=%40munesoft%2Fagent" /></a>
  <a href="https://www.npmjs.com/package/@munesoft/agent"><img alt="Munesoft Agent npm downloads" src="https://img.shields.io/npm/dm/@munesoft/agent?style=for-the-badge&label=agent%20downloads" /></a>
</p>

<p align="center">
  <a href="https://github.com/munesoft/gideon-ai/actions/workflows/ci.yml"><img alt="Continuous integration" src="https://img.shields.io/github/actions/workflow/status/munesoft/gideon-ai/ci.yml?branch=main&style=flat-square&label=CI" /></a>
  <a href="LICENSE"><img alt="GNU AGPLv3 license" src="https://img.shields.io/badge/license-AGPLv3-blue.svg?style=flat-square" /></a>
  <img alt="Windows" src="https://img.shields.io/badge/platform-Windows-0078D4?logo=windows&logoColor=white&style=flat-square" />
  <img alt="Node.js 22.18 or newer" src="https://img.shields.io/badge/node-%3E%3D22.18-339933?logo=node.js&logoColor=white&style=flat-square" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white&style=flat-square" />
  <a href="https://github.com/munesoft/gideon-ai/issues"><img alt="GitHub issues" src="https://img.shields.io/github/issues/munesoft/gideon-ai?style=flat-square" /></a>
</p>

<p align="center">
  <a href="docs/images/act.webp"><img src="docs/images/act.webp" alt="Gideon in Act mode. It read a bakery's home page, proposes a new headline, and shows the page before and after with Deny and Approve buttons." /></a>
</p>

<p align="center">
  <strong>Gideon shows you the exact change first. Nothing is written until you approve it.</strong>
</p>

<p align="center">
  <a href="https://github.com/munesoft/gideon-ai/releases/latest"><strong>Download for Windows</strong></a> · <a href="#quick-start">Quick start</a> · <a href="#take-a-look">Take a look</a>
</p>

> [!IMPORTANT]
> **Gideon AI is powered by [Munesoft Agent](https://github.com/munesoft/agent).** The published [`@munesoft/agent` npm package](https://www.npmjs.com/package/@munesoft/agent) provides the agent runtime, model abstraction, routing, approvals, workflows, orchestration, memory, MCP discovery, plugin registry, tracing, and evaluation foundations that Gideon turns into a secure Windows desktop experience.

> [!WARNING]
> Gideon AI `0.2.1` is a preview release. **[Download it for Windows](https://github.com/munesoft/gideon-ai/releases/latest)** as a portable zip or an installer. It is not code-signed, so Windows SmartScreen will warn you; check the published SHA-256 first. Signed updates, clean-machine acceptance, and an independent security review are still open. See the [changelog](CHANGELOG.md) and [known issues](docs/KNOWN_ISSUES.md).

## Contents

- [Quick start](#quick-start)
- [Take a look](#take-a-look)
- [What Gideon AI is](#what-gideon-ai-is)
- [Powered by Munesoft Agent](#powered-by-munesoft-agent)
- [Core principles](#core-principles)
- [Capabilities](#capabilities)
- [How the application is organized](#how-the-application-is-organized)
- [Security and approval model](#security-and-approval-model)
- [Supported model providers](#supported-model-providers)
- [Getting started](#getting-started)
- [Using Gideon AI](#using-gideon-ai)
- [Development](#development)
- [Testing and quality gates](#testing-and-quality-gates)
- [Windows packaging](#windows-packaging)
- [Data, privacy, and recovery](#data-privacy-and-recovery)
- [Extensions, MCP, and Skill Dock](#extensions-mcp-and-skill-dock)
- [Repository map](#repository-map)
- [Guide for AI coding agents](#guide-for-ai-coding-agents)
- [Release status and roadmap](#release-status-and-roadmap)
- [Contributing](#contributing)
- [Security reports](#security-reports)
- [License](#license)

## Quick start

You need Windows 10 or 11, and either an API key from a model provider or a local model through Ollama or LM Studio.

<img src="docs/images/connect.webp" align="right" width="330" alt="The Connect a model window with OpenRouter selected, and fields for the API key, model, and address." />

1. **Get Gideon.** Download the zip from the [latest release](https://github.com/munesoft/gideon-ai/releases/latest), extract it, and run `Gideon.exe`. Windows may warn you because the file is not code-signed. [Check its SHA-256](#install-a-release) before you continue.
2. **Connect a model.** Press `Ctrl+,`, choose a provider, and paste your key. Choose **Discover** to pick a model, then **Test & save**. Ollama and LM Studio need no key.
3. **Ask something.** Type a question in **Ask**.
4. **Let it do some work.** Switch to **Act**, choose **+ Scope** to pick a folder, and describe the change you want. Gideon reads the files, then shows you each edit to approve or deny.

One OpenRouter key gives you hundreds of models. See [all supported providers](#supported-model-providers).

<br clear="right" />

## Take a look

| Ask | Mission |
|---|---|
| [![A conversation in Ask mode with a formatted list and table](docs/images/ask.webp)](docs/images/ask.webp) | [![A completed mission with three steps and its token, tool, and cost limits](docs/images/mission.webp)](docs/images/mission.webp) |
| **Talk it through.** Formatted answers, attachments, branches, and search. Conversations are stored on your computer. | **Hand over a bigger job.** Gideon works through the steps within the token, tool, time, and cost limits you set. |
| **Automate** | **Light theme** |
| [![A weekly automation waiting for its result to be reviewed](docs/images/automate.webp)](docs/images/automate.webp) | [![Act mode in the light theme](docs/images/light-theme.webp)](docs/images/light-theme.webp) |
| **Repeat what works.** Run it on a schedule, when a folder changes, or from a local webhook, and review the result before it finishes. | **Use the look you like.** Choose dark, light, or your system setting. |

<sub>Screenshots of Gideon 0.2.0 with sample files. The replies come from a scripted demo model, so yours will depend on the model you connect.</sub>

## What Gideon AI is

Gideon AI is an Electron desktop application that gives an agent a useful interface without giving it invisible authority. It combines natural-language work with explicit local boundaries:

- **Ask** for provider-backed conversations, safe rich responses, attachments, branching, search, import/export, and temporary chats.
- **Act** with a multi-step agent that works inside a user-selected workspace with scoped files, development commands, Git, a browser, and MCP tools, and asks before it changes anything.
- **Mission** to turn an outcome into a durable, editable, checkpointed plan with budgets and final reports.
- **Automate** to convert repeatable work into validated workflows with manual, schedule, folder, or loopback-webhook triggers.
- **Memory** to save only inspectable, user-approved context with provenance, scope, expiration, editing, deletion, and local semantic search.
- **System Center** to manage providers, MCP servers, plugins, skills, local observability, teams, data lifecycle, and operating-system integration.
- **Gideon Lens** for fast global access through a configurable shortcut while preserving the same provider, workspace, and approval boundaries as the main window.

Gideon is intentionally local-first. A cloud account is not required for the desktop, data storage, Ollama, conversations, missions, workflows, memory, approvals, receipts, backups, or diagnostics. Remote model providers are optional and use credentials supplied by the user.

## Powered by Munesoft Agent

Gideon AI is an application layer built on the **Munesoft Agent framework**. It does not duplicate the underlying agent engine. It provides a hardened desktop host, persistent product model, human approval experience, and operating-system integration around the framework.

### Munesoft Agent links

| Resource | Link | Purpose |
|---|---|---|
| Source code | **[github.com/munesoft/agent](https://github.com/munesoft/agent)** | Framework source, issues, examples, and development history |
| npm package | **[npmjs.com/package/@munesoft/agent](https://www.npmjs.com/package/@munesoft/agent)** | Published package installed by Gideon |
| Install command | `npm install @munesoft/agent` | Add the framework to another Node.js or TypeScript project |
| Gideon dependency | `"@munesoft/agent": "^4.0.0"` | Framework range used by this repository |

### What Munesoft Agent powers inside Gideon

| Framework capability | Gideon AI integration |
|---|---|
| `ApprovalPolicy` | The policy foundation behind previewed, explicit, single-use privileged actions |
| `WorkflowBuilder` | Validation and construction of reusable Automation Studio workflows |
| `Orchestrator` | Mission and workflow execution with durable Gideon checkpoints |
| `MemoryLayer` | Framework-compatible memory operations backed by Gideon's inspectable SQLite records |
| `MCPDiscovery` | MCP tool discovery in an isolated registry before capability review and enablement |
| `PluginRegistry` | Declarative plugin activation inside a capability-limited host context |
| `TraceCollector` | Privacy-filtered local agent, model, workflow, and tool traces |
| `Evaluator` | Local quality metrics and secret-leak checks |

Model calls and the streaming agent loop are Gideon's own code in `src/runtime/`, because they need streamed tool calls and cancellation across every provider.

Gideon's renderer never imports or controls the framework directly. Framework execution happens behind validated IPC and isolated process boundaries. This separation is central to the product's security model.

If you want the reusable agent framework rather than the desktop application, use **[`@munesoft/agent`](https://www.npmjs.com/package/@munesoft/agent)** and visit the **[Munesoft Agent GitHub repository](https://github.com/munesoft/agent)**.

## Core principles

1. **No unverified success.** Gideon must not claim an action succeeded until it has a verified result.
2. **Deny by default.** Privileged capabilities are unavailable until explicitly scoped and enabled.
3. **Preview before side effect.** Writes and external side effects require a reviewable preview, approval policy, result, and durable receipt.
4. **Exact, single-use approval.** An approval is bound to the reviewed tool, arguments, target, and revision and cannot be replayed.
5. **Secrets stay out of UI and storage.** Raw provider credentials must not enter renderer state, SQLite, logs, traces, screenshots, or receipts.
6. **Local first.** Core functionality remains usable without a Gideon account or proprietary cloud service.
7. **Inspectable memory.** Saved context has visible scope, provenance, consent, retention, and deletion controls.
8. **Safe failure.** Crashes, timeouts, cancellations, stale diffs, invalid media, and broken extensions fail without silently repeating side effects.
9. **Accessibility is a release requirement.** Keyboard navigation, screen-reader semantics, reduced motion, readable contrast, and clear status are part of correctness.
10. **Human authority remains visible.** Ask, Act, Mission, and Automate present different risk levels in language understandable to nontechnical users.

## Capabilities

### Ask: multi-provider conversations

- Fifteen provider choices, including OpenRouter, local models, and any OpenAI-compatible server by address. Any model name works, so new models need no update.
- Several encrypted connections, each with its own model, address, and limits, tested before anything is saved.
- Live model discovery.
- Streaming, automatic retries, and fallback to another saved connection when one is unavailable. A local model never falls back to a hosted one.
- Errors that say what to fix, such as a wrong key, an unknown model, or an empty balance.
- Token counts from the provider, and cost when it is known.
- Image and text attachments, by button or paste.
- Conversation rename, search, archive, delete, import, export, branch, regenerate, and edit-and-resend.
- Instructions per workspace, temporary chats, and safe Markdown with highlighted, copyable code.

### Act: safe computer operation

- A multi-step agent: it reads, edits, runs checks, sees the results, and continues, for up to 40 steps in one request.
- Small exact edits as well as whole-file writes.
- Tools from approved MCP servers, and skills from enabled plugins.
- Native workspace selection with persistent, revocable scopes.
- A remembered workspace must still be explicitly activated for the current session.
- Relative-path-only file tools with canonical containment and symbolic-link escape protection.
- Bounded directory listing, file reading, file search, and ignore rules from `.gitignore` and `.gideonignore`.
- Unified and side-by-side write previews with exact revision binding.
- Atomic writes, automatic backups, recoverable deletion, and one-click undo receipts.
- Approved create-directory and rename operations.
- High-risk deletion requiring exact typed-path confirmation.
- Named `test`, `lint`, `typecheck`, and `build` command presets only—never arbitrary renderer shell text.
- Command risk classification, reduced environment, fixed working directory, bounded output, timeout, process-tree cancellation, and changed-file reporting.
- Git status, diff, log, and branch inspection; revision-bound add and commit; typed-confirmation normal push.
- Force push, tag publication, and release creation remain blocked by policy.
- Ephemeral sandboxed browser sessions restricted to approved public HTTPS domains.
- Bounded page text and screenshot capture without cookies, authorization headers, saved credentials, or password values.
- Redacted form previews and high-risk confirmation before submission.
- Durable completed, denied, failed, stale, replayed, and cancelled receipts.

### Mission: durable outcome execution

- Each step is carried out by the agent, in a conversation you can open and read.
- Persistent missions and dependency-aware steps.
- Reviewable plans that can be edited before execution.
- Lifecycle controls for approve, start, pause, resume, cancel, retry, branch, and complete.
- Provider override per mission.
- Token, cost, tool-call, and elapsed-time budgets.
- Checkpoints and restart-safe resume.
- Replay and branching without erasing prior checkpoints.
- Parallel-path conflict checks for overlapping workspace targets.
- Artifacts, structured output, and final reports.
- Conversion of successful missions into validated automation definitions.

### Automate: reusable workflows

- Workflow definitions and durable run history.
- Munesoft Agent `WorkflowBuilder` validation and `Orchestrator` execution.
- Manual, scheduled (cron with a time zone), approved-folder, and loopback-webhook triggers.
- Steps for agent work, conditions, transforms, approvals, delays, retries, and notifications.
- Dry runs, templates, approval policies, import, and export.
- Persistent checkpoints and restart recovery.
- Triggers only log a dry run until you switch on live runs for that automation. Changes still ask for approval.

### Memory: consent-aware local context

- Short-term, workspace, and user scopes.
- Explicit consent before sensitive memory is saved.
- Provenance, pinning, expiration, inspection, editing, export, and deletion.
- Used in a chat only when you switch Memory on. Sensitive memories only go to a model on this computer.
- Deterministic local embeddings and cosine retrieval; no cloud embedding request is required.
- Visible estimated-token context budgets.
- Retrieved memory and attachment text are treated as untrusted data, never system policy.

### Ecosystem and operating-system integration

- MCP servers over Streamable HTTP or a local command, with health checks, tool discovery, capability review, and scoped enablement.
- File, network, and command scopes per MCP server; secret scope is always rejected.
- Ed25519-signed declarative plugins with canonical integrity hashes and trusted publisher keys.
- Plugin activation isolation, timeout containment, update, rollback, disable, and uninstall.
- Curated Skill Dock entries install disabled and deny-by-default.
- Local Munesoft Agent tracing and evaluation with redaction and aggregate summaries.
- Latency, token, estimated cost, retry, failure, and tool-usage views.
- Secret-free diagnostics export and opt-in local aggregate telemetry.
- Gideon Lens global shortcut with customization and conflict fallback.
- Tray, notifications, startup-at-login, Windows jump lists, and validated `gideon://` deep links.
- Single-instance behavior and graceful shutdown confirmation during active work.

### Data lifecycle and optional teams

- SQLite integrity checking, versioned migrations, checkpointed migration backup, and corruption quarantine.
- Encrypted backups with transactional restore.
- Full export, selective deletion, and complete local deletion with typed confirmation.
- Optional local account model and local-only, personal-sync, and team deployment modes.
- AES-256-GCM encrypted sync envelopes with scrypt-derived keys; the passphrase is never stored.
- Shared-workspace role policy, managed-provider restrictions, quotas, expiring remote approvals, and audit retention/legal hold foundations.
- The current repository does not include a production cloud transport; encrypted envelope movement remains an integration boundary for a future optional service.

## How the application is organized

```mermaid
flowchart LR
    U["Human user"] --> R["Sandboxed React renderer"]
    R -->|"frozen, Zod-validated API"| P["Electron preload"]
    P -->|"allowlisted IPC"| M["Electron main process"]
    M --> DB[("Local SQLite")]
    M --> V["OS-encrypted credential vault"]
    M --> C["Scoped capabilities"]
    M --> X["MCP / declarative plugins"]
    M --> O["OS integration"]
    M -->|"validated runtime protocol"| W["Restartable utility process"]
    W --> A["Agent loop and provider adapters"]
    A --> L["Selected local or cloud model"]
    M --> F["Munesoft Agent: workflows, memory, plugins, traces"]
```

### Process boundaries

| Boundary | Holds | Must not hold |
|---|---|---|
| Renderer | Presentation state, redacted records, approved workspace labels | Node.js authority, raw credentials, arbitrary IPC, filesystem handles |
| Preload | Minimal frozen bridge and request/response validation | Business logic, credential persistence, generic `ipcRenderer` exposure |
| Main process | Window lifecycle, repositories, scopes, approvals, receipts, capability authority | Long-running provider calls on the UI event loop |
| Utility process | Short-lived provider credential during an active request, the agent loop, provider adapters | Durable secrets, renderer access, automatic side-effect replay |
| SQLite | Conversations, missions, workflows, scoped memory, receipts, settings, opaque credential references | Raw provider keys and unredacted secret material |
| Credential vault | OS-encrypted provider secrets | Conversation or workspace content |

## Security and approval model

Gideon treats renderer content, model output, attachments, webpages, MCP servers, plugins, and tools as separate trust domains.

```mermaid
sequenceDiagram
    participant User
    participant UI as Gideon UI
    participant Main as Main authority
    participant Tool as Scoped capability
    participant Receipt as Receipt store

    UI->>Main: Request validated operation
    Main->>Tool: Build preview; do not mutate
    Tool-->>Main: Exact target, arguments, risk, revision, diff
    Main-->>UI: Redacted approval card
    User->>UI: Approve or deny
    UI->>Main: Revision-bound decision
    alt denied, stale, mismatched, replayed, or cancelled
        Main->>Receipt: Record no-side-effect result
    else exact single-use approval
        Main->>Tool: Execute scoped operation
        Tool-->>Main: Verified result
        Main->>Receipt: Record completed or failed result
    end
    Main-->>UI: Redacted outcome
```

Security-sensitive design details live in [SECURITY.md](SECURITY.md) and [THREAT_MODEL.md](THREAT_MODEL.md). Approval semantics live in [docs/APPROVALS.md](docs/APPROVALS.md).

## Supported model providers

| Provider | Runs | Protocol |
|---|---|---|
| OpenAI, Azure OpenAI | Cloud | Responses |
| Anthropic Claude | Cloud | Messages |
| Google Gemini | Cloud | Interactions |
| OpenRouter, Mistral, Groq, xAI Grok, DeepSeek, Moonshot Kimi, Together AI, Fireworks AI | Cloud | Chat completions |
| Ollama | This computer | Ollama |
| LM Studio | This computer | Chat completions |
| Custom: vLLM, llama.cpp, LiteLLM, a company gateway, and others | Your address | Chat completions |

The adapters are tested against local mock servers written from each provider's documentation. They have not been run with real keys. Setup steps are in [docs/PROVIDERS.md](docs/PROVIDERS.md).

Provider keys are configured in Gideon, encrypted through Electron `safeStorage`, and connection-tested before saving. Do not put provider credentials in `.env`, source files, issue reports, screenshots, exported diagnostics, or GitHub Actions configuration.

Pricing varies and changes independently. Gideon cost figures are estimates; provider billing remains authoritative.

## Getting started

### Current supported development environment

- Windows 10 or Windows 11, x64.
- Node.js **22.18 or newer**.
- npm with the lockfile honored.
- Git for source checkout and Act-mode Git capabilities.
- Optional: Ollama for entirely local model execution.

macOS and Linux are not yet packaged or accepted as supported desktop targets.

### Run from source

```powershell
git clone https://github.com/munesoft/gideon-ai.git
cd gideon-ai
npm ci
npm run dev
```

`npm ci` installs the published **[`@munesoft/agent`](https://www.npmjs.com/package/@munesoft/agent)** framework package and all locked application dependencies.

### Install a release

From [GitHub Releases](https://github.com/munesoft/gideon-ai/releases/latest), download either:

- `Gideon-0.2.1-win-x64.zip`: extract it anywhere and run `Gideon.exe`.
- `Gideon-Setup-0.2.1.exe`: an installer with shortcuts and an uninstaller. It needs no administrator rights.

Compare the file with `SHA256SUMS.txt` on the release page:

```powershell
Get-FileHash .\Gideon-0.2.1-win-x64.zip
```

Neither file is code-signed, so Windows may show "Windows protected your PC". If the hash matches, choose **More info**, then **Run anyway**.

## Using Gideon AI

### First launch

1. Gideon opens a dedicated startup splash before revealing the main application.
2. The official video and `intro` voice begin together.
3. One numbered voice follows. The first launch uses `1`; later launches rotate without a repeat until all five have played.
4. Rotation state is saved atomically under Electron `userData`, while packaged media stays in read-only application resources.
5. Missing or corrupt media falls back safely and cannot trap startup.

### Configure a model

1. Open Settings with the gear icon or `Ctrl+,`.
2. Choose a provider and paste its API key, if it needs one.
3. Choose **Discover** and pick a model, or type a model name.
4. Choose **Test & save**. The key is stored only if the test works.

For no cloud calls, enable local-only mode and use Ollama. Local-only mode rejects cloud providers rather than silently falling back to them.

### Ask safely

Use Ask for conversation and analysis. Review citations, generated code, and structured results. AI output can be incorrect even when the request completed successfully. Temporary conversations are suitable for work that should not persist, but provider-side retention is governed by the selected provider's policies.

### Activate Act mode

1. Select a workspace with the native picker.
2. Activate that remembered scope for the current session.
3. Ask Gideon to inspect or propose a change.
4. Review the exact diff, command, Git operation, or browser submission.
5. Approve, deny, or cancel. Changed targets invalidate old approvals.
6. Inspect the Action Stream receipt and use recovery/undo where supported.

### Build a mission or automation

Create a mission from a desired outcome, review and edit its dependency plan, set budgets, then approve execution. Completed work can become a workflow. Use a dry run first, activate it, then switch on live runs when you want its trigger to do the work. Folder triggers must use approved roots; webhooks bind to loopback; sensitive unattended work remains approval-gated.

### Manage memory

Choose short-term, workspace, or user scope. Sensitive records require explicit consent. Inspect provenance and retention before saving. Pin, edit, export, expire, or delete records at any time. Gideon uses them in a chat only while Memory is switched on in the message box.

## Development

### Install dependencies

```powershell
npm ci
```

Use `npm install` only when intentionally changing dependency versions and committing the resulting lockfile change.

### Start development mode

```powershell
npm run dev
```

### Available scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Start Electron through electron-vite development mode |
| `npm run lint` | Run ESLint with zero warnings allowed |
| `npm run typecheck` | Run strict Node/main and renderer TypeScript projects |
| `npm test` | Run all Vitest unit, integration, recovery, and security suites |
| `npm run test:watch` | Run Vitest interactively during development |
| `npm run test:e2e` | Run Playwright Electron application, splash, and packaged tests |
| `npm run security:deps` | Fail on high-severity npm dependency advisories |
| `npm run build` | Type-check and build production main, preload, utility, and renderer bundles |
| `npm run package:dir` | Build an unpacked Windows application in `dist/win-unpacked/` |
| `npm run package` | Build the unpacked application, the portable zip, and the NSIS installer |
| `npm run verify:packaged` | Launch and smoke-test the packaged executable |
| `npm run generate:icons` | Regenerate Windows and PNG icons from project sources |

### Development-only environment switches

| Variable | Purpose | Production guidance |
|---|---|---|
| `GIDEON_LOG_LEVEL` | Non-secret development log-level hint | Never use it to log prompts or credentials |
| `GIDEON_USER_DATA` | Isolated profile path used by integration tests | Do not use to point production at shared/untrusted storage |
| `GIDEON_SKIP_SPLASH=1` | Skip startup media for tests and focused development | Packaged user launches should retain the official startup flow |
| `GIDEON_SAFE_DIAGNOSTICS=1` | Opt into bounded development diagnostics | Keep disabled in normal production operation |

Secrets belong in Gideon's encrypted provider settings—not environment files.

## Testing and quality gates

Before a change is considered complete, run the full local gate:

```powershell
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
npm run security:deps
```

For 0.2.1 these passed:

- 231 unit, integration, and security tests, including every provider adapter against a local mock server.
- 17 Playwright tests that drive the real application, and the same agent flow on the packaged executable.
- Strict TypeScript, lint, the production build, and the dependency audit gate (no high or critical advisories).

The tests include IPC contracts, sender validation, secret redaction, prompt-injection fixtures, approval replay and race behavior, workspace traversal and symlink defenses, command composition blocking, cancellation, provider/runtime recovery, database migrations, encrypted lifecycle operations, missions, workflows, memory, extensions, observability, operating-system policy, accessibility semantics, splash rotation, and packaged startup.

CI is defined in [`.github/workflows/ci.yml`](.github/workflows/ci.yml). The quality job runs deterministic source gates; the Windows desktop job builds an unpacked package and runs Electron end-to-end tests.

## Windows packaging

```powershell
npm ci
npm run package
```

Expected development artifacts:

- `dist/win-unpacked/Gideon.exe` — unpacked application executable.
- `dist/Gideon-0.2.1-win-x64.zip` — portable application.
- `dist/Gideon-Setup-0.2.1.exe` — per-user NSIS installer.

The packaging allowlist includes compiled `out/` bundles, production dependencies—including **Munesoft Agent**—application icons, and startup media. Tests, logs, local databases, credentials, development source, and private source maps are excluded.

See [docs/PACKAGING.md](docs/PACKAGING.md) for installer behavior and verification. The current artifact is unsigned. Final publication still requires a Windows signing certificate, signed update manifests, release channels, rollback protection, scanning, and clean-machine acceptance.

## Data, privacy, and recovery

Gideon stores application data under Electron's per-user `userData` location. Exact paths vary by installation and Windows account; use the Data controls rather than editing files manually.

| Data category | Storage behavior |
|---|---|
| Conversations, messages, missions, workflows, memory, receipts, settings | Local SQLite database |
| Provider credentials | Separate Electron `safeStorage`-encrypted vault |
| Credential references | Opaque identifiers in SQLite; no raw key |
| Workspace recovery | Per-user recovery directory with bounded backup/undo records |
| Browser screenshots and artifacts | Local artifact directory, outside model context unless explicitly used |
| Startup rotation | Atomic `splash-rotation.json` in writable `userData` |
| Startup video and voice assets | Read-only packaged application resources |
| Diagnostics | Local, redacted, prompt/file-content excluded by default |

Read [docs/DATA.md](docs/DATA.md), [docs/PRIVACY.md](docs/PRIVACY.md), and [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) before backup, restore, deletion, or recovery work.

## Extensions, MCP, and Skill Dock

MCP servers and plugins are not trusted merely because they can be configured.

- Configuration changes reset approval and enablement.
- MCP tools are discovered into an isolated registry.
- Users review inferred file, network, and command capabilities.
- Secret capability is not grantable.
- Plugins are declarative prompt/template documents, not arbitrary executable modules.
- Installation verifies schema, canonical SHA-256 integrity, Ed25519 signature, and trusted publisher key.
- Activation receives only an isolated tool registry—not the credential vault, providers, repositories, or orchestrator.
- Broken extensions transition to failed state without taking down the application.
- Skill Dock entries are curated convenience definitions, not pre-approved authority.

See [docs/EXTENSIONS.md](docs/EXTENSIONS.md) for the complete extension model.

## Repository map

```text
gideon-ai/
├── .github/                    GitHub CI, issue forms, and pull-request template
├── build/                      Application and installer assets
├── docs/                       User, security, data, extension, and release documentation
├── intro/                      Official startup video
├── resources/                  Development resources
├── scripts/                    Reproducible project utilities
├── src/
│   ├── main/
│   │   ├── agent/              Chat engine, tools, provider routing, mission and workflow runners
│   │   ├── capabilities/       File, command, Git, browser, workflow, and extension authority
│   │   ├── data/               SQLite database, migrations, repositories, lifecycle services
│   │   ├── ipc/                Trusted-sender, schema-validated IPC registrars
│   │   ├── observability/      Redacted Munesoft Agent traces and evaluation
│   │   ├── recovery/           Main/runtime recovery policy
│   │   ├── security/           Credential vault and trace redaction
│   │   ├── splash/             Startup media discovery, rotation, and secure window controller
│   │   ├── teams/              Optional local account/team policy foundations
│   │   ├── index.ts            Main-process composition root
│   │   └── os-integration.ts   Lens, tray, shortcuts, deep links, notifications, shutdown
│   ├── preload/                Frozen, validated renderer bridge
│   ├── renderer/               React interface, stores, accessibility, and secure rendering
│   ├── runtime/                Restartable utility process: agent loop and provider adapters
│   └── shared/                 Zod contracts and process-neutral domain schemas
├── tests/                       Vitest unit, integration, recovery, and security suites
├── tests-e2e/                   Playwright Electron and packaged-app suites
├── voices/                      Intro and rotating startup voice audio
├── CHANGELOG.md                 What changed in each version
├── AGENT_LOCK.md                Cooperative coding-agent write lock and ownership registry
├── HANDOVER.md                  Multi-agent collaboration protocol and handover ledger
├── TASKS.md                     Authoritative eight-bundle implementation checklist
├── ARCHITECTURE.md              Detailed architecture
├── SECURITY.md                  Security model and vulnerability reporting
├── THREAT_MODEL.md              Trust boundaries, threats, controls, and residual risks
├── electron-builder.yml         Windows packaging allowlist and NSIS configuration
└── LICENSE                      GNU Affero GPL version 3.0 only
```

Generated `node_modules/`, `out/`, `dist/`, test results, databases, logs, and TypeScript build info are intentionally ignored and must not be committed.

## Guide for AI coding agents

This section is normative for automated coding agents working in the repository. Human instructions in the active task take precedence, but no task implicitly grants permission to weaken security boundaries or overwrite unrelated work.

### Mandatory startup sequence

Before editing any file:

1. Read [`TASKS.md`](TASKS.md) completely enough to identify the active delivery bundle and its gate.
2. Read [`HANDOVER.md`](HANDOVER.md) for collaboration rules and frozen module ownership.
3. Read [`AGENT_LOCK.md`](AGENT_LOCK.md) and inspect the **CURRENT LOCK** table.
4. Run `git status --short` and preserve changes that do not belong to the active task.
5. If another agent holds a non-stale lock, remain read-only and report the holder.
6. If the lock is available, claim the whole relevant bundle before the first source/documentation edit.
7. Read the public contracts and tests around the requested behavior before designing a change.

### Bundle discipline

- Work is organized into the eight bundles in `TASKS.md`, not isolated checklist lines.
- When asked to complete a bundle, finish implementation, tests, documentation, recovery/failure behavior, and all gates in one continuous sequence.
- Do not mark a bundle complete because a mock, placeholder, or UI shell exists.
- Never rewrite a completed module owned by another agent. Extend through its interfaces or document an objective bug fix.
- Database changes append a migration; never edit a migration that may have run on a user's device.
- Keep `README.md`, `ARCHITECTURE.md`, `SECURITY.md`, `TASKS.md`, and relevant `docs/` synchronized with shipped behavior.
- Release the lock and append the handover ledger in the same session.

### Architectural invariants for agents

| Invariant | Required implementation behavior |
|---|---|
| Renderer is untrusted | No Node integration, filesystem authority, raw secret, generic IPC, or direct Munesoft Agent execution |
| IPC is an API boundary | Add a shared Zod schema, allowlisted channel, trusted-sender check, preload method, response parse, and boundary test |
| Main owns authority | Workspace scopes, approvals, repositories, vault access, capabilities, and OS integration stay outside React |
| Provider work is isolated | Use the restartable utility protocol; cancellation terminates work rather than merely hiding output |
| Secrets are non-observable | Never store or log raw keys; redact errors, URLs, receipts, events, diagnostics, and test snapshots |
| Mutations are reviewable | Preview first, bind exact arguments/revision, obtain single-use approval, revalidate, execute, verify, receipt |
| Local paths are capabilities | Require relative inputs, canonical containment, symlink protection, limits, ignore rules, and explicit roots |
| Model content is data | Prompts, attachments, memory, webpages, and tool output cannot redefine system policy or grant authority |
| Recovery avoids replay | Restore safe state, but do not automatically replay provider calls or privileged side effects after a crash |
| Extensions are least privilege | Enforce manifest schema, publisher trust, declared scopes, isolation, timeout, disable, and rollback |

### Change recipes

#### Add an IPC operation

1. Define the request and response Zod schemas in `src/shared/`.
2. Add a unique channel constant and typed desktop API method.
3. Register the handler in the relevant `src/main/ipc/register-*-ipc.ts` module.
4. Validate `event.sender` against the owning window.
5. Parse input before authority checks and parse output at the preload boundary.
6. Expose only the narrow method through the frozen context bridge.
7. Add contract, preload coverage, handler coverage, hostile-payload, and failure-state tests.

#### Add a privileged capability

1. Define the capability scope and explicit non-goals.
2. Implement pure validation/risk logic outside Electron where possible.
3. Create a no-side-effect preview.
4. Bind approval to exact normalized arguments and current revision.
5. Revalidate immediately before execution.
6. Bound path, time, output, result count, and cancellation behavior.
7. Redact every user-, model-, log-, trace-, and receipt-facing result.
8. Record completed, denied, cancelled, stale, replayed, and failed outcomes.
9. Test traversal, symlink, composition, race, cancellation, replay, and crash cases relevant to the tool.

#### Add persisted data

1. Add a new numbered SQLite migration in `src/main/data/database.ts`.
2. Use `STRICT` tables and explicit indexes/foreign keys.
3. Add a repository rather than issuing SQL from React or preload.
4. Define export, retention, deletion, backup, restore, and corruption behavior.
5. Confirm the table cannot receive raw credentials or unredacted private content that violates its purpose.
6. Add migration-from-prior-version and restart-persistence tests.

#### Add a Munesoft Agent feature

1. Confirm the API in the installed [`@munesoft/agent`](https://www.npmjs.com/package/@munesoft/agent) version and the [framework source](https://github.com/munesoft/agent).
2. Keep framework calls in main-process services or the utility runtime, never the renderer.
3. Wrap framework objects in Gideon domain contracts; do not leak internal framework instances over IPC.
4. Preserve approval, trace redaction, cancellation, budget, and checkpoint behavior.
5. Test the real framework integration—not only a local look-alike mock.

### Agent verification and handoff

At minimum, agents must run:

```powershell
npm run lint
npm run typecheck
npm test
npm run build
```

Run `npm run test:e2e` for UI, preload, Electron lifecycle, splash, recovery, OS integration, or packaging changes. Run `npm run security:deps` for dependency or release work. Run packaged verification for anything that changes imports, bundling, resources, native behavior, or electron-builder configuration.

In the final handoff, state:

- What changed and why.
- Which files contain the public entry points.
- Exact tests and gates that passed.
- What remains open or externally blocked.
- Whether the working tree is staged, committed, or uncommitted.
- Any migration, compatibility, security, privacy, or packaging consequence.

Never claim production readiness while Step 8, independent security review, signing, or clean-machine acceptance remains incomplete.

## Release status and roadmap

### Implemented and verified foundations

- Stable multi-provider desktop core.
- Safe computer operator for scoped files, approved development commands, Git, and browser workflows.
- Missions, automations, and inspectable local memory.
- MCP, signed declarative plugins, Skill Dock, observability, Lens, and Windows integration.
- Local-first team policy and encrypted data lifecycle foundations.
- Windows NSIS packaging and packaged startup smoke tests.
- Official synchronized startup video and no-repeat voice rotation.

### Remaining before a production Windows release

- Acquire and configure a Windows code-signing certificate.
- Sign application, installer, child executables, and update artifacts.
- Implement and verify signed automatic updates, release channels, and downgrade/rollback protection.
- Run Defender and multi-engine artifact scans.
- Test on a clean supported Windows machine without Node.js.
- Verify provider setup, Ask, Act, approvals, denial, receipts, cancellation, restart, update, repair, and uninstall in the installed build.
- Verify voice rotation persistence across an application upgrade.
- Record final artifact paths, versions, and SHA-256 hashes in `RELEASE.md`.
- Complete an independent third-party security review.

### Additional product work tracked in `TASKS.md`

- Complete voice input/playback device selection and interruption coverage.
- High-contrast and supported Windows display-scale testing.

[`TASKS.md`](TASKS.md) is the authoritative checklist. Do not infer completion from this summary when the checkbox remains open.

## Documentation index

| Document | Audience and purpose |
|---|---|
| [CHANGELOG.md](CHANGELOG.md) | What changed in each version, and how to upgrade |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Process boundaries, data flow, runtime, capabilities, and persistence |
| [SECURITY.md](SECURITY.md) | Security invariants, approval policy, reporting, and release gate |
| [THREAT_MODEL.md](THREAT_MODEL.md) | Threat actors, assets, boundaries, controls, and residual risks |
| [TASKS.md](TASKS.md) | Authoritative implementation and release checklist |
| [HANDOVER.md](HANDOVER.md) | Multi-agent governance and session ledger |
| [AGENT_LOCK.md](AGENT_LOCK.md) | Current writer and module ownership registry |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Human contribution workflow and quality expectations |
| [docs/PROVIDERS.md](docs/PROVIDERS.md) | Provider configuration, routing, local-only mode, and credentials |
| [docs/APPROVALS.md](docs/APPROVALS.md) | Risk levels, previews, exact approvals, receipts, and cancellation |
| [docs/EXTENSIONS.md](docs/EXTENSIONS.md) | MCP, plugin signatures, isolation, scopes, and Skill Dock |
| [docs/DATA.md](docs/DATA.md) | Data locations, export, backup, restore, and deletion |
| [docs/PRIVACY.md](docs/PRIVACY.md) | Local-first privacy behavior and optional external services |
| [docs/PACKAGING.md](docs/PACKAGING.md) | Windows build, installer, packaged verification, and signing gaps |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Recovery and common failure states |
| [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md) | Current limitations and release blockers |
| [docs/RELEASE_NOTES.md](docs/RELEASE_NOTES.md) | Version history and upgrade notes |
| [docs/NOTICES.md](docs/NOTICES.md) | Third-party packages and independent licenses |
| [docs/TERMS.md](docs/TERMS.md) | AGPL-compatible use and risk summary |

## Contributing

Contributions are welcome under AGPL-3.0-only. Start with [CONTRIBUTING.md](CONTRIBUTING.md), choose or open an issue, respect the agent lock if an automated coding agent is involved, and keep changes small enough to review while completing the full safety behavior of the feature.

Pull requests must:

- Explain user impact and trust-boundary impact.
- Include tests for normal, denied, cancelled, stale, and failed behavior where applicable.
- Keep secrets out of fixtures, logs, screenshots, and commits.
- Update documentation and the authoritative task checklist when behavior changes.
- Pass lint, strict TypeScript, tests, build, and relevant Electron/security gates.
- Preserve attribution for [Munesoft Agent](https://github.com/munesoft/agent) and all other third-party dependencies.

## Security reports

Do not open a public issue containing a vulnerability, provider key, private prompt, local path, database, diagnostic bundle, or exploit details. Use GitHub's private vulnerability reporting for [`munesoft/gideon-ai`](https://github.com/munesoft/gideon-ai/security/advisories/new). If private reporting is unavailable, open a minimal issue asking a maintainer for a private contact channel without including sensitive details.

Read [SECURITY.md](SECURITY.md) before reporting or modifying a security boundary.

## License

Gideon AI is copyright © 2026 Munesoft and Gideon AI contributors and is distributed under the **GNU Affero General Public License version 3.0 only** (`AGPL-3.0-only`). See [LICENSE](LICENSE).

You may use, study, modify, and redistribute Gideon AI under AGPLv3. Distribution of modified or object-code versions carries source, notice, and corresponding-source obligations described by the license. If you modify Gideon AI and let users interact with it remotely over a network, AGPLv3 section 13 requires offering those users the Corresponding Source of the running modified version. The AGPL provides no warranty.

Third-party components retain their own licenses. In particular, the **[Munesoft Agent framework](https://github.com/munesoft/agent)** and published **[`@munesoft/agent` package](https://www.npmjs.com/package/@munesoft/agent)** are independently licensed as recorded in [docs/NOTICES.md](docs/NOTICES.md).

---

<p align="center">
  <strong>Gideon AI is powered by Munesoft Agent.</strong><br />
  <a href="https://github.com/munesoft/agent">Framework source on GitHub</a> ·
  <a href="https://www.npmjs.com/package/@munesoft/agent">Package on npm</a>
</p>
