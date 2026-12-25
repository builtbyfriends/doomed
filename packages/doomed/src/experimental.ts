// Experimental public API namespace (`doomed/experimental`).
// Experimental: may change or be removed without compatibility guarantees.
// To graduate an API, move it into `packages/doomed/src/index.ts` (`doomed`) and delete it here.
import {
  exportFlagUsage,
  flagChannel,
  flagEnabled,
  flagUsage,
  inspectFlagTable,
  isDevChannel,
  type FlagFastTable,
  type FlagUsageEntry,
  type PersistedFlagUsage,
} from "@doomed/protocol/flags";

export const EXPERIMENTAL_NAMESPACE = "doomed/experimental" as const;

const warnedApis = new Set<string>();

/**
 * Wraps an experimental API so that when `experimental_api_warnings` is opted in during local/dev
 * runs, callers receive a single clear notice that the API carries no compatibility guarantee.
 */
export function defineExperimentalApi<T extends (...args: any[]) => any>(name: string, fn: T): T {
  return ((...args: Parameters<T>): ReturnType<T> => {
    if (isDevChannel(flagChannel()) && flagEnabled("experimental_api_warnings") && !warnedApis.has(name)) {
      warnedApis.add(name);
      console.warn(`[${EXPERIMENTAL_NAMESPACE}] "${name}" is experimental and may change or be removed without notice.`);
    }
    return fn(...args);
  }) as T;
}

/** Clears the one-time dev warning cache (intended for tests). */
export function resetExperimentalWarnings(): void {
  warnedApis.clear();
}

/**
 * Experimental: returns the live O(1) bitset/counter table in local/dev builds when
 * `local_flag_inspector` is enabled; always returns `undefined` in release builds.
 */
export const experimentalFlagTable: () => FlagFastTable | undefined = defineExperimentalApi(
  "experimentalFlagTable",
  () => inspectFlagTable(),
);

/**
 * Experimental: returns dev evaluation hit counts accumulated by the fast-check bitset table.
 */
export const experimentalDevUsageSnapshot: (options?: {
  readonly touchedOnly?: boolean;
}) => FlagUsageEntry[] = defineExperimentalApi("experimentalDevUsageSnapshot", (options) => flagUsage(options));

/**
 * Experimental: exports touched dev flag usage counts as a JSON-serializable payload.
 */
export const experimentalExportFlagUsage: (now?: string) => PersistedFlagUsage = defineExperimentalApi(
  "experimentalExportFlagUsage",
  (now) => exportFlagUsage(now),
);

export { auditDesign, CORE_DESIGN_RULES, formatDesignAudit } from "@doomed/ui/inspect/design";
export type { DesignAuditOptions, DesignFamily, DesignFinding, DesignRule } from "@doomed/ui/inspect/design";
export {
  analyzeAlignment,
  analyzeConcentricRadii,
  analyzeGestaltProximity,
  analyzeTargetSpacing,
  largestEmptyRect,
} from "@doomed/ui/inspect/geometry";
export type {
  AlignmentReport,
  ConcentricRadiusIssue,
  EmptyVoid,
  GestaltProximityIssue,
  NearMissAlignment,
  TargetSpacingIssue,
} from "@doomed/ui/inspect/geometry";
export { APCA_HALATION_LC, calcAPCA, isDarkHalation, minApcaLc } from "@doomed/protocol/tokens/apca";
export { apcaContrast, apcaMinLc } from "@doomed/protocol/tokens/color-math";
export { auditStylistics, auditTextScale, formatStylistics } from "@doomed/ui/inspect/audit";
export type { StylisticOptions, StylisticReport, StylisticRule } from "@doomed/ui/inspect/audit";
export { findCvdCollisions, oklabDeltaE, simulateCvd } from "@doomed/protocol/tokens/cvd";
export type { CvdCollision, CvdKind } from "@doomed/protocol/tokens/cvd";
