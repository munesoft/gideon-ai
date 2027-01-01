import type { BrowserCapability } from "../capabilities/browser-capability";
import { commandPresetNames, WorkspaceCommandRunner, type CommandPreset } from "../capabilities/workspace-command-runner";
import type { WorkspaceFiles } from "../capabilities/workspace-files";
import { WorkspaceGit } from "../capabilities/workspace-git";
import { redactSensitiveText } from "../security/trace-redaction";

export type ToolArguments = Record<string, unknown>;
export type ToolPreview = {
  summary: string; relativePath: string; diff: string; revision: string;
  before?: string; after?: string; confirmationPhrase?: string;
};
export type ToolReceiptDetails = { exitCode?: number; durationMs?: number; changedFiles?: string[]; outputTruncated?: boolean };
export type ToolBrowser = Pick<BrowserCapability, "previewNavigation" | "navigate" | "capture" | "previewSubmission" | "submit" | "cancel">;
export type ToolContext = {
  workspace: WorkspaceFiles | null;
  browser: ToolBrowser;
  signal: AbortSignal;
  onOutput(stream: "stdout" | "stderr", content: string): void;
  onReceiptDetails(details: ToolReceiptDetails): void;
};

/**
 * One thing the agent can do. A tool without `preview` is read-only and runs at once. A tool with
 * `preview` runs only after the user approves that exact preview, and `execute` receives the
 * approved revision so it can refuse if anything changed in between.
 */
export type AgentToolDefinition = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  risk: "low" | "medium" | "high";
  needsWorkspace: boolean;
  preview?(args: ToolArguments, context: ToolContext): ToolPreview | Promise<ToolPreview>;
  execute(args: ToolArguments, context: ToolContext, approvedRevision: string): unknown;
  summarize(args: ToolArguments): string;
  /** The user may allow this tool for the rest of one run. */
  canAllowForRun?: boolean;
};

const object = (properties: Record<string, unknown> = {}, required: string[] = []): Record<string, unknown> =>
  ({ type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false });
const text = (description: string): Record<string, unknown> => ({ type: "string", description });
const relativePath = text("Path relative to the workspace root.");

