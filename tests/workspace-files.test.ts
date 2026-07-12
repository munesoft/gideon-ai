import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WorkspaceFiles } from "../src/main/capabilities/workspace-files";

let root = "";
let workspace: WorkspaceFiles;
let recoveryRoot = "";
let outsideRoot = "";

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "gideon-workspace-test-"));
  recoveryRoot = mkdtempSync(join(tmpdir(), "gideon-recovery-test-"));
  outsideRoot = mkdtempSync(join(tmpdir(), "gideon-outside-test-"));
  mkdirSync(join(root, "src"));
  mkdirSync(join(root, "node_modules"));
  writeFileSync(join(root, "README.md"), "# Before\n");
  writeFileSync(join(root, "src", "index.ts"), "export const ready = true;\n");
  writeFileSync(join(root, "node_modules", "ignored.js"), "ignored");
  workspace = new WorkspaceFiles(root, recoveryRoot);
});

afterEach(() => {
  const temporaryRoot = tmpdir();
  if (root.startsWith(join(temporaryRoot, "gideon-workspace-test-"))) rmSync(root, { recursive: true, force: true });
  if (recoveryRoot.startsWith(join(temporaryRoot, "gideon-recovery-test-"))) rmSync(recoveryRoot, { recursive: true, force: true });
  if (outsideRoot.startsWith(join(temporaryRoot, "gideon-outside-test-"))) rmSync(outsideRoot, { recursive: true, force: true });
});

