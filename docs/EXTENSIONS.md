# Extension development: MCP servers and plugins

## MCP servers

Gideon uses the official MCP client. A server is either an `http(s)` address that speaks Streamable HTTP, or a program on this computer that Gideon starts and talks to over stdio. Add one under System Center → Extensions, or start from a Skill Dock preset. An access token, if the server needs one, is kept in the encrypted vault. Local programs get a minimal environment without Gideon's credentials, but they run with your Windows permissions, so only add programs you trust.

Enabled tools are available in Act mode, missions, and automations. Every call asks for approval.

Lifecycle: **save → review capabilities → approve → discover tools → enable.** Any configuration change resets approval and enablement.

Scopes are deny-by-default per server:

- `files` — workspace-relative directories the server's write-classified tools may reference.
- `network` — hosts its network-classified tools may reference.
- `commands` — command names its command-classified tools may reference.
- Secrets can never be granted. A server requesting secret scope is rejected outright.

During discovery each tool is classified (`read`, `write`, `network`, `command`) from its name and description; tools outside the granted scopes are filtered before they ever reach the tool registry. The System Center shows every discovered tool with its source and capability so approval is informed.

## Plugins

Gideon plugins are **declarative documents, not code**. A plugin contributes prompt tools and workflow templates, which the agent can load as skills in Act mode; it cannot execute JavaScript, reach the network, or touch credentials.

Manifest (`gideon-plugin`, schemaVersion 1):

```json
{
  "manifest": {
    "format": "gideon-plugin",
    "schemaVersion": 1,
    "name": "code-review-checklist",
    "version": "1.0.0",
    "description": "Structured review prompts.",
    "publisher": "Your Team",
    "capabilities": ["prompt-tools"],
    "tools": [
      { "name": "correctness-pass", "kind": "prompt", "description": "Review a diff.", "instruction": "Review the provided diff strictly for correctness…" }
    ]
  },
  "integrity": "<sha256 hex of the canonical (sorted-key) manifest JSON>",
  "signature": "<base64 Ed25519 signature over the integrity string>",
  "publicKey": "<base64 DER SPKI Ed25519 public key>"
}
```

Signing (Node.js):

```js
const { generateKeyPairSync, createHash, sign } = require("node:crypto");
const sort = v => Array.isArray(v) ? v.map(sort) : v && typeof v === "object"
  ? Object.fromEntries(Object.entries(v).sort(([a],[b]) => a.localeCompare(b)).map(([k,x]) => [k, sort(x)])) : v;
const integrity = createHash("sha256").update(JSON.stringify(sort(manifest))).digest("hex");
const signature = sign(null, Buffer.from(integrity), privateKey).toString("base64");
```

Distribution for teams: share your **public** key once (System Center → Extensions → "Trusted publisher key"); teammates paste signed plugin JSON to install. Installation verifies schema, integrity hash, signature, and key trust; anything failing is rejected with a specific reason.

Rules enforced at activation: every tool's kind must be covered by the declared `capabilities`; activation is isolated with a timeout, so a broken plugin becomes `failed` without affecting Gideon; the plugin host has no access to the credential vault, providers, or orchestrator. Updates keep the previous version for one-click rollback; disable and uninstall are always available.
