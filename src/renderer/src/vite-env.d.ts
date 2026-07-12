/// <reference types="vite/client" />

import type { GideonDesktopApi } from "@shared/contracts";

declare global {
  interface Window {
    gideon: GideonDesktopApi;
  }
}

export {};
