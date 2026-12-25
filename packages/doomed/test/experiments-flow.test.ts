import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  checkExperiments,
  checkFeatureGate,
  formatRedFlagReport,
  formatStableSurfaceManifest,
  graduateExperiment,
  parseExperimentsManifest,
  parseStableSurfaceManifest,
  syncExperimentsManifest,
} from "../../../tools/check-experiments";
import { buildFlagsReport } from "@doomed/cli/flags";
import { loadProject } from "@doomed/cli/project";
import {
  defineExperimentalApi,
  EXPERIMENTAL_NAMESPACE,
  experimentalDevUsageSnapshot,
  experimentalFlagTable,
  resetExperimentalWarnings,
} from "../src/experimental";
import {
  allFlags,
  configureFlags,
  exportFlagUsage,
  FLAG_INDEX,
  FLAG_KEYS,
  FLAG_REGISTRY,
  FlagFastTable,
  flagEnabled,
  flagSlotEnabled,
  flagState,
  flagUsage,
  LOCAL_ONLY,
  mergeFlagUsage,
  onFlagsChange,
  OPT_IN_ONLY,
  parseFlagOverrides,
  resetFlagUsage,
  resolveFlags,
  UI_FLAGS,
  uiFlags,
  withFlags,
} from "@doomed/protocol/flags";

const REPO_ROOT = resolve(import.meta.dir, "../../..");
const PKG_DIR = resolve(import.meta.dir, "..");
const CLI_PATH = resolve(PKG_DIR, "bin/doomed.ts");
const SHOP_DIR = resolve(REPO_ROOT, "examples/shop");

describe("Flag registry and resolution", () => {
  test("registry invariants hold for OPT_IN_ONLY, LOCAL_ONLY, UI_FLAGS, and FLAG_INDEX", () => {
    expect(FLAG_KEYS.length).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < FLAG_KEYS.length; i++) {
      const key = FLAG_KEYS[i]!;
      expect(FLAG_INDEX[key]).toBe(i);
      expect(FLAG_REGISTRY[key].length).toBeGreaterThan(10);
    }
    for (const key of OPT_IN_ONLY) expect(Object.hasOwn(FLAG_REGISTRY, key)).toBe(true);
    for (const key of LOCAL_ONLY) expect(Object.hasOwn(FLAG_REGISTRY, key)).toBe(true);
    for (const key of UI_FLAGS) expect(Object.hasOwn(FLAG_REGISTRY, key)).toBe(true);
  });

  test("applies channel defaults: dev-on in local/dev, off in releases; opt-in off everywhere; local-only hard-off in releases", () => {
    for (const channel of ["local", "dev"] as const) {
      const res = resolveFlags({ channel });
      expect(res.dev_usage_counters).toEqual({ enabled: true, source: "default" });
      expect(res.experimental_api_warnings).toEqual({ enabled: false, source: "default" });
      expect(res.local_flag_inspector).toEqual({ enabled: true, source: "default" });
    }

    for (const channel of ["canary", "lkgr", "stable", "preview"] as const) {
      const res = resolveFlags({ channel });
      expect(res.dev_usage_counters).toEqual({ enabled: false, source: "default" });
      expect(res.experimental_api_warnings).toEqual({ enabled: false, source: "default" });
      expect(res.local_flag_inspector).toEqual({ enabled: false, source: "default" });
    }
  });

  test("enforces precedence: LOCAL_ONLY guard > DOOMED_FLAGS env > config > channel default", () => {
    // Env wildcard skips optInOnly and allows per-flag negation
    const envAll = resolveFlags({
      channel: "stable",
      overrides: "all,-dev_usage_counters",
    });
    expect(envAll.dev_usage_counters).toEqual({ enabled: false, source: "env" });
    expect(envAll.experimental_api_warnings).toEqual({ enabled: false, source: "default" });
    // LOCAL_ONLY stays hard-off in stable even under env + config
    expect(envAll.local_flag_inspector).toEqual({ enabled: false, source: "default" });

    // Explicit optInOnly flag works in any channel via env or config
    expect(
      resolveFlags({ channel: "stable", overrides: "experimental_api_warnings" }).experimental_api_warnings,
    ).toEqual({ enabled: true, source: "env" });
    expect(
      resolveFlags({ channel: "stable", config: { experimental_api_warnings: true } }).experimental_api_warnings,
    ).toEqual({ enabled: true, source: "config" });

    // Config allFlags: true turns on non-optInOnly flags; explicit key wins; allFlags: false falls through
    const cfgAll = resolveFlags({
      channel: "stable",
      config: { allFlags: true },
    });
    expect(cfgAll.dev_usage_counters).toEqual({ enabled: true, source: "config" });
    expect(cfgAll.experimental_api_warnings).toEqual({ enabled: false, source: "default" });
    expect(cfgAll.local_flag_inspector).toEqual({ enabled: false, source: "default" });

    const cfgFallthrough = resolveFlags({
      channel: "dev",
      config: { allFlags: false },
    });
    expect(cfgFallthrough.dev_usage_counters).toEqual({ enabled: true, source: "default" });

    // Env beats config
    const envBeatsConfig = resolveFlags({
      channel: "dev",
      config: { dev_usage_counters: true },
      overrides: "-dev_usage_counters",
    });
    expect(envBeatsConfig.dev_usage_counters).toEqual({ enabled: false, source: "env" });

    // LOCAL_ONLY cannot be forced on in release builds
    const localBlocked = resolveFlags({
      channel: "canary",
      overrides: "local_flag_inspector",
      config: { local_flag_inspector: true },
    });
    expect(localBlocked.local_flag_inspector).toEqual({ enabled: false, source: "default" });
  });

  test("parseFlagOverrides handles whitespace, empties, and negation", () => {
    const parsed = parseFlagOverrides(" all , -dev_usage_counters , , experimental_api_warnings ");
    expect(parsed.get("all")).toBe(true);
    expect(parsed.get("dev_usage_counters")).toBe(false);
    expect(parsed.get("experimental_api_warnings")).toBe(true);
  });
});

