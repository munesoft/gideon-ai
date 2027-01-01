import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { developmentAppId, gideonAppId, repairShortcuts } from "../src/main/windows-identity";

describe("Start menu shortcut repair", () => {
  let folder: string, executable: string;
  beforeEach(() => { folder = mkdtempSync(join(tmpdir(), "gideon-shortcuts-")); executable = join(folder, "Gideon.exe"); writeFileSync(executable, ""); });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  const run = (name: string, target: string, appUserModelId: string) => {
    const path = join(folder, name), writeShortcutLink = vi.fn(() => true);
    writeFileSync(path, "");
    repairShortcuts(folder, executable, { readShortcutLink: () => ({ target, appUserModelId }), writeShortcutLink });
    return { kept: existsSync(path), writeShortcutLink, path };
  };

  it("removes the Electron shortcut that an older source build left under Gideon's ID", () => {
    expect(run("Electron.lnk", "D:\\gideon\\node_modules\\electron\\dist\\electron.exe", gideonAppId).kept).toBe(false);
  });
  it("leaves shortcuts that belong to something else", () => {
    expect(run("Electron.lnk", "C:\\Tools\\electron.exe", "com.example.other").kept).toBe(true);
    expect(run("Electron.lnk", "C:\\Tools\\electron.exe", developmentAppId).kept).toBe(true);
  });
  it("points a shortcut for a missing copy at this one, and keeps a working one", () => {
    const missing = run("Gideon.lnk", join(folder, "gone", "Gideon.exe"), gideonAppId);
    expect(missing.writeShortcutLink).toHaveBeenCalledWith(missing.path, "update", expect.objectContaining({ target: executable, icon: executable }));
    const working = run("Gideon.lnk", executable, gideonAppId);
    expect(working.kept).toBe(true);
    expect(working.writeShortcutLink).not.toHaveBeenCalled();
  });
  it("never throws for an unreadable shortcut", () => {
    writeFileSync(join(folder, "Gideon.lnk"), "");
    expect(() => repairShortcuts(folder, executable, { readShortcutLink: () => { throw new Error("bad"); }, writeShortcutLink: () => false })).not.toThrow();
  });
});
