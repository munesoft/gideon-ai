import { describe, expect, it } from "vitest";
import { approvalDecisionSchema, approvalRequestSchema, IPC_CHANNELS, systemSnapshotSchema } from "../src/shared/contracts";
import { approvalConfirmationMatches } from "../src/main/capabilities/approval-confirmation";

describe("desktop contracts", () => {
  it("uses a fixed allowlisted channel", () => {
    expect(Object.values(IPC_CHANNELS)).toContain("system:get-snapshot");
    expect(Object.values(IPC_CHANNELS)).toContain("chat:event");
    expect(new Set(Object.values(IPC_CHANNELS)).size).toBe(Object.values(IPC_CHANNELS).length);
  });

  it("accepts the hardened desktop snapshot", () => {
    const result = systemSnapshotSchema.parse({
      appVersion: "0.1.0",
      platform: "win32",
      capturedAt: new Date().toISOString(),
      security: { contextIsolation: true, nodeIntegration: false, sandbox: true },
      runtime: {
        state: "ready",
        frameworkVersion: "3.3.4",
        providerCount: 21,
        detail: "ready",
      },
      database: { state: "healthy", notice: null, hasRecoveryArtifact: false },
    });

    expect(result.runtime.providerCount).toBe(21);
  });

  it("rejects a renderer with Node integration", () => {
    expect(() => systemSnapshotSchema.parse({
      appVersion: "0.1.0",
      platform: "win32",
      capturedAt: new Date().toISOString(),
      security: { contextIsolation: true, nodeIntegration: true, sandbox: true },
      runtime: { state: "ready", frameworkVersion: "3.3.4", providerCount: 21, detail: "ready" },
      database: { state: "healthy", notice: null, hasRecoveryArtifact: false },
    })).toThrow();
  });

  it("requires exact typed confirmation for high-risk approvals", () => {
    const id = crypto.randomUUID();
    expect(approvalRequestSchema.parse({
      id, toolName: "delete_workspace_path", risk: "high", summary: "Delete src", relativePath: "src",
      diff: "- src", confirmationPhrase: "src",
    }).risk).toBe("high");
    expect(approvalDecisionSchema.parse({ approvalId: id, decision: "approve", confirmation: "src" }).confirmation).toBe("src");
    expect(approvalConfirmationMatches("src", "src")).toBe(true);
    expect(approvalConfirmationMatches("src", "SRC")).toBe(false);
    expect(approvalConfirmationMatches("src", undefined)).toBe(false);
  });
});
