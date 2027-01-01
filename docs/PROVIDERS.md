# Provider setup guide

Open Settings with the gear icon or `Ctrl+,`. Every provider uses the same form.

> Never put an API key in a screenshot, screen share, or support log. Gideon never shows a stored key again, and nobody helping you needs it.

## Connect a model

1. Choose a provider.
2. Paste the API key, if it needs one.
3. Choose **Discover** to list the models your account can use, or type any model name.
4. Choose **Test & save**. Gideon sends one short request. Only if it works is the key encrypted by Windows and the connection saved.

The new connection becomes the active one. Earlier ones stay under **Saved connections**, where you can switch, edit, or delete them. You can save the same provider more than once, for example with two models.

## Providers

| Provider | Address | Where to get a key |
|---|---|---|
| OpenAI | Built in | platform.openai.com |
| Anthropic Claude | Built in | platform.claude.com |
| Google Gemini | Built in | aistudio.google.com |
| OpenRouter | Built in | openrouter.ai |
| Mistral | Built in | console.mistral.ai |
| Groq | Built in | console.groq.com |
| xAI Grok | Built in | console.x.ai |
| DeepSeek | Built in | platform.deepseek.com |
| Moonshot Kimi | Built in | platform.moonshot.ai |
| Together AI | Built in | api.together.ai |
| Fireworks AI | Built in | app.fireworks.ai |
| Azure OpenAI | `https://RESOURCE.openai.azure.com/openai/v1`. The model is your deployment name. | Azure portal |
| Ollama | `http://127.0.0.1:11434` | No key |
| LM Studio | `http://127.0.0.1:1234/v1` | No key |
| Custom | Any server with an OpenAI-style `/chat/completions` endpoint, such as vLLM, llama.cpp, or LiteLLM | Only if the server asks |

You can replace the built-in address of any provider, for example to use a company gateway. Keys are only sent over HTTPS, or over HTTP to this computer or a private network.

## Local models

With Ollama, run `ollama pull <model>` first. Act mode sends tool descriptions and file contents, so give the model a large context window; Ollama recommends at least 64,000 tokens for agents. Small models often use tools badly.

Ollama models whose names end in `cloud` run on Ollama's servers, so Gideon does not treat them as local.

**Local-only mode** on a connection means its requests are never sent off this computer.

## What happens when something fails

- Rate limits, overloads, and dropped connections are retried up to twice, before any of the answer has arrived.
- After that, Gideon tries another saved connection and tells you it did. Your conversation is then sent to that provider. To prevent this, keep only one connection, or use local-only mode.
- It never switches providers after an action has run, and never from a local model to a hosted one.
- A connection that keeps failing is skipped for a short time.
- A wrong key, an unknown model, or an empty balance is reported in plain words and not retried.

## Limits and cost

Temperature is left to the model unless you set it. Some models do not accept one. Output tokens and the timeout apply to each step of a request; the timeout is how long Gideon waits without hearing from the provider.

Token counts come from the provider when it reports them. A cost is shown only when the provider reports it or Gideon has the published price for that exact model. Your provider's bill is the authority.

## Adding a provider in code

Vendors that speak an existing protocol are one entry in `src/shared/provider-catalog.ts`. A new protocol is one adapter in `src/runtime/providers/` with a mock-server test in `tests/providers.test.ts`.
