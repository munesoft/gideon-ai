import { redactSensitiveText } from "../../main/security/trace-redaction";

export type ProviderErrorKind =
  | "auth" | "billing" | "permission" | "not-found" | "rate-limit" | "overloaded" | "server"
  | "invalid-request" | "context-length" | "timeout" | "network" | "protocol";

const guidance: Record<ProviderErrorKind, string> = {
  auth: "rejected the API key. Check or replace it in Settings.",
  billing: "reported a billing or credit problem. Check the balance on your provider account.",
  permission: "does not allow this account or region to use that model or feature.",
  "not-found": "could not find that model or endpoint. Check the model name and base URL in Settings.",
  "rate-limit": "is rate limiting this account. Wait a moment and try again.",
  overloaded: "is overloaded right now. Try again shortly.",
  server: "had an internal error. Try again shortly.",
  "invalid-request": "rejected the request.",
  "context-length": "says the conversation is too long for this model. Start a new conversation or choose a model with a larger context.",
  timeout: "stopped responding before the timeout. Try again, or raise the timeout in Settings.",
  network: "could not be reached. Check your connection, or that the local server is running.",
  protocol: "sent a response Gideon could not read. Check that the base URL points to a compatible API.",
};

/** Kinds that another configured provider, or a later retry, could plausibly fix. */
const availabilityKinds = new Set<ProviderErrorKind>(["auth", "billing", "permission", "not-found", "rate-limit", "overloaded", "server", "timeout", "network"]);

export class ProviderError extends Error {
  readonly retryAfterMs?: number;
  constructor(readonly kind: ProviderErrorKind, provider: string, detail = "", options: { status?: number; retryAfterMs?: number } = {}) {
    super(`${provider} ${guidance[kind]}${detail ? ` Details: ${detail}` : ""}`);
    this.name = "ProviderError";
    this.status = options.status;
    this.retryAfterMs = options.retryAfterMs;
  }
  readonly status?: number;
  get retryable(): boolean { return ["rate-limit", "overloaded", "server", "timeout", "network"].includes(this.kind); }
  get availability(): boolean { return availabilityKinds.has(this.kind); }
}

/** Removes the configured key and anything that looks like a credential before text can reach the UI or logs. */
export function safeDetail(value: string, apiKey: string): string {
  const withoutKey = apiKey.length >= 6 ? value.split(apiKey).join("[REDACTED]") : value;
  return redactSensitiveText(withoutKey.replace(/\s+/g, " ").trim(), 400);
}

export function classifyError(status: number, message: string, code = ""): ProviderErrorKind {
  const text = `${code} ${message}`.toLowerCase();
  if (status === 402 || /insufficient_quota|credit balance|billing|insufficient credits|insufficient balance/.test(text)) return "billing";
  if (/context[_ ]length|maximum context|context window|too many tokens|prompt is too long|exceeds? the (?:model'?s )?(?:maximum|context)/.test(text)) return "context-length";
  if (status === 401 || /invalid[_ ]api[_ ]key|api key not valid|authentication_error/.test(text)) return "auth";
  if (status === 403) return "permission";
  if (status === 404 || /model_not_found/.test(text)) return "not-found";
  if (status === 408 || status === 504 || /gateway_timeout/.test(text)) return "timeout";
  if (status === 429 || /rate_limit|resource_exhausted/.test(text)) return "rate-limit";
  if (status === 503 || status === 529 || /overloaded/.test(text)) return "overloaded";
  if (status >= 500 || /server_error|internal/.test(code.toLowerCase())) return "server";
  return "invalid-request";
}

/** Reads the error shapes used across vendors: {error:{message,code|type}}, {error:"..."}, {message}, {detail}. */
export function readErrorBody(body: string): { message: string; code: string } {
  try {
    const parsed = JSON.parse(body) as unknown;
    const root = Array.isArray(parsed) ? parsed[0] as unknown : parsed;
    return readErrorObject(root);
  } catch {
    return { message: /<html|<!doctype/i.test(body) ? "The server returned a web page instead of an API response." : body.slice(0, 400), code: "" };
  }
}

export function readErrorObject(value: unknown): { message: string; code: string } {
  if (typeof value === "string") return { message: value, code: "" };
  if (!value || typeof value !== "object") return { message: "", code: "" };
  const record = value as Record<string, unknown>;
  if (record.error) return typeof record.error === "string" ? { message: record.error, code: "" } : readErrorObject(record.error);
  const message = record.message ?? record.detail ?? "";
  const code = [record.code, record.type, record.status].filter((item) => typeof item === "string" || typeof item === "number").join(" ");
  return { message: typeof message === "string" ? message : JSON.stringify(message), code };
}
