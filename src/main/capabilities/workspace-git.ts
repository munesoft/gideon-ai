import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

const maxOutputBytes = 512 * 1024;
const safeRef = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/;

export type GitPreview = { summary: string; diff: string; revision: string; confirmationPhrase?: string };
export type GitPublicationOperation = "push" | "force-push" | "tag-publication" | "release-creation";
export function gitPublicationPolicy(operation: GitPublicationOperation): { risk: "high"; enabled: boolean; reason: string } {
  if (operation === "push") return { risk: "high", enabled: true, reason: "Push requires an exact remote/branch preview and typed confirmation." };
  return { risk: "high", enabled: false, reason: "This publication operation is blocked until Gideon's dedicated signed release workflow is available." };
}

export class WorkspaceGit {
  readonly root: string;
  constructor(root: string) {
    // The native form also expands Windows 8.3 short names, which Git reports in full.
    this.root = realpathSync.native(resolve(root));
    const repositoryRoot = realpathSync.native(resolve(this.run(["rev-parse", "--show-toplevel"]).trim()));
    if (repositoryRoot.toLocaleLowerCase() !== this.root.toLocaleLowerCase()) {
      throw new Error("The active workspace must be the Git repository root.");
    }
  }

  status(): { output: string } { return { output: this.run(["status", "--short", "--branch", "--untracked-files=all"]) }; }
  diff(path?: string, staged = false): { output: string; staged: boolean } {
    const args = ["diff", "--no-ext-diff", "--no-color"];
    if (staged) args.push("--cached");
    if (path) args.push("--", this.relativePath(path));
    return { output: this.run(args), staged };
  }
  log(count = 20): { output: string } {
    const bounded = Math.min(Math.max(Math.trunc(count), 1), 50);
    return { output: this.run(["log", `--max-count=${bounded}`, "--oneline", "--decorate", "--no-color"]) };
  }
  branches(): { output: string } {
    return { output: this.run(["branch", "--format=%(HEAD) %(refname:short) %(upstream:short)", "--no-color"]) };
  }

  previewAdd(paths: string[]): GitPreview {
    const normalized = this.paths(paths);
    const status = this.run(["status", "--short", "--untracked-files=all", "--", ...normalized]);
    if (!status.trim()) throw new Error("The selected paths have no changes to stage.");
    const diff = this.run(["diff", "--no-ext-diff", "--no-color", "--", ...normalized]);
    return { summary: `Stage ${normalized.join(", ")}`, diff: `${status}\n${diff}`.slice(0, maxOutputBytes), revision: this.hash(`${status}\n${diff}`) };
  }
  add(paths: string[], expectedRevision: string): { paths: string[] } {
    const preview = this.previewAdd(paths);
    if (preview.revision !== expectedRevision) throw new Error("The Git paths changed after approval.");
    const normalized = this.paths(paths);
    this.run(["add", "--", ...normalized]);
    return { paths: normalized };
  }

  previewCommit(message: string): GitPreview {
    const normalizedMessage = this.commitMessage(message);
    const staged = this.run(["diff", "--cached", "--no-ext-diff", "--no-color", "--stat"]);
    const diff = this.run(["diff", "--cached", "--no-ext-diff", "--no-color"]);
    if (!diff.trim()) throw new Error("There are no staged changes to commit.");
    return { summary: `Commit staged changes: ${normalizedMessage}`, diff: `${staged}\n${diff}`.slice(0, maxOutputBytes), revision: this.hash(diff) };
  }
  commit(message: string, expectedRevision: string): { commit: string; message: string } {
    const preview = this.previewCommit(message);
    if (preview.revision !== expectedRevision) throw new Error("The staged Git changes changed after approval.");
    const normalizedMessage = this.commitMessage(message);
    this.run(["commit", "--no-verify", "-m", normalizedMessage]);
    return { commit: this.run(["rev-parse", "HEAD"]).trim(), message: normalizedMessage };
  }

  previewPush(remote: string, branch: string): GitPreview {
    const safeRemote = this.ref(remote, "remote"), safeBranch = this.ref(branch, "branch");
    const remoteUrl = sanitizeRemote(this.run(["remote", "get-url", safeRemote]).trim());
    const head = this.run(["rev-parse", "HEAD"]).trim();
    const upstream = `${safeRemote}/${safeBranch}`;
    const commits = this.tryRun(["log", "--oneline", "--no-color", `${upstream}..HEAD`]) || "Remote comparison unavailable; push remains high risk.";
    return { summary: `Push HEAD to ${upstream}`, diff: `Remote: ${remoteUrl}\nTarget: ${upstream}\n\n${commits}`.slice(0, maxOutputBytes),
      revision: this.hash(`${head}:${safeRemote}:${safeBranch}`), confirmationPhrase: upstream };
  }
  push(remote: string, branch: string, expectedRevision: string): { remote: string; branch: string; head: string } {
    if (!gitPublicationPolicy("push").enabled) throw new Error("Git push is disabled by publication policy.");
    const preview = this.previewPush(remote, branch);
    if (preview.revision !== expectedRevision) throw new Error("HEAD or the push target changed after approval.");
    const safeRemote = this.ref(remote, "remote"), safeBranch = this.ref(branch, "branch");
    this.run(["push", "--porcelain", safeRemote, `HEAD:refs/heads/${safeBranch}`]);
    return { remote: safeRemote, branch: safeBranch, head: this.run(["rev-parse", "HEAD"]).trim() };
  }

  private run(args: string[]): string {
    return execFileSync("git", ["-C", this.root, ...args], {
      encoding: "utf8", windowsHide: true, timeout: 120_000, maxBuffer: maxOutputBytes,
      env: gitEnvironment(process.env), stdio: ["ignore", "pipe", "pipe"],
    });
  }
  private tryRun(args: string[]): string { try { return this.run(args); } catch { return ""; } }
  private paths(paths: string[]): string[] {
    if (!paths.length || paths.length > 100) throw new Error("Git add requires 1 to 100 relative paths.");
    return [...new Set(paths.map((path) => this.relativePath(path)))];
  }
  private relativePath(path: string): string {
    if (!path || isAbsolute(path)) throw new Error("Git paths must be relative to the active workspace.");
    const target = resolve(this.root, path), fromRoot = relative(this.root, target);
    if (fromRoot === ".." || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) throw new Error("The Git path escapes the active workspace.");
    return fromRoot.split(sep).join("/");
  }
  private commitMessage(message: string): string {
    const value = message.trim();
    if (!value || value.length > 500 || /[\r\n\0]/.test(value)) throw new Error("Commit messages must contain 1 to 500 characters on one line.");
    return value;
  }
  private ref(value: string, label: string): string {
    if (!safeRef.test(value) || value.includes("..") || value.endsWith(".") || value.includes("@{")) throw new Error(`The Git ${label} is invalid.`);
    return value;
  }
  private hash(value: string): string { return `sha256:${createHash("sha256").update(value).digest("hex")}`; }
}

function gitEnvironment(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const allowed = ["PATH", "Path", "PATHEXT", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA"];
  return { ...Object.fromEntries(allowed.flatMap((key) => source[key] === undefined ? [] : [[key, source[key]]])), GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" };
}
function sanitizeRemote(value: string): string {
  try { const url = new URL(value); url.username = ""; url.password = ""; url.search = ""; url.hash = ""; return url.toString(); }
  catch { return value.replace(/\/\/[^/@]+@/, "//").replace(/[?#].*$/, ""); }
}
