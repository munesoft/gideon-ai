import { createRequire } from "node:module";
import type { SystemSnapshot } from "@shared/contracts";

type FrameworkModule = {
  listProviders?: () => string[];
};

type FrameworkPackage = {
  version?: string;
};

export type RuntimeStatus = SystemSnapshot["runtime"];

const loadPackage = createRequire(import.meta.url);

export function inspectAgentFramework(): RuntimeStatus {
  try {
    const framework = loadPackage("@munesoft/agent") as FrameworkModule;
    const packageMetadata = loadPackage("@munesoft/agent/package.json") as FrameworkPackage;
    const providers = framework.listProviders?.() ?? [];

    return {
      state: "ready",
      frameworkVersion: packageMetadata.version ?? null,
      providerCount: providers.length,
      detail: "Agent runtime loaded and provider adapters discovered.",
    };
  } catch (error) {
    return {
      state: "unavailable",
      frameworkVersion: null,
      providerCount: 0,
      detail: error instanceof Error ? error.message : "Agent runtime could not be inspected.",
    };
  }
}
