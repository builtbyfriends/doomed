// Mechanical experiments & feature-flag governance checker, red-flag gate, and dev-usage sync tool.
// Enforces:
//   1. 1:1 parity between `packages/doomed/src/flags/registry.ts` and `tools/experiments.tsv`
//   2. Stable public surface lock (`tools/stable-surface.tsv`): new exports in `src/index.ts` or new
//      CLI commands cannot skip `doomed/experimental` + flag graduation
//   3. Ad-hoc env/config bypass detection (`bypassed-flag-registry`) and dead-flag detection (`unused-registered-flag`)
//   4. Diff-level feature gate (`--diff [base]` / `--staged`): catches unearned surface promotions,
//      ungated new feature files, and ungated `feat` commits/diffs
//   5. Sanctioned graduation (`--graduate <flag-key>`) and dev-usage sync (`--sync`)
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import type { PersistedFlagUsage } from "../packages/protocol/src/flags/fast-check";
import {
  FLAG_REGISTRY,
  LOCAL_ONLY,
  OPT_IN_ONLY,
  UI_FLAGS,
  type FlagKey,
} from "../packages/protocol/src/flags/registry";

export type ExperimentMode = "dev-on" | "opt-in" | "local-only";
export type SurfaceKind = "export" | "cli";

export interface ExperimentMetadataRow {
  readonly key: string;
  readonly mode: ExperimentMode;
  readonly ui: boolean;
  readonly owner: string;
  readonly added: string;
  readonly target: string;
  readonly staticSites: number;
  readonly devUses: number;
  readonly description: string;
}

export interface StableSurfaceRow {
  readonly kind: SurfaceKind;
  readonly symbol: string;
  /** Either `"grandfathered"` (pre-existing baseline) or `"graduated:<flag_key>"`. */
  readonly provenance: string;
  readonly since: string;
}

export type ExperimentIssueCode =
  | "manifest-missing"
  | "manifest-parse-error"
  | "missing-metadata"
  | "orphan-metadata"
  | "mode-mismatch"
  | "ui-mismatch"
  | "invalid-metadata"
  | "description-drift"
  | "static-sites-drift"
  | "experimental-export-leak"
  | "surface-manifest-missing"
  | "surface-parse-error"
  | "skipped-experiment-export"
  | "skipped-experiment-cli-command"
  | "bypassed-flag-registry"
  | "unused-registered-flag"
  | "unearned-surface-promotion"
  | "ungated-new-feature-file"
  | "ungated-feat-commit";

export interface ExperimentIssue {
  readonly code: ExperimentIssueCode;
  readonly redFlag?: boolean;
  readonly key?: string;
  readonly path: string;
  readonly message: string;
  readonly remediation?: string;
}

export interface ExperimentCheckReport {
  readonly ok: boolean;
  readonly redFlagCount: number;
  readonly issues: ExperimentIssue[];
  readonly rows: ExperimentMetadataRow[];
  readonly staticSites: Record<string, number>;
  readonly stats: {
    readonly registeredFlags: number;
    readonly metadataRows: number;
    readonly stableExports: number;
    readonly stableCliCommands: number;
    readonly totalStaticSites: number;
    readonly totalDevUses: number;
  };
}

export interface CheckExperimentsOptions {
  readonly rootDir: string;
  readonly manifestPath?: string;
  readonly surfaceManifestPath?: string;
  readonly sourceRoots?: readonly string[];
  readonly indexBarrelPath?: string;
  readonly cliIndexPath?: string;
  readonly cliGuidePath?: string;
  readonly registry?: Readonly<Record<string, string>>;
  readonly optInOnly?: ReadonlySet<string>;
  readonly localOnly?: ReadonlySet<string>;
  readonly uiFlags?: readonly string[];
  /** Skip stable-surface lock check (only for isolated unit fixtures without a surface manifest). */
  readonly skipSurfaceLock?: boolean;
}

export interface SyncExperimentsOptions extends CheckExperimentsOptions {
  readonly usageFile?: string;
  readonly extraDevUses?: Readonly<Record<string, number>>;
}

export interface FeatureGateDiffInput {
  /** Newly added file paths (repo-relative) and their full text contents. */
  readonly addedFiles: ReadonlyArray<{ readonly path: string; readonly content: string }>;
  /** Modified file paths (repo-relative) with added lines and removed lines. */
  readonly modifiedFiles: ReadonlyArray<{
    readonly path: string;
    readonly addedLines: readonly string[];
    readonly removedLines: readonly string[];
  }>;
  /** Commit subjects in the inspected range (e.g. `feat(ui): ...`). */
  readonly commitSubjects?: readonly string[];
  /** Previous contents of `tools/experiments.tsv` at the base ref (if any). */
  readonly baseExperimentsTsv?: string;
  /** Current contents of `tools/experiments.tsv` (if any). */
  readonly headExperimentsTsv?: string;
  /** Previous contents of `tools/stable-surface.tsv` at the base ref (if any). */
  readonly baseSurfaceTsv?: string;
  /** Current contents of `tools/stable-surface.tsv` (if any). */
  readonly headSurfaceTsv?: string;
  /** Previous contents of `packages/doomed/src/experimental.ts` at the base ref (if any). */
  readonly baseExperimentalTs?: string;
  /** Current contents of `packages/doomed/src/experimental.ts` (if any). */
  readonly headExperimentalTs?: string;
  /** Minimum net added source lines in `src/`+`cli/` to trigger ungated-feature scrutiny without a `feat:` commit. */
  readonly largeFeatureLineThreshold?: number;
}

export interface FeatureGateReport {
  readonly ok: boolean;
  readonly redFlagCount: number;
  readonly issues: ExperimentIssue[];
  readonly graduatedFlags: string[];
  readonly addedFlags: string[];
}

export interface GraduateExperimentOptions extends CheckExperimentsOptions {
  readonly flagKey: string;
  readonly date?: string;
}

