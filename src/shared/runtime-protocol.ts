import { z } from "zod";
import { messageSchema, providerNameSchema } from "./contracts";

export const runtimeChatRequestSchema = z.object({
  type: z.literal("chat"),
  requestId: z.uuid(),
  provider: z.object({
    name: providerNameSchema,
    model: z.string().min(1),
    apiKey: z.string(),
    temperature: z.number().min(0).max(2),
    maxTokens: z.number().int().min(64).max(32_000),
    timeoutMs: z.number().int().min(5_000).max(300_000),
  }),
  messages: z.array(messageSchema.pick({ role: true, content: true })).min(1).max(200),
  mode: z.enum(["ask", "act"]),
  systemInstruction: z.string().max(8_000).optional(),
  workspace: z.object({ path: z.string().min(1), name: z.string().min(1) }).optional(),
});

export const runtimeProviderTestRequestSchema = z.object({
  type: z.literal("provider-test"),
  requestId: z.uuid(),
  provider: z.object({
    name: providerNameSchema,
    model: z.string().min(1),
    apiKey: z.string(),
    temperature: z.number().min(0).max(2).default(0),
    maxTokens: z.number().int().min(64).max(32_000).default(64),
    timeoutMs: z.number().int().min(5_000).max(300_000).default(20_000),
  }),
});

export const runtimeCancelRequestSchema = z.object({
  type: z.literal("cancel"),
  requestId: z.uuid(),
});

export const runtimeApprovalDecisionSchema = z.object({
  type: z.literal("approval-decision"),
  approvalId: z.uuid(),
  approved: z.boolean(),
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
  z.object({ type: z.literal("failed"), requestId: z.uuid(), error: z.string() }),
  z.object({ type: z.literal("provider-tested"), requestId: z.uuid() }),
  z.object({ type: z.literal("provider-test-failed"), requestId: z.uuid() }),
  z.object({
    type: z.literal("approval-request"), requestId: z.uuid(), approvalId: z.uuid(),
    toolName: z.string(), args: z.record(z.string(), z.unknown()),
  }),
  z.object({
    type: z.literal("tool-execute"), requestId: z.uuid(), toolCallId: z.uuid(),
    toolName: z.string(), args: z.record(z.string(), z.unknown()),
  }),
]);

export type RuntimeChatRequest = z.infer<typeof runtimeChatRequestSchema>;
export type RuntimeProviderTestRequest = z.infer<typeof runtimeProviderTestRequestSchema>;
export type RuntimeRequest = z.infer<typeof runtimeRequestSchema>;
export type RuntimeEvent = z.infer<typeof runtimeEventSchema>;