export const agentTools: AgentToolDefinition[] = [
  {
    name: "list_workspace_files", risk: "low", needsWorkspace: true,
    description: "List files in the workspace, or in one of its folders. Returns at most 200 files and searches four folders deep, so list a subfolder to see more.",
    parameters: object({ path: { ...relativePath, default: "." } }),
    execute: (args, context) => files(context).listFiles(optionalString(args, "path") ?? "."),
    summarize: (args) => `Listed files in ${optionalString(args, "path") ?? "."}`,
  },
  {
    name: "read_workspace_file", risk: "low", needsWorkspace: true,
    description: "Read a text file from the workspace. Long files are cut off, so use start_line and end_line to read one part.",
    parameters: object({ path: relativePath, start_line: { type: "integer", minimum: 1 }, end_line: { type: "integer", minimum: 1 } }, ["path"]),
    execute: (args, context) => readRange(files(context), args),
    summarize: (args) => `Read ${optionalString(args, "path") ?? "a file"}`,
  },
  {
    name: "search_workspace_files", risk: "low", needsWorkspace: true,
    description: "Search the text of workspace files. Use literal mode unless a regular expression is necessary.",
    parameters: object({ query: text("Text or pattern to find."), mode: { type: "string", enum: ["literal", "regex"], default: "literal" }, path: { ...relativePath, default: "." } }, ["query"]),
    execute: (args, context) => files(context).searchFiles(requiredString(args, "query"), args.mode === "regex" ? "regex" : "literal", optionalString(args, "path") ?? "."),
    summarize: (args) => `Searched files in ${optionalString(args, "path") ?? "."}`,
  },
  {
    name: "edit_workspace_file", risk: "medium", needsWorkspace: true,
    description: "Replace one exact passage in an existing text file. Prefer this to rewriting a whole file. old_text must match the file exactly and appear once, unless replace_all is true. The user sees a diff and must approve.",
    parameters: object({ path: relativePath, old_text: text("The exact text to replace."), new_text: text("The replacement. Empty deletes the passage."), replace_all: { type: "boolean", default: false } }, ["path", "old_text", "new_text"]),
    preview: (args, context) => filePreview(files(context).previewWrite(requiredString(args, "path"), editedContent(files(context), args))),
    execute: (args, context, revision) => files(context).writeFile(requiredString(args, "path"), editedContent(files(context), args), revision),
    summarize: (args) => `Edited ${optionalString(args, "path") ?? "a file"}`,
  },
  {
    name: "write_workspace_file", risk: "medium", needsWorkspace: true,
    description: "Create a text file, or replace all of its content. The user sees a diff and must approve.",
    parameters: object({ path: relativePath, content: text("The complete new content of the file.") }, ["path", "content"]),
    preview: (args, context) => filePreview(files(context).previewWrite(requiredString(args, "path"), anyString(args, "content"))),
    execute: (args, context, revision) => files(context).writeFile(requiredString(args, "path"), anyString(args, "content"), revision),
    summarize: (args) => `Wrote ${optionalString(args, "path") ?? "a file"}`,
  },
  {
    name: "create_workspace_directory", risk: "medium", needsWorkspace: true,
    description: "Create one folder in the workspace after the user approves. Writing a file creates its folders, so this is only for empty folders.",
    parameters: object({ path: relativePath }, ["path"]),
    preview: (args, context) => filePreview(files(context).previewCreateDirectory(requiredString(args, "path"))),
    execute: (args, context, revision) => files(context).createDirectory(requiredString(args, "path"), revision),
    summarize: (args) => `Created directory ${optionalString(args, "path") ?? ""}`,
  },
  {
    name: "rename_workspace_path", risk: "medium", needsWorkspace: true,
    description: "Rename or move a file or folder inside the workspace after the user approves.",
    parameters: object({ path: relativePath, destination: text("New path relative to the workspace root.") }, ["path", "destination"]),
    preview: (args, context) => filePreview(files(context).previewRename(requiredString(args, "path"), requiredString(args, "destination"))),
    execute: (args, context, revision) => files(context).renamePath(requiredString(args, "path"), requiredString(args, "destination"), revision),
    summarize: (args) => `Renamed ${optionalString(args, "path") ?? "a path"} to ${optionalString(args, "destination") ?? "unknown"}`,
  },
  {
    name: "delete_workspace_path", risk: "high", needsWorkspace: true,
    description: "Move a file or folder into Gideon's recovery storage. High risk: the user must type a confirmation.",
    parameters: object({ path: relativePath }, ["path"]),
    preview: (args, context) => filePreview(files(context).previewDelete(requiredString(args, "path"))),
    execute: (args, context, revision) => files(context).deletePath(requiredString(args, "path"), revision),
    summarize: (args) => `Moved ${optionalString(args, "path") ?? "a path"} to recovery storage`,
  },
  {
    name: "run_workspace_command", risk: "medium", needsWorkspace: true,
    description: "Run one script from the workspace's package.json: test, lint, typecheck, or build. Returns the exit code and output. Other commands are not available.",
    parameters: object({ preset: { type: "string", enum: [...commandPresetNames] } }, ["preset"]),
    preview: (args, context) => {
      const command = new WorkspaceCommandRunner(files(context).root).preview(requiredPreset(args));
      return {
        summary: `Run ${command.preset} preset`, relativePath: ".", revision: command.revision,
        diff: `Command: ${command.displayCommand}\nDirectory: ${command.workingDirectory}\nEnvironment changes: none\nRisk: ${command.risk}\nPackage script: ${command.script}`,
      };
    },
    execute: runCommand,
    summarize: (args) => `Ran ${optionalString(args, "preset") ?? "development"} preset`,
  },
  {
    name: "git_status", risk: "low", needsWorkspace: true, description: "Show the Git status of the workspace.", parameters: object(),
    execute: (_args, context) => git(context).status(), summarize: () => "Inspected Git status",
  },
  {
    name: "git_diff", risk: "low", needsWorkspace: true, description: "Show the unstaged or staged Git diff, optionally for one path.",
    parameters: object({ path: relativePath, staged: { type: "boolean", default: false } }),
    execute: (args, context) => git(context).diff(optionalString(args, "path"), args.staged === true),
    summarize: (args) => `Inspected ${args.staged === true ? "staged" : "unstaged"} Git diff`,
  },
  {
    name: "git_log", risk: "low", needsWorkspace: true, description: "Show recent Git commits, at most 50.",
    parameters: object({ count: { type: "integer", minimum: 1, maximum: 50, default: 20 } }),
    execute: (args, context) => git(context).log(typeof args.count === "number" ? args.count : 20), summarize: () => "Inspected Git log",
  },
  {
    name: "git_branches", risk: "low", needsWorkspace: true, description: "List local Git branches and their upstreams.", parameters: object(),
    execute: (_args, context) => git(context).branches(), summarize: () => "Inspected Git branches",
  },
  {
    name: "git_add", risk: "medium", needsWorkspace: true, description: "Stage the listed paths after the user approves.",
    parameters: object({ paths: { type: "array", minItems: 1, maxItems: 100, items: { type: "string" } } }, ["paths"]),
    preview: (args, context) => ({ ...git(context).previewAdd(requiredStrings(args, "paths")), relativePath: "." }),
    execute: (args, context, revision) => git(context).add(requiredStrings(args, "paths"), revision),
    summarize: (args) => `Staged ${Array.isArray(args.paths) ? args.paths.join(", ").slice(0, 500) : "paths"}`,
  },
  {
    name: "git_commit", risk: "medium", needsWorkspace: true, description: "Commit what is currently staged, with a one-line message, after the user approves.",
    parameters: object({ message: { type: "string", minLength: 1, maxLength: 500 } }, ["message"]),
    preview: (args, context) => ({ ...git(context).previewCommit(requiredString(args, "message")), relativePath: "." }),
    execute: (args, context, revision) => git(context).commit(requiredString(args, "message"), revision),
    summarize: () => "Committed approved staged changes",
  },
  {
    name: "git_push", risk: "high", needsWorkspace: true, description: "Push HEAD to one remote branch, never with force. High risk: the user must type a confirmation.",
    parameters: object({ remote: { type: "string" }, branch: { type: "string" } }, ["remote", "branch"]),
    preview: (args, context) => ({ ...git(context).previewPush(requiredString(args, "remote"), requiredString(args, "branch")), relativePath: "." }),
    execute: (args, context, revision) => git(context).push(requiredString(args, "remote"), requiredString(args, "branch"), revision),
    summarize: (args) => `Pushed HEAD to ${optionalString(args, "remote") ?? "remote"}/${optionalString(args, "branch") ?? "branch"}`,
  },
  {
    name: "browser_navigate", risk: "medium", needsWorkspace: false,
    description: "Open a public HTTPS page in Gideon's private, temporary browser after the user approves the site. Use browser_capture next to read it.",
    parameters: object({ url: text("A full https:// address.") }, ["url"]),
    preview: (args, context) => ({ ...context.browser.previewNavigation(requiredString(args, "url")), relativePath: "browser" }),
    execute: (args, context, revision) => withBrowserCancel(context, () => context.browser.navigate(requiredString(args, "url"), revision)),
    summarize: () => "Navigated approved browser domain",
  },
  {
    name: "browser_capture", risk: "low", needsWorkspace: false,
    description: "Read the visible text of the page that is open in Gideon's browser, and save a screenshot for the user.", parameters: object(),
    execute: (_args, context) => context.browser.capture(), summarize: () => "Captured approved page text and screenshot",
  },
  {
    name: "browser_submit_form", risk: "high", needsWorkspace: false,
    description: "Fill named fields on the open page and click one submit control. High risk: the user must type a confirmation.",
    parameters: object({ fields: { type: "object", additionalProperties: { type: "string" } }, submitSelector: text("CSS selector of the submit control.") }, ["fields", "submitSelector"]),
    preview: (args, context) => ({ ...context.browser.previewSubmission(args.fields, requiredString(args, "submitSelector")), relativePath: "browser" }),
    execute: (args, context, revision) => withBrowserCancel(context, () => context.browser.submit(args.fields, requiredString(args, "submitSelector"), revision)),
    summarize: () => "Submitted approved browser form",
  },
];

