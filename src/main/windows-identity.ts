import { existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Shell } from "electron";

/** Windows groups taskbar buttons by this ID, and takes their icon from a Start menu shortcut that has the same one. */
export const gideonAppId = "com.munesoft.gideon";
/** Source builds run as electron.exe, so they need their own ID to keep its icon off the installed app. */
export const developmentAppId = `${gideonAppId}.development`;

/**
 * Repairs the user's Start menu shortcuts that would give Gideon the wrong taskbar icon: one that an
 * older source build left for electron.exe, and one for a portable copy that was moved or deleted.
 */
export function repairShortcuts(folder: string, executable: string, shell: Pick<Shell, "readShortcutLink" | "writeShortcutLink">): void {
  for (const name of ["Electron.lnk", "Gideon.lnk"]) {
    const path = join(folder, name);
    try {
      if (!existsSync(path)) continue;
      const shortcut = shell.readShortcutLink(path);
      if (shortcut.appUserModelId !== gideonAppId) continue;
      if (/[\\/]electron\.exe$/i.test(shortcut.target)) rmSync(path);
      else if (!existsSync(shortcut.target)) shell.writeShortcutLink(path, "update", { target: executable, cwd: dirname(executable), icon: executable, iconIndex: 0 });
    } catch { /* A shortcut only affects the icon, so it must never stop Gideon from starting. */ }
  }
}
