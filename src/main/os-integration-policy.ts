const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type DeepLink = { target: "conversation" | "mission" | "approval"; id: string };

/**
 * Validates a gideon:// deep link. Only `gideon://open/<target>/<uuid>` is accepted; anything
 * else — extra segments, non-UUID identifiers, other hosts or schemes — is rejected so a link
 * can never smuggle paths, scripts, or commands into the application.
 */
export function parseDeepLink(url: string): DeepLink | null {
  if (typeof url !== "string" || url.length > 200) return null;
  const match = /^gideon:\/\/open\/(conversation|mission|approval)\/([0-9a-f-]{36})\/?$/i.exec(url.trim());
  if (!match || !uuidPattern.test(match[2]!)) return null;
  return { target: match[1]!.toLowerCase() as DeepLink["target"], id: match[2]!.toLowerCase() };
}

const modifierPattern = /^(CommandOrControl|CmdOrCtrl|Ctrl|Control|Alt|Shift|Super)$/i;
const keyPattern = /^([A-Z0-9]|F([1-9]|1[0-9]|2[0-4])|Space|Tab|Backspace|Delete|Insert|Return|Enter|Up|Down|Left|Right|Home|End|PageUp|PageDown|Escape|Plus|Minus)$/i;

/** Normalizes a user-supplied accelerator; returns null when it is not a safe modifier+key chord. */
export function normalizeShortcut(accelerator: string): string | null {
  const parts = accelerator.trim().split("+").map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2 || parts.length > 4) return null;
  const key = parts.at(-1)!;
  const modifiers = parts.slice(0, -1);
  if (!keyPattern.test(key) || !modifiers.every((modifier) => modifierPattern.test(modifier))) return null;
  const seen = new Set(modifiers.map((modifier) => modifier.toLowerCase()));
  if (seen.size !== modifiers.length) return null;
  const casedKey = key.length === 1 ? key.toUpperCase() : key[0]!.toUpperCase() + key.slice(1);
  return [...modifiers.map((modifier) => modifier[0]!.toUpperCase() + modifier.slice(1)), casedKey].join("+");
}

/** Fallback chords tried in order when the requested Lens shortcut is taken by another program. */
export const lensShortcutFallbacks = ["Alt+Space", "Ctrl+Alt+Space", "Ctrl+Shift+Space", "Ctrl+Alt+G"] as const;

export type JumpListTask = { id: string; title: string; description: string; args: string };

export function buildJumpListTasks(): JumpListTask[] {
  return [
    { id: "new-conversation", title: "New conversation", description: "Start a new Gideon conversation", args: "--new-conversation" },
    { id: "open-lens", title: "Open Gideon Lens", description: "Open the quick Gideon Lens window", args: "--open-lens" },
    { id: "open-missions", title: "Missions", description: "Open the mission workspace", args: "--open-missions" },
  ];
}

export type ShutdownActivity = { runningMissions: number; activeWorkflowRuns: number; pendingApprovals: number };

/** Quit must pause for confirmation while missions, workflow runs, or approvals are in flight. */
export function shouldConfirmShutdown(activity: ShutdownActivity): boolean {
  return activity.runningMissions > 0 || activity.activeWorkflowRuns > 0 || activity.pendingApprovals > 0;
}

export function describeShutdownActivity(activity: ShutdownActivity): string {
  const parts: string[] = [];
  if (activity.runningMissions) parts.push(`${activity.runningMissions} running mission${activity.runningMissions === 1 ? "" : "s"}`);
  if (activity.activeWorkflowRuns) parts.push(`${activity.activeWorkflowRuns} active automation run${activity.activeWorkflowRuns === 1 ? "" : "s"}`);
  if (activity.pendingApprovals) parts.push(`${activity.pendingApprovals} approval${activity.pendingApprovals === 1 ? "" : "s"} awaiting your decision`);
  return parts.join(", ");
}
