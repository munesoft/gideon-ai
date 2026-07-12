import { describe, expect, it } from "vitest";
import { readThemePreference, resolveTheme } from "../src/renderer/src/theme";

describe("theme preference", () => {
  it("resolves explicit themes independently of the operating system", () => {
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
  });

  it("follows the operating system in system mode", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });

  it("loads only recognized persisted preferences", () => {
    expect(readThemePreference({ getItem: () => "light" })).toBe("light");
    expect(readThemePreference({ getItem: () => "invalid" })).toBe("system");
    expect(readThemePreference(null)).toBe("system");
  });

  it("falls back safely when storage is unavailable", () => {
    expect(readThemePreference({ getItem: () => { throw new Error("blocked"); } })).toBe("system");
  });
});