const IGNORED_DIRS = new Set(["node_modules", ".git", "dist", "target", ".doomed"]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PROVENANCE_RE = /^(grandfathered|graduated:[a-z][a-z0-9_]*)$/;
const EXEMPT_HEADER_RE = /\/\/\s*@experiment-exempt:\s*(.{8,})/;
const FLAG_CALL_RE = /\b(flagEnabled|flagSlotEnabled)\s*\(/;
const BYPASS_ENV_RE = /\bprocess\.env(?:\?\.|\.)(DOOMED_EXPERIMENTAL[A-Z0-9_]*|DOOMED_ENABLE_[A-Z0-9_]*|DOOMED_FEAT_[A-Z0-9_]*|ENABLE_[A-Z0-9_]*|FEATURE_[A-Z0-9_]*|DOOMED_FLAGS)\b/g;
const BYPASS_EXPERIMENTAL_PROP_RE = /\b(?:config|options)\.experimental(?:\?\.|\.)([a-z][a-z0-9_]*)\b/g;
const FEAT_COMMIT_RE = /^feat(\([^)]+\))?!?:/i;

const EXPERIMENTS_HEADER = [
  "# Experiment registry metadata and dev usage ledger, enforced by `bun run check:experiments`.",
  "# Refresh static call-site counts and merge dev usage counts with `bun run experiments:sync`.",
  "# Graduate a feature by deleting its key from `packages/doomed/src/flags/registry.ts` and running `bun run experiments:graduate <key>`.",
  "# Columns: key\tmode\tui\towner\tadded\ttarget\tstatic_sites\tdev_uses\tdescription",
];

const SURFACE_HEADER = [
  "# Locked stable public surface (value exports in `packages/doomed/src/index.ts` and CLI commands).",
  "# Enforced by `bun run check:experiments` so new features cannot skip `doomed/experimental` + flag graduation.",
  "# Never hand-add `grandfathered` rows. Promote graduated APIs via `bun run experiments:graduate <flag-key>`.",
  "# Columns: kind\tsymbol\tprovenance\tsince",
];

const DEFAULT_SOURCE_ROOTS = [
  "packages/protocol/src",
  "packages/window/src",
  "packages/sync/src",
  "packages/ui/src",
  "packages/updater/src",
  "packages/web/src",
  "packages/cli/src",
  "packages/doomed/src",
] as const;

/** Files allowed to forward `config.experimental` or read `process.env.DOOMED_FLAGS` as flag plumbing. */
const FLAG_PLUMBING_SUFFIXES = [
  "packages/protocol/src/flags.ts",
  "packages/protocol/src/flags/registry.ts",
  "packages/protocol/src/flags/resolve.ts",
  "packages/protocol/src/flags/fast-check.ts",
  "packages/cli/src/flags.ts",
  "packages/cli/src/compile.ts",
  "packages/cli/src/web.ts",
  "packages/cli/src/dev.ts",
  "packages/ui/src/start.ts",
  "packages/doomed/src/flags.ts",
  "packages/doomed/src/flags/registry.ts",
  "packages/doomed/src/flags/resolve.ts",
  "packages/doomed/src/flags/fast-check.ts",
  "packages/doomed/cli/flags.ts",
  "packages/doomed/cli/compile.ts",
  "packages/doomed/cli/web.ts",
  "packages/doomed/cli/dev.ts",
  "packages/doomed/src/ui/start.ts",
];

function isFlagPlumbingFile(relPath: string): boolean {
  return FLAG_PLUMBING_SUFFIXES.some((suffix) => relPath === suffix || relPath.endsWith(`/${suffix}`));
}

function isExperimentLayerFile(relPath: string): boolean {
  return (
    relPath === "packages/protocol/src/flags.ts" ||
    relPath.startsWith("packages/protocol/src/flags/") ||
    relPath === "packages/doomed/src/experimental.ts" ||
    relPath === "packages/cli/src/flags.ts" ||
    relPath.endsWith("/flags.ts") ||
    relPath.includes("/flags/") ||
    relPath.endsWith("/experimental.ts")
  );
}

function isRuntimeSourcePath(relPath: string): boolean {
  if (!/\.(ts|tsx)$/.test(relPath)) return false;
  if (/\.test\.tsx?$/.test(relPath) || /\.d\.ts$/.test(relPath)) return false;
  return DEFAULT_SOURCE_ROOTS.some((root) => relPath.startsWith(`${root}/`)) || relPath.startsWith("packages/doomed/cli/");
}

function expectedModeOf(key: string, optInOnly: ReadonlySet<string>, localOnly: ReadonlySet<string>): ExperimentMode {
  if (localOnly.has(key)) return "local-only";
  if (optInOnly.has(key)) return "opt-in";
  return "dev-on";
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

/** Extracts all runtime value export names from a TypeScript barrel file (ignoring `export type`). */
export function extractStableExports(source: string): string[] {
  const clean = stripComments(source);
  const names = new Set<string>();

  for (const m of clean.matchAll(/\bexport\s*\{([^}]*)\}/g)) {
    const before = clean.slice(Math.max(0, (m.index ?? 0) - 24), m.index ?? 0);
    if (/\btype\s*$/.test(before)) continue;
    for (const part of m[1]!.split(",")) {
      const trimmed = part.trim();
      if (!trimmed || /^type\s+/.test(trimmed)) continue;
      const exported = trimmed.includes(" as ") ? trimmed.split(/\s+as\s+/)[1]!.trim() : trimmed;
      if (exported) names.add(exported);
    }
  }

  for (const m of clean.matchAll(/\bexport\s+(?:async\s+)?(?:const|let|var|function|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g)) {
    names.add(m[1]!);
  }

  return [...names].sort();
}

/** Extracts CLI command names from `packages/doomed/cli/index.ts` and `packages/doomed/cli/agent/guide.ts`. */
export function extractCliCommands(cliIndexSource: string, cliGuideSource: string): string[] {
  const names = new Set<string>();

  const cleanGuide = stripComments(cliGuideSource);
  const schemaStart = cleanGuide.indexOf("CLI_COMMAND_SCHEMA");
  if (schemaStart !== -1) {
    const schemaEnd = cleanGuide.indexOf("KNOWN_DOOMED_COMMANDS", schemaStart);
    const slice = schemaEnd === -1 ? cleanGuide.slice(schemaStart) : cleanGuide.slice(schemaStart, schemaEnd);
    for (const m of slice.matchAll(/\{\s*name:\s*["']([a-z0-9-]+)["']/g)) {
      names.add(m[1]!);
    }
  }

  const cleanIndex = stripComments(cliIndexSource);
  const commandsMatch = /const\s+commands\s*:\s*Record<[^>]+>\s*=\s*\{([\s\S]*?)\n\};/.exec(cleanIndex);
  if (commandsMatch) {
    for (const m of commandsMatch[1]!.matchAll(/^\s{2}(?:["']([a-z0-9-]+)["']|([a-z][a-z0-9-]*))\s*(?::|,)/gm)) {
      const cmd = m[1] ?? m[2];
      if (cmd) names.add(cmd);
    }
  }

  return [...names].sort();
}

/** Parses `tools/experiments.tsv` into typed metadata rows and any syntax errors. */
export function parseExperimentsManifest(
  raw: string,
  relPath = "tools/experiments.tsv",
): { rows: ExperimentMetadataRow[]; issues: ExperimentIssue[] } {
  const rows: ExperimentMetadataRow[] = [];
  const issues: ExperimentIssue[] = [];
  const seen = new Set<string>();

  const lines = raw.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i]!.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const cols = lines[i]!.split("\t");
    if (cols.length < 9) {
      issues.push({
        code: "manifest-parse-error",
        path: relPath,
        message: `Line ${i + 1} has ${cols.length} tab-separated columns (expected 9).`,
      });
      continue;
    }
    const [key, modeRaw, uiRaw, owner, added, target, staticSitesRaw, devUsesRaw, ...descRest] = cols;
    const description = descRest.join("\t");
    if (!key) {
      issues.push({ code: "manifest-parse-error", path: relPath, message: `Line ${i + 1} has an empty flag key.` });
      continue;
    }
    if (seen.has(key)) {
      issues.push({ code: "manifest-parse-error", key, path: relPath, message: `Duplicate metadata row for "${key}".` });
      continue;
    }
    seen.add(key);

    if (modeRaw !== "dev-on" && modeRaw !== "opt-in" && modeRaw !== "local-only") {
      issues.push({
        code: "invalid-metadata",
        key,
        path: relPath,
        message: `Invalid mode "${modeRaw}" for "${key}" (expected dev-on | opt-in | local-only).`,
      });
      continue;
    }
    if (uiRaw !== "yes" && uiRaw !== "no") {
      issues.push({
        code: "invalid-metadata",
        key,
        path: relPath,
        message: `Invalid ui column "${uiRaw}" for "${key}" (expected yes | no).`,
      });
      continue;
    }
    const staticSites = Number(staticSitesRaw);
    const devUses = Number(devUsesRaw);
    if (!Number.isInteger(staticSites) || staticSites < 0 || !Number.isInteger(devUses) || devUses < 0) {
      issues.push({
        code: "invalid-metadata",
        key,
        path: relPath,
        message: `Invalid numeric counts for "${key}" (static_sites="${staticSitesRaw}", dev_uses="${devUsesRaw}").`,
      });
      continue;
    }
    if (!owner || !DATE_RE.test(added ?? "") || !DATE_RE.test(target ?? "")) {
      issues.push({
        code: "invalid-metadata",
        key,
        path: relPath,
        message: `Invalid owner/date metadata for "${key}" (owner="${owner}", added="${added}", target="${target}").`,
      });
    }

    rows.push({
      key,
      mode: modeRaw,
      ui: uiRaw === "yes",
      owner: owner ?? "",
      added: added ?? "",
      target: target ?? "",
      staticSites,
      devUses,
      description,
    });
  }
  return { rows, issues };
}

/** Serializes metadata rows back to deterministic TSV format. */
export function formatExperimentsManifest(rows: readonly ExperimentMetadataRow[]): string {
  const body = rows.map((row) =>
    [
      row.key,
      row.mode,
      row.ui ? "yes" : "no",
      row.owner,
      row.added,
      row.target,
      String(row.staticSites),
      String(row.devUses),
      row.description,
    ].join("\t"),
  );
  return `${[...EXPERIMENTS_HEADER, ...body].join("\n")}\n`;
}

/** Parses `tools/stable-surface.tsv` into typed rows and syntax errors. */
export function parseStableSurfaceManifest(
  raw: string,
  relPath = "tools/stable-surface.tsv",
): { rows: StableSurfaceRow[]; issues: ExperimentIssue[] } {
  const rows: StableSurfaceRow[] = [];
  const issues: ExperimentIssue[] = [];
  const seen = new Set<string>();

  const lines = raw.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i]!.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const cols = lines[i]!.split("\t");
    if (cols.length !== 4) {
      issues.push({
        code: "surface-parse-error",
        path: relPath,
        message: `Line ${i + 1} has ${cols.length} columns (expected 4: kind, symbol, provenance, since).`,
      });
      continue;
    }
    const [kindRaw, symbol, provenance, since] = cols;
    if (kindRaw !== "export" && kindRaw !== "cli") {
      issues.push({
        code: "surface-parse-error",
        path: relPath,
        message: `Line ${i + 1} has invalid kind "${kindRaw}" (expected export | cli).`,
      });
      continue;
    }
    const id = `${kindRaw}:${symbol}`;
    if (!symbol || seen.has(id)) {
      issues.push({
        code: "surface-parse-error",
        path: relPath,
        message: `Line ${i + 1} has empty or duplicate surface entry "${id}".`,
      });
      continue;
    }
    if (!PROVENANCE_RE.test(provenance ?? "") || !DATE_RE.test(since ?? "")) {
      issues.push({
        code: "surface-parse-error",
        path: relPath,
        message: `Line ${i + 1} has invalid provenance/date for "${id}" (provenance="${provenance}", since="${since}").`,
      });
      continue;
    }
    seen.add(id);
    rows.push({ kind: kindRaw, symbol, provenance: provenance!, since: since! });
  }
  return { rows, issues };
}

/** Serializes stable surface rows in deterministic sorted order (`cli` then `export`, alphabetical). */
export function formatStableSurfaceManifest(rows: readonly StableSurfaceRow[]): string {
  const sorted = [...rows].sort((a, b) =>
    a.kind === b.kind ? a.symbol.localeCompare(b.symbol) : a.kind.localeCompare(b.kind),
  );
  const body = sorted.map((r) => [r.kind, r.symbol, r.provenance, r.since].join("\t"));
  return `${[...SURFACE_HEADER, ...body].join("\n")}\n`;
}

function collectSourceFiles(absDir: string, out: string[]): void {
  if (!existsSync(absDir)) return;
  for (const entry of readdirSync(absDir).sort()) {
    if (IGNORED_DIRS.has(entry)) continue;
    const full = join(absDir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      collectSourceFiles(full, out);
    } else if (st.isFile() && /\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$/.test(entry) && !/\.d\.ts$/.test(entry)) {
      out.push(full);
    }
  }
}

/**
 * Single-pass scanner counting non-test source references for every registered flag key
 * across the workspace (excluding `flags/registry.ts` itself).
 */
export function scanFlagCallSites(
  rootDir: string,
  keys: readonly string[],
  sourceRoots: readonly string[] = DEFAULT_SOURCE_ROOTS,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const key of keys) counts[key] = 0;
  if (keys.length === 0) return counts;

  const escaped = keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`\\b(${escaped.join("|")})\\b`, "g");

  const files: string[] = [];
  for (const srcRoot of sourceRoots) {
    collectSourceFiles(resolve(rootDir, srcRoot), files);
  }

  for (const absFile of files) {
    const rel = relative(rootDir, absFile).replaceAll("\\", "/");
    if (rel.endsWith("flags/registry.ts")) continue;
    const content = readFileSync(absFile, "utf8");
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(content)) !== null) {
      const key = match[1]!;
      counts[key] = (counts[key] ?? 0) + 1;
    }
  }
  return counts;
}

