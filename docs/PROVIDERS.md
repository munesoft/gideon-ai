# Provider setup guide

Gideon supports OpenAI, Claude (Anthropic), Gemini (Google), Mistral, OpenRouter, and Ollama. Configuration lives in Settings (the gear icon or `Ctrl+,`).

> Support safety: never include your API key in screenshots, screen shares, or support logs. Gideon never displays a stored key back to you — the field shows placeholder dots — and support staff never need one.

## Steps

1. Open Settings → choose a provider.
2. Pick a model (use **Discover** to list live models where the provider API supports it; otherwise curated defaults load).
3. Paste the API key. It is tested with a real bounded handshake **before** anything is saved, then encrypted with your operating system's credential store. Only an opaque reference enters the database.
4. Adjust request controls (temperature, output tokens, timeout) if needed.
5. **Test & save.** The profile becomes the active default; earlier profiles remain available under Saved connections.

## Keys

- OpenAI: platform.openai.com → API keys.
- Claude: console.anthropic.com → API keys.
- Gemini: aistudio.google.com → Get API key.
- Mistral: console.mistral.ai → API keys.
- OpenRouter: openrouter.ai → Keys.
- Ollama: no key. Install Ollama locally; Gideon talks to `127.0.0.1:11434`. Selecting **Local-only mode** restricts routing to local providers entirely.

## Behavior

- Routing prefers the active profile, then falls back to available profiles that are not cooling down; every fallback is shown in the Action Stream.
- Repeated failures open a circuit breaker (shown as "cooling down") to avoid burning quota.
- Usage estimates (tokens and cost) are computed from content length and public price tables; prompt text never enters usage reports or traces.
- Organization policy (System Center → Teams) can restrict which providers may be configured, or enforce local-only.

## Troubleshooting

"Provider test failed" means the key, model name, network, or provider status is wrong — Gideon refuses to store an untested key. For Ollama, confirm `ollama serve` is running and the model is pulled.
