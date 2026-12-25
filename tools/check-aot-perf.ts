// Workspace-level AOT compilation, slow-path (`--explain`), static perf lint, and web-bundle tree-shaking gate.
// Usage: bun run check:aot [--strict] [--max-warns=N] [--scope=all|inspect]
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { checkSourceRules, type RuleId, type RuleViolation } from "../packages/cli/src/agent/rules";
import { loadProject } from "../packages/cli/src/project";
import { buildWeb } from "../packages/cli/src/web";

const ROOT = resolve(import.meta.dir, "..");
const HARD_AOT_RULES = new Set<RuleId>([
  "no-aot-dynamic",
  "no-aot-shape-mutation",
  "no-aot-trim-bloat",
  "no-aot-disk-read",
  "no-perf-anti-pattern",
]);
const AOT_PERF_RULES = new Set<RuleId>([...HARD_AOT_RULES, "no-hot-loop-deopt"]);

const args = process.argv.slice(2);
const strict = args.includes("--strict");
const maxWarnsArg = args.find((a) => a.startsWith("--max-warns="));
const maxWarns = maxWarnsArg ? Number(maxWarnsArg.slice("--max-warns=".length)) : strict ? 0 : Infinity;

function collectTsFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { recursive: true }).map(String)) {
    if (!/\.tsx?$/.test(entry)) continue;
    if (entry.endsWith(".test.ts") || entry.endsWith(".test.tsx") || entry.endsWith(".d.ts")) continue;
    if (entry === "api.ts" || entry.includes("node_modules")) continue;
    out.push(join(dir, entry));
  }
  out.sort();
  return out;
}

let failed = false;

// 0. Native Bun 1.5 type checker (`bun check`) and linter (`bun lint --quiet` via bunfig.toml)
const typeCheck = Bun.spawnSync(["bun", "check", join(ROOT, "packages/doomed/src/index.ts")], {
  stdout: "pipe",
  stderr: "pipe",
});
if (typeCheck.exitCode !== 0) {
  failed = true;
  console.error("bun check: FAILED");
  console.error(typeCheck.stderr.toString() || typeCheck.stdout.toString());
} else {
  console.log(`bun check: ${typeCheck.stdout.toString().trim() || "ok"}`);
}

const FRAMEWORK_SRC_DIRS = [
  "packages/protocol/src",
  "packages/window/src",
  "packages/ui/src",
  "packages/sync/src",
  "packages/web/src",
  "packages/updater/src",
  "packages/doomed/src",
  "packages/cli/src",
].map((rel) => join(ROOT, rel));

const nativeLint = Bun.spawnSync(
  ["bun", "lint", "--quiet", ...FRAMEWORK_SRC_DIRS.filter((d) => existsSync(d)), join(ROOT, "tools/check-aot-perf.ts")],
  { stdout: "pipe", stderr: "pipe" },
);
if (nativeLint.exitCode !== 0) {
  failed = true;
  console.error("bun lint (errors): FAILED");
  console.error(nativeLint.stdout.toString() || nativeLint.stderr.toString());
} else {
  console.log("bun lint (AOT/compile error rules): ok (0 errors across framework packages)");
}

// 1. Static AOT & Perf lint over all example apps (hard gate: 0 hard violations allowed)
const exampleDirs = readdirSync(join(ROOT, "examples"))
  .map((name) => join(ROOT, "examples", name, "src"))
  .filter((dir) => existsSync(dir));
const exampleViolations: RuleViolation[] = [];
for (const dir of exampleDirs) {
  for (const file of collectTsFiles(dir)) {
    const rel = relative(ROOT, file);
    const hits = checkSourceRules(rel, readFileSync(file, "utf8")).filter((v) => AOT_PERF_RULES.has(v.rule));
    for (let i = 0; i < hits.length; i++) exampleViolations.push(hits[i]!);
  }
}
const hardExampleViolations = exampleViolations.filter((v) => HARD_AOT_RULES.has(v.rule));
const loopExampleViolations = exampleViolations.filter((v) => !HARD_AOT_RULES.has(v.rule));
if (hardExampleViolations.length > 0 || (strict && loopExampleViolations.length > 0)) {
  failed = true;
  console.error(
    `examples static AOT/perf lint: ${hardExampleViolations.length} hard violation(s), ${loopExampleViolations.length} hot-loop warning(s)`,
  );
  for (const v of exampleViolations) {
    console.error(`  [${v.rule}] ${v.file}:${v.line} — ${v.correction}`);
  }
} else {
  console.log(
    `examples static AOT/perf lint: ok (0 hard violations, ${loopExampleViolations.length} advisory hot-loop warning(s) across ${exampleDirs.length} example apps)`,
  );
  for (const v of loopExampleViolations) {
    console.log(`  [${v.rule}] ${v.file}:${v.line} — ${v.correction}`);
  }
}

// 2. Static AOT & Perf advisory inventory over framework packages
const srcFiles = FRAMEWORK_SRC_DIRS.flatMap((dir) => collectTsFiles(dir));
const srcByRule = new Map<RuleId, RuleViolation[]>();
for (const file of srcFiles) {
  const rel = relative(ROOT, file);
  const hits = checkSourceRules(rel, readFileSync(file, "utf8")).filter((v) => AOT_PERF_RULES.has(v.rule));
  for (let i = 0; i < hits.length; i++) {
    const v = hits[i]!;
    let list = srcByRule.get(v.rule);
    if (list === undefined) {
      list = [];
      srcByRule.set(v.rule, list);
    }
    list.push(v);
  }
}
let totalSrcHits = 0;
for (const list of srcByRule.values()) totalSrcHits += list.length;
const summaryParts: string[] = [];
for (const [rule, list] of srcByRule) summaryParts.push(`${rule}=${list.length}`);
console.log(
  `framework static AOT/perf scan: ${totalSrcHits} hotspot(s) across ${srcFiles.length} files (${summaryParts.join(", ") || "none"})`,
);
if (strict && totalSrcHits > 0) {
  failed = true;
  for (const list of srcByRule.values()) {
    for (const v of list.slice(0, 10)) console.error(`  [${v.rule}] ${v.file}:${v.line} — ${v.correction}`);
  }
}