/** Scans non-test source files for ad-hoc env/config feature gates that bypass `FLAG_REGISTRY`. */
function scanBypassPatterns(
  rootDir: string,
  sourceRoots: readonly string[],
  issues: ExperimentIssue[],
): void {
  const files: string[] = [];
  for (const srcRoot of sourceRoots) {
    collectSourceFiles(resolve(rootDir, srcRoot), files);
  }
  for (const absFile of files) {
    const rel = relative(rootDir, absFile).replaceAll("\\", "/");
    if (isFlagPlumbingFile(rel)) continue;
    const clean = stripComments(readFileSync(absFile, "utf8"));

    BYPASS_ENV_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = BYPASS_ENV_RE.exec(clean)) !== null) {
      issues.push({
        code: "bypassed-flag-registry",
        redFlag: true,
        path: rel,
        message: `Direct read of process.env.${m[1]} bypasses FLAG_REGISTRY and FlagFastTable.`,
        remediation:
          'Register the flag in `packages/doomed/src/flags/registry.ts` + `tools/experiments.tsv` and read it with `flagEnabled("<key>")`.',
      });
    }

    BYPASS_EXPERIMENTAL_PROP_RE.lastIndex = 0;
    while ((m = BYPASS_EXPERIMENTAL_PROP_RE.exec(clean)) !== null) {
      issues.push({
        code: "bypassed-flag-registry",
        redFlag: true,
        path: rel,
        message: `Direct read of .experimental.${m[1]} bypasses channel defaults, DOOMED_FLAGS overrides, and dev hit counters.`,
        remediation:
          'Read flags via `flagEnabled("<key>")` from `packages/doomed/src/flags.ts` instead of reading `config.experimental` directly.',
      });
    }
  }
}