describe("FlagFastTable zero-allocation bitset and dev hit counters", () => {
  test("matches resolveFlags across all keys, detects flips via XOR, and tracks dev hits via bit-scanning", () => {
    const devResolved = resolveFlags({ channel: "dev" });
    const fast = new FlagFastTable(devResolved, true);

    expect(fast.touchedUsage()).toEqual([]);
    expect(fast.check("dev_usage_counters")).toBe(true);
    expect(fast.checkSlot(FLAG_INDEX.dev_usage_counters)).toBe(true);
    expect(fast.check("experimental_api_warnings")).toBe(false);

    const touched = fast.touchedUsage();
    expect(touched.map((t) => t.key)).toEqual(["dev_usage_counters", "experimental_api_warnings"]);
    expect(touched[0]).toMatchObject({ hits: 2, trueHits: 2, falseHits: 0, enabled: true, source: "default" });
    expect(touched[1]).toMatchObject({ hits: 1, trueHits: 0, falseHits: 1, enabled: false, source: "default" });
    expect(touched[1]!.lastSeq).toBeGreaterThan(touched[0]!.lastSeq);

    // Switching to stable flips dev_usage_counters and local_flag_inspector via XOR diff
    const flipped = fast.apply(resolveFlags({ channel: "stable" }), { countDevUses: false });
    expect(flipped).toEqual(["dev_usage_counters", "local_flag_inspector"]);

    // In release mode (countDevUses=false), checks stay O(1) and do not increment counters
    expect(fast.check("dev_usage_counters")).toBe(false);
    expect(fast.snapshotUsage()[FLAG_INDEX.dev_usage_counters]!.hits).toBe(2);

    // Export and merge round-trip
    const exported = fast.exportUsage("2026-12-24T00:00:00.000Z");
    const fresh = new FlagFastTable(devResolved, true);
    fresh.mergeUsage(exported);
    expect(fresh.touchedUsage().map((u) => [u.key, u.hits])).toEqual([
      ["dev_usage_counters", 2],
      ["experimental_api_warnings", 1],
    ]);

    fresh.resetUsage();
    expect(fresh.touchedUsage()).toEqual([]);
  });

  test("hot-path slot checks execute 100k dev evaluations cleanly", () => {
    const fast = new FlagFastTable(resolveFlags({ channel: "dev" }), true);
    const slot = FLAG_INDEX.dev_usage_counters;
    let enabledCount = 0;
    for (let i = 0; i < 100_000; i++) {
      if (fast.checkSlot(slot)) enabledCount++;
    }
    expect(enabledCount).toBe(100_000);
    expect(fast.devHits[slot]).toBe(100_000);
    expect(fast.devTrueHits[slot]).toBe(100_000);
    expect(fast.devFalseHits[slot]).toBe(0);
  });
});

