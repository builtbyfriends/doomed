// Runtime facade for Doomed's Experiments -> Permanent Feature flag flow.
// Backed by a single-source-of-truth registry (`flags/registry.ts`), pure channel/override
// resolution (`flags/resolve.ts`), and an O(1) bitset + dev counter table (`flags/fast-check.ts`).
import { FlagFastTable, type FlagUsageEntry, type PersistedFlagUsage } from "./flags/fast-check";
import {
  FLAG_INDEX,
  FLAG_KEYS,
  FLAG_REGISTRY,
  FLAG_WILDCARD,
  LOCAL_ONLY,
  OPT_IN_ONLY,
  UI_FLAGS,
  type ExperimentalConfig,
  type FlagKey,
} from "./flags/registry";
import {
  isDevChannel,
  parseFlagOverrides,
  resolveFlags,
  uiFlagsOf,
  type FlagChannel,
  type FlagSource,
  type FlagState,
  type ResolveFlagsInput,
} from "./flags/resolve";

declare const __DOOMED_CHANNEL__: string | undefined;
declare const __DOOMED_STRIP_CHECKS__: boolean | undefined;

export {
  FLAG_INDEX,
  FLAG_KEYS,
  FLAG_REGISTRY,
  FLAG_WILDCARD,
  FlagFastTable,
  LOCAL_ONLY,
  OPT_IN_ONLY,
  UI_FLAGS,
  isDevChannel,
  parseFlagOverrides,
  resolveFlags,
  uiFlagsOf,
};
export type {
  ExperimentalConfig,
  FlagChannel,
  FlagKey,
  FlagSource,
  FlagState,
  FlagUsageEntry,
  PersistedFlagUsage,
  ResolveFlagsInput,
};

export interface ConfigureFlagsOptions {
  readonly config?: ExperimentalConfig;
  readonly channel?: FlagChannel;
  readonly overrides?: string;
  /** Explicitly toggle dev usage counting; defaults to `isDevChannel(channel) && dev_usage_counters`. */
  readonly countDevUses?: boolean;
}

export type FlagChangeListener = (changed: ReadonlySet<FlagKey>) => void;

function defaultBuildChannel(): FlagChannel {
  if (typeof __DOOMED_CHANNEL__ !== "undefined" && __DOOMED_CHANNEL__) return __DOOMED_CHANNEL__;
  if (typeof __DOOMED_STRIP_CHECKS__ !== "undefined" && __DOOMED_STRIP_CHECKS__) return "stable";
  return "local";
}

function defaultEnvOverrides(): string | undefined {
  return typeof process !== "undefined" ? process.env?.DOOMED_FLAGS : undefined;
}

let currentChannel: FlagChannel | undefined;
let currentConfig: ExperimentalConfig | undefined;
let currentOverrides: string | undefined;
let initialized = false;
let table: FlagFastTable | undefined;

const listeners = /* @__PURE__ */ new Set<FlagChangeListener>();

function ensureTable(): FlagFastTable {
  if (!table) {
    currentChannel = defaultBuildChannel();
    currentOverrides = defaultEnvOverrides();
    initialized = true;
    const resolved = resolveFlags({
      config: currentConfig,
      channel: currentChannel,
      overrides: currentOverrides,
    });
    table = new FlagFastTable(resolved, isDevChannel(currentChannel) && resolved.dev_usage_counters.enabled);
  }
  return table;
}

/** Returns the active build/runtime channel used for flag resolution. */
export function flagChannel(): FlagChannel {
  if (!initialized) ensureTable();
  return currentChannel!;
}

/**
 * Re-resolves all flags from channel, config, and env overrides, updates the fast bitset table
 * in place, and notifies subscribers if any flag flipped.
 */
export function configureFlags(options: ConfigureFlagsOptions = {}): ReadonlySet<FlagKey> {
  const active = ensureTable();
  currentChannel = options.channel ?? defaultBuildChannel();
  currentConfig = options.config;
  currentOverrides = "overrides" in options ? options.overrides : defaultEnvOverrides();

  const resolved = resolveFlags({
    config: currentConfig,
    channel: currentChannel,
    overrides: currentOverrides,
  });
  const countDevUses = options.countDevUses ?? (isDevChannel(currentChannel) && resolved.dev_usage_counters.enabled);
  const changedList = active.apply(resolved, { countDevUses });
  const changed = new Set<FlagKey>(changedList);
  if (changed.size > 0) {
    for (const listener of listeners) listener(changed);
  }
  return changed;
}

/** O(1) hot-path feature flag check. Automatically counts dev hits when running in `local`/`dev`. */
export function flagEnabled(key: FlagKey): boolean {
  return ensureTable().check(key);
}

/** Raw integer-slot O(1) bitset check for ultra-hot loops (`FLAG_INDEX.<key>`). */
export function flagSlotEnabled(slot: number): boolean {
  return ensureTable().checkSlot(slot);
}

/** Non-counting read of a flag's resolved boolean and origin (`env` | `config` | `default`). */
export function flagState(key: FlagKey): FlagState {
  return ensureTable().peek(key);
}

/** Non-counting snapshot of all registered flags and their resolved state. */
export function allFlags(): Record<FlagKey, FlagState> {
  return ensureTable().snapshotStates();
}

/** Returns only the client-safe `UI_FLAGS` subset for UI/client adaptation. */
export function uiFlags(): Record<string, boolean> {
  return uiFlagsOf(ensureTable().snapshotStates());
}

/** Subscribes to live flag flips (e.g. after config reload in `doomed dev`). Returns an unsubscribe callback. */
export function onFlagsChange(listener: FlagChangeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Returns dev usage counts for every flag (or only touched flags when `touchedOnly` is true). */
export function flagUsage(options?: { readonly touchedOnly?: boolean }): FlagUsageEntry[] {
  const active = ensureTable();
  return options?.touchedOnly ? active.touchedUsage() : active.snapshotUsage();
}

/** Resets accumulated in-memory dev usage counters. */
export function resetFlagUsage(): void {
  ensureTable().resetUsage();
}

/** Exports accumulated dev usage counts for persisting into `.doomed/flag-usage.json` or `tools/experiments.tsv`. */
export function exportFlagUsage(now?: string): PersistedFlagUsage {
  return ensureTable().exportUsage(now);
}

/** Merges previously exported dev usage counts into the active table. */
export function mergeFlagUsage(persisted: PersistedFlagUsage): void {
  ensureTable().mergeUsage(persisted);
}

/** Exposes the underlying `FlagFastTable` when `local_flag_inspector` is enabled in local/dev builds. */
export function inspectFlagTable(): FlagFastTable | undefined {
  if (!flagEnabled("local_flag_inspector")) return undefined;
  return ensureTable();
}

/**
 * Runs `fn` with temporary flag configuration and restores the prior configuration afterward.
 * Designed for deterministic tests without leaking global flag state.
 */
export function withFlags<T>(options: ConfigureFlagsOptions, fn: () => T): T {
  const active = ensureTable();
  const prevChannel = currentChannel!;
  const prevConfig = currentConfig;
  const prevOverrides = currentOverrides;
  const prevCounting = active.isCounting();
  configureFlags(options);
  try {
    return fn();
  } finally {
    configureFlags({
      channel: prevChannel,
      config: prevConfig,
      overrides: prevOverrides,
      countDevUses: prevCounting,
    });
  }
}