/** Checks that the stable root barrel (`packages/doomed/src/index.ts`) does not re-export `experimental*` symbols. */
function checkStableExportsBoundary(rootDir: string, indexBarrelRel: string, issues: ExperimentIssue[]): string[] {
  const abs = resolve(rootDir, indexBarrelRel);
  if (!existsSync(abs)) return [];
  const raw = readFileSync(abs, "utf8");
  const stableExports = extractStableExports(raw);

  for (const sym of stableExports) {
    if (/^experimental[A-Z_]/.test(sym)) {
      issues.push({
        code: "experimental-export-leak",
        redFlag: true,
        path: indexBarrelRel,
        message: `Stable entrypoint exports "${sym}"; experimental APIs must live exclusively under doomed/experimental.`,
        remediation: "Move the export to `packages/doomed/src/experimental.ts` until the experiment graduates.",
      });
    }
  }
  return stableExports;
}

/** Validates 1:1 registry/metadata parity, stable-surface lock, bypass rules, and unused flags. */
export function checkExperiments(options: CheckExperimentsOptions): ExperimentCheckReport {
  const rootDir = resolve(options.rootDir);
  const manifestRel = options.manifestPath ?? "tools/experiments.tsv";
  const surfaceRel = options.surfaceManifestPath ?? "tools/stable-surface.tsv";
  const indexBarrelRel = options.indexBarrelPath ?? "packages/doomed/src/index.ts";
  const cliIndexRel = options.cliIndexPath ?? "packages/cli/src/index.ts";
  const cliGuideRel = options.cliGuidePath ?? "packages/cli/src/agent/guide.ts";
  const sourceRoots = options.sourceRoots ?? DEFAULT_SOURCE_ROOTS;
  const registry: Readonly<Record<string, string>> = options.registry ?? FLAG_REGISTRY;
  const optInOnly: ReadonlySet<string> = options.optInOnly ?? OPT_IN_ONLY;
  const localOnly: ReadonlySet<string> = options.localOnly ?? LOCAL_ONLY;
  const uiSet = new Set<string>(options.uiFlags ?? UI_FLAGS);
  const keys = Object.keys(registry);
  const staticSites = scanFlagCallSites(rootDir, keys, sourceRoots);

  const issues: ExperimentIssue[] = [];
  let rows: ExperimentMetadataRow[] = [];

  const manifestAbs = resolve(rootDir, manifestRel);
  if (!existsSync(manifestAbs)) {
    issues.push({
      code: "manifest-missing",
      redFlag: true,
      path: manifestRel,
      message: `Missing experiments metadata ledger: ${manifestRel}`,
    });
  } else {
    const parsed = parseExperimentsManifest(readFileSync(manifestAbs, "utf8"), manifestRel);
    rows = parsed.rows;
    issues.push(...parsed.issues);

    const byKey = new Map(rows.map((row) => [row.key, row]));

    for (const key of keys) {
      const row = byKey.get(key);
      if (!row) {
        issues.push({
          code: "missing-metadata",
          redFlag: true,
          key,
          path: manifestRel,
          message: `Registered flag "${key}" is missing a metadata row in ${manifestRel}.`,
          remediation: "Run `bun run experiments:sync` and set owner/target dates in `tools/experiments.tsv`.",
        });
        continue;
      }
      const expectedMode = expectedModeOf(key, optInOnly, localOnly);
      if (row.mode !== expectedMode) {
        issues.push({
          code: "mode-mismatch",
          key,
          path: manifestRel,
          message: `Flag "${key}" has mode "${row.mode}" in ${manifestRel}, expected "${expectedMode}".`,
        });
      }
      const expectedUi = uiSet.has(key);
      if (row.ui !== expectedUi) {
        issues.push({
          code: "ui-mismatch",
          key,
          path: manifestRel,
          message: `Flag "${key}" has ui="${row.ui ? "yes" : "no"}" in ${manifestRel}, expected "${expectedUi ? "yes" : "no"}".`,
        });
      }
      if (row.description !== registry[key]) {
        issues.push({
          code: "description-drift",
          key,
          path: manifestRel,
          message: `Description for "${key}" in ${manifestRel} drifted from FLAG_REGISTRY.`,
        });
      }
      const actualSites = staticSites[key] ?? 0;
      if (actualSites === 0) {
        issues.push({
          code: "unused-registered-flag",
          redFlag: true,
          key,
          path: manifestRel,
          message: `Registered flag "${key}" has 0 call sites in source code — ceremonial/dead flags cannot guard features.`,
          remediation: `Either gate your code path with \`flagEnabled("${key}")\` or remove the dead flag from FLAG_REGISTRY and ${manifestRel}.`,
        });
      } else if (row.staticSites !== actualSites) {
        issues.push({
          code: "static-sites-drift",
          key,
          path: manifestRel,
          message: `Flag "${key}" has static_sites=${row.staticSites} in ${manifestRel}, actual=${actualSites} (run \`bun run experiments:sync\`).`,
        });
      }
    }

    for (const row of rows) {
      if (!Object.hasOwn(registry, row.key)) {
        issues.push({
          code: "orphan-metadata",
          key: row.key,
          path: manifestRel,
          message: `Metadata row "${row.key}" in ${manifestRel} is no longer in FLAG_REGISTRY (run \`bun run experiments:graduate ${row.key}\` or delete the row if killed).`,
        });
      }
    }
  }

  const stableExports = checkStableExportsBoundary(rootDir, indexBarrelRel, issues);
  const cliIndexAbs = resolve(rootDir, cliIndexRel);
  const cliGuideAbs = resolve(rootDir, cliGuideRel);
  const stableCliCommands =
    existsSync(cliIndexAbs) || existsSync(cliGuideAbs)
      ? extractCliCommands(
          existsSync(cliIndexAbs) ? readFileSync(cliIndexAbs, "utf8") : "",
          existsSync(cliGuideAbs) ? readFileSync(cliGuideAbs, "utf8") : "",
        )
      : [];

  if (!options.skipSurfaceLock) {
    const surfaceAbs = resolve(rootDir, surfaceRel);
    if (!existsSync(surfaceAbs)) {
      issues.push({
        code: "surface-manifest-missing",
        redFlag: true,
        path: surfaceRel,
        message: `Missing stable public surface lock manifest: ${surfaceRel}`,
      });
    } else {
      const parsedSurface = parseStableSurfaceManifest(readFileSync(surfaceAbs, "utf8"), surfaceRel);
      issues.push(...parsedSurface.issues);
      const allowedExports = new Set(parsedSurface.rows.filter((r) => r.kind === "export").map((r) => r.symbol));
      const allowedCli = new Set(parsedSurface.rows.filter((r) => r.kind === "cli").map((r) => r.symbol));

      for (const sym of stableExports) {
        if (!allowedExports.has(sym)) {
          issues.push({
            code: "skipped-experiment-export",
            redFlag: true,
            key: sym,
            path: indexBarrelRel,
            message: `New stable export "${sym}" was added directly to ${indexBarrelRel} without graduating from an experiment!`,
            remediation:
              "Start new public APIs in `packages/doomed/src/experimental.ts` (`doomed/experimental`) behind a flag in `FLAG_REGISTRY`, then graduate via `bun run experiments:graduate <flag-key>`.",
          });
        }
      }
      for (const cmd of stableCliCommands) {
        if (!allowedCli.has(cmd)) {
          issues.push({
            code: "skipped-experiment-cli-command",
            redFlag: true,
            key: cmd,
            path: cliIndexRel,
            message: `New CLI command "doomed ${cmd}" was added without graduating from an experiment!`,
            remediation:
              "Gate new CLI commands behind a flag in `FLAG_REGISTRY` + `tools/experiments.tsv`, then graduate via `bun run experiments:graduate <flag-key>`.",
          });
        }
      }
    }
  }

  scanBypassPatterns(rootDir, sourceRoots, issues);

  const totalStaticSites = Object.values(staticSites).reduce((sum, n) => sum + n, 0);
  const totalDevUses = rows.reduce((sum, r) => sum + r.devUses, 0);
  const redFlagCount = issues.filter((i) => i.redFlag).length;

  return {
    ok: issues.length === 0,
    redFlagCount,
    issues,
    rows,
    staticSites,
    stats: {
      registeredFlags: keys.length,
      metadataRows: rows.length,
      stableExports: stableExports.length,
      stableCliCommands: stableCliCommands.length,
      totalStaticSites,
      totalDevUses,
    },
  };
}