describe("workspace file capability", () => {
  it("lists files while excluding dependency and repository internals", () => {
    const result = workspace.listFiles();
    expect(result.files).toContain("README.md");
    expect(result.files).toContain("src/index.ts");
    expect(result.files).not.toContain("node_modules/ignored.js");
  });

  it("reads bounded text files", () => {
    expect(workspace.readFile("README.md").content).toBe("# Before\n");
  });

  it("blocks traversal and absolute paths", () => {
    expect(() => workspace.readFile("../outside.txt")).toThrow(/escapes/);
    expect(() => workspace.readFile(join(root, "README.md"))).toThrow(/relative/);
  });

  it("blocks reads and writes through symbolic-link or junction escapes", () => {
    writeFileSync(join(outsideRoot, "secret.txt"), "outside");
    symlinkSync(outsideRoot, join(root, "linked"), process.platform === "win32" ? "junction" : "dir");
    expect(() => workspace.readFile("linked/secret.txt")).toThrow(/escapes/);
    expect(() => workspace.previewWrite("linked/secret.txt", "overwrite")).toThrow(/escapes/);
    expect(readFileSync(join(outsideRoot, "secret.txt"), "utf8")).toBe("outside");
  });

  it("previews a diff before performing an atomic write", () => {
    const preview = workspace.previewWrite("README.md", "# After\n");
    expect(preview.diff).toContain("-# Before");
    expect(preview.diff).toContain("+# After");
    expect(workspace.readFile("README.md").content).toBe("# Before\n");
    workspace.writeFile("README.md", "# After\n", preview.revision);
    expect(workspace.readFile("README.md").content).toBe("# After\n");
  });

  it("rejects a stale approved write without overwriting newer content", () => {
    const preview = workspace.previewWrite("README.md", "# Proposed\n");
    writeFileSync(join(root, "README.md"), "# Changed elsewhere\n");
    expect(() => workspace.writeFile("README.md", "# Proposed\n", preview.revision)).toThrow(/changed after approval/);
    expect(workspace.readFile("README.md").content).toBe("# Changed elsewhere\n");
  });

  it("rejects creation when the approved missing path appears before execution", () => {
    const preview = workspace.previewWrite("new.txt", "proposed");
    writeFileSync(join(root, "new.txt"), "created elsewhere");
    expect(() => workspace.writeFile("new.txt", "proposed", preview.revision)).toThrow(/changed after approval/);
    expect(workspace.readFile("new.txt").content).toBe("created elsewhere");
  });

  it("blocks binary reads", () => {
    writeFileSync(join(root, "binary.bin"), Buffer.from([1, 0, 2]));
    expect(() => workspace.readFile("binary.bin")).toThrow(/Binary/);
  });

  it("backs up changed files and restores them with one-step undo", () => {
    const preview = workspace.previewWrite("README.md", "# Changed\n");
    const result = workspace.writeFile("README.md", "# Changed\n", preview.revision);
    expect(result.changeId).toMatch(/[0-9a-f-]{36}/);
    expect(readFileSync(join(root, "README.md"), "utf8")).toBe("# Changed\n");
    expect(workspace.undoLastChange()).toMatchObject({ kind: "write", path: "README.md" });
    expect(readFileSync(join(root, "README.md"), "utf8")).toBe("# Before\n");
  });

  it("undoes newly created files by removing only the approved creation", () => {
    const preview = workspace.previewWrite("created.txt", "new");
    workspace.writeFile("created.txt", "new", preview.revision);
    expect(existsSync(join(root, "created.txt"))).toBe(true);
    workspace.undoLastChange();
    expect(existsSync(join(root, "created.txt"))).toBe(false);
  });

  it("creates directories, renames paths, and reverses each operation", () => {
    const createPreview = workspace.previewCreateDirectory("notes");
    workspace.createDirectory("notes", createPreview.revision);
    expect(existsSync(join(root, "notes"))).toBe(true);
    workspace.undoLastChange();
    expect(existsSync(join(root, "notes"))).toBe(false);
    const renamePreview = workspace.previewRename("README.md", "docs/README.md");
    workspace.renamePath("README.md", "docs/README.md", renamePreview.revision);
    expect(existsSync(join(root, "docs", "README.md"))).toBe(true);
    workspace.undoLastChange();
    expect(existsSync(join(root, "README.md"))).toBe(true);
  });

  it("moves deletions into recovery storage and restores them", () => {
    const preview = workspace.previewDelete("README.md");
    expect(preview.confirmationPhrase).toBe("README.md");
    const result = workspace.deletePath("README.md", preview.revision);
    expect(result.recoverable).toBe(true);
    expect(existsSync(join(root, "README.md"))).toBe(false);
    workspace.undoLastChange();
    expect(readFileSync(join(root, "README.md"), "utf8")).toBe("# Before\n");
  });

  it("rejects stale directory, rename, and delete approvals", () => {
    const directoryPreview = workspace.previewCreateDirectory("appeared");
    mkdirSync(join(root, "appeared"));
    expect(() => workspace.createDirectory("appeared", directoryPreview.revision)).toThrow(/already exists|changed after approval/);

    const renamePreview = workspace.previewRename("README.md", "renamed.md");
    writeFileSync(join(root, "README.md"), "changed after preview");
    expect(() => workspace.renamePath("README.md", "renamed.md", renamePreview.revision)).toThrow(/changed after approval/);

    const deletePreview = workspace.previewDelete("README.md");
    writeFileSync(join(root, "README.md"), "changed again");
    expect(() => workspace.deletePath("README.md", deletePreview.revision)).toThrow(/changed after approval/);
    expect(existsSync(join(root, "README.md"))).toBe(true);
  });

  it("searches text using bounded literal and regular-expression modes", () => {
    expect(workspace.searchFiles("ready").matches).toContainEqual(expect.objectContaining({ path: "src/index.ts", line: 1 }));
    expect(workspace.searchFiles("r..dy", "regex").matches).toHaveLength(1);
    expect(() => workspace.searchFiles("(a+)+", "regex")).toThrow(/unsafe/);
  });

  it("honors root gitignore and Gideon ignore rules", () => {
    writeFileSync(join(root, ".gitignore"), "*.log\n");
    writeFileSync(join(root, ".gideonignore"), "private/\n");
    writeFileSync(join(root, "debug.log"), "secret");
    mkdirSync(join(root, "private"));
    writeFileSync(join(root, "private", "notes.txt"), "secret");
    const files = workspace.listFiles().files;
    expect(files).not.toContain("debug.log");
    expect(files).not.toContain("private/notes.txt");
  });

  it("never allows mutation recovery to escape the workspace", () => {
    expect(() => workspace.createDirectory("../outside")) .toThrow(/escapes/);
    expect(() => workspace.renamePath("README.md", "../outside.md")).toThrow(/escapes/);
    expect(() => workspace.deletePath("../outside.md")).toThrow(/escapes/);
  });
});
