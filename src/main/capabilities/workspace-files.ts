import { createHash, randomUUID } from "node:crypto";
import {
  copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

const ignoredDirectories = new Set([".git", ".gideon", "node_modules", "out", "dist", "coverage"]);
const maxFileBytes = 1_048_576;
const maxResults = 200;

type ChangeKind = "write" | "create-directory" | "rename" | "delete";
type ChangeRecord = {
  id: string; kind: ChangeKind; path: string; destination?: string; existed?: boolean;
  recoveryFile?: string; createdAt: string; undone: boolean;
};
type RecoveryState = { schemaVersion: 1; changes: ChangeRecord[] };

export type WritePreview = {
  path: string; before: string; after: string; diff: string; summary: string; revision: string;
};
export type MutationPreview = { path: string; summary: string; diff: string; revision: string; confirmationPhrase?: string };

export class WorkspaceFiles {
  readonly root: string;
  private readonly recoveryRoot: string;
  private readonly statePath: string;

  constructor(root: string, recoveryRoot?: string) {
    this.root = realpathSync(root);
    if (!statSync(this.root).isDirectory()) throw new Error("The selected workspace is not a directory.");
    this.recoveryRoot = resolve(recoveryRoot ?? join(this.root, ".gideon", "recovery"));
    this.statePath = join(this.recoveryRoot, "changes.json");
  }

  listFiles(path = "."): { files: string[]; truncated: boolean } {
    const start = this.resolveExisting(path);
    if (!statSync(start).isDirectory()) throw new Error("The requested path is not a directory.");
    const files = this.collectFiles(start);
    return { files, truncated: files.length >= maxResults };
  }

  searchFiles(query: string, mode: "literal" | "regex" = "literal", path = "."): {
    matches: Array<{ path: string; line: number; column: number; preview: string }>; truncated: boolean;
  } {
    if (!query || query.length > 200) throw new Error("Search queries must contain 1 to 200 characters.");
    if (mode === "regex" && /\([^)]*[+*][^)]*\)[+*{]/.test(query)) throw new Error("Potentially unsafe nested regular-expression quantifiers are blocked.");
    const expression = mode === "regex" ? new RegExp(query, "giu") : null;
    const start = this.resolveExisting(path);
    if (!statSync(start).isDirectory()) throw new Error("The search path is not a directory.");
    const matches: Array<{ path: string; line: number; column: number; preview: string }> = [];
    for (const file of this.collectFiles(start)) {
      if (matches.length >= maxResults) break;
      let content: string;
      try { content = this.readFile(file).content; } catch { continue; }
      for (const [index, line] of content.split("\n").entries()) {
        if (matches.length >= maxResults) break;
        const column = expression ? (expression.lastIndex = 0, expression.exec(line)?.index ?? -1) : line.toLocaleLowerCase().indexOf(query.toLocaleLowerCase());
        if (column >= 0) matches.push({ path: file, line: index + 1, column: column + 1, preview: line.slice(0, 500) });
      }
    }
    return { matches, truncated: matches.length >= maxResults };
  }

  readFile(path: string): { path: string; content: string; bytes: number } {
    const target = this.resolveExisting(path);
    const stat = statSync(target);
    if (!stat.isFile()) throw new Error("The requested path is not a file.");
    if (stat.size > maxFileBytes) throw new Error("Files larger than 1 MB require a dedicated large-file tool.");
    const buffer = readFileSync(target);
    if (buffer.includes(0)) throw new Error("Binary files cannot be read with the text-file capability.");
    return { path: this.relativePath(target), content: buffer.toString("utf8"), bytes: stat.size };
  }

  previewWrite(path: string, content: string): WritePreview {
    if (Buffer.byteLength(content, "utf8") > maxFileBytes) throw new Error("Writes larger than 1 MB are blocked.");
    const target = this.resolveForWrite(path);
    const before = existsSync(target) ? this.readFile(path).content : "";
    const normalizedPath = this.relativePath(target);
    return { path: normalizedPath, before, after: content, diff: makeUnifiedDiff(normalizedPath, before, content),
      summary: `${existsSync(target) ? "Modify" : "Create"} ${normalizedPath}`, revision: this.revision(target) };
  }

  writeFile(path: string, content: string, expectedRevision?: string): { path: string; bytes: number; changeId: string } {
    const target = this.resolveForWrite(path);
    if (expectedRevision !== undefined && this.revision(target) !== expectedRevision) throw new Error("The file changed after approval. Review a fresh diff before writing.");
    const change = this.prepareChange("write", this.relativePath(target), existsSync(target) ? target : undefined);
    mkdirSync(dirname(target), { recursive: true });
    this.atomicWrite(target, content);
    this.recordChange(change);
    return { path: this.relativePath(target), bytes: Buffer.byteLength(content, "utf8"), changeId: change.id };
  }

  previewCreateDirectory(path: string): MutationPreview {
    const target = this.resolveForWrite(path);
    if (existsSync(target)) throw new Error("The directory already exists.");
    const normalized = this.relativePath(target);
    return { path: normalized, summary: `Create directory ${normalized}`, diff: `Create empty directory\n+ ${normalized}/`, revision: "missing" };
  }

  createDirectory(path: string, expectedRevision?: string): { path: string; changeId: string } {
    const preview = this.previewCreateDirectory(path);
    if (expectedRevision !== undefined && preview.revision !== expectedRevision) throw new Error("The directory target changed after approval.");
    const target = this.resolveForWrite(path);
    mkdirSync(target);
    const change = this.prepareChange("create-directory", this.relativePath(target));
    this.recordChange(change);
    return { path: change.path, changeId: change.id };
  }

  previewRename(path: string, destination: string): MutationPreview {
    const source = this.resolveExisting(path);
    const target = this.resolveForWrite(destination);
    if (source === this.root) throw new Error("The workspace root cannot be renamed.");
    if (existsSync(target)) throw new Error("The rename destination already exists.");
    const sourcePath = this.relativePath(source), destinationPath = this.relativePath(target);
    return { path: sourcePath, summary: `Rename ${sourcePath} to ${destinationPath}`, diff: `Rename\n- ${sourcePath}\n+ ${destinationPath}`,
      revision: `${this.entityRevision(source)}|missing` };
  }

  renamePath(path: string, destination: string, expectedRevision?: string): { path: string; destination: string; changeId: string } {
    const preview = this.previewRename(path, destination);
    if (expectedRevision !== undefined && preview.revision !== expectedRevision) throw new Error("The rename paths changed after approval.");
    const source = this.resolveExisting(path);
    const target = this.resolveForWrite(destination);
    mkdirSync(dirname(target), { recursive: true });
    renameSync(source, target);
    const change = this.prepareChange("rename", this.relativePath(source));
    change.destination = this.relativePath(target);
    this.recordChange(change);
    return { path: change.path, destination: change.destination, changeId: change.id };
  }

  previewDelete(path: string): MutationPreview {
    const target = this.resolveExisting(path);
    if (target === this.root) throw new Error("The workspace root cannot be deleted.");
    const normalized = this.relativePath(target);
    return { path: normalized, summary: `Delete ${normalized} with recovery`, diff: `Move to Gideon recovery storage\n- ${normalized}`,
      revision: this.entityRevision(target), confirmationPhrase: normalized };
  }

  deletePath(path: string, expectedRevision?: string): { path: string; changeId: string; recoverable: true } {
    const preview = this.previewDelete(path);
    if (expectedRevision !== undefined && preview.revision !== expectedRevision) throw new Error("The delete target changed after approval.");
    const target = this.resolveExisting(path);
    const normalized = this.relativePath(target);
    const change = this.prepareChange("delete", normalized);
    const recoveryFile = join(this.recoveryRoot, "trash", change.id, basename(target));
    mkdirSync(dirname(recoveryFile), { recursive: true });
    renameSync(target, recoveryFile);
    change.recoveryFile = recoveryFile;
    this.recordChange(change);
    return { path: normalized, changeId: change.id, recoverable: true };
  }

  undoLastChange(): { changeId: string; kind: ChangeKind; path: string } {
    const state = this.readState();
    const change = [...state.changes].reverse().find((item) => !item.undone);
    if (!change) throw new Error("There is no workspace change to undo.");
    const target = this.resolveForWrite(change.path);
    if (change.kind === "write") {
      if (change.existed && change.recoveryFile) {
        mkdirSync(dirname(target), { recursive: true });
        const temporary = `${target}.gideon-restore-${randomUUID()}.tmp`;
        copyFileSync(change.recoveryFile, temporary); renameSync(temporary, target);
      }
      else if (existsSync(target)) rmSync(target);
    } else if (change.kind === "create-directory") {
      if (existsSync(target) && readdirSync(target).length === 0) rmdirSync(target); else throw new Error("The created directory is no longer empty, so undo was blocked.");
    } else if (change.kind === "rename") {
      if (!change.destination) throw new Error("The recovery record is incomplete.");
      const destination = this.resolveExisting(change.destination);
      if (existsSync(target)) throw new Error("The original rename path is occupied, so undo was blocked.");
      renameSync(destination, target);
    } else {
      if (!change.recoveryFile || !existsSync(change.recoveryFile)) throw new Error("The deleted item is no longer available for recovery.");
      if (existsSync(target)) throw new Error("The deleted path is occupied, so recovery was blocked.");
      mkdirSync(dirname(target), { recursive: true }); renameSync(change.recoveryFile, target);
    }
    change.undone = true;
    this.writeState(state);
    return { changeId: change.id, kind: change.kind, path: change.path };
  }

  private collectFiles(start: string): string[] {
    const files: string[] = [];
    const ignored = this.ignoreMatcher();
    const visit = (directory: string, depth: number): void => {
      if (depth > 4 || files.length >= maxResults) return;
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (files.length >= maxResults || entry.isSymbolicLink()) continue;
        const absolute = resolve(directory, entry.name);
        const normalized = this.relativePath(absolute);
        if (ignored(normalized, entry.isDirectory())) continue;
        if (entry.isDirectory()) { if (!ignoredDirectories.has(entry.name)) visit(absolute, depth + 1); }
        else if (entry.isFile()) files.push(normalized);
      }
    };
    visit(start, 0);
    return files;
  }

  private ignoreMatcher(): (path: string, directory: boolean) => boolean {
    const rules: Array<{ negate: boolean; regex: RegExp; directoryOnly: boolean }> = [];
    for (const file of [".gitignore", ".gideonignore"]) {
      const path = join(this.root, file);
      if (!existsSync(path) || statSync(path).size > 128_000) continue;
      for (const raw of readFileSync(path, "utf8").split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line.startsWith("#")) continue;
        const negate = line.startsWith("!");
        const pattern = (negate ? line.slice(1) : line).replace(/^\//, "");
        const directoryOnly = pattern.endsWith("/");
        const escaped = pattern.replace(/\/$/, "").replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "§§").replace(/\*/g, "[^/]*").replace(/§§/g, ".*").replace(/\?/g, "[^/]");
        rules.push({ negate, directoryOnly, regex: new RegExp(`(^|/)${escaped}($|/)`) });
      }
    }
    return (path, directory) => {
      let ignored = false;
      for (const rule of rules) if ((!rule.directoryOnly || directory) && rule.regex.test(path)) ignored = !rule.negate;
      return ignored;
    };
  }

  private prepareChange(kind: ChangeKind, path: string, original?: string): ChangeRecord {
    const id = randomUUID();
    const change: ChangeRecord = { id, kind, path, existed: Boolean(original), createdAt: new Date().toISOString(), undone: false };
    if (original) {
      const recoveryFile = join(this.recoveryRoot, "backups", id, basename(original));
      mkdirSync(dirname(recoveryFile), { recursive: true }); copyFileSync(original, recoveryFile); change.recoveryFile = recoveryFile;
    }
    return change;
  }

  private recordChange(change: ChangeRecord): void { const state = this.readState(); state.changes.push(change); state.changes = state.changes.slice(-100); this.writeState(state); }
  private readState(): RecoveryState {
    try { const value = JSON.parse(readFileSync(this.statePath, "utf8")) as RecoveryState; return value.schemaVersion === 1 && Array.isArray(value.changes) ? value : { schemaVersion: 1, changes: [] }; }
    catch { return { schemaVersion: 1, changes: [] }; }
  }
  private writeState(state: RecoveryState): void { mkdirSync(this.recoveryRoot, { recursive: true }); this.atomicWrite(this.statePath, JSON.stringify(state, null, 2)); }
  private atomicWrite(path: string, content: string): void { const temporary = `${path}.gideon-${process.pid}-${randomUUID()}.tmp`; writeFileSync(temporary, content, { encoding: "utf8", mode: 0o600 }); renameSync(temporary, path); }

  private resolveExisting(path: string): string { const candidate = this.resolveLexically(path); if (!existsSync(candidate)) throw new Error(`Path does not exist: ${path}`); const actual = realpathSync(candidate); this.assertContained(actual); return actual; }
  private revision(target: string): string { if (!existsSync(target)) return "missing"; const stat = statSync(target); if (!stat.isFile()) throw new Error("The write target is not a file."); if (stat.size > maxFileBytes) throw new Error("The file changed to exceed the 1 MB write limit."); return `sha256:${createHash("sha256").update(readFileSync(target)).digest("hex")}`; }
  private entityRevision(target: string): string {
    const hash = createHash("sha256");
    const visit = (path: string): void => {
      const stat = lstatSync(path);
      hash.update(`${this.relativePath(path)}:${stat.isDirectory() ? "d" : "f"}:${stat.size}:`);
      if (stat.isDirectory()) for (const name of readdirSync(path).sort()) visit(resolve(path, name));
      else if (stat.isFile() && stat.size <= maxFileBytes) hash.update(readFileSync(path));
    };
    visit(target);
    return `sha256:${hash.digest("hex")}`;
  }
  private resolveForWrite(path: string): string { const candidate = this.resolveLexically(path); if (existsSync(candidate)) { const metadata = lstatSync(candidate); if (metadata.isSymbolicLink()) throw new Error("Writing through symbolic links is blocked."); this.assertContained(realpathSync(candidate)); return candidate; } let ancestor = dirname(candidate); while (!existsSync(ancestor)) ancestor = dirname(ancestor); this.assertContained(realpathSync(ancestor)); return candidate; }
  private resolveLexically(path: string): string { if (!path || isAbsolute(path)) throw new Error("Tool paths must be relative to the selected workspace."); const candidate = resolve(this.root, path); this.assertContained(candidate); return candidate; }
  private assertContained(path: string): void { const fromRoot = relative(this.root, path); if (fromRoot === ".." || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) throw new Error("The requested path escapes the selected workspace."); }
  private relativePath(path: string): string { return relative(this.root, path).split(sep).join("/"); }
}