function files(context: ToolContext): WorkspaceFiles {
  if (!context.workspace) throw new Error("No approved workspace is active.");
  return context.workspace;
}
const git = (context: ToolContext): WorkspaceGit => new WorkspaceGit(files(context).root);

const filePreview = (preview: { path: string; summary: string; diff: string; revision: string; before?: string; after?: string; confirmationPhrase?: string }): ToolPreview => {
  const { path, ...rest } = preview;
  return { ...rest, relativePath: path };
};

function readRange(workspace: WorkspaceFiles, args: ToolArguments): unknown {
  const file = workspace.readFile(requiredString(args, "path"));
  const start = typeof args.start_line === "number" ? Math.max(1, Math.trunc(args.start_line)) : 1;
  const end = typeof args.end_line === "number" ? Math.trunc(args.end_line) : undefined;
  if (start === 1 && end === undefined) return file;
  const lines = file.content.split("\n");
  if (start > lines.length) throw new Error(`The file has only ${lines.length} lines.`);
  if (end !== undefined && end < start) throw new Error("end_line must not be before start_line.");
  return { path: file.path, startLine: start, endLine: Math.min(end ?? lines.length, lines.length), totalLines: lines.length, content: lines.slice(start - 1, end).join("\n") };
}

/** Applies an exact replacement, tolerating a model that wrote \n for a file that uses \r\n. */
export function editedContent(workspace: Pick<WorkspaceFiles, "readFile">, args: ToolArguments): string {
  const { content } = workspace.readFile(requiredString(args, "path"));
  let before = requiredString(args, "old_text"), after = anyString(args, "new_text");
  if (before === after) throw new Error("old_text and new_text are the same.");
  if (!content.includes(before) && content.includes("\r\n")) {
    before = before.replace(/\r?\n/g, "\r\n");
    after = after.replace(/\r?\n/g, "\r\n");
  }
  const parts = content.split(before);
  if (parts.length === 1) throw new Error("old_text was not found. Read the file and copy the passage exactly.");
  if (parts.length > 2 && args.replace_all !== true) throw new Error(`old_text appears ${parts.length - 1} times. Include more surrounding text, or set replace_all.`);
  return parts.join(after);
}

