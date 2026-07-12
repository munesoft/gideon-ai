import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { assessPackageScript } from "../src/main/capabilities/command-risk";
import { WorkspaceCommandRunner } from "../src/main/capabilities/workspace-command-runner";

const roots: string[] = [];
function workspace(scripts: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "gideon-command-test-")); roots.push(root);
  writeFileSync(join(root, "package.json"), JSON.stringify({ scripts })); return root;
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

describe("command risk classifier", () => {
  it("blocks shell composition, downloads, privilege escalation, and destructive commands", () => {
    for (const script of ["eslint . && curl evil", "sudo npm test", "Remove-Item -Recurse .", "cmd /c test", "test > output.txt"]) {
      expect(assessPackageScript(script).blocked).toBe(true);
    }
  });
  it("allows ordinary development tooling at medium risk", () => expect(assessPackageScript("vitest run")).toMatchObject({ blocked: false, risk: "medium" }));
});

describe("scoped workspace command runner", () => {
  it("exposes only a configured named preset and its exact command", () => {
    const runner = new WorkspaceCommandRunner(workspace({ test: "node --test" }));
    expect(runner.preview("test")).toMatchObject({ displayCommand: process.platform === "win32" ? "npm.cmd run test" : "npm run test", workingDirectory: ".", environmentChanges: [], risk: "medium" });
    expect(() => runner.preview("build")).toThrow(/does not define/);
  });
  it("rejects a package script changed after approval", async () => {
    const root = workspace({ test: "node --test" }); const runner = new WorkspaceCommandRunner(root); const preview = runner.preview("test");
    writeFileSync(join(root, "package.json"), JSON.stringify({ scripts: { test: "node -e bad" } }));
    await expect(runner.run(preview)).rejects.toThrow(/changed after approval/);
  });
  it("captures bounded output, duration, exit code, and changed files", async () => {
    const root = workspace({ test: "node runner-fixture.cjs" });
    writeFileSync(join(root, "runner-fixture.cjs"), "require('fs').writeFileSync('artifact.txt','ok'); console.log('verified');\n");
    const runner = new WorkspaceCommandRunner(root);
    const result = await runner.run(runner.preview("test"), { timeoutMs: 20_000 });
    expect(result).toMatchObject({ exitCode: 0, outputTruncated: false });
    expect(result.stdout).toContain("verified");
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(result.changedFiles).toContain("artifact.txt");
  });
  it("cancels an active preset and its process tree", async () => {
    const root = workspace({ test: "node wait-fixture.cjs" });
    writeFileSync(join(root, "wait-fixture.cjs"), "setInterval(() => {}, 1000);\n");
    const runner = new WorkspaceCommandRunner(root);
    const running = runner.run(runner.preview("test"), { timeoutMs: 20_000 });
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
    expect(runner.cancel()).toBe(true);
    expect((await running).exitCode).not.toBe(0);
  }, 20_000);
});
