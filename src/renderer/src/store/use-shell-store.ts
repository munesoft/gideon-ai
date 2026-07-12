import { create } from "zustand";
import { readThemePreference, THEME_STORAGE_KEY, type ThemePreference } from "../theme";

export type GideonMode = "ask" | "act" | "mission" | "automate";

type ShellState = {
  mode: GideonMode;
  contextOpen: boolean;
  theme: ThemePreference;
  setMode: (mode: GideonMode) => void;
  toggleContext: () => void;
  setTheme: (theme: ThemePreference) => void;
};

export const useShellStore = create<ShellState>((set) => ({
  mode: "ask",
  contextOpen: true,
  theme: readThemePreference(typeof window === "undefined" ? null : window.localStorage),
  setMode: (mode) => set({ mode }),
  toggleContext: () => set((state) => ({ contextOpen: !state.contextOpen })),
  setTheme: (theme) => {
    try { window.localStorage.setItem(THEME_STORAGE_KEY, theme); } catch { /* Preference still applies for this session. */ }
    set({ theme });
  },
}));