async function runCommand(args: ToolArguments, context: ToolContext, approvedRevision: string): Promise<unknown> {
  const runner = new WorkspaceCommandRunner(files(context).root);
  const preview = runner.preview(requiredPreset(args));
  if (preview.revision !== approvedRevision) throw new Error("The package script changed after approval.");
  const cancel = (): void => { runner.cancel(); };
  context.signal.addEventListener("abort", cancel, { once: true });
  try {
    const result = await runner.run(preview, { onOutput: context.onOutput });
    context.onReceiptDetails(result);
    const output = { ...result, stdout: lastPart(redactSensitiveText(result.stdout, 256 * 1024)), stderr: lastPart(redactSensitiveText(result.stderr, 256 * 1024)) };
    // The agent needs the output to fix a failing script, so it travels with the error.
    if (result.exitCode !== 0) throw new Error(`The ${result.preset} preset exited with code ${result.exitCode}.\n${output.stdout}\n${output.stderr}`.trim());
    return output;
  } finally { context.signal.removeEventListener("abort", cancel); }
}

/** Command failures are usually summarized at the end of the output. */
const lastPart = (value: string, limit = 16_000): string => value.length <= limit ? value : `[Earlier output omitted]\n${value.slice(-limit)}`;

async function withBrowserCancel<T>(context: ToolContext, work: () => Promise<T>): Promise<T> {
  const cancel = (): void => context.browser.cancel();
  context.signal.addEventListener("abort", cancel, { once: true });
  try { return await work(); } finally { context.signal.removeEventListener("abort", cancel); }
}

function requiredString(args: ToolArguments, key: string): string {
  const value = args[key];
  if (typeof value !== "string" || !value.length) throw new Error(`${key} must be a non-empty string.`);
  return value;
}
function anyString(args: ToolArguments, key: string): string {
  const value = args[key];
  if (typeof value !== "string") throw new Error(`${key} must be a string.`);
  return value;
}
function optionalString(args: ToolArguments, key: string): string | undefined {
  const value = args[key];
  return typeof value === "string" && value.length ? value : undefined;
}
function requiredStrings(args: ToolArguments, key: string): string[] {
  const value = args[key];
  if (!Array.isArray(value) || !value.length || value.length > 100 || value.some((item) => typeof item !== "string" || !item.length)) {
    throw new Error(`${key} must contain 1 to 100 non-empty strings.`);
  }
  return value as string[];
}
function requiredPreset(args: ToolArguments): CommandPreset {
  const value = requiredString(args, "preset");
  if (!commandPresetNames.includes(value as CommandPreset)) throw new Error("Only test, lint, typecheck, and build presets are allowlisted.");
  return value as CommandPreset;
}