/**
 * Pure diff-level feature gate checker: throws RED FLAGS when a change/PR tries to skip experiments:
 *   - `unearned-surface-promotion`: adding to `tools/stable-surface.tsv` without graduating a flag or moving from `experimental.ts`
 *   - `ungated-new-feature-file`: adding a new runtime module in `src/` or `cli/` with zero `flagEnabled`/`flagSlotEnabled` calls
 *   - `ungated-feat-commit`: `feat:` commit(s) or large feature diffs with zero flag/experimental activity and zero graduations
 */
export function checkFeatureGate(diff: FeatureGateDiffInput): FeatureGateReport {
  const issues: ExperimentIssue[] = [];

  const baseExpKeys = new Set(
    diff.baseExperimentsTsv ? parseExperimentsManifest(diff.baseExperimentsTsv).rows.map((r) => r.key) : [],
  );
  const headExpKeys = new Set(
    diff.headExperimentsTsv ? parseExperimentsManifest(diff.headExperimentsTsv).rows.map((r) => r.key) : [],
  );

  const graduatedFlags = [...baseExpKeys].filter((k) => !headExpKeys.has(k));
  const addedFlags = [...headExpKeys].filter((k) => !baseExpKeys.has(k));
  const graduatedSet = new Set(graduatedFlags);
  const hasGraduation = graduatedFlags.length > 0;

  const baseExperimentalExports = new Set(
    diff.baseExperimentalTs ? extractStableExports(diff.baseExperimentalTs) : [],
  );
  const headExperimentalExports = new Set(
    diff.headExperimentalTs ? extractStableExports(diff.headExperimentalTs) : [],
  );
  const movedOutOfExperimental = new Set(
    [...baseExperimentalExports].filter((sym) => !headExperimentalExports.has(sym)),
  );

  // 1. Anti-rubber-stamp check on `tools/stable-surface.tsv`
  if (diff.baseSurfaceTsv !== undefined && diff.headSurfaceTsv !== undefined) {
    const baseRows = parseStableSurfaceManifest(diff.baseSurfaceTsv).rows;
    const headRows = parseStableSurfaceManifest(diff.headSurfaceTsv).rows;
    const baseIds = new Set(baseRows.map((r) => `${r.kind}:${r.symbol}`));

    for (const row of headRows) {
      const id = `${row.kind}:${row.symbol}`;
      if (baseIds.has(id)) continue;
      if (row.provenance === "grandfathered") {
        issues.push({
          code: "unearned-surface-promotion",
          redFlag: true,
          key: row.symbol,
          path: "tools/stable-surface.tsv",
          message: `Cannot add "${id}" as "grandfathered" — new stable APIs/commands must graduate from an experiment.`,
          remediation: "Ship the API in `doomed/experimental` behind a flag first, then run `bun run experiments:graduate <flag-key>`.",
        });
        continue;
      }
      const match = /^graduated:(.+)$/.exec(row.provenance);
      const fromFlag = match?.[1];
      const earnedByFlag = fromFlag !== undefined && graduatedSet.has(fromFlag);
      const earnedByExperimentalMove = row.kind === "export" && movedOutOfExperimental.has(row.symbol);
      if (!earnedByFlag && !earnedByExperimentalMove) {
        issues.push({
          code: "unearned-surface-promotion",
          redFlag: true,
          key: row.symbol,
          path: "tools/stable-surface.tsv",
          message: `Surface promotion "${id}" cites "${row.provenance}", but "${fromFlag ?? ""}" was not graduated out of tools/experiments.tsv in this diff.`,
          remediation: `Delete "${fromFlag ?? "<flag-key>"}" from FLAG_REGISTRY and run \`bun run experiments:graduate ${fromFlag ?? "<flag-key>"}\` in the graduation PR.`,
        });
      }
    }
  }

  // 2. New non-test runtime files under packages/doomed/src or cli must be gated (unless graduating or explicitly exempt)
  let totalAddedRuntimeLines = 0;
  let sawFlagCallInDiff = false;
  let sawExperimentalAddition = false;

  for (const file of diff.addedFiles) {
    if (file.path === "packages/doomed/src/experimental.ts") {
      sawExperimentalAddition = true;
      continue;
    }
    if (!isRuntimeSourcePath(file.path)) continue;
    if (isExperimentLayerFile(file.path)) continue;

    const lines = file.content.split(/\r?\n/).length;
    totalAddedRuntimeLines += lines;

    const hasFlagCall = FLAG_CALL_RE.test(file.content);
    if (hasFlagCall) {
      sawFlagCallInDiff = true;
      continue;
    }
    if (hasGraduation) continue;
    if (EXEMPT_HEADER_RE.test(file.content)) continue;

    issues.push({
      code: "ungated-new-feature-file",
      redFlag: true,
      path: file.path,
      message: `New runtime module "${file.path}" (${lines} lines) has ZERO flagEnabled()/flagSlotEnabled() checks and is not a flag graduation!`,
      remediation:
        'Gate new feature behavior behind `flagEnabled("<key>")` (or if this is a pure refactor/bugfix extraction, add `// @experiment-exempt: <concrete reason>` at top of file).',
    });
  }

  for (const mod of diff.modifiedFiles) {
    if (mod.path === "packages/doomed/src/experimental.ts" && mod.addedLines.length > 0) {
      sawExperimentalAddition = true;
    }
    if (!isRuntimeSourcePath(mod.path) || isExperimentLayerFile(mod.path)) continue;
    totalAddedRuntimeLines += Math.max(0, mod.addedLines.length - mod.removedLines.length);
    if (mod.addedLines.some((line) => FLAG_CALL_RE.test(line))) {
      sawFlagCallInDiff = true;
    }
  }

  // 3. `feat:` commits or large net runtime additions without any flag/experimental/graduation activity
  const featCommits = (diff.commitSubjects ?? []).filter((s) => FEAT_COMMIT_RE.test(s.trim()));
  const largeThreshold = diff.largeFeatureLineThreshold ?? 80;
  const hasExperimentActivity =
    addedFlags.length > 0 || hasGraduation || sawFlagCallInDiff || sawExperimentalAddition;

  if (!hasExperimentActivity && (featCommits.length > 0 || totalAddedRuntimeLines >= largeThreshold)) {
    const trigger =
      featCommits.length > 0
        ? `feat commit "${featCommits[0]}"`
        : `${totalAddedRuntimeLines} net new runtime lines (threshold: ${largeThreshold})`;
    issues.push({
      code: "ungated-feat-commit",
      redFlag: true,
      path: "packages/doomed/src",
      message: `Feature change detected (${trigger}) with ZERO flags registered, ZERO flagEnabled() checks, ZERO doomed/experimental additions, and ZERO flag graduations!`,
      remediation:
        'Register a flag in `packages/doomed/src/flags/registry.ts` + `tools/experiments.tsv` and gate the new behavior behind `flagEnabled("<key>")`.',
    });
  }

  return {
    ok: issues.length === 0,
    redFlagCount: issues.filter((i) => i.redFlag).length,
    issues,
    graduatedFlags,
    addedFlags,
  };
}

