// CLI command `doomed flags [--channel <ch>] [--json]` for inspecting resolved feature flags and dev usage counts.
import {
  allFlags,
  FLAG_KEYS,
  FLAG_REGISTRY,
  flagUsage,
  LOCAL_ONLY,
  OPT_IN_ONLY,
  UI_FLAGS,
  withFlags,
  type FlagChannel,
  type FlagKey,
  type FlagSource,
} from "@doomed/protocol/flags";
import type { Project } from "./project";

export interface FlagsReportEntry {
  readonly key: FlagKey;
  readonly enabled: boolean;
  readonly source: FlagSource;
  readonly mode: "dev-on" | "opt-in" | "local-only";
  readonly ui: boolean;
  readonly devHits: number;
  readonly description: string;
}

export interface FlagsReport {
  readonly ok: true;
  readonly command: "flags";
  readonly channel: FlagChannel;
  readonly overrides: string | null;
  readonly flags: FlagsReportEntry[];
  readonly next_actions: Array<{ readonly command: string; readonly description: string }>;
}

/** Builds a structured report of every registered flag for the given project, channel, and env overrides. */
export function buildFlagsReport(
  project: Project,
  options?: { readonly channel?: FlagChannel; readonly overrides?: string },
): FlagsReport {
  const channel = options?.channel ?? project.config.updates?.channel ?? "local";
  const overrides = options && "overrides" in options ? options.overrides : process.env.DOOMED_FLAGS;
  const { resolved, usageByKey } = withFlags(
    {
      channel,
      config: project.config.experimental,
      overrides,
    },
    () => ({
      resolved: allFlags(),
      usageByKey: new Map(flagUsage().map((u) => [u.key, u])),
    }),
  );
  const uiSet = new Set<FlagKey>(UI_FLAGS);

  const flags: FlagsReportEntry[] = FLAG_KEYS.map((key) => {
    const mode = LOCAL_ONLY.has(key) ? "local-only" : OPT_IN_ONLY.has(key) ? "opt-in" : "dev-on";
    return {
      key,
      enabled: resolved[key].enabled,
      source: resolved[key].source,
      mode,
      ui: uiSet.has(key),
      devHits: usageByKey.get(key)?.hits ?? 0,
      description: FLAG_REGISTRY[key],
    };
  });

  return {
    ok: true,
    command: "flags",
    channel,
    overrides: overrides?.trim() || null,
    flags,
    next_actions: [
      { command: "DOOMED_FLAGS=all doomed flags --json", description: "Preview flags with all non-opt-in experiments enabled" },
      { command: "doomed flags --channel stable --json", description: "Verify release-channel defaults (off unless opted in)" },
    ],
  };
}

/** CLI handler for `doomed flags [--channel <ch>] [--json]`. */
export async function flagsCommand(
  project: Project,
  options: { readonly channel?: string; readonly json?: boolean } = {},
): Promise<void> {
  const report = buildFlagsReport(project, { channel: options.channel });
  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  console.log(`Flags (channel: ${report.channel}${report.overrides ? `, DOOMED_FLAGS=${report.overrides}` : ""})`);
  for (const entry of report.flags) {
    const state = entry.enabled ? "ON " : "OFF";
    const uiTag = entry.ui ? " ui" : "";
    console.log(`  ${state}  ${entry.key}  [${entry.mode}${uiTag}] (${entry.source}, devHits=${entry.devHits}) — ${entry.description}`);
  }
}
