import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  root: import.meta.dirname,
  resolve: {
    alias: {
      "@shared": resolve(import.meta.dirname, "src/shared"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    passWithNoTests: false,
    // Several suites start real npm, Git, and server processes, which are slow on a busy machine.
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
