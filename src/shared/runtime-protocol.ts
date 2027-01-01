import { z } from "zod";
import { imageAttachmentSchema, messageSchema, providerLimits, providerNameSchema } from "./contracts";

const runtimeProviderSchema = z.object({
  name: providerNameSchema,
  model: z.string().min(1),
  apiKey: z.string(),
  baseUrl: z.string().nullish(),
  temperature: z.number().min(0).max(2).nullable().default(null),
  maxTokens: z.number().int().min(providerLimits.maxTokens.min).max(providerLimits.maxTokens.max).default(1_024),
  timeoutMs: z.number().int().min(providerLimits.timeoutMs.min).max(providerLimits.timeoutMs.max).default(60_000),
});

/** Main owns the tool list. `approval` tells the runtime to ask first; main enforces it again before running anything. */
export const runtimeToolSchema = z.object({
  name: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
  description: z.string().max(4_000),
  parameters: z.record(z.string(), z.unknown()),
  approval: z.boolean(),
});

export const runtimeChatRequestSchema = z.object({
  type: z.literal("chat"),
  requestId: z.uuid(),
  provider: runtimeProviderSchema,
  messages: z.array(messageSchema.pick({ role: true, content: true }).extend({ images: z.array(imageAttachmentSchema).optional() })).min(1).max(400),
  mode: z.enum(["ask", "act"]),
  systemInstruction: z.string().max(200_000).optional(),
  tools: z.array(runtimeToolSchema).max(200).default([]),
});

export const runtimeProviderTestRequestSchema = z.object({
  type: z.literal("provider-test"),
  requestId: z.uuid(),
  provider: runtimeProviderSchema,
});

export const runtimeCancelRequestSchema = z.object({
  type: z.literal("cancel"),
  requestId: z.uuid(),
});

export const runtimeApprovalDecisionSchema = z.object({
  type: z.literal("approval-decision"),
  approvalId: z.uuid(),
  approved: z.boolean(),
  /** Why it was not approved, when that was not the user's choice. */
  reason: z.string().max(4_000).optional(),
});

export const runtimeToolResultSchema = z.object({
  type: z.literal("tool-result"),
  toolCallId: z.uuid(),
  ok: z.boolean(),
  result: z.unknown().optional(),
  error: z.string().optional(),
});

export const runtimeRequestSchema = z.discriminatedUnion("type", [
  runtimeChatRequestSchema,
  runtimeProviderTestRequestSchema,
  runtimeCancelRequestSchema,
  runtimeApprovalDecisionSchema,
  runtimeToolResultSchema,
]);

export const runtimeEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ready") }),
  z.object({ type: z.literal("started"), requestId: z.uuid() }),
  z.object({ type: z.literal("delta"), requestId: z.uuid(), content: z.string() }),
  z.object({ type: z.literal("completed"), requestId: z.uuid(), content: z.string() }),
  z.object({ type: z.literal("cancelled"), requestId: z.uuid() }),
  z.object({
    type: z.literal("failed"), requestId: z.uuid(), error: z.string(),
    /** The provider was unavailable, so another configured provider could plausibly answer. */
    availability: z.boolean().default(false),
    /** The failure is likely temporary, so it counts toward the provider's cooldown. */
    temporary: z.boolean().default(false),
  }),
  z.object({ type: z.literal("progress"), requestId: z.uuid(), step: z.number().int().positive(), phase: z.enum(["thinking", "writing", "tools"]) }),
  z.object({
    type: z.literal("usage"), requestId: z.uuid(), inputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(), costUsd: z.number().nonnegative().optional(),
  }),
  z.object({ type: z.literal("provider-tested"), requestId: z.uuid() }),
  z.object({ type: z.literal("provider-test-failed"), requestId: z.uuid(), error: z.string().optional() }),
  z.object({
    type: z.literal("approval-request"), requestId: z.uuid(), approvalId: z.uuid(),
    toolName: z.string(), args: z.record(z.string(), z.unknown()),
  }),
  z.object({
    type: z.literal("tool-execute"), requestId: z.uuid(), toolCallId: z.uuid(),
    toolName: z.string(), args: z.record(z.string(), z.unknown()),
  }),
]);

export type RuntimeTool = z.infer<typeof runtimeToolSchema>;
export type RuntimeChatRequest = z.infer<typeof runtimeChatRequestSchema>;
export type RuntimeProviderTestRequest = z.infer<typeof runtimeProviderTestRequestSchema>;
export type RuntimeRequest = z.infer<typeof runtimeRequestSchema>;
export type RuntimeEvent = z.infer<typeof runtimeEventSchema>;
