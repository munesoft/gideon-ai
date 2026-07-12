# ADR 0001: Electron foundation with explicit trust boundaries

Status: accepted

Gideon uses Electron because `@munesoft/agent` is a Node.js framework and can run without a second language runtime or bundled sidecar. React and TypeScript provide the renderer, while Electron process isolation keeps privileged operations away from UI code.

The renderer is sandboxed. Preload exposes domain-specific methods backed by schema-validated IPC. Agent execution will move to a dedicated utility process before chat is enabled.
