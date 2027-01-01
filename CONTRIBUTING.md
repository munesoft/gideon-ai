# Contributing to Gideon AI

Thank you for helping build Gideon AI. Gideon is a security-sensitive desktop agent powered by [Munesoft Agent](https://github.com/munesoft/agent), so correctness includes permissions, denial, cancellation, recovery, privacy, accessibility, and honest status—not only the successful path.

By contributing, you agree that your contribution is licensed under [GNU Affero General Public License version 3.0 only](LICENSE).

## Before you start

1. Read [README.md](README.md), [ARCHITECTURE.md](ARCHITECTURE.md), [SECURITY.md](SECURITY.md), and [THREAT_MODEL.md](THREAT_MODEL.md).
2. Check [TASKS.md](TASKS.md) and existing [issues](https://github.com/munesoft/gideon-ai/issues).
3. For substantial work, open an issue describing the user outcome, boundaries, failure states, and test plan.
4. Never include real provider credentials, private prompts, customer data, databases, diagnostic bundles, local usernames, or absolute private paths.
5. AI coding agents must follow [HANDOVER.md](HANDOVER.md) and claim [AGENT_LOCK.md](AGENT_LOCK.md) before editing.

## Development setup

Requirements: Windows 10/11, Node.js 22.18 or newer, npm, and Git.

```powershell
git clone https://github.com/munesoft/gideon-ai.git
cd gideon-ai
npm ci
npm run dev
```

Gideon installs the published [`@munesoft/agent`](https://www.npmjs.com/package/@munesoft/agent) dependency. Change that dependency deliberately and test the real integration when adopting a framework release.

## Branches and commits

- Branch from the current default branch.
- Use a short descriptive branch such as `feature/workflow-review` or `fix/stale-write-approval`.
- Keep commits focused and explain why the change is safe.
- Do not rewrite commits authored by another contributor.
- Do not commit generated `node_modules/`, `out/`, `dist/`, databases, logs, test reports, credentials, or signing material.

## Implementation expectations

- Keep renderer presentation, preload validation, main-process authority, and utility-process model execution separate.
- Define IPC inputs and outputs with Zod and validate both sides of the bridge.
- Validate the sender for every privileged IPC handler.
- Append SQLite migrations; never edit a migration that users may already have applied.
- Give each mutation a preview, policy decision, exact single-use approval, revalidation, verified result, and durable receipt.
- Bound path scope, runtime, output, count, file size, retries, and cancellation.
- Redact secrets and private path information from logs, traces, receipts, diagnostics, errors, and screenshots.
- Treat model output, attachments, memory, webpages, MCP tools, and plugins as untrusted data.
- Include keyboard, screen-reader, reduced-motion, contrast, and recovery behavior in UI work.
- Update README, architecture, security, task, and feature documentation with behavior changes.

## Required tests

Run the deterministic gate before opening a pull request:

```powershell
npm run lint
npm run typecheck
npm test
npm run build
npm run security:deps
```

Run Electron end-to-end tests when changing UI, preload, IPC, window lifecycle, persistence, recovery, splash, OS integration, or packaging:

```powershell
npm run package:dir
npm run test:e2e
```

Add adversarial tests appropriate to the boundary: hostile schemas, traversal, symlinks, stale revisions, approval replay, cancellation races, crashes, corrupt persistence, prompt injection, secret leakage, extension capability overreach, or unsigned artifacts.

## Pull request checklist

- [ ] User outcome and non-goals are documented.
- [ ] Trust-boundary and data-lifecycle impact are explained.
- [ ] Success, denial, failure, stale, cancellation, and recovery paths are covered where relevant.
- [ ] Tests reproduce the issue or prove the new behavior.
- [ ] No secrets or private user data are present.
- [ ] Documentation and `TASKS.md` reflect reality.
- [ ] Lint, strict TypeScript, tests, build, and relevant Electron/security gates pass.
- [ ] AGPLv3-compatible licensing and third-party notices are preserved.

## Security vulnerabilities

Do not file exploitable details publicly. Follow the private reporting instructions in [SECURITY.md](SECURITY.md).

## License

Gideon AI contributions are accepted under AGPL-3.0-only. By submitting a contribution, you represent that you have the right to license it on those terms.