describe("Runtime facade, reactivity, and doomed/experimental isolation", () => {
  test("withFlags isolates overrides, notifies subscribers on flips, and exposes only UI_FLAGS via uiFlags()", () => {
    const flips: string[][] = [];
    const unsubscribe = onFlagsChange((changed) => flips.push([...changed]));
    try {
      withFlags({ channel: "stable", overrides: "" }, () => {
        expect(flagEnabled("dev_usage_counters")).toBe(false);
        expect(flagSlotEnabled(FLAG_INDEX.dev_usage_counters)).toBe(false);
        expect(flagState("dev_usage_counters")).toEqual({ enabled: false, source: "default" });
        expect(uiFlags()).toEqual({ dev_usage_counters: false });
        expect(Object.keys(allFlags())).toEqual([...FLAG_KEYS]);

        configureFlags({ channel: "dev", overrides: "" });
        expect(flagEnabled("dev_usage_counters")).toBe(true);
        expect(uiFlags()).toEqual({ dev_usage_counters: true });
      });
    } finally {
      unsubscribe();
    }
    expect(flips.length).toBeGreaterThanOrEqual(1);
    expect(flips.some((keys) => keys.includes("dev_usage_counters"))).toBe(true);
  });

  test("doomed/experimental helpers gate inspector by local_flag_inspector and emit one-time warning when opted in", () => {
    expect(EXPERIMENTAL_NAMESPACE).toBe("doomed/experimental");

    withFlags({ channel: "stable", overrides: "local_flag_inspector" }, () => {
      expect(experimentalFlagTable()).toBeUndefined();
    });

    withFlags({ channel: "dev", overrides: "experimental_api_warnings" }, () => {
      resetFlagUsage();
      resetExperimentalWarnings();
      const warnings: string[] = [];
      const origWarn = console.warn;
      console.warn = (...args: unknown[]) => warnings.push(args.join(" "));
      try {
        const probe = defineExperimentalApi("probeApi", (n: number) => n * 2);
        expect(probe(21)).toBe(42);
        expect(probe(10)).toBe(20);
        expect(warnings.length).toBe(1);
        expect(warnings[0]).toContain("doomed/experimental");
        expect(warnings[0]).toContain("probeApi");

        expect(experimentalFlagTable()).toBeDefined();
        expect(experimentalDevUsageSnapshot({ touchedOnly: true }).length).toBeGreaterThan(0);
        const exported = exportFlagUsage("2026-12-24T00:00:00.000Z");
        mergeFlagUsage(exported);
        expect(flagUsage({ touchedOnly: true }).some((u) => u.hits >= 2)).toBe(true);
      } finally {
        console.warn = origWarn;
        resetFlagUsage();
        resetExperimentalWarnings();
      }
    });
  });
});

