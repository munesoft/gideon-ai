import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  accountSchema, auditEntrySchema, orgPolicySchema, remoteApprovalSchema, sharedWorkspaceSchema, syncEnvelopeSchema, teamStateSchema,
  type Account, type AuditEntry, type CreateAccountInput, type CreateRemoteApprovalInput, type DeploymentMode, type OrgPolicy,
  type QuotaUsage, type RemoteApproval, type SharedWorkspace, type SyncEnvelope, type TeamAction, type TeamRole, type TeamState,
} from "@shared/team-contracts";

const json = (value: unknown): string => JSON.stringify(value);
const now = (): string => new Date().toISOString();
const today = (): string => new Date().toISOString().slice(0, 10);

/** Role capability matrix. Local-only mode never consults it; it only constrains team features. */
export function canPerform(role: TeamRole, action: TeamAction): boolean {
  const matrix: Record<TeamRole, TeamAction[]> = {
    owner: ["read", "run-mission", "approve-action", "manage-workspace", "manage-policy", "manage-members"],
    admin: ["read", "run-mission", "approve-action", "manage-workspace", "manage-members"],
    member: ["read", "run-mission"],
    viewer: ["read"],
  };
  return matrix[role].includes(action);
}

/**
 * Local-first team layer. Everything here works without any cloud dependency: the account is a
 * local record whose passphrase derives the end-to-end encryption key for sync envelopes, so
 * plaintext user data never leaves the machine. A future cloud transport moves only envelopes.
 * Team and cloud features stay optional and can only tighten — never weaken — local security.
 */
export class TeamService {
  constructor(private readonly db: DatabaseSync) {}

  state(): TeamState {
    return teamStateSchema.parse({
      mode: this.mode(), account: this.account(), policy: this.policy(), quotaUsage: this.quotaUsage(),
      sharedWorkspaces: this.listSharedWorkspaces(),
      pendingRemoteApprovals: this.listRemoteApprovals().filter((approval) => approval.state === "pending").length,
    });
  }

  mode(): DeploymentMode {
    const row = this.db.prepare("SELECT value_json FROM app_settings WHERE key='deployment-mode'").get() as { value_json: string } | undefined;
    if (!row) return "local-only";
    try { return (JSON.parse(row.value_json) as { mode?: DeploymentMode }).mode ?? "local-only"; } catch { return "local-only"; }
  }

  setMode(mode: DeploymentMode): TeamState {
    if (mode !== "local-only" && !this.account()) throw new Error("Personal sync and team modes require a Gideon account. Local-only mode never does.");
    this.db.prepare("INSERT INTO app_settings VALUES ('deployment-mode', ?, ?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at").run(json({ mode }), now());
    this.audit("account", "deployment-mode-changed", `Deployment mode set to ${mode}.`);
    return this.state();
  }

  account(): Account | null {
    const row = this.db.prepare("SELECT * FROM accounts LIMIT 1").get() as Record<string, unknown> | undefined;
    return row ? accountSchema.parse({ id: row.id, email: row.email, displayName: row.display_name, createdAt: row.created_at, updatedAt: row.updated_at }) : null;
  }

  createAccount(input: CreateAccountInput): Account {
    if (this.account()) throw new Error("An account already exists on this device. Delete it before creating another.");
    const salt = randomBytes(16);
    const key = scryptSync(input.passphrase, salt, 32);
    const at = now();
    this.db.prepare("INSERT INTO accounts VALUES (?,?,?,?,?,?,?)")
      .run(randomUUID(), input.email.toLowerCase(), input.displayName, salt.toString("base64"), createHash("sha256").update(key).digest("base64"), at, at);
    this.audit("account", "account-created", `Local account created for ${input.email.toLowerCase()}.`);
    return this.account()!;
  }

  deleteAccount(): void {
    const existing = this.account();
    if (!existing) throw new Error("No account exists on this device.");
    this.db.prepare("DELETE FROM accounts").run();
    this.db.prepare("DELETE FROM shared_workspaces").run();
    this.setModeQuietly("local-only");
    this.audit("account", "account-deleted", `Account ${existing.email} and its shared workspaces were removed; Gideon returned to local-only mode.`);
  }

  /** Derives and verifies the end-to-end sync key. The key never persists; only a verifier does. */
  private syncKey(passphrase: string): Buffer {
    const row = this.db.prepare("SELECT key_salt, key_verifier FROM accounts LIMIT 1").get() as { key_salt: string; key_verifier: string } | undefined;
    if (!row) throw new Error("Create an account before using encrypted sync.");
    const key = scryptSync(passphrase, Buffer.from(row.key_salt, "base64"), 32);
    const verifier = createHash("sha256").update(key).digest();
    if (!timingSafeEqual(verifier, Buffer.from(row.key_verifier, "base64"))) throw new Error("The passphrase does not match this account.");
    return key;
  }

