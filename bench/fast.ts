// Fast (~10s) two-process AOT benchmark for Doomed. Measures launch, typing, filtering 5k rows,
// 120Hz scrolling, 250..128k moving squares, memory, and idle CPU without needing Screen Recording.
//
//   bun run bench:fast           build and measure, comparing against the saved baseline
//   bun run bench:fast --save    also save this run as the new baseline
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

export interface FastMetrics {
  launchMs: number;
  typingP50: number;
  typingP95: number;
  filteringP50: number;
  filteringP95: number;
  scrollFps: number;
  scrollLatePct: number;
  scrollDrawP50: number;
  scrollCpuPct: number;
  idleCpuPct: number;
  memoryIdleMb: number;
  memoryPeakMb: number;
  memoryRestMb: number;
  squares: Record<string, { fps: number; drawP50: number; drawMax: number; cpuPct: number; lateMs: number }>;
}

const HERE = import.meta.dir;
const BUILD = join(HERE, "build");
const BINARY = join(BUILD, "fast-bench");
const BASELINE = join(BUILD, "fast-baseline.json");

const saveBaseline = process.argv.includes("--save");
mkdirSync(BUILD, { recursive: true });
const tBuild = performance.now();
const res = await Bun.build({
  entrypoints: [join(HERE, "fast-app.ts")],
  target: "bun",
  tsconfig: join(HERE, "apps", "doomed", "tsconfig.json"),
  compile: {
    aot: true,
    outfile: BINARY,
    trim: { remove: ["interpreter"] },
    disallowCodeGenerationFromStrings: "strict",
    functionSource: false,
  },
});
if (!res.success) {
  for (const log of res.logs) console.error(log);
  process.exit(1);
}
console.log(`Built AOT harness in ${((performance.now() - tBuild) / 1000).toFixed(2)}s\n`);

const child = Bun.spawn([BINARY], {
  env: { ...process.env, DOOMED_HIDDEN: "1" },
  stdout: "pipe",
  stderr: "inherit",
});
const out = await child.stdout.text();
const code = await child.exited;
if (code !== 0) process.exit(code);

const metrics: FastMetrics = JSON.parse(out.trim().split("\n").at(-1)!);
const previous: FastMetrics | undefined = existsSync(BASELINE) ? await Bun.file(BASELINE).json() : undefined;
printReport(metrics, previous);
if (saveBaseline || !previous) {
  await Bun.write(BASELINE, `${JSON.stringify(metrics, null, 2)}\n`);
  console.log(`\nSaved baseline to ${BASELINE}`);
}

function delta(now: number, prev: number | undefined, unit: string, higherBetter = false): string {
  if (prev === undefined || prev === 0) return "";
  const diff = now - prev;
  const pct = (diff / prev) * 100;
  if (Math.abs(pct) < 2) return "  (same)";
  const good = higherBetter ? diff > 0 : diff < 0;
  const sign = diff > 0 ? "+" : "";
  return `  ${good ? "BETTER" : "WORSE "} ${sign}${diff.toFixed(2)}${unit} (${sign}${pct.toFixed(0)}%)`;
}

function printReport(m: FastMetrics, prev?: FastMetrics): void {
  const row = (label: string, val: number, p: number | undefined, unit: string, higher = false) =>
    console.log(`${label.padEnd(28)} ${val.toFixed(2).padStart(8)} ${unit.padEnd(5)}${delta(val, p, unit, higher)}`);

  console.log("=== Fast Doomed Benchmark ===");
  row("Launch (first draw)", m.launchMs, prev?.launchMs, "ms");
  row("Typing p50", m.typingP50, prev?.typingP50, "ms");
  row("Typing p95", m.typingP95, prev?.typingP95, "ms");
  row("Filter 5k rows p50", m.filteringP50, prev?.filteringP50, "ms");
  row("Filter 5k rows p95", m.filteringP95, prev?.filteringP95, "ms");
  row("Scroll 5k rows FPS", m.scrollFps, prev?.scrollFps, "fps", true);
  row("Scroll late frames", m.scrollLatePct, prev?.scrollLatePct, "%");
  row("Scroll draw p50", m.scrollDrawP50, prev?.scrollDrawP50, "ms");
  row("Scroll CPU", m.scrollCpuPct, prev?.scrollCpuPct, "%");
  row("Idle CPU", m.idleCpuPct, prev?.idleCpuPct, "%");
  row("Memory (idle)", m.memoryIdleMb, prev?.memoryIdleMb, "MB");
  row("Memory (peak)", m.memoryPeakMb, prev?.memoryPeakMb, "MB");
  row("Memory (after rest)", m.memoryRestMb, prev?.memoryRestMb, "MB");
  console.log("\nMoving squares:");
  console.log("| Squares | FPS | Draw p50 / max (ms) | CPU % | Late (ms) | vs baseline |");
  console.log("| ---: | ---: | ---: | ---: | ---: | --- |");
  for (const [k, s] of Object.entries(m.squares)) {
    const ps = prev?.squares[k];
    const cmp = ps ? `FPS ${s.fps - ps.fps >= 0 ? "+" : ""}${(s.fps - ps.fps).toFixed(1)}, CPU ${s.cpuPct - ps.cpuPct >= 0 ? "+" : ""}${(s.cpuPct - ps.cpuPct).toFixed(1)}%` : "-";
    console.log(`| ${Number(k).toLocaleString("en-US")} | ${s.fps.toFixed(1)} | ${s.drawP50.toFixed(2)} / ${s.drawMax.toFixed(2)} | ${s.cpuPct.toFixed(1)}% | ${s.lateMs.toFixed(1)} | ${cmp} |`);
  }
}
