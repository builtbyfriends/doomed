// Pure resolution of Doomed feature flags across channel defaults, config, and `DOOMED_FLAGS` overrides.
import {
  FLAG_KEYS,
  FLAG_WILDCARD,
  LOCAL_ONLY,
  OPT_IN_ONLY,
  UI_FLAGS,
  type ExperimentalConfig,
  type FlagKey,
} from "./registry";

export type FlagChannel = "local" | "dev" | "canary" | "lkgr" | "stable" | (string & {});

export type FlagSource = "env" | "config" | "default";

export interface FlagState {
  readonly enabled: boolean;
  /** Which layer decided `enabled` (highest priority first: `env` > `config` > `default`). */
  readonly source: FlagSource;
}

export interface ResolveFlagsInput {
  readonly config?: ExperimentalConfig;
  readonly channel: FlagChannel;
  /** Raw `DOOMED_FLAGS` string, e.g. `"all,-dev_usage_counters"` or `"experimental_api_warnings"`. */
  readonly overrides?: string;
}

/** Returns true when `channel` is a local development channel (`local` or `dev`). */
export function isDevChannel(channel: string): boolean {
  return channel === "local" || channel === "dev";
}

/**
 * Parses `DOOMED_FLAGS` into a map of flag names to booleans.
 * Supports comma-separated entries with optional `-` negation and the `all` wildcard.
 */
export function parseFlagOverrides(raw?: string): Map<string, boolean> {
  const parsed = new Map<string, boolean>();
  if (!raw) return parsed;
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("-")) {
      const name = trimmed.slice(1).trim();
      if (name) parsed.set(name, false);
    } else {
      parsed.set(trimmed, true);
    }
  }
  return parsed;
}

/**
 * Resolves every registered flag using OpenCode's precedence order:
 *   1. `LOCAL_ONLY` guard: hard-off outside `local`/`dev` builds regardless of env or config.
 *   2. `DOOMED_FLAGS` env override (`key` / `-key`, then `all` skipping `OPT_IN_ONLY`).
 *   3. `doomed.config.ts` `experimental.<key>`, then `experimental.allFlags: true` (skipping `OPT_IN_ONLY`;
 *      `allFlags: false` falls through to build defaults).
 *   4. Build channel default: ON in `local`/`dev` unless in `OPT_IN_ONLY`; OFF in all release channels.
 */
export function resolveFlags(input: ResolveFlagsInput): Record<FlagKey, FlagState> {
  const dev = isDevChannel(input.channel);
  const env = parseFlagOverrides(input.overrides);
  const envAll = env.get(FLAG_WILDCARD) === true;
  const config = input.config;
  const configAll = config?.allFlags === true;

  const resolved = {} as Record<FlagKey, FlagState>;
  for (const key of FLAG_KEYS) {
    if (LOCAL_ONLY.has(key) && !dev) {
      resolved[key] = { enabled: false, source: "default" };
      continue;
    }
    const optInOnly = OPT_IN_ONLY.has(key);
    const envValue = env.get(key) ?? (envAll && !optInOnly ? true : undefined);
    if (envValue !== undefined) {
      resolved[key] = { enabled: envValue, source: "env" };
      continue;
    }
    const cfgValue = config?.[key] ?? (configAll && !optInOnly ? true : undefined);
    if (cfgValue !== undefined) {
      resolved[key] = { enabled: cfgValue, source: "config" };
      continue;
    }
    resolved[key] = { enabled: !optInOnly && dev, source: "default" };
  }
  return resolved;
}

/** Filters resolved flags down to the client-safe `UI_FLAGS` allowlist. */
export function uiFlagsOf(resolved: Record<FlagKey, FlagState>): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const key of UI_FLAGS) {
    out[key] = resolved[key].enabled;
  }
  return out;
}
