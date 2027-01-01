import { create } from "zustand";
import { readThemePreference, THEME_STORAGE_KEY, type ThemePreference } from "../theme";

const RAIL_STORAGE_KEY = "gideon.menu-expanded";

export type GideonMode = "ask" | "act" | "mission" | "automate";

type ShellState = {
  mode: GideonMode;
  contextOpen: boolean;
  railExpanded: boolean;
  theme: ThemePreference;
  setMode: (mode: GideonMode) => void;
  toggleContext: () => void;
  toggleRail: () => void;
  setTheme: (theme: ThemePreference) => void;
};

export const useShellStore = create<ShellState>((set) => ({
  mode: "ask",
  contextOpen: true,
  railExpanded: typeof window !== "undefined" && window.localStorage.getItem(RAIL_STORAGE_KEY) === "1",
  theme: readThemePreference(typeof window === "undefined" ? null : window.localStorage),
  setMode: (mode) => set({ mode }),
  toggleContext: () => set((state) => ({ contextOpen: !state.contextOpen })),
  toggleRail: () => set((state) => {
    const railExpanded = !state.railExpanded;
    try { window.localStorage.setItem(RAIL_STORAGE_KEY, railExpanded ? "1" : "0"); } catch { /* The choice still applies for this session. */ }
    return { railExpanded };
  }),
  setTheme: (theme) => {
    try { window.localStorage.setItem(THEME_STORAGE_KEY, theme); } catch { /* Preference still applies for this session. */ }
    set({ theme });
  },
}));
