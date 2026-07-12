import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { gitPublicationPolicy, WorkspaceGit } from "../src/main/capabilities/workspace-git";

let root = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "gideon-git-test-"));
  git("init"); git("config", "user.email", "gideon@example.invalid"); git("config", "user.name", "Gideon Test");
  writeFileSync(join(root, "README.md"), "before\n"); git("add", "README.md"); git("commit", "-m", "initial");
});
afterEach(() => { if (root) rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
function git(...args: string[]): string { return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", windowsHide: true }); }

describe("scoped Git capability", () => {
  it("inspects status, diff, log, and branches without mutation", () => {
    writeFileSync(join(root, "README.md"), "after\n"); const capability = new WorkspaceGit(root);
    expect(capability.status().output).toContain("README.md");
    expect(capability.diff("README.md").output).toContain("-before");
    expect(capability.log().output).toContain("initial");
    expect(capability.branches().output).toMatch(/master|main/);
  });
  it("binds add approval to exact paths and current changes", () => {
    writeFileSync(join(root, "README.md"), "after\n"); const capability = new WorkspaceGit(root); const preview = capability.previewAdd(["README.md"]);
    writeFileSync(join(root, "README.md"), "changed again\n");
    expect(() => capability.add(["README.md"], preview.revision)).toThrow(/changed after approval/);
    expect(git("diff", "--cached")).toBe("");
  });
  it("stages and commits only after matching revision-bound previews", () => {
    writeFileSync(join(root, "README.md"), "after\n"); const capability = new WorkspaceGit(root); const add = capability.previewAdd(["README.md"]);
    capability.add(["README.md"], add.revision); const commit = capability.previewCommit("Update readme");
    const result = capability.commit("Update readme", commit.revision);
    expect(result.commit).toMatch(/^[0-9a-f]{40}$/); expect(git("log", "-1", "--pretty=%s").trim()).toBe("Update readme");
  });
  it("blocks absolute, traversal, invalid refs, multiline messages, and force-like refs", () => {
    writeFileSync(join(root, "README.md"), "after\n"); const capability = new WorkspaceGit(root);
    expect(() => capability.previewAdd(["../outside"])).toThrow(/escapes/);
    expect(() => capability.previewAdd([join(root, "README.md")])).toThrow(/relative/);
    git("add", "README.md"); expect(() => capability.previewCommit("bad\nmessage")).toThrow(/one line/);
    expect(() => capability.previewPush("origin", "../main")).toThrow(/invalid/);
  });
  it("classifies publication as high risk and blocks force, tags, and releases", () => {
    expect(gitPublicationPolicy("push")).toMatchObject({ risk: "high", enabled: true });
    for (const operation of ["force-push", "tag-publication", "release-creation"] as const) {
      expect(gitPublicationPolicy(operation)).toMatchObject({ risk: "high", enabled: false });
    }
  });
});
