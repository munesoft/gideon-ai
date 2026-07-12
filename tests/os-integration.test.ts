import { describe, expect, it } from "vitest";
import { lensActionSchema, systemEventSchema } from "../src/shared/extension-contracts";
import {
  buildJumpListTasks, describeShutdownActivity, lensShortcutFallbacks, normalizeShortcut, parseDeepLink, shouldConfirmShutdown,
} from "../src/main/os-integration-policy";

const id = "0b7b0f66-3f0e-4a54-9a3a-1c2d3e4f5a6b";

describe("deep-link validation", () => {
  it("accepts only well-formed gideon://open links", () => {
    expect(parseDeepLink(`gideon://open/conversation/${id}`)).toEqual({ target: "conversation", id });
    expect(parseDeepLink(`gideon://open/mission/${id.toUpperCase()}`)).toEqual({ target: "mission", id });
    expect(parseDeepLink(`gideon://open/approval/${id}/`)).toEqual({ target: "approval", id });
  });
  it("rejects malformed, oversized, or hostile links", () => {
    expect(parseDeepLink("gideon://open/conversation/not-a-uuid")).toBeNull();
    expect(parseDeepLink(`gideon://open/settings/${id}`)).toBeNull();
    expect(parseDeepLink(`gideon://open/conversation/${id}/../../etc`)).toBeNull();
    expect(parseDeepLink(`https://open/conversation/${id}`)).toBeNull();
    expect(parseDeepLink("javascript:alert(1)")).toBeNull();
    expect(parseDeepLink(`gideon://open/conversation/${id}?x=${"a".repeat(300)}`)).toBeNull();
  });
});

describe("lens shortcut customization", () => {
  it("normalizes valid modifier chords", () => {
    expect(normalizeShortcut("alt+space")).toBe("Alt+Space");
    expect(normalizeShortcut("Ctrl+Shift+G")).toBe("Ctrl+Shift+G");
    expect(normalizeShortcut("CommandOrControl+F12")).toBe("CommandOrControl+F12");
  });
  it("rejects chords without modifiers, unknown keys, and duplicates", () => {
    expect(normalizeShortcut("Space")).toBeNull();
    expect(normalizeShortcut("Alt+")).toBeNull();
    expect(normalizeShortcut("Alt+Alt+G")).toBeNull();
    expect(normalizeShortcut("Alt+NotAKey")).toBeNull();
    expect(normalizeShortcut("Alt+Ctrl+Shift+Super+G")).toBeNull();
  });
  it("keeps a non-empty conflict fallback list headed by the default", () => {
    expect(lensShortcutFallbacks[0]).toBe("Alt+Space");
    expect(new Set(lensShortcutFallbacks).size).toBe(lensShortcutFallbacks.length);
  });
});

describe("jump list and shutdown policy", () => {
  it("exposes the Windows jump-list tasks", () => {
    const tasks = buildJumpListTasks();
    expect(tasks.map((task) => task.args)).toEqual(["--new-conversation", "--open-lens", "--open-missions"]);
  });
  it("requires confirmation only while work is active", () => {
    expect(shouldConfirmShutdown({ runningMissions: 0, activeWorkflowRuns: 0, pendingApprovals: 0 })).toBe(false);
    expect(shouldConfirmShutdown({ runningMissions: 1, activeWorkflowRuns: 0, pendingApprovals: 0 })).toBe(true);
    expect(shouldConfirmShutdown({ runningMissions: 0, activeWorkflowRuns: 2, pendingApprovals: 0 })).toBe(true);
    expect(shouldConfirmShutdown({ runningMissions: 0, activeWorkflowRuns: 0, pendingApprovals: 1 })).toBe(true);
    expect(describeShutdownActivity({ runningMissions: 2, activeWorkflowRuns: 1, pendingApprovals: 0 }))
      .toBe("2 running missions, 1 active automation run");
  });
});

describe("system event contracts", () => {
  it("validates lens actions and system events", () => {
    expect(lensActionSchema.parse({ kind: "ask", text: "Summarize this" }).kind).toBe("ask");
    expect(() => lensActionSchema.parse({ kind: "delete-files", text: "" })).toThrow();
    expect(systemEventSchema.safeParse({ type: "deep-link", target: "mission", id }).success).toBe(true);
    expect(systemEventSchema.safeParse({ type: "lens-action", kind: "attach-clipboard", text: "", attachmentName: "clipboard.txt", attachmentContent: "notes" }).success).toBe(true);
    expect(systemEventSchema.safeParse({ type: "shortcut-conflict", requested: "Alt+Space", registered: null }).success).toBe(true);
    expect(systemEventSchema.safeParse({ type: "deep-link", target: "mission", id: "../escape" }).success).toBe(false);
  });
});
