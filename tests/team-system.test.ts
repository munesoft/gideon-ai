import { afterEach, describe, expect, it } from "vitest";
import { GideonDatabase } from "../src/main/data/database";
import { canPerform, TeamService } from "../src/main/teams/team-service";

let database: GideonDatabase | null = null;
const service = (): TeamService => { database = new GideonDatabase(":memory:"); return new TeamService(database.connection); };
afterEach(() => { database?.close(); database = null; });

const account = { email: "owner@team.dev", displayName: "Owner", passphrase: "a-long-sync-passphrase" };

describe("deployment modes", () => {
  it("defaults to local-only and requires an account for sync and team modes", () => {
    const team = service();
    expect(team.state().mode).toBe("local-only");
    expect(() => team.setMode("personal-sync")).toThrow(/account/i);
    expect(() => team.setMode("team")).toThrow(/account/i);
    team.createAccount(account);
    expect(team.setMode("team").mode).toBe("team");
    expect(team.setMode("local-only").mode).toBe("local-only");
  });
  it("returns to local-only when the account is deleted", () => {
    const team = service();
    team.createAccount(account);
    team.setMode("personal-sync");
    team.deleteAccount();
    expect(team.state().mode).toBe("local-only");
    expect(team.account()).toBeNull();
  });
});

describe("end-to-end encrypted sync", () => {
  it("round-trips an envelope and rejects wrong passphrases and tampering", () => {
    const team = service();
    team.createAccount(account);
    const envelope = team.encryptSyncEnvelope("full", { hello: "world" }, account.passphrase);
    expect(envelope.ciphertext).not.toContain("world");
    expect(team.decryptSyncEnvelope(envelope, account.passphrase).payload).toEqual({ hello: "world" });
    expect(() => team.decryptSyncEnvelope(envelope, "another-wrong-passphrase")).toThrow(/passphrase/i);
    const tampered = { ...envelope, ciphertext: Buffer.from("tampered-bytes-here").toString("base64") };
    expect(() => team.decryptSyncEnvelope(tampered, account.passphrase)).toThrow(/authentication/i);
  });
  it("never stores the passphrase or derived key", () => {
    const team = service();
    team.createAccount(account);
    const row = database!.connection.prepare("SELECT * FROM accounts").get() as Record<string, string>;
    expect(JSON.stringify(row)).not.toContain(account.passphrase);
  });
});

describe("roles and shared workspaces", () => {
  it("enforces the role capability matrix", () => {
    expect(canPerform("viewer", "read")).toBe(true);
    expect(canPerform("viewer", "run-mission")).toBe(false);
    expect(canPerform("member", "run-mission")).toBe(true);
    expect(canPerform("member", "manage-members")).toBe(false);
    expect(canPerform("admin", "manage-members")).toBe(true);
    expect(canPerform("admin", "manage-policy")).toBe(false);
    expect(canPerform("owner", "manage-policy")).toBe(true);
  });
  it("manages members with owner protection", () => {
    const team = service();
    team.createAccount(account);
    team.setMode("team");
    const workspace = team.createSharedWorkspace("Docs");
    const updated = team.upsertMember(workspace.id, "peer@team.dev", "member", "upsert");
    expect(updated.members).toHaveLength(2);
    expect(() => team.upsertMember(workspace.id, "peer@team.dev", "owner", "upsert")).toThrow(/ownership/i);
    expect(() => team.upsertMember(workspace.id, account.email, "member", "remove")).toThrow(/owner/i);
    expect(team.upsertMember(workspace.id, "peer@team.dev", "member", "remove").members).toHaveLength(1);
  });
  it("requires team mode for shared workspaces", () => {
    const team = service();
    team.createAccount(account);
    expect(() => team.createSharedWorkspace("Docs")).toThrow(/team mode/i);
  });
});

describe("managed provider policy and quotas", () => {
  it("restricts providers only when a policy is set", () => {
    const team = service();
    expect(() => team.assertProviderAllowed("openai")).not.toThrow();
    team.savePolicy({ allowedProviders: ["ollama", "claude"] });
    expect(() => team.assertProviderAllowed("openai")).toThrow(/policy/i);
    expect(() => team.assertProviderAllowed("claude")).not.toThrow();
    team.savePolicy({ allowedProviders: [], localOnlyEnforced: true });
    expect(() => team.assertProviderAllowed("claude")).toThrow(/local-only/i);
    expect(() => team.assertProviderAllowed("ollama")).not.toThrow();
  });
  it("enforces daily quotas and treats zero as unlimited", () => {
    const team = service();
    team.recordUsage(5_000, 1.5, 2);
    expect(() => team.assertWithinQuota("request")).not.toThrow();
    team.savePolicy({ quotas: { tokensPerDay: 4_000, costUsdPerDay: 0, missionsPerDay: 2 } });
    expect(() => team.assertWithinQuota("request")).toThrow(/token quota/i);
    team.savePolicy({ quotas: { tokensPerDay: 0, costUsdPerDay: 0, missionsPerDay: 2 } });
    expect(() => team.assertWithinQuota("request")).not.toThrow();
    expect(() => team.assertWithinQuota("mission")).toThrow(/mission quota/i);
  });
});

describe("remote approvals and audit", () => {
  it("expires pending approvals and refuses double decisions", () => {
    const team = service();
    const approval = team.createRemoteApproval({ missionId: null, summary: "Publish release", risk: "high", ttlMinutes: 5 });
    expect(approval.state).toBe("pending");
    const decided = team.decideRemoteApproval(approval.id, "approve");
    expect(decided.state).toBe("approved");
    expect(() => team.decideRemoteApproval(approval.id, "deny")).toThrow(/already/i);
    database!.connection.prepare("UPDATE remote_approvals SET state='pending', expires_at=?").run(new Date(Date.now() - 1_000).toISOString());
    expect(team.listRemoteApprovals()[0]?.state).toBe("expired");
  });
  it("keeps an audit trail, honors retention, and never purges under legal hold", () => {
    const team = service();
    team.savePolicy({ auditRetentionDays: 7 });
    database!.connection.prepare("INSERT INTO audit_log VALUES (?,?,?,?,?,?)")
      .run(crypto.randomUUID(), "data", "old-entry", "Should purge", null, new Date(Date.now() - 30 * 86_400_000).toISOString());
    team.audit("data", "new-entry", "Recent action");
    expect(team.listAudit().some((entry) => entry.action === "old-entry")).toBe(false);
    team.savePolicy({ legalHold: true });
    database!.connection.prepare("INSERT INTO audit_log VALUES (?,?,?,?,?,?)")
      .run(crypto.randomUUID(), "data", "held-entry", "Must survive under legal hold", null, new Date(Date.now() - 30 * 86_400_000).toISOString());
    team.audit("data", "another-entry", "Recent action");
    expect(team.listAudit(10_000).some((entry) => entry.action === "held-entry")).toBe(true);
    const exported = JSON.parse(team.exportAudit()) as { format: string; legalHold: boolean };
    expect(exported.format).toBe("gideon-audit");
    expect(exported.legalHold).toBe(true);
  });
});
