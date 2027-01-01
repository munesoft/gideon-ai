# Act mode: permissions and approvals guide

Act mode lets Gideon operate on real files, commands, Git, and the browser — always inside boundaries you grant and with your explicit approval for anything that changes state.

## Workspace scopes

- Gideon can only touch directories you selected through the native picker. A remembered scope is inert after restart until you re-activate it, and **Revoke** removes it immediately.
- Inside a scope, paths are relative only; traversal, absolute paths, and symlink escapes are blocked.

## Risk levels

| Risk | Examples | What happens |
|---|---|---|
| Low | list, read, search files; Git status/diff/log; page capture | Runs without a prompt, still receipted |
| Medium | write file, create directory, rename, run test/lint/typecheck/build preset, git add/commit, browser navigation | Pauses for your approval with an exact preview |
| High | delete path, git push, browser form submission | Approval **plus** exact typed confirmation |

MCP tools always ask, because what a server says about its own tools cannot be trusted. You can allow one MCP tool for the rest of the current request.

Gideon keeps working after each approval, for up to 40 steps in one request. Missions and automations use the same tools and ask in the same way, wherever you are in the app.

## How approvals work

1. Gideon proposes an action and shows the exact effect: a line-numbered side-by-side diff for writes, the exact command and directory for presets, staged bytes for commits, a redacted field preview for forms.
2. Your approval is bound to that exact request, tool, arguments, and a hash of the current file state. If the file changes after you reviewed the diff, the write is rejected as stale.
3. Approvals are single-use. A replayed or mismatched attempt fails closed and is receipted.
4. Cancelling a request revokes every unused approval, stops running commands (whole process tree), and halts browser navigation.
5. Every completion, denial, failure, and cancellation writes a durable receipt in the Action Stream; workspace mutations create automatic backups with one-click **Undo**.

## What Gideon will never do in Act mode

Run free-form shell commands (presets only), compose or chain commands, escalate privileges, force-push or publish releases, read browser cookies or saved passwords, submit a form without typed confirmation, or act outside an active scope.

## Notifications and remote review

If notifications are enabled, pending approvals alert you when the window is unfocused. Team deployments can raise **remote approvals** (System Center → Teams) that expire automatically if nobody decides.