describe("Repo-resident metadata ledger (tools/experiments.tsv) and mechanical guardrails", () => {
  test("real repository passes checkExperiments() with zero drift and zero experimental export leaks", () => {
    const report = checkExperiments({ rootDir: REPO_ROOT });
    expect(report.issues).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.stats.registeredFlags).toBe(FLAG_KEYS.length);
    expect(report.stats.metadataRows).toBe(FLAG_KEYS.length);
    expect(report.stats.totalStaticSites).toBeGreaterThan(0);
  });

  test("checkExperiments catches missing/orphan metadata, mode/ui/description/static-site drift, and experimental export leaks", () => {
    const dir = mkdtempSync(join(tmpdir(), "doomed-exp-check-"));
    try {
      mkdirSync(join(dir, "tools"), { recursive: true });
      mkdirSync(join(dir, "packages/doomed/src"), { recursive: true });

      writeFileSync(
        join(dir, "packages/doomed/src/index.ts"),
        `export { experimentalLeakyThing } from "./experimental";\nexport const ok = 1;\n`,
      );
      writeFileSync(
        join(dir, "packages/doomed/src/feature-a.ts"),
        `const a = "alpha_flag";\nconst a2 = "alpha_flag";\n`,
      );
      writeFileSync(
        join(dir, "tools/experiments.tsv"),
        [
          "# header",
          "alpha_flag\topt-in\tyes\t@team\t2026-12-24\t2027-03-01\t99\t0\tWrong description",
          "ghost_flag\tdev-on\tno\t@team\t2026-12-24\t2027-03-01\t0\t0\tStale row",
        ].join("\n") + "\n",
      );

      const report = checkExperiments({
        rootDir: dir,
        skipSurfaceLock: true,
        registry: {
          alpha_flag: "Real description",
          beta_flag: "Missing from tsv",
        },
        optInOnly: new Set(),
        localOnly: new Set(),
        uiFlags: [],
      });
      expect(report.ok).toBe(false);
      const codes = new Set(report.issues.map((i) => i.code));
      expect(codes.has("missing-metadata")).toBe(true);
      expect(codes.has("orphan-metadata")).toBe(true);
      expect(codes.has("mode-mismatch")).toBe(true);
      expect(codes.has("ui-mismatch")).toBe(true);
      expect(codes.has("description-drift")).toBe(true);
      expect(codes.has("static-sites-drift")).toBe(true);
      expect(codes.has("experimental-export-leak")).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("syncExperimentsManifest updates static_sites and merges dev usage counts from .doomed/flag-usage.json", () => {
    const dir = mkdtempSync(join(tmpdir(), "doomed-exp-sync-"));
    try {
      mkdirSync(join(dir, "tools"), { recursive: true });
      mkdirSync(join(dir, ".doomed"), { recursive: true });
      mkdirSync(join(dir, "packages/doomed/src"), { recursive: true });

      writeFileSync(join(dir, "packages/doomed/src/index.ts"), "export const clean = true;\n");
      writeFileSync(join(dir, "packages/doomed/src/use.ts"), 'if (check("alpha_flag")) check("alpha_flag");\n');
      writeFileSync(
        join(dir, "tools/experiments.tsv"),
        "alpha_flag\tdev-on\tyes\t@core\t2026-12-01\t2027-02-01\t0\t5\tOld\n",
      );
      writeFileSync(
        join(dir, ".doomed/flag-usage.json"),
        JSON.stringify({
          version: 1,
          updatedAt: "2026-12-24T00:00:00.000Z",
          counts: { alpha_flag: { hits: 12, trueHits: 10, falseHits: 2 } },
        }),
      );

      const synced = syncExperimentsManifest({
        rootDir: dir,
        registry: { alpha_flag: "Alpha flag" },
        optInOnly: new Set(),
        localOnly: new Set(),
        uiFlags: ["alpha_flag"],
      });
      expect(synced.mergedDevUses.alpha_flag).toBe(12);
      const parsed = parseExperimentsManifest(readFileSync(join(dir, "tools/experiments.tsv"), "utf8"));
      expect(parsed.issues).toEqual([]);
      expect(parsed.rows[0]).toMatchObject({
        key: "alpha_flag",
        owner: "@core",
        added: "2026-12-01",
        target: "2027-02-01",
        staticSites: 2,
        devUses: 17,
        description: "Alpha flag",
      });

      const verified = checkExperiments({
        rootDir: dir,
        skipSurfaceLock: true,
        registry: { alpha_flag: "Alpha flag" },
        optInOnly: new Set(),
        localOnly: new Set(),
        uiFlags: ["alpha_flag"],
      });
      expect(verified.ok).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("throws RED FLAGS for skipped exports, skipped CLI commands, env/config bypasses, and ceremonial 0-site flags", () => {
    const dir = mkdtempSync(join(tmpdir(), "doomed-red-flags-"));
    try {
      mkdirSync(join(dir, "tools"), { recursive: true });
      mkdirSync(join(dir, "packages/doomed/src"), { recursive: true });
      mkdirSync(join(dir, "packages/cli/src/agent"), { recursive: true });

      writeFileSync(
        join(dir, "packages/doomed/src/index.ts"),
        `export const ExistingApi = 1;\nexport const SneakyNewFeature = () => "skipped";\n`,
      );
      writeFileSync(
        join(dir, "packages/cli/src/index.ts"),
        `const commands: Record<string, any> = {\n  dev: () => {},\n  secretcmd: () => {},\n};\n`,
      );
      writeFileSync(
        join(dir, "packages/cli/src/agent/guide.ts"),
        `export const CLI_COMMAND_SCHEMA = [{ name: "dev" }, { name: "secretcmd" }];\nexport const KNOWN_DOOMED_COMMANDS = new Set();\n`,
      );
      writeFileSync(
        join(dir, "packages/doomed/src/rogue.ts"),
        `export function run(config: any) {\n  if (process.env.DOOMED_EXPERIMENTAL_MAGIC) return 1;\n  if (config.experimental.alpha_flag) return 2;\n  return 0;\n}\n`,
      );
      writeFileSync(
        join(dir, "tools/experiments.tsv"),
        [
          "dead_ceremonial_flag\tdev-on\tno\t@team\t2026-12-24\t2027-03-01\t0\t0\tNever called anywhere",
        ].join("\n") + "\n",
      );
      writeFileSync(
        join(dir, "tools/stable-surface.tsv"),
        formatStableSurfaceManifest([
          { kind: "cli", symbol: "dev", provenance: "grandfathered", since: "2026-12-24" },
          { kind: "export", symbol: "ExistingApi", provenance: "grandfathered", since: "2026-12-24" },
        ]),
      );

      const report = checkExperiments({
        rootDir: dir,
        registry: { dead_ceremonial_flag: "Never called anywhere" },
        optInOnly: new Set(),
        localOnly: new Set(),
        uiFlags: [],
      });

      expect(report.ok).toBe(false);
      expect(report.redFlagCount).toBeGreaterThanOrEqual(5);
      const codes = new Set(report.issues.map((i) => i.code));
      expect(codes.has("skipped-experiment-export")).toBe(true);
      expect(codes.has("skipped-experiment-cli-command")).toBe(true);
      expect(codes.has("bypassed-flag-registry")).toBe(true);
      expect(codes.has("unused-registered-flag")).toBe(true);

      const banner = formatRedFlagReport(report.issues, false);
      expect(banner).toContain("RED FLAG:");
      expect(banner).toContain("skipped-experiment-export");
      expect(banner).toContain("skipped-experiment-cli-command");
      expect(banner).toContain("bypassed-flag-registry");
      expect(banner).toContain("unused-registered-flag");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("checkFeatureGate throws RED FLAGS on unearned surface promotions, ungated new feature files, and ungated feat commits", () => {
    const baseSurface = formatStableSurfaceManifest([
      { kind: "export", symbol: "ExistingApi", provenance: "grandfathered", since: "2026-12-24" },
    ]);
    const headSurfaceSneaky = formatStableSurfaceManifest([
      { kind: "export", symbol: "ExistingApi", provenance: "grandfathered", since: "2026-12-24" },
      { kind: "export", symbol: "SneakyGrandfather", provenance: "grandfathered", since: "2026-12-24" },
      { kind: "export", symbol: "FakeGraduation", provenance: "graduated:never_existed", since: "2026-12-24" },
    ]);
    const sameExperiments = "active_flag\tdev-on\tno\t@team\t2026-12-24\t2027-03-01\t1\t0\tActive\n";

    const bad = checkFeatureGate({
      addedFiles: [
        {
          path: "packages/doomed/src/ui/brand-new-feature.ts",
          content: "export function newStuff() { return 42; }\n",
        },
      ],
      modifiedFiles: [],
      commitSubjects: ["feat(ui): ship brand new feature directly"],
      baseExperimentsTsv: sameExperiments,
      headExperimentsTsv: sameExperiments,
      baseSurfaceTsv: baseSurface,
      headSurfaceTsv: headSurfaceSneaky,
    });

    expect(bad.ok).toBe(false);
    expect(bad.redFlagCount).toBe(4);
    const badCodes = new Set(bad.issues.map((i) => i.code));
    expect(badCodes.has("unearned-surface-promotion")).toBe(true);
    expect(badCodes.has("ungated-new-feature-file")).toBe(true);
    expect(badCodes.has("ungated-feat-commit")).toBe(true);

    // Properly gated feature passes cleanly
    const gated = checkFeatureGate({
      addedFiles: [
        {
          path: "packages/doomed/src/ui/brand-new-feature.ts",
          content: 'import { flagEnabled } from "../flags";\nexport function newStuff() { return flagEnabled("new_stuff") ? 42 : 0; }\n',
        },
      ],
      modifiedFiles: [],
      commitSubjects: ["feat(ui): add brand new feature behind flag"],
      baseExperimentsTsv: sameExperiments,
      headExperimentsTsv: `${sameExperiments}new_stuff\tdev-on\tno\t@team\t2026-12-24\t2027-03-01\t1\t0\tNew stuff\n`,
      baseSurfaceTsv: baseSurface,
      headSurfaceTsv: baseSurface,
    });
    expect(gated.ok).toBe(true);
    expect(gated.addedFlags).toEqual(["new_stuff"]);

    // Pure refactor/bugfix extraction with explicit @experiment-exempt reason passes cleanly
    const exempt = checkFeatureGate({
      addedFiles: [
        {
          path: "packages/doomed/src/ui/extracted-math.ts",
          content: "// @experiment-exempt: pure internal refactor extracted from layout.ts\nexport const add = (a: number, b: number) => a + b;\n",
        },
      ],
      modifiedFiles: [],
      commitSubjects: ["refactor(ui): extract math helpers"],
      baseExperimentsTsv: sameExperiments,
      headExperimentsTsv: sameExperiments,
      baseSurfaceTsv: baseSurface,
      headSurfaceTsv: baseSurface,
    });
    expect(exempt.ok).toBe(true);
  });

  test("graduateExperiment promotes new stable exports/CLI commands with provenance and passes both static and diff gates", () => {
    const dir = mkdtempSync(join(tmpdir(), "doomed-graduate-"));
    try {
      mkdirSync(join(dir, "tools"), { recursive: true });
      mkdirSync(join(dir, "packages/doomed/src"), { recursive: true });
      mkdirSync(join(dir, "packages/cli/src/agent"), { recursive: true });

      const baseExperimentsTsv = [
        "keep_flag\tdev-on\tno\t@team\t2026-12-24\t2027-03-01\t1\t3\tKeep",
        "shiny_widget\tdev-on\tyes\t@team\t2026-12-01\t2026-12-24\t2\t42\tShiny widget",
      ].join("\n") + "\n";
      const baseSurfaceTsv = formatStableSurfaceManifest([
        { kind: "cli", symbol: "dev", provenance: "grandfathered", since: "2026-12-24" },
        { kind: "export", symbol: "ExistingApi", provenance: "grandfathered", since: "2026-12-24" },
      ]);

      writeFileSync(join(dir, "tools/experiments.tsv"), baseExperimentsTsv);
      writeFileSync(join(dir, "tools/stable-surface.tsv"), baseSurfaceTsv);
      writeFileSync(join(dir, "packages/doomed/src/keep.ts"), 'flagEnabled("keep_flag");\n');
      writeFileSync(
        join(dir, "packages/doomed/src/index.ts"),
        "export const ExistingApi = 1;\nexport const ShinyWidget = 2;\n",
      );
      writeFileSync(
        join(dir, "packages/cli/src/index.ts"),
        "const commands: Record<string, any> = {\n  dev: () => {},\n  shiny: () => {},\n};\n",
      );
      writeFileSync(
        join(dir, "packages/cli/src/agent/guide.ts"),
        'export const CLI_COMMAND_SCHEMA = [{ name: "dev" }, { name: "shiny" }];\nexport const KNOWN_DOOMED_COMMANDS = new Set();\n',
      );

      // Refuses to graduate while still in registry
      expect(() =>
        graduateExperiment({
          rootDir: dir,
          flagKey: "shiny_widget",
          registry: { keep_flag: "Keep", shiny_widget: "Shiny widget" },
          optInOnly: new Set(),
          localOnly: new Set(),
          uiFlags: [],
        }),
      ).toThrow(/still in FLAG_REGISTRY/);

      // Succeeds once removed from registry
      const res = graduateExperiment({
        rootDir: dir,
        flagKey: "shiny_widget",
        date: "2026-12-24",
        registry: { keep_flag: "Keep" },
        optInOnly: new Set(),
        localOnly: new Set(),
        uiFlags: [],
      });
      expect(res.promotedExports).toEqual(["ShinyWidget"]);
      expect(res.promotedCliCommands).toEqual(["shiny"]);

      const headExperimentsTsv = readFileSync(join(dir, "tools/experiments.tsv"), "utf8");
      const headSurfaceTsv = readFileSync(join(dir, "tools/stable-surface.tsv"), "utf8");

      const parsedSurface = parseStableSurfaceManifest(headSurfaceTsv);
      expect(parsedSurface.rows.find((r) => r.symbol === "ShinyWidget")).toEqual({
        kind: "export",
        symbol: "ShinyWidget",
        provenance: "graduated:shiny_widget",
        since: "2026-12-24",
      });
      expect(parsedSurface.rows.find((r) => r.symbol === "shiny")).toEqual({
        kind: "cli",
        symbol: "shiny",
        provenance: "graduated:shiny_widget",
        since: "2026-12-24",
      });

      // Passes static checkExperiments()
      const staticCheck = checkExperiments({
        rootDir: dir,
        registry: { keep_flag: "Keep" },
        optInOnly: new Set(),
        localOnly: new Set(),
        uiFlags: [],
      });
      expect(staticCheck.ok).toBe(true);

      // Passes diff checkFeatureGate()
      const diffCheck = checkFeatureGate({
        addedFiles: [],
        modifiedFiles: [{ path: "packages/doomed/src/index.ts", addedLines: ["export const ShinyWidget = 2;"], removedLines: [] }],
        commitSubjects: ["feat(ui): ship shiny_widget by default"],
        baseExperimentsTsv,
        headExperimentsTsv,
        baseSurfaceTsv,
        headSurfaceTsv,
      });
      expect(diffCheck.ok).toBe(true);
      expect(diffCheck.graduatedFlags).toEqual(["shiny_widget"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("doomed flags CLI command", () => {
  test("buildFlagsReport and `doomed flags --json` report channel defaults and env overrides", async () => {
    const project = await loadProject(SHOP_DIR);
    const localReport = buildFlagsReport(project, { channel: "local", overrides: "" });
    expect(localReport.ok).toBe(true);
    expect(localReport.flags.find((f) => f.key === "dev_usage_counters")?.enabled).toBe(true);
    expect(localReport.flags.find((f) => f.key === "experimental_api_warnings")?.enabled).toBe(false);

    const stableReport = buildFlagsReport(project, { channel: "stable", overrides: "" });
    expect(stableReport.flags.every((f) => !f.enabled)).toBe(true);

    const proc = Bun.spawnSync([process.execPath, CLI_PATH, "flags", "--channel", "stable", "--json"], {
      cwd: SHOP_DIR,
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, DOOMED_FLAGS: "dev_usage_counters" },
    });
    expect(proc.exitCode).toBe(0);
    const parsed = JSON.parse(proc.stdout.toString("utf8"));
    expect(parsed.ok).toBe(true);
    expect(parsed.command).toBe("flags");
    expect(parsed.channel).toBe("stable");
    expect(parsed.flags.find((f: any) => f.key === "dev_usage_counters")).toMatchObject({
      enabled: true,
      source: "env",
    });
    expect(parsed.flags.find((f: any) => f.key === "local_flag_inspector")).toMatchObject({
      enabled: false,
      source: "default",
    });
  });
});
