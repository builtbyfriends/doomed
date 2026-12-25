// Single source of truth for Doomed feature flags.
// Adding a flag is one line here plus one metadata row in `tools/experiments.tsv`.
// Shipping a feature means deleting its flag, its metadata row, and the branches that read it.

/** Wildcard entry in `DOOMED_FLAGS` that enables every flag except `OPT_IN_ONLY` (e.g. `all,-dev_usage_counters`). */
export const FLAG_WILDCARD = "all" as const;

/**
 * All in-flight feature flags.
 * Flags default to ON in `local` and `dev` builds and OFF in releases (`canary`, `lkgr`, `stable`),
 * except `OPT_IN_ONLY` flags (off everywhere until named) and `LOCAL_ONLY` flags (hard-off outside `local`/`dev`).
 */
export const FLAG_REGISTRY = {
  dev_usage_counters:
    "Track per-flag evaluation hit counts in local and dev builds using the zero-allocation bitset counter table.",
  experimental_api_warnings:
    "Log a one-time warning in local and dev builds when an app invokes an API from doomed/experimental.",
  local_flag_inspector:
    "Allow local and dev runtimes to expose live flag bitset and usage telemetry for debugging.",
  typography_hierarchy_audit:
    "Enable mechanical typography, APCA contrast, and Band-2 stylistic craft checks in auditFrame and doomed/experimental.",
  viewport_bounded_overlays:
    "Auto-bound and scroll overflowing overlays in Layout, enable opt-out AppTest autoAudit, and audit exploreBfs screens.",
} as const satisfies Record<string, string>;

export type FlagKey = keyof typeof FLAG_REGISTRY;

/** Ordered keys matching the dense integer slot indices used by `FlagFastTable`. */
export const FLAG_KEYS = /* @__PURE__ */ Object.keys(FLAG_REGISTRY) as readonly FlagKey[];

/** Dense 0..N-1 slot index per flag key for zero-allocation typed-array lookups. */
export const FLAG_INDEX: Readonly<Record<FlagKey, number>> = /* @__PURE__ */ (() =>
  Object.freeze(Object.fromEntries(FLAG_KEYS.map((key, index) => [key, index])) as Record<FlagKey, number>))();

/** Flags that are off in every build (including `local`/`dev`) and skipped by `all` / `allFlags` until named explicitly. */
export const OPT_IN_ONLY: ReadonlySet<FlagKey> = /* @__PURE__ */ new Set<FlagKey>(["experimental_api_warnings"]);

/** Flags that stay hard-off outside `local` and `dev` builds regardless of `DOOMED_FLAGS` or `doomed.config.ts`. */
export const LOCAL_ONLY: ReadonlySet<FlagKey> = /* @__PURE__ */ new Set<FlagKey>(["local_flag_inspector"]);

/** Allowlist of flags safe to expose to UI/client surfaces so internal flags do not leak into client payloads. */
export const UI_FLAGS: readonly FlagKey[] = ["dev_usage_counters"];

/** Flag configuration block in `doomed.config.ts` under `experimental`. */
export type ExperimentalConfig = {
  /**
   * Enable all flags except `OPT_IN_ONLY` on any channel, like `DOOMED_FLAGS=all`.
   * Explicit per-flag keys take precedence; `false` falls through to build defaults.
   */
  allFlags?: boolean;
} & Partial<Record<FlagKey, boolean>>;
