import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MainRecoveryJournal } from "../src/main/recovery/main-process-recovery";
import { RestartPolicy } from "../src/main/runtime/recovery-policy";

let temporaryDirectory = "";

afterEach(() => {
  if (temporaryDirectory.startsWith(join(tmpdir(), "gideon-recovery-test-"))) {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
  temporaryDirectory = "";
});

describe("bounded restart policy", () => {
  it("uses increasing delays and eventually stops", () => {
    const policy = new RestartPolicy(3, 60_000, [10, 20, 30]);
    expect(policy.next(1_000)).toEqual({ exhausted: false, attempt: 1, retryInMs: 10 });
    expect(policy.next(1_100)).toEqual({ exhausted: false, attempt: 2, retryInMs: 20 });
    expect(policy.next(1_200)).toEqual({ exhausted: false, attempt: 3, retryInMs: 30 });
    expect(policy.next(1_300)).toEqual({ exhausted: true, attempt: 4, retryInMs: 0 });
  });

  it("resets after a healthy run or a new time window", () => {
    const policy = new RestartPolicy(2, 100, [10, 20]);
    policy.next(1_000);
    policy.markHealthy();
    expect(policy.next(1_010)).toMatchObject({ attempt: 1 });
    expect(policy.next(2_000)).toMatchObject({ attempt: 1 });
  });
});

describe("main recovery journal", () => {
  it("persists safe attempt state and limits relaunch loops", () => {
    temporaryDirectory = mkdtempSync(join(tmpdir(), "gideon-recovery-test-"));
    const journal = new MainRecoveryJournal(join(temporaryDirectory, "recovery.json"), 2, 60_000);
    const first = journal.record("uncaught-exception", new Date("2026-07-11T12:00:00.000Z"));
    const second = journal.record("unhandled-rejection", new Date("2026-07-11T12:00:01.000Z"));
    const third = journal.record("uncaught-exception", new Date("2026-07-11T12:00:02.000Z"));
    expect(first.attempt).toBe(1);
    expect(second.attempt).toBe(2);
    expect(journal.shouldRelaunch(second)).toBe(true);
    expect(journal.shouldRelaunch(third)).toBe(false);
    expect(Object.keys(third).sort()).toEqual(["attempt", "incidentId", "kind", "occurredAt", "schemaVersion"]);
  });

  it("recovers from corrupt state and clears after stability", () => {
    temporaryDirectory = mkdtempSync(join(tmpdir(), "gideon-recovery-test-"));
    const path = join(temporaryDirectory, "recovery.json");
    writeFileSync(path, "not-json");
    const journal = new MainRecoveryJournal(path);
    expect(journal.read()).toBeNull();
    expect(journal.record("uncaught-exception").attempt).toBe(1);
    journal.markHealthy();
    expect(journal.read()).toBeNull();
  });
});