/** Collects a real git diff (either `--staged` or `<baseRef>...HEAD` + working tree) for `checkFeatureGate`. */
export function collectGitFeatureDiff(
  rootDir: string,
  options: { readonly baseRef?: string; readonly staged?: boolean } = {},
): FeatureGateDiffInput {
  const cwd = resolve(rootDir);
  const runGit = (args: string[]): string => {
    const proc = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
    return proc.exitCode === 0 ? proc.stdout.toString("utf8") : "";
  };

  const diffArgs = options.staged ? ["diff", "--cached"] : ["diff", options.baseRef ?? "HEAD"];
  const nameStatus = runGit([...diffArgs, "--name-status"]);

  const addedFiles: Array<{ path: string; content: string }> = [];
  const modifiedFiles: Array<{ path: string; addedLines: string[]; removedLines: string[] }> = [];

  for (const line of nameStatus.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [status, pathA, pathB] = line.split("\t");
    const filePath = status?.startsWith("R") ? pathB : pathA;
    if (!filePath) continue;
    if (status === "A") {
      const content = options.staged
        ? runGit(["show", `:${filePath}`])
        : existsSync(resolve(cwd, filePath))
          ? readFileSync(resolve(cwd, filePath), "utf8")
          : "";
      addedFiles.push({ path: filePath, content });
    } else if (status === "M" || status?.startsWith("R")) {
      const patch = runGit([...diffArgs, "-U0", "--", filePath]);
      const addedLines: string[] = [];
      const removedLines: string[] = [];
      for (const pLine of patch.split(/\r?\n/)) {
        if (pLine.startsWith("+") && !pLine.startsWith("+++")) addedLines.push(pLine.slice(1));
        else if (pLine.startsWith("-") && !pLine.startsWith("---")) removedLines.push(pLine.slice(1));
      }
      modifiedFiles.push({ path: filePath, addedLines, removedLines });
    }
  }

  const readBase = (relPath: string): string | undefined => {
    const ref = options.staged ? "HEAD" : (options.baseRef ?? "HEAD");
    const proc = Bun.spawnSync(["git", "show", `${ref}:${relPath}`], { cwd, stdout: "pipe", stderr: "pipe" });
    return proc.exitCode === 0 ? proc.stdout.toString("utf8") : undefined;
  };
  const readHead = (relPath: string): string | undefined => {
    if (options.staged) {
      const proc = Bun.spawnSync(["git", "show", `:${relPath}`], { cwd, stdout: "pipe", stderr: "pipe" });
      return proc.exitCode === 0 ? proc.stdout.toString("utf8") : undefined;
    }
    const abs = resolve(cwd, relPath);
    return existsSync(abs) ? readFileSync(abs, "utf8") : undefined;
  };

  const commitSubjects =
    !options.staged && options.baseRef && options.baseRef !== "HEAD"
      ? runGit(["log", "--format=%s", `${options.baseRef}..HEAD`])
          .split(/\r?\n/)
          .filter(Boolean)
      : [];

  return {
    addedFiles,
    modifiedFiles,
    commitSubjects,
    baseExperimentsTsv: readBase("tools/experiments.tsv"),
    headExperimentsTsv: readHead("tools/experiments.tsv"),
    baseSurfaceTsv: readBase("tools/stable-surface.tsv"),
    headSurfaceTsv: readHead("tools/stable-surface.tsv"),
    baseExperimentalTs: readBase("packages/doomed/src/experimental.ts"),
    headExperimentalTs: readHead("packages/doomed/src/experimental.ts"),
  };
}