  encryptSyncEnvelope(scope: SyncEnvelope["scope"], payload: unknown, passphrase: string): SyncEnvelope {
    const key = this.syncKey(passphrase);
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const ciphertext = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(payload), "utf8")), cipher.final()]);
    return syncEnvelopeSchema.parse({
      format: "gideon-sync", version: 1, scope, kdf: "scrypt",
      salt: (this.db.prepare("SELECT key_salt FROM accounts LIMIT 1").get() as { key_salt: string }).key_salt,
      iv: iv.toString("base64"), authTag: cipher.getAuthTag().toString("base64"),
      ciphertext: ciphertext.toString("base64"), createdAt: now(),
    });
  }

  decryptSyncEnvelope(envelope: unknown, passphrase: string): { scope: SyncEnvelope["scope"]; payload: unknown } {
    const parsed = syncEnvelopeSchema.parse(envelope);
    const key = this.syncKey(passphrase);
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(parsed.iv, "base64"));
    decipher.setAuthTag(Buffer.from(parsed.authTag, "base64"));
    let plaintext: Buffer;
    try { plaintext = Buffer.concat([decipher.update(Buffer.from(parsed.ciphertext, "base64")), decipher.final()]); }
    catch { throw new Error("The sync envelope failed authentication. It was altered or encrypted with a different passphrase."); }
    return { scope: parsed.scope, payload: JSON.parse(plaintext.toString("utf8")) as unknown };
  }

  policy(): OrgPolicy {
    const row = this.db.prepare("SELECT policy_json FROM org_policy WHERE id=1").get() as { policy_json: string } | undefined;
    if (!row) return orgPolicySchema.parse({});
    try { return orgPolicySchema.parse(JSON.parse(row.policy_json)); } catch { return orgPolicySchema.parse({}); }
  }

  savePolicy(patch: Partial<OrgPolicy>): OrgPolicy {
    const next = orgPolicySchema.parse({ ...this.policy(), ...patch });
    this.db.prepare("INSERT INTO org_policy VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET policy_json=excluded.policy_json, updated_at=excluded.updated_at").run(json(next), now());
    this.audit("policy", "policy-updated", `Organization policy updated: ${Object.keys(patch).join(", ") || "no fields"}.`);
    return next;
  }

  /** Managed provider policy: empty allowlist permits every provider; local-only enforcement restricts to local providers. */
  assertProviderAllowed(provider: string, local = provider === "ollama"): void {
    const policy = this.policy();
    if (policy.localOnlyEnforced && !local) throw new Error("Organization policy enforces local-only providers on this device.");
    if (policy.allowedProviders.length && !policy.allowedProviders.includes(provider)) throw new Error(`Organization policy does not allow the ${provider} provider.`);
  }

  quotaUsage(): QuotaUsage {
    const row = this.db.prepare("SELECT * FROM quota_usage WHERE day=?").get(today()) as Record<string, unknown> | undefined;
    return { day: today(), tokens: Number(row?.tokens ?? 0), costUsd: Number(row?.cost_usd ?? 0), missions: Number(row?.missions ?? 0) };
  }

  recordUsage(tokens: number, costUsd: number, missions = 0): void {
    this.db.prepare(`INSERT INTO quota_usage VALUES (?, ?, ?, ?)
      ON CONFLICT(day) DO UPDATE SET tokens=tokens+excluded.tokens, cost_usd=cost_usd+excluded.cost_usd, missions=missions+excluded.missions`)
      .run(today(), Math.max(0, Math.round(tokens)), Math.max(0, costUsd), Math.max(0, missions));
  }

  /** Throws when a configured daily quota is exhausted. Zero limits mean unlimited. */
  assertWithinQuota(kind: "request" | "mission"): void {
    const { quotas } = this.policy();
    const usage = this.quotaUsage();
    if (quotas.tokensPerDay > 0 && usage.tokens >= quotas.tokensPerDay) throw new Error("The daily token quota has been reached. It resets at midnight UTC.");
    if (quotas.costUsdPerDay > 0 && usage.costUsd >= quotas.costUsdPerDay) throw new Error("The daily cost quota has been reached. It resets at midnight UTC.");
    if (kind === "mission" && quotas.missionsPerDay > 0 && usage.missions >= quotas.missionsPerDay) throw new Error("The daily mission quota has been reached. It resets at midnight UTC.");
  }

  listSharedWorkspaces(): SharedWorkspace[] {
    return (this.db.prepare("SELECT * FROM shared_workspaces ORDER BY name").all() as Array<Record<string, unknown>>).map((row) => sharedWorkspaceSchema.parse({
      id: row.id, name: row.name, ownerEmail: row.owner_email,
      members: (this.db.prepare("SELECT email, role FROM shared_workspace_members WHERE workspace_id=? ORDER BY email").all(String(row.id)) as Array<{ email: string; role: TeamRole }>),
      createdAt: row.created_at, updatedAt: row.updated_at,
    }));
  }

  createSharedWorkspace(name: string): SharedWorkspace {
    if (this.mode() !== "team") throw new Error("Shared workspaces require team mode.");
    const account = this.account();
    if (!account) throw new Error("Shared workspaces require an account.");
    const id = randomUUID(), at = now();
    this.db.prepare("INSERT INTO shared_workspaces VALUES (?,?,?,?,?)").run(id, name, account.email, at, at);
    this.db.prepare("INSERT INTO shared_workspace_members VALUES (?,?,?)").run(id, account.email, "owner");
    this.audit("policy", "shared-workspace-created", `Shared workspace ${name} created.`);
    return this.listSharedWorkspaces().find((workspace) => workspace.id === id)!;
  }

  upsertMember(workspaceId: string, email: string, role: TeamRole, action: "upsert" | "remove"): SharedWorkspace {
    const workspace = this.listSharedWorkspaces().find((candidate) => candidate.id === workspaceId);
    if (!workspace) throw new Error("Shared workspace not found.");
    const actor = this.account();
    const actorRole = workspace.members.find((member) => member.email === actor?.email)?.role ?? "viewer";
    if (!canPerform(actorRole, "manage-members")) throw new Error("Only owners and admins can manage members.");
    if (action === "remove") {
      if (email === workspace.ownerEmail) throw new Error("The workspace owner cannot be removed.");
      this.db.prepare("DELETE FROM shared_workspace_members WHERE workspace_id=? AND email=?").run(workspaceId, email.toLowerCase());
    } else {
      if (role === "owner") throw new Error("Ownership cannot be granted through member management.");
      this.db.prepare("INSERT INTO shared_workspace_members VALUES (?,?,?) ON CONFLICT(workspace_id, email) DO UPDATE SET role=excluded.role").run(workspaceId, email.toLowerCase(), role);
    }
    this.db.prepare("UPDATE shared_workspaces SET updated_at=? WHERE id=?").run(now(), workspaceId);
    this.audit("policy", "shared-workspace-members-changed", `${action === "remove" ? "Removed" : "Set"} ${email.toLowerCase()} ${action === "remove" ? "from" : `as ${role} in`} ${workspace.name}.`);
    return this.listSharedWorkspaces().find((candidate) => candidate.id === workspaceId)!;
  }

  listRemoteApprovals(): RemoteApproval[] {
    this.db.prepare("UPDATE remote_approvals SET state='expired' WHERE state='pending' AND expires_at <= ?").run(now());
    return (this.db.prepare("SELECT * FROM remote_approvals ORDER BY requested_at DESC LIMIT 200").all() as Array<Record<string, unknown>>).map((row) => remoteApprovalSchema.parse({
      id: row.id, missionId: row.mission_id, summary: row.summary, risk: row.risk, state: row.state,
      requestedAt: row.requested_at, decidedAt: row.decided_at, expiresAt: row.expires_at,
    }));
  }

  createRemoteApproval(input: CreateRemoteApprovalInput): RemoteApproval {
    const id = randomUUID(), at = new Date();
    this.db.prepare("INSERT INTO remote_approvals VALUES (?,?,?,?,?,?,?,?)")
      .run(id, input.missionId, input.summary, input.risk, "pending", at.toISOString(), null, new Date(at.getTime() + input.ttlMinutes * 60_000).toISOString());
    return this.listRemoteApprovals().find((approval) => approval.id === id)!;
  }

  decideRemoteApproval(id: string, decision: "approve" | "deny"): RemoteApproval {
    const approval = this.listRemoteApprovals().find((candidate) => candidate.id === id);
    if (!approval) throw new Error("Remote approval not found.");
    if (approval.state !== "pending") throw new Error(`This approval is already ${approval.state}.`);
    this.db.prepare("UPDATE remote_approvals SET state=?, decided_at=? WHERE id=?").run(decision === "approve" ? "approved" : "denied", now(), id);
    this.audit("approval", `remote-approval-${decision === "approve" ? "approved" : "denied"}`, approval.summary);
    return this.listRemoteApprovals().find((candidate) => candidate.id === id)!;
  }

  audit(category: AuditEntry["category"], action: string, detail: string): void {
    this.db.prepare("INSERT INTO audit_log VALUES (?,?,?,?,?,?)").run(randomUUID(), category, action.slice(0, 160), detail.slice(0, 1_000), this.account()?.email ?? null, now());
    const policy = this.policy();
    // Retention never purges while a legal hold is active.
    if (!policy.legalHold) {
      this.db.prepare("DELETE FROM audit_log WHERE created_at < ?").run(new Date(Date.now() - policy.auditRetentionDays * 86_400_000).toISOString());
    }
  }

  listAudit(limit = 200): AuditEntry[] {
    return (this.db.prepare("SELECT * FROM audit_log ORDER BY created_at DESC, id LIMIT ?").all(limit) as Array<Record<string, unknown>>).map((row) => auditEntrySchema.parse({
      id: row.id, category: row.category, action: row.action, detail: row.detail, actorEmail: row.actor_email, createdAt: row.created_at,
    }));
  }

  exportAudit(): string {
    return JSON.stringify({ format: "gideon-audit", version: 1, exportedAt: now(), legalHold: this.policy().legalHold, entries: this.listAudit(10_000) }, null, 2);
  }

  private setModeQuietly(mode: DeploymentMode): void {
    this.db.prepare("INSERT INTO app_settings VALUES ('deployment-mode', ?, ?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at").run(json({ mode }), now());
  }
}