function makeUnifiedDiff(path: string, before: string, after: string): string {
  if (before === after) return `--- a/${path}\n+++ b/${path}\n(no changes)`;
  const oldLines = before.split("\n"), newLines = after.split("\n"); let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix++;
  let suffix = 0; while (suffix < oldLines.length - prefix && suffix < newLines.length - prefix && oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]) suffix++;
  const contextStart = Math.max(0, prefix - 3), oldEnd = Math.min(oldLines.length, oldLines.length - suffix + 3), newEnd = Math.min(newLines.length, newLines.length - suffix + 3);
  const lines = [`--- a/${path}`, `+++ b/${path}`, `@@ -${contextStart + 1},${oldEnd - contextStart} +${contextStart + 1},${newEnd - contextStart} @@`];
  for (let index = contextStart; index < prefix; index++) lines.push(` ${oldLines[index] ?? ""}`);
  for (let index = prefix; index < oldLines.length - suffix; index++) lines.push(`-${oldLines[index] ?? ""}`);
  for (let index = prefix; index < newLines.length - suffix; index++) lines.push(`+${newLines[index] ?? ""}`);
  for (let index = Math.max(prefix, newLines.length - suffix); index < newEnd; index++) lines.push(` ${newLines[index] ?? ""}`);
  return lines.slice(0, 420).join("\n");
}
