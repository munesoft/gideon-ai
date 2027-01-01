import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { app } from "electron";

export type MainFailureKind = "uncaught-exception" | "unhandled-rejection";

export type MainRecoveryState = {
  schemaVersion: 1;
  incidentId: string;
  kind: MainFailureKind;
  occurredAt: string;
  attempt: number;
};

export class MainRecoveryJournal {
  constructor(
    private readonly path: string,
    private readonly maxAttempts = 3,
    private readonly windowMs = 60_000,
  ) {}

  record(kind: MainFailureKind, now = new Date()): MainRecoveryState {
    const previous = this.read();
    const previousTime = previous ? Date.parse(previous.occurredAt) : 0;
    const attempt = previous && now.getTime() - previousTime <= this.windowMs ? previous.attempt + 1 : 1;
    const state: MainRecoveryState = {
      schemaVersion: 1,
      incidentId: `MAIN-${randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`,
      kind,
      occurredAt: now.toISOString(),
      attempt,
    };
    const temporary = `${this.path}.tmp`;
    writeFileSync(temporary, JSON.stringify(state), { encoding: "utf8", mode: 0o600 });
    renameSync(temporary, this.path);
    return state;
  }

  read(): MainRecoveryState | null {
    try {
      const value: unknown = JSON.parse(readFileSync(this.path, "utf8"));
      if (!value || typeof value !== "object") return null;
      const candidate = value as Partial<MainRecoveryState>;
      if (candidate.schemaVersion !== 1 || typeof candidate.incidentId !== "string"
        || (candidate.kind !== "uncaught-exception" && candidate.kind !== "unhandled-rejection")
        || typeof candidate.occurredAt !== "string" || typeof candidate.attempt !== "number") return null;
      return candidate as MainRecoveryState;
    } catch {
      return null;
    }
  }

  shouldRelaunch(state: MainRecoveryState): boolean {
    return state.attempt <= this.maxAttempts;
  }

  markHealthy(): void {
    if (existsSync(this.path)) rmSync(this.path, { force: true });
    if (existsSync(`${this.path}.tmp`)) rmSync(`${this.path}.tmp`, { force: true });
  }
}

export function installMainProcessRecovery(journal: MainRecoveryJournal): {
  markHealthy(): void;
  markShuttingDown(): void;
  dispose(): void;
} {
  let handlingFatal = false;
  let shuttingDown = false;

  const recover = (kind: MainFailureKind): void => {
    if (handlingFatal || shuttingDown) return;
    handlingFatal = true;
    let shouldRelaunch: boolean;
    try {
      const state = journal.record(kind);
      shouldRelaunch = journal.shouldRelaunch(state);
    } catch {
      shouldRelaunch = false;
    }
    if (shouldRelaunch) app.relaunch();
    app.exit(1);
  };
  const diagnostic = (value: unknown): void => { if (process.env.GIDEON_SAFE_DIAGNOSTICS === "1") console.error(value); };
  const onException = (_error: Error): void => { diagnostic(_error); recover("uncaught-exception"); };
  const onRejection = (_reason: unknown): void => { diagnostic(_reason); recover("unhandled-rejection"); };
  process.prependListener("uncaughtException", onException);
  process.prependListener("unhandledRejection", onRejection);

  return {
    markHealthy: () => journal.markHealthy(),
    markShuttingDown: () => { shuttingDown = true; },
    dispose: () => {
      process.removeListener("uncaughtException", onException);
      process.removeListener("unhandledRejection", onRejection);
    },
  };
}
