import { z } from "zod";

export const deploymentModeSchema = z.enum(["local-only", "personal-sync", "team"]);

export const accountSchema = z.object({
  id: z.uuid(),
  email: z.email().max(200),
  displayName: z.string().trim().min(1).max(120),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const createAccountSchema = z.object({
  email: z.email().max(200),
  displayName: z.string().trim().min(1).max(120),
  passphrase: z.string().min(10).max(200),
});

export const teamRoleSchema = z.enum(["owner", "admin", "member", "viewer"]);
export const teamActionSchema = z.enum(["read", "run-mission", "approve-action", "manage-workspace", "manage-policy", "manage-members"]);

export const quotaLimitsSchema = z.object({
  tokensPerDay: z.number().int().min(0).max(100_000_000).default(0),
  costUsdPerDay: z.number().min(0).max(10_000).default(0),
  missionsPerDay: z.number().int().min(0).max(10_000).default(0),
});

export const quotaUsageSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  tokens: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative(),
  missions: z.number().int().nonnegative(),
});

export const orgPolicySchema = z.object({
  allowedProviders: z.array(z.string().min(1).max(40)).max(20).default([]),
  localOnlyEnforced: z.boolean().default(false),
  approvalPolicy: z.enum(["always", "sensitive"]).default("sensitive"),
  memoryConsentRequired: z.boolean().default(true),
  auditRetentionDays: z.number().int().min(7).max(3_650).default(365),
  legalHold: z.boolean().default(false),
  quotas: quotaLimitsSchema.default({ tokensPerDay: 0, costUsdPerDay: 0, missionsPerDay: 0 }),
});

export const sharedWorkspaceSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(120),
  ownerEmail: z.email().max(200),
  members: z.array(z.object({ email: z.email().max(200), role: teamRoleSchema })).max(200),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const remoteApprovalSchema = z.object({
  id: z.uuid(),
  missionId: z.uuid().nullable(),
  summary: z.string().min(1).max(500),
  risk: z.enum(["medium", "high"]),
  state: z.enum(["pending", "approved", "denied", "expired"]),
  requestedAt: z.iso.datetime(),
  decidedAt: z.iso.datetime().nullable(),
  expiresAt: z.iso.datetime(),
});

export const auditEntrySchema = z.object({
  id: z.uuid(),
  category: z.enum(["approval", "deletion", "policy", "account", "data", "extension"]),
  action: z.string().min(1).max(160),
  detail: z.string().max(1_000),
  actorEmail: z.string().max(200).nullable(),
  createdAt: z.iso.datetime(),
});

export const teamStateSchema = z.object({
  mode: deploymentModeSchema,
  account: accountSchema.nullable(),
  policy: orgPolicySchema,
  quotaUsage: quotaUsageSchema,
  sharedWorkspaces: z.array(sharedWorkspaceSchema).max(100),
  pendingRemoteApprovals: z.number().int().nonnegative(),
});

export const syncEnvelopeSchema = z.object({
  format: z.literal("gideon-sync"),
  version: z.literal(1),
  scope: z.enum(["conversations", "settings", "full"]),
  kdf: z.literal("scrypt"),
  salt: z.string().min(1).max(200),
  iv: z.string().min(1).max(100),
  authTag: z.string().min(1).max(100),
  ciphertext: z.string().min(1).max(50_000_000),
  createdAt: z.iso.datetime(),
});

export const setModeInputSchema = z.object({ mode: deploymentModeSchema });
export const savePolicyInputSchema = orgPolicySchema.partial();
export const passphraseInputSchema = z.object({ passphrase: z.string().min(10).max(200) });
export const syncExportInputSchema = passphraseInputSchema.extend({ scope: syncEnvelopeSchema.shape.scope.default("full") });
export const shareWorkspaceInputSchema = z.object({ name: sharedWorkspaceSchema.shape.name });
export const workspaceMemberInputSchema = z.object({
  workspaceId: z.uuid(),
  email: z.email().max(200),
  role: teamRoleSchema,
  action: z.enum(["upsert", "remove"]).default("upsert"),
});
export const remoteApprovalDecisionSchema = z.object({ id: z.uuid(), decision: z.enum(["approve", "deny"]) });
export const createRemoteApprovalSchema = z.object({
  missionId: z.uuid().nullable().default(null),
  summary: remoteApprovalSchema.shape.summary,
  risk: remoteApprovalSchema.shape.risk,
  ttlMinutes: z.number().int().min(5).max(10_080).default(1_440),
});
export const selectiveDeleteSchema = z.object({
  category: z.enum(["conversations", "missions", "workflows", "memories", "receipts", "traces", "providers", "extensions"]),
});
export const deleteAllDataSchema = z.object({ confirmation: z.literal("DELETE ALL GIDEON DATA") });

export type DeploymentMode = z.infer<typeof deploymentModeSchema>;
export type Account = z.infer<typeof accountSchema>;
export type CreateAccountInput = z.infer<typeof createAccountSchema>;
export type TeamRole = z.infer<typeof teamRoleSchema>;
export type TeamAction = z.infer<typeof teamActionSchema>;
export type OrgPolicy = z.infer<typeof orgPolicySchema>;
export type QuotaUsage = z.infer<typeof quotaUsageSchema>;
export type SharedWorkspace = z.infer<typeof sharedWorkspaceSchema>;
export type RemoteApproval = z.infer<typeof remoteApprovalSchema>;
export type AuditEntry = z.infer<typeof auditEntrySchema>;
export type TeamState = z.infer<typeof teamStateSchema>;
export type SyncEnvelope = z.infer<typeof syncEnvelopeSchema>;
export type SelectiveDeleteInput = z.infer<typeof selectiveDeleteSchema>;
export type WorkspaceMemberInput = z.infer<typeof workspaceMemberInputSchema>;
export type CreateRemoteApprovalInput = z.infer<typeof createRemoteApprovalSchema>;
