import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { assessPackageScript, type CommandRisk } from "./command-risk";

export const commandPresetNames = ["test", "lint", "typecheck", "build"] as const;
export type CommandPreset = typeof commandPresetNames[number];
export type CommandPreview = {
  preset: CommandPreset; executable: string; args: string[]; displayCommand: string; workingDirectory: string;
  environmentChanges: string[]; risk: CommandRisk; script: string; revision: string;
};
export type CommandResult = {
  preset: CommandPreset; exitCode: number; durationMs: number; stdout: string; stderr: string;
  outputTruncated: boolean; changedFiles: string[];
};

const maxOutputBytes = 256 * 1024;
const ignoredDirectories = new Set([".git", ".gideon", "node_modules", "out", "dist", "coverage"]);

export class WorkspaceCommandRunner {
  private child: ChildProcess | null = null;
  constructor(private readonly root: string) {}

  preview(preset: CommandPreset): CommandPreview {
    const packagePath = join(this.root, "package.json");
    if (!existsSync(packagePath)) throw new Error("The workspace does not contain package.json.");
    const parsed = JSON.parse(readFileSync(packagePath, "utf8")) as { scripts?: Record<string, unknown> };
    const script = parsed.scripts?.[preset];
    if (typeof script !== "string" || !script.trim()) throw new Error(`The workspace does not define the ${preset} script.`);
    const assessment = assessPackageScript(script);
    if (assessment.blocked) throw new Error(`The ${preset} preset is blocked: ${assessment.reasons.join(", ")}.`);
    const displayCommand = `${process.platform === "win32" ? "npm.cmd" : "npm"} run ${preset}`;
    const executable = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe") : "npm";
    const args = process.platform === "win32" ? ["/d", "/s", "/c", displayCommand] : ["run", preset];
    return {
      preset, executable, args, displayCommand, workingDirectory: ".",
      environmentChanges: [], risk: assessment.risk === "low" ? "medium" : assessment.risk, script,
      revision: `script:${Buffer.from(script).toString("base64url")}`,
    };
  }

  async run(preview: CommandPreview, options: { timeoutMs?: number; onOutput?: (stream: "stdout" | "stderr", content: string) => void } = {}): Promise<CommandResult> {
    if (this.child) throw new Error("A workspace command is already running.");
    const fresh = this.preview(preview.preset);
    if (fresh.revision !== preview.revision || fresh.displayCommand !== preview.displayCommand) throw new Error("The package script changed after approval.");
    const before = snapshotFiles(this.root);
    const startedAt = Date.now();
    const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 120_000, 5_000), 300_000);
    return await new Promise((resolvePromise, reject) => {
      const child = spawn(fresh.executable, fresh.args, {
        cwd: this.root, shell: false, windowsHide: true,
        env: safeEnvironment(process.env), stdio: ["ignore", "pipe", "pipe"],
      });
      this.child = child;
      let stdout = "", stderr = "", outputBytes = 0, outputTruncated = false, timedOut = false;
      const collect = (stream: "stdout" | "stderr", chunk: Buffer): void => {
        if (outputBytes >= maxOutputBytes) { outputTruncated = true; return; }
        const remaining = maxOutputBytes - outputBytes;
        const bounded = chunk.subarray(0, remaining).toString("utf8");
        outputBytes += Buffer.byteLength(bounded);
        if (stream === "stdout") stdout += bounded; else stderr += bounded;
        if (chunk.length > remaining) outputTruncated = true;
        options.onOutput?.(stream, bounded);
      };
      child.stdout?.on("data", (chunk: Buffer) => collect("stdout", chunk));
      child.stderr?.on("data", (chunk: Buffer) => collect("stderr", chunk));
      const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
      child.once("error", (error) => { clearTimeout(timer); this.child = null; reject(error); });
      child.once("close", (code) => {
        clearTimeout(timer); this.child = null;
        if (timedOut) { reject(new Error(`The command exceeded its ${timeoutMs} ms timeout.`)); return; }
        const after = snapshotFiles(this.root);
        const changedFiles = [...new Set([...before.keys(), ...after.keys()])].filter((path) => before.get(path) !== after.get(path)).slice(0, 500);
        resolvePromise({ preset: fresh.preset, exitCode: code ?? -1, durationMs: Date.now() - startedAt, stdout, stderr, outputTruncated, changedFiles });
      });
    });
  }

  cancel(): boolean {
    if (!this.child?.pid) return false;
    if (process.platform === "win32") {
      const taskkill = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe");
      spawn(taskkill, ["/pid", String(this.child.pid), "/t", "/f"], { shell: false, windowsHide: true, stdio: "ignore" });
      return true;
    }
    return this.child.kill("SIGTERM");
  }
}

function safeEnvironment(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const allowed = ["PATH", "Path", "PATHEXT", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "CI", "NODE_OPTIONS"];
  return Object.fromEntries(allowed.flatMap((key) => source[key] === undefined ? [] : [[key, source[key]]]));
}

function snapshotFiles(root: string): Map<string, string> {
  const values = new Map<string, string>();
  const visit = (directory: string, depth: number): void => {
    if (depth > 6 || values.size >= 2_000) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (values.size >= 2_000 || entry.isSymbolicLink() || (entry.isDirectory() && ignoredDirectories.has(entry.name))) continue;
      const absolute = resolve(directory, entry.name);
      if (entry.isDirectory()) visit(absolute, depth + 1);
      else if (entry.isFile()) { const stat = statSync(absolute); values.set(relative(root, absolute).split(sep).join("/"), `${stat.size}:${stat.mtimeMs}`); }
    }
  };
  visit(root, 0);
  return values;
}