/**
 * Refreshes `tools/experiments.tsv` in place with current `mode`, `ui`, `description`, `static_sites`,
 * and optionally adds newly observed dev usage counts (from `.doomed/flag-usage.json` or `extraDevUses`).
 */
export function syncExperimentsManifest(options: SyncExperimentsOptions): {
  readonly rows: ExperimentMetadataRow[];
  readonly mergedDevUses: Record<string, number>;
} {
  const rootDir = resolve(options.rootDir);
  const manifestRel = options.manifestPath ?? "tools/experiments.tsv";
  const manifestAbs = resolve(rootDir, manifestRel);
  const registry: Readonly<Record<string, string>> = options.registry ?? FLAG_REGISTRY;
  const optInOnly: ReadonlySet<string> = options.optInOnly ?? OPT_IN_ONLY;
  const localOnly: ReadonlySet<string> = options.localOnly ?? LOCAL_ONLY;
  const uiSet = new Set<string>(options.uiFlags ?? UI_FLAGS);
  const keys = Object.keys(registry);
  const staticSites = scanFlagCallSites(rootDir, keys, options.sourceRoots);

  const existing = existsSync(manifestAbs)
    ? new Map(parseExperimentsManifest(readFileSync(manifestAbs, "utf8"), manifestRel).rows.map((r) => [r.key, r]))
    : new Map<string, ExperimentMetadataRow>();

  const mergedDevUses: Record<string, number> = {};
  const usageFileRel = options.usageFile ?? ".doomed/flag-usage.json";
  const usageFileAbs = resolve(rootDir, usageFileRel);
  if (existsSync(usageFileAbs)) {
    const persisted = JSON.parse(readFileSync(usageFileAbs, "utf8")) as PersistedFlagUsage;
    for (const [key, entry] of Object.entries(persisted.counts ?? {})) {
      if (entry && entry.hits > 0) {
        mergedDevUses[key] = (mergedDevUses[key] ?? 0) + entry.hits;
      }
    }
  }
  if (options.extraDevUses) {
    for (const [key, delta] of Object.entries(options.extraDevUses)) {
      if (delta > 0) mergedDevUses[key] = (mergedDevUses[key] ?? 0) + delta;
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const nextRows: ExperimentMetadataRow[] = keys.map((key) => {
    const prev = existing.get(key);
    return {
      key,
      mode: expectedModeOf(key, optInOnly, localOnly),
      ui: uiSet.has(key),
      owner: prev?.owner || "@framework",
      added: prev?.added || today,
      target: prev?.target || today,
      staticSites: staticSites[key] ?? 0,
      devUses: (prev?.devUses ?? 0) + (mergedDevUses[key] ?? 0),
      description: registry[key]!,
    };
  });

  writeFileSync(manifestAbs, formatExperimentsManifest(nextRows), "utf8");
  return { rows: nextRows, mergedDevUses };
}

/**
 * Sanctioned graduation command: verifies `flagKey` was deleted from `FLAG_REGISTRY`, removes it from
 * `tools/experiments.tsv`, and records any newly promoted stable exports/CLI commands in
 * `tools/stable-surface.tsv` with `graduated:<flagKey>` provenance.
 */
export function graduateExperiment(options: GraduateExperimentOptions): {
  readonly flagKey: string;
  readonly promotedExports: string[];
  readonly promotedCliCommands: string[];
} {
  const rootDir = resolve(options.rootDir);
  const manifestRel = options.manifestPath ?? "tools/experiments.tsv";
  const surfaceRel = options.surfaceManifestPath ?? "tools/stable-surface.tsv";
  const indexBarrelRel = options.indexBarrelPath ?? "packages/doomed/src/index.ts";
  const cliIndexRel = options.cliIndexPath ?? "packages/cli/src/index.ts";
  const cliGuideRel = options.cliGuidePath ?? "packages/cli/src/agent/guide.ts";
  const registry: Readonly<Record<string, string>> = options.registry ?? FLAG_REGISTRY;
  const date = options.date ?? new Date().toISOString().slice(0, 10);

  if (Object.hasOwn(registry, options.flagKey)) {
    throw new Error(
      `Cannot graduate "${options.flagKey}" while it is still in FLAG_REGISTRY. Delete it from packages/doomed/src/flags/registry.ts and remove its flag-off branches first.`,
    );
  }

  const manifestAbs = resolve(rootDir, manifestRel);
  if (!existsSync(manifestAbs)) throw new Error(`Missing ${manifestRel}`);
  const parsedManifest = parseExperimentsManifest(readFileSync(manifestAbs, "utf8"), manifestRel);
  if (!parsedManifest.rows.some((r) => r.key === options.flagKey)) {
    throw new Error(`Flag "${options.flagKey}" is not present in ${manifestRel}; cannot graduate an unregistered experiment.`);
  }

  // Update experiments.tsv without the graduated flag
  syncExperimentsManifest(options);

  // Promote any newly added stable exports & CLI commands with `graduated:<flagKey>` provenance
  const surfaceAbs = resolve(rootDir, surfaceRel);
  const existingSurface = existsSync(surfaceAbs)
    ? parseStableSurfaceManifest(readFileSync(surfaceAbs, "utf8"), surfaceRel).rows
    : [];
  const existingExports = new Set(existingSurface.filter((r) => r.kind === "export").map((r) => r.symbol));
  const existingCli = new Set(existingSurface.filter((r) => r.kind === "cli").map((r) => r.symbol));

  const currentExports = existsSync(resolve(rootDir, indexBarrelRel))
    ? extractStableExports(readFileSync(resolve(rootDir, indexBarrelRel), "utf8"))
    : [];
  const currentCli =
    existsSync(resolve(rootDir, cliIndexRel)) || existsSync(resolve(rootDir, cliGuideRel))
      ? extractCliCommands(
          existsSync(resolve(rootDir, cliIndexRel)) ? readFileSync(resolve(rootDir, cliIndexRel), "utf8") : "",
          existsSync(resolve(rootDir, cliGuideRel)) ? readFileSync(resolve(rootDir, cliGuideRel), "utf8") : "",
        )
      : [];

  const promotedExports = currentExports.filter((sym) => !existingExports.has(sym));
  const promotedCliCommands = currentCli.filter((cmd) => !existingCli.has(cmd));
  const provenance = `graduated:${options.flagKey}`;

  const nextSurface: StableSurfaceRow[] = [
    ...existingSurface,
    ...promotedExports.map((symbol): StableSurfaceRow => ({ kind: "export", symbol, provenance, since: date })),
    ...promotedCliCommands.map((symbol): StableSurfaceRow => ({ kind: "cli", symbol, provenance, since: date })),
  ];
  writeFileSync(surfaceAbs, formatStableSurfaceManifest(nextSurface), "utf8");

  return { flagKey: options.flagKey, promotedExports, promotedCliCommands };
}

/** Formats failures with an unmistakable RED FLAG banner whenever any skipped-experiment violation fires. */
export function formatRedFlagReport(issues: readonly ExperimentIssue[], useColor = false): string {
  const red = useColor ? "\x1b[1;31m" : "";
  const yellow = useColor ? "\x1b[33m" : "";
  const reset = useColor ? "\x1b[0m" : "";

  const redFlags = issues.filter((i) => i.redFlag);
  const regular = issues.filter((i) => !i.redFlag);
  const lines: string[] = [];

  if (redFlags.length > 0) {
    const bar = "=".repeat(80);
    lines.push(`${red}${bar}${reset}`);
    lines.push(
      `${red}🚨🚨🚨  RED FLAG: ${redFlags.length} FEATURE(S) SKIPPED OR BYPASSED THE EXPERIMENTS FLOW  🚨🚨🚨${reset}`,
    );
    lines.push(`${red}${bar}${reset}`);
    for (const issue of redFlags) {
      lines.push(`${red}  [RED FLAG: ${issue.code}] ${issue.path}${reset}`);
      lines.push(`    ${issue.message}`);
      if (issue.remediation) lines.push(`${yellow}    FIX: ${issue.remediation}${reset}`);
    }
    lines.push(`${red}${bar}${reset}`);
  }

  for (const issue of regular) {
    lines.push(`FAIL [${issue.code}] ${issue.path}: ${issue.message}`);
    if (issue.remediation) lines.push(`  FIX: ${issue.remediation}`);
  }

  return lines.join("\n");
}

if (import.meta.main) {
  const rootDir = resolve(import.meta.dir, "..");
  const argv = process.argv.slice(2);
  const hasFlag = (name: string) => argv.includes(name);
  const flagValue = (name: string): string | undefined => {
    const idx = argv.indexOf(name);
    if (idx === -1) return undefined;
    const next = argv[idx + 1];
    return next && !next.startsWith("--") ? next : undefined;
  };

  if (hasFlag("--init-surface")) {
    const exports = extractStableExports(readFileSync(resolve(rootDir, "packages/doomed/src/index.ts"), "utf8"));
    const cli = extractCliCommands(
      readFileSync(resolve(rootDir, "packages/cli/src/index.ts"), "utf8"),
      readFileSync(resolve(rootDir, "packages/cli/src/agent/guide.ts"), "utf8"),
    );
    const today = new Date().toISOString().slice(0, 10);
    const rows: StableSurfaceRow[] = [
      ...cli.map((symbol): StableSurfaceRow => ({ kind: "cli", symbol, provenance: "grandfathered", since: today })),
      ...exports.map((symbol): StableSurfaceRow => ({ kind: "export", symbol, provenance: "grandfathered", since: today })),
    ];
    writeFileSync(resolve(rootDir, "tools/stable-surface.tsv"), formatStableSurfaceManifest(rows), "utf8");
    console.log(`Initialized tools/stable-surface.tsv (${cli.length} CLI commands, ${exports.length} stable exports)`);
    process.exit(0);
  }

  if (hasFlag("--graduate")) {
    const key = flagValue("--graduate");
    if (!key) {
      console.error("Usage: bun run experiments:graduate <flag-key>");
      process.exit(1);
    }
    const res = graduateExperiment({ rootDir, flagKey: key });
    console.log(
      `Graduated "${res.flagKey}": promoted ${res.promotedExports.length} export(s) and ${res.promotedCliCommands.length} CLI command(s) in tools/stable-surface.tsv.`,
    );
  }

  if (hasFlag("--sync")) {
    const { rows, mergedDevUses } = syncExperimentsManifest({ rootDir });
    const mergedCount = Object.values(mergedDevUses).reduce((a, b) => a + b, 0);
    console.log(`experiments:sync: updated ${rows.length} rows in tools/experiments.tsv (+${mergedCount} dev uses merged)`);
  }

  const staticReport = checkExperiments({ rootDir });
  const allIssues: ExperimentIssue[] = [...staticReport.issues];

  if (hasFlag("--diff") || hasFlag("--staged")) {
    const staged = hasFlag("--staged");
    const baseRef = flagValue("--diff") ?? "HEAD";
    const diff = collectGitFeatureDiff(rootDir, { staged, baseRef });
    const gate = checkFeatureGate(diff);
    allIssues.push(...gate.issues);
  }

  if (allIssues.length > 0) {
    console.error(formatRedFlagReport(allIssues, Boolean(process.stderr.isTTY)));
    process.exit(1);
  }

  console.log(
    `check:experiments: ok (${staticReport.stats.registeredFlags} flags, ${staticReport.stats.stableExports} locked exports, ${staticReport.stats.stableCliCommands} locked CLI commands, ${staticReport.stats.totalStaticSites} static sites, ${staticReport.stats.totalDevUses} recorded dev uses)`,
  );
}

// Re-export type for tests referencing known flag keys.
export type { FlagKey };
