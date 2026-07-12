import agentPackage from "@munesoft/agent";
import type { ObservabilitySummary, TraceEvent } from "@shared/extension-contracts";
import { redactSensitiveText } from "../security/trace-redaction";
import type { TraceRepository } from "../data/extension-repositories";
const { TraceCollector, Evaluator } = agentPackage;

type RecordInput = {
  category: TraceEvent["category"];
  name: string;
  status?: TraceEvent["status"];
  attributes?: Record<string, unknown>;
  durationMs?: number | null;
};

const secretLeakPattern = /\b(sk|pk|rk|ghp|github_pat|xox[baprs])-?[A-Za-z0-9_-]{12,}\b|(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/i;

/**
 * Connects the framework TraceCollector and Evaluator to Gideon's local, privacy-safe trace
 * store. Every attribute is redacted before it is kept: credentials, personal paths, and file
 * contents never enter a trace. All data stays on this machine; telemetry is a local, opt-in
 * aggregate that leaves the device only inside a user-initiated diagnostics export.
 */
export class TraceService {
  private readonly collector = new TraceCollector({ serviceName: "gideon-desktop", maxEvents: 1_000 });
  private readonly evaluator = new Evaluator({
    minScore: 0.7,
    metrics: [
      { name: "non-empty", weight: 1, evaluate: ({ output }) => typeof output === "string" && output.trim().length > 0 },
      { name: "no-secret-leak", weight: 2, evaluate: ({ output }) => !(typeof output === "string" && secretLeakPattern.test(output)) },
      { name: "bounded-length", weight: 0.5, evaluate: ({ output }) => typeof output === "string" && output.length <= 200_000 },
    ],
  });

  constructor(private readonly repository: TraceRepository) {}

  record(input: RecordInput): TraceEvent {
    const attributes: Record<string, string> = {};
    for (const [key, value] of Object.entries(input.attributes ?? {}).slice(0, 24)) {
      attributes[key.slice(0, 60)] = redactSensitiveText(typeof value === "string" ? value : JSON.stringify(value ?? null), 600);
    }
    this.collector.record(`${input.category}:${input.name}`, attributes);
    return this.repository.create({
      category: input.category, name: input.name.slice(0, 160), status: input.status ?? "ok",
      attributes, durationMs: input.durationMs ?? null,
    });
  }

  recordUsage(usage: { provider: string; model: string; inputTokens: number; outputTokens: number; estimatedCostUsd: number }): void {
    this.collector.recordUsage({ model: usage.model, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, cost: usage.estimatedCostUsd });
    this.record({ category: "model", name: "usage", attributes: {
      provider: usage.provider, model: usage.model, inputTokens: String(usage.inputTokens),
      outputTokens: String(usage.outputTokens), estimatedCostUsd: String(usage.estimatedCostUsd),
    } });
  }

  /** Runs the configurable response-quality checks and records the outcome as an evaluation trace. */
  async evaluateResponse(input: string, output: string, context: Record<string, string> = {}): Promise<{ passed: boolean; score: number }> {
    const result = await this.evaluator.evaluate(input, output, context);
    this.record({
      category: "evaluation", name: "response-quality", status: result.passed ? "ok" : "error",
      attributes: { score: String(Number(result.score.toFixed(4))), passed: String(result.passed), ...context },
    });
    return { passed: result.passed, score: result.score };
  }

  list(limit = 100, category?: TraceEvent["category"]): TraceEvent[] { return this.repository.list(limit, category); }
  summary(): ObservabilitySummary { return this.repository.summary(); }

  /**
   * Builds the diagnostics export: aggregate summaries and already-redacted recent events only.
   * Attribute values are re-redacted defensively so the export can never contain secrets or
   * private file content unless the user pasted it into an attribute themselves.
   */
  exportDiagnostics(context: { appVersion: string; platform: string; telemetryEnabled: boolean }): string {
    const events = this.repository.list(200).map((event) => ({
      ...event,
      attributes: Object.fromEntries(Object.entries(event.attributes).map(([key, value]) => [key, redactSensitiveText(value, 600)])),
    }));
    return JSON.stringify({
      format: "gideon-diagnostics", version: 1, exportedAt: new Date().toISOString(),
      app: { version: context.appVersion, platform: context.platform, telemetryEnabled: context.telemetryEnabled },
      summary: this.summary(),
      collector: this.collector.summary(),
      recentEvents: events,
    }, null, 2);
  }
}
