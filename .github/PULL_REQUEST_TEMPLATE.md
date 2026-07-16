## Outcome

Describe the user-visible outcome and why this change belongs in Gideon AI.

## Scope and non-goals

List what changed and what intentionally did not change.

## Trust-boundary impact

Describe changes to renderer/preload/main/runtime boundaries, credentials, IPC, workspaces, approvals, tools, plugins, persistence, network access, or release artifacts. Write `None` only after checking.

## Verification

List exact commands and manual flows run, including relevant failure, denial, cancellation, stale, restart, and recovery behavior.

## Checklist

- [ ] I read `SECURITY.md`, `ARCHITECTURE.md`, and the relevant tests.
- [ ] Inputs and outputs are schema-validated across IPC boundaries.
- [ ] Privileged side effects have preview, exact approval, revalidation, result, and receipt behavior.
- [ ] No credentials, user data, private paths, generated artifacts, or signing material are included.
- [ ] Tests cover the change and its failure states.
- [ ] Documentation and `TASKS.md` match actual behavior.
- [ ] `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` pass.
- [ ] Relevant Electron, security, and packaged tests pass.
- [ ] The contribution is compatible with AGPL-3.0-only.