// 3. Live Bun 1.5 strict AOT compilation + `--explain=json` slow-path report
const tmp = mkdtempSync(join(tmpdir(), "doomed-check-aot-"));
try {
  const entry = join(tmp, "aot-probe.ts");
  writeFileSync(
    entry,
    `import { jsx } from ${JSON.stringify(join(ROOT, "packages/doomed/src/jsx-runtime.ts"))};
import { auditEngine, auditFrame, formatAudit, app, feature, Stack, Text, Press } from ${JSON.stringify(join(ROOT, "packages/doomed/src/index.ts"))};
import { apcaContrast, auditStylistics, auditTextScale, formatStylistics } from ${JSON.stringify(join(ROOT, "packages/doomed/src/experimental.ts"))};
import { Engine } from ${JSON.stringify(join(ROOT, "packages/ui/src/engine.ts"))};
import { Surface } from ${JSON.stringify(join(ROOT, "packages/ui/src/surface.ts"))};
import { estimatedMetrics } from ${JSON.stringify(join(ROOT, "packages/window/src/text.ts"))};
const Probe = feature("probe", {
  state: {},
  actions: {},
  view: () => jsx(Stack, { gap: "md", children: [jsx(Text, { role: "heading", size: "lg", children: "Probe" }), jsx(Text, { children: "Body copy." }), jsx(Press, { label: "Run", onPress: () => {} })] }),
});
const engine = new Engine(app({ title: "Probe", features: [Probe], view: () => jsx(Probe, {}) }));
const surface = new Surface({ metrics: estimatedMetrics, width: 640, height: 480, render: () => engine.render(() => {}), draw() {}, copy() {} });
console.log(apcaContrast(0x111111, 0xffffff), formatAudit(auditFrame(surface, { checkStylistics: true })), formatStylistics(auditStylistics(surface)), auditTextScale(engine, { window: { width: 640, height: 480 } }).length, auditEngine(engine, { window: { width: 640, height: 480 } }).length);
surface.close();
`,
  );
  const outfile = join(tmp, "aot-probe");
  const build = Bun.spawnSync(
    [
      "bun",
      "build",
      "--compile",
      "--aot",
      "--check",
      "--explain=json",
      "--no-compile-function-source",
      "--disallow-code-generation-from-strings=strict",
      entry,
      "--outfile",
      outfile,
    ],
    { stdout: "pipe", stderr: "pipe" },
  );

  if (build.exitCode !== 0) {
    failed = true;
    console.error("strict AOT compile: FAILED");
    console.error(build.stderr.toString());
  } else {
    const raw = build.stderr.toString() + "\n" + build.stdout.toString();
    const warns: {
      rank: number;
      file: string;
      line: number;
      why: string;
      source: string;
      fix: string;
    }[] = [];
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("{")) continue;
      try {
        const obj = JSON.parse(trimmed);
        if (obj.level === "warn" && !obj.inDependency) {
          warns.push({
            rank: Number(obj.rank ?? 0),
            file: String(obj.file ?? ""),
            line: Number(obj.line ?? 0),
            why: String(obj.why ?? obj.reason ?? ""),
            source: String(obj.source ?? "").trim(),
            fix: String(obj.fix ?? ""),
          });
        }
      } catch {
        // Ignore non-JSON compiler status lines in mixed stderr/stdout output.
      }
    }
    console.log(`strict AOT compile: ok (${warns.length} framework slow-path warn(s))`);
    for (const w of warns.slice(0, 8)) {
      console.log(`  [rank=${w.rank} #${w.why}] ${w.file}:${w.line} :: ${w.source}`);
    }
    if (warns.length > maxWarns) {
      failed = true;
      console.error(`strict AOT explain budget exceeded: ${warns.length} > --max-warns=${maxWarns}`);
    }
  }

  // 4. Web bundle tree-shaking & budget check on examples/shop (`webMcp: false`)
  const shop = await loadProject(join(ROOT, "examples/shop"));
  const webOut = join(tmp, "shop-web");
  const built = await buildWeb(
    { ...shop, config: { ...shop.config, webMcp: false } },
    { outDir: webOut, stripChecks: true },
  );
  const appJs = readFileSync(join(webOut, "app.js"), "utf8");
  const leaked = [
    ["apcaContrast", appJs.includes("0.2126729")],
    ["auditTypography", appJs.includes("type-measure-long")],
    ["auditStylistics", appJs.includes("style-near-miss-sizes")],
    ["auditTextScale", appJs.includes("text-scale-overflow")],
    ["node:fs", appJs.includes("node:fs")],
    ["bun:ffi", appJs.includes("bun:ffi")],
  ]
    .filter(([, hit]) => hit)
    .map(([name]) => name);

  if (leaked.length > 0 || built.totalBytes >= 229_000) {
    failed = true;
    console.error(`web bundle guard: FAILED (total=${built.totalBytes} B, leaked=[${leaked.join(", ")}])`);
  } else {
    console.log(
      `web bundle guard: ok (examples/shop ${built.totalBytes} B < 229,000 B, 0 leaked audit/native symbols)`,
    );
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failed) process.exit(1);
