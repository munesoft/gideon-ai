import { classifyError, ProviderError, readErrorBody, readErrorObject, safeDetail } from "./errors";

export type HttpContext = { label: string; apiKey: string; timeoutMs: number; maxRetries?: number; retryBaseMs?: number };
type RequestOptions = { method?: "GET" | "POST"; headers: Record<string, string>; body?: unknown; signal?: AbortSignal };

const maxRetryAfterMs = 30_000;
const maxLineChars = 32 * 1_048_576;

export class CancelledError extends Error {
  constructor() { super("The request was cancelled."); this.name = "CancelledError"; }
}

/** An open response plus a watchdog that aborts when the server goes silent for longer than the timeout. */
export class ProviderResponse {
  constructor(
    private readonly response: Response, private readonly controller: AbortController, private readonly context: HttpContext,
    private readonly caller: AbortSignal | undefined, private readonly release: () => void,
  ) {}

  get isJson(): boolean { return /^application\/json\b/i.test(this.response.headers.get("content-type") ?? ""); }

  async *lines(): AsyncGenerator<string> {
    const reader = this.response.body?.getReader();
    if (!reader) { this.release(); throw new ProviderError("protocol", this.context.label, "The response was empty."); }
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (true) {
        const { done, value } = await this.read(reader);
        buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
        if (buffer.length > maxLineChars) throw new ProviderError("protocol", this.context.label, "A single response line was too large.");
        let start = 0;
        for (let end = buffer.indexOf("\n", start); end !== -1; end = buffer.indexOf("\n", start)) {
          yield buffer.slice(start, end).replace(/\r$/, "");
          start = end + 1;
        }
        buffer = buffer.slice(start);
        if (done) { if (buffer) yield buffer.replace(/\r$/, ""); return; }
      }
    } finally {
      // Ends the connection when the consumer stops early; a no-op after a complete read.
      this.controller.abort();
      this.release();
    }
  }

  /** Server-sent events. Comment lines (used as keep-alives) still reset the silence timer but yield nothing. */
  async *events(): AsyncGenerator<Record<string, unknown>> {
    let data: string[] = [];
    for await (const line of this.lines()) {
      if (line.startsWith("data:")) { data.push(line.slice(5).replace(/^ /, "")); continue; }
      if (line !== "") continue;
      const event = this.parseEvent(data);
      data = [];
      if (event === "done") return;
      if (event) yield event;
    }
    const last = this.parseEvent(data);
    if (last && last !== "done") yield last;
  }

  async *jsonLines(): AsyncGenerator<Record<string, unknown>> {
    for await (const line of this.lines()) if (line.trim()) yield this.parseObject(line);
  }

  async json(): Promise<Record<string, unknown>> {
    let body = "";
    for await (const line of this.lines()) body += `${line}\n`;
    return this.parseObject(body);
  }

  private parseEvent(data: string[]): Record<string, unknown> | "done" | null {
    const payload = data.join("\n").trim();
    if (!payload) return null;
    return payload === "[DONE]" ? "done" : this.parseObject(payload);
  }

  private parseObject(text: string): Record<string, unknown> {
    try {
      const value = JSON.parse(text) as unknown;
      if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
    } catch { /* Reported below with a clear message. */ }
    throw new ProviderError("protocol", this.context.label);
  }

  private async read(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<{ done: boolean; value?: Uint8Array }> {
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; this.controller.abort(); }, this.context.timeoutMs);
    try { return await reader.read(); }
    catch (error) {
      if (this.caller?.aborted) throw new CancelledError();
      if (timedOut) throw new ProviderError("timeout", this.context.label);
      throw new ProviderError("network", this.context.label, `The connection dropped (${networkCode(error)}).`);
    } finally { clearTimeout(timer); }
  }
}

/**
 * Sends one request. Failures before any response content are retried with backoff; once content has
 * started, nothing is ever resent, so a partial answer can never be duplicated.
 */
export async function send(url: string, options: RequestOptions, context: HttpContext): Promise<ProviderResponse> {
  const maxRetries = context.maxRetries ?? 2;
  for (let attempt = 0; ; attempt++) {
    try { return await sendOnce(url, options, context); }
    catch (error) {
      if (!(error instanceof ProviderError) || !error.retryable || attempt >= maxRetries) throw error;
      if ((error.retryAfterMs ?? 0) > maxRetryAfterMs) throw error;
      const backoff = (context.retryBaseMs ?? 700) * 2 ** attempt * (0.75 + Math.random() * 0.5);
      await delay(Math.max(error.retryAfterMs ?? 0, backoff), options.signal);
    }
  }
}

async function sendOnce(url: string, options: RequestOptions, context: HttpContext): Promise<ProviderResponse> {
  if (options.signal?.aborted) throw new CancelledError();
  const controller = new AbortController();
  const forward = (): void => controller.abort();
  options.signal?.addEventListener("abort", forward, { once: true });
  const release = (): void => options.signal?.removeEventListener("abort", forward);
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, context.timeoutMs);
  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? "POST",
      headers: { ...(options.body === undefined ? {} : { "content-type": "application/json" }), ...options.headers },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
      // A redirect could carry the API key to another host, so it is treated as a failure.
      redirect: "manual",
    });
    if (response.ok) return new ProviderResponse(response, controller, context, options.signal, release);
    const body = (await response.text()).slice(0, 20_000);
    if (response.status >= 300 && response.status < 400) {
      throw new ProviderError("invalid-request", context.label, "The server tried to redirect the request. Use its final address as the base URL.", { status: response.status });
    }
    const { message, code } = readErrorBody(body);
    throw new ProviderError(classifyError(response.status, message, code), context.label, safeDetail(message || `HTTP ${response.status}`, context.apiKey), {
      status: response.status, retryAfterMs: parseRetryAfter(response.headers.get("retry-after")),
    });
  } catch (error) {
    release();
    if (options.signal?.aborted) throw new CancelledError();
    if (error instanceof ProviderError) throw error;
    if (timedOut) throw new ProviderError("timeout", context.label);
    throw new ProviderError("network", context.label, `(${networkCode(error)})`);
  } finally { clearTimeout(timer); }
}

export function streamError(value: unknown, context: HttpContext): ProviderError {
  const { message, code } = readErrorObject(value);
  const status = Number(/\b([45]\d\d)\b/.exec(code)?.[1] ?? 0);
  return new ProviderError(classifyError(status, message, code), context.label, safeDetail(message || code || "The stream reported an error.", context.apiKey), { status: status || undefined });
}

export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1_000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

function networkCode(error: unknown): string {
  const cause = error && typeof error === "object" && "cause" in error ? error.cause : undefined;
  for (const candidate of [cause, error]) {
    if (candidate && typeof candidate === "object" && "code" in candidate && typeof candidate.code === "string") return candidate.code;
  }
  return "connection failed";
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = (): void => { clearTimeout(timer); reject(new CancelledError()); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", abort); resolve(); }, ms);
    signal?.addEventListener("abort", abort, { once: true });
  });
}
