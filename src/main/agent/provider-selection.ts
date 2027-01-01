import { isLocalProvider } from "@shared/provider-catalog";
import type { StoredProvider } from "../data/repositories";

type SelectionOptions = {
  attempted?: string[];
  /** Organization policy. */
  allowed?: (provider: StoredProvider) => boolean;
  /** Set once a request contains content that must not leave this computer. */
  localOnly?: boolean;
  now?: number;
};

export const runsLocally = (provider: Pick<StoredProvider, "provider" | "baseUrl" | "model">): boolean => isLocalProvider(provider.provider, provider.baseUrl, provider.model);

/** True when a request that starts on this profile must never be resent to a hosted service. */
export const staysLocal = (provider: StoredProvider): boolean => provider.localOnly || runsLocally(provider);

/**
 * The active profile always comes first. Another profile is used only when the active one just
 * failed or is cooling down after repeated failures, and a request that started on a local model
 * only ever moves to another local model. A cooling-down profile is still used when it is the only choice.
 */
export function selectProvider(providers: StoredProvider[], active: StoredProvider | null, options: SelectionOptions = {}): StoredProvider | null {
  const { attempted = [], allowed = () => true, now = Date.now() } = options;
  if (!active) return null;
  const localOnly = options.localOnly || staysLocal(active);
  const ordered = [active, ...providers.filter((provider) => provider.id !== active.id)];
  const eligible = ordered.filter((provider) => !attempted.includes(provider.id) && allowed(provider) && (!(localOnly || provider.localOnly) || runsLocally(provider)));
  const ready = eligible.find((provider) => !provider.circuitOpenUntil || Date.parse(provider.circuitOpenUntil) <= now);
  return ready ?? (attempted.length ? null : eligible[0] ?? null);
}
