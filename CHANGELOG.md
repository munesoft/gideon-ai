# Changelog

Gideon follows [Semantic Versioning](https://semver.org). Before 1.0, a minor version may change behavior.

## 0.2.1 - 2027-01-01

### Added

- The far-left menu can be expanded to show the name of each item. Gideon remembers your choice. When collapsed, the names appear as tooltips.
- **Switch to Act** button in Ask mode. It changes the mode and opens the folder picker, and keeps what you typed.

### Changed

- In Ask mode, the model is told what Act mode can do, so it can point you there instead of only saying that it has no tools.
- The button that stops reading aloud now says **Stop** instead of Cut.

### Fixed

- Reading aloud went on after its conversation was deleted. It now stops when the message is deleted, or when you open another conversation, a mission, or an automation.
- The button to stop reading aloud disappeared if you chose Play twice.
- The taskbar could show the Electron icon instead of Gideon's on a computer where Gideon had also been run from source.
- The first button in the far-left menu did nothing. It now returns you to your conversations.

## 0.2.0 - 2027-01-01

The first published release. Gideon can now carry out multi-step work with the model you choose.

### Added

- **Providers.** Azure OpenAI, Groq, xAI, DeepSeek, Moonshot, Together AI, Fireworks AI, LM Studio, and any OpenAI-compatible server by base URL join OpenAI, Anthropic Claude, Google Gemini, Mistral, OpenRouter, and Ollama. Any model name can be typed or discovered, so new models need no update to Gideon.
- **Several connections per provider**, each with its own name, model, address, and limits. Connections can be deleted.
- **A multi-step agent in Act mode.** It reads, edits, runs checks, and continues for up to 40 steps in one request. A new small-edit tool changes part of a file without rewriting it.
- **MCP tools in Act mode**, over Streamable HTTP or a local command, with an optional access token kept in the encrypted vault. Enabled plugins are available as skills.
- **Images.** Attach or paste images and Gideon sends them to models that accept them.
- **Missions that run.** Each step is carried out by the agent in its own conversation, within token, cost, tool, and time limits.
- **Automations that run.** Cron schedules with time zones, folder watching, and local webhooks. Live runs are off until you switch them on for each automation.
- **Saved memories in chat**, off by default. Sensitive memories are only ever sent to a model on this computer.
- Automatic retries for rate limits, overloads, and dropped connections, and plain error messages that say what to fix.
- A portable zip download next to the installer.

### Changed

- The active connection is always used first. Previously a local model could be chosen ahead of it.
- Token counts come from the provider when it reports them. Cost is shown only when the price is known.
- A request that started on a local model never falls back to a hosted one. A request never moves to another provider after an action has run.
- Default models are updated. Retired models are marked in Settings.
- Default request limits are now 8,192 output tokens and 120 seconds, and the temperature is left to the model. Limits you had changed are kept.
- Electron 45, React 19.3, Vite 8, TypeScript 6, and Munesoft Agent 4. Building from source now needs Node.js 22.18 or newer.

### Fixed

- Act mode stopped after one tool call.
- Earlier messages were flattened into one block of text instead of being sent as a conversation.
- Cancelling one request restarted the model process and broke every other request.
- Cancelled or failed automations were recorded as completed. Condition steps always ended the automation, and retry steps did nothing.
- Schedules entered as cron expressions, and webhooks made in the app, never fired.
- Rename, edit step, import, and edit memory did nothing, because they used a dialog that Electron does not support.
- Mission cards were cut off, the top bar hid buttons at common window sizes, and live output could appear in the wrong conversation.
- Dictated text could be inserted twice.
- Importing settings could break saved connections.
- Choosing to delete your data while uninstalling left it in place, including encrypted keys.
- Git tools could reject a workspace whose path had a short Windows name.

### Security

- The Gemini key is sent in a header instead of the address, and API requests no longer follow redirects.
- Keys are only sent over HTTPS, or over HTTP to this computer or a private network.
- Gideon's windows are refused every permission except the microphone and copying text.
- The packaged app cannot be used as a general Node.js runtime, and it checks its own code before loading it.
- Organization provider policy is also enforced when switching connections and chatting.
- Dependency updates clear every high and critical advisory reported by `npm audit`.

### Upgrading from a 0.1.0 build

- Your data is upgraded on first launch, after an automatic backup. Do not open the upgraded data with 0.1.0 again.
- Existing automations stay as dry runs until you switch on live runs.
- MCP servers need **Discover tools** once more before the agent can use them.
- Choose a new model if Settings marks yours as retired.

## 0.1.0 - 2026-07-16

Development preview, published as source only. See [docs/RELEASE_NOTES.md](docs/RELEASE_NOTES.md).
