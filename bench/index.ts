// Measures the same app made with Doomed and with other frameworks, on this Mac.
//
//   bun bench                     all frameworks
//   bun bench doomed control      only these
//   bun bench --rounds 4          more measurements, for less noise
//   bun bench --keep-builds       don't build again what is already built
//
// It opens the apps in front of everything else and moves the mouse, so leave the Mac alone while it runs.
import { existsSync } from "node:fs";
import { mkdir, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { buildObserver, bundle, type Framework, FRAMEWORKS } from "./build";

/** What observe.swift prints. Times are in ms, memory is in MB. */
interface Observed {
  refreshRate: number;
  launches: { window: number; content: number; cpu: number }[];
  processes: string[];
  memory: number;
  memoryAfterUse: number;
  idleCpuPercent: number;
  typing: number[];
  typingMissed: number;
  filtering: number[];
  filteringMissed: number;
  scroll: { framesPerSecond: number; intervals: number[]; cpuPercent: number };
}

type Metrics = Record<keyof typeof METRICS, number>;
interface Report {
  commit: string;
  date: string;
  computer: { model: string; system: string; refreshRate: number };
  metrics: Record<string, Metrics>;
  observed: Record<string, Observed[]>;
}

const sorted = (values: number[]) => [...values].sort((a, b) => a - b);
const percentile = (values: number[], share: number) => sorted(values)[Math.min(values.length - 1, Math.floor(values.length * share))] ?? NaN;
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
/** With an even number of values, the average of the two in the middle. Each app often only has two rounds. */
const median = (values: number[]) => sum(sorted(values).slice(Math.ceil(values.length / 2) - 1, Math.floor(values.length / 2) + 1)) / (values.length % 2 === 0 ? 2 : 1);

/** `noise` is how much a result can differ between runs without meaning anything. */
const METRICS = {
  launch: { label: "Launch until the content shows", unit: "ms", noise: 0.1 },
  typing: { label: "Key press to screen, median", unit: "ms", noise: 0.15 },
  typingSlow: { label: "Key press to screen, slowest 5%", unit: "ms", noise: 0.25 },
  filtering: { label: "Filter 5,000 rows, median", unit: "ms", noise: 0.15 },
  filteringSlow: { label: "Filter 5,000 rows, slowest 5%", unit: "ms", noise: 0.25 },
  scrolling: { label: "Scrolling", unit: "frames/s", noise: 0.05, more: true },
  scrollingLate: { label: "Late frames while scrolling", unit: "%", noise: 0.25 },
  memory: { label: "Memory after launch", unit: "MB", noise: 0.05 },
  memoryAfterUse: { label: "Memory after use", unit: "MB", noise: 0.1 },
  idleCpu: { label: "CPU while idle", unit: "%", noise: 0.25 },
  scrollingCpu: { label: "CPU while scrolling", unit: "%", noise: 0.1 },
  app: { label: "App on disk", unit: "MB", noise: 0.01 },
  download: { label: "Download (.dmg)", unit: "MB", noise: 0.01 },
} satisfies Record<string, { label: string; unit: string; noise: number; more?: boolean }>;

const HERE = import.meta.dir;
const BUILD = join(HERE, "build");
const RESULTS = join(HERE, "results");

async function sizes({ file, release }: Framework): Promise<{ app: number; download: number }> {
  const app = bundle(file);
  const image = release ?? `${app}.dmg`;
  // All others are packed in the same way, because each framework has its own way.
  if (!release) await Bun.$`hdiutil create -srcfolder ${app} -format UDZO -ov ${image}`.quiet();
  const kilobytes = Number((await Bun.$`du -sk ${app}`.text()).split("\t")[0]);
  return { app: (kilobytes * 1024) / 1e6, download: (await stat(image)).size / 1e6 };
}

function summarize(runs: Observed[], size: { app: number; download: number }): Metrics {
  const [typing, filtering, intervals] = [runs.flatMap((run) => run.typing), runs.flatMap((run) => run.filtering), runs.flatMap((run) => run.scroll.intervals)];
  const frame = 1000 / runs[0]!.refreshRate;
  return {
    launch: median(runs.flatMap((run) => run.launches.map(({ content }) => content))),
    typing: median(typing),
    typingSlow: percentile(typing, 0.95),
    filtering: median(filtering),
    filteringSlow: percentile(filtering, 0.95),
    scrolling: median(runs.map((run) => run.scroll.framesPerSecond)),
    // The frames of the display that had nothing new to show.
    scrollingLate: (sum(intervals.map((interval) => Math.max(0, Math.round(interval / frame) - 1))) / (sum(intervals) / frame)) * 100,
    memory: median(runs.map((run) => run.memory)),
    memoryAfterUse: median(runs.map((run) => run.memoryAfterUse)),
    idleCpu: median(runs.map((run) => run.idleCpuPercent)),
    scrollingCpu: median(runs.map((run) => run.scroll.cpuPercent)),
    ...size,
  };
}

const show = (value: number) => (value >= 100 ? value.toFixed(0) : value.toFixed(1));

function table(metrics: Report["metrics"]): string {
  const names = Object.keys(metrics);
  const lines = Object.entries(METRICS).map(([key, { label, unit }]) => `| ${label} (${unit}) | ${names.map((name) => show(metrics[name]![key as keyof Metrics])).join(" | ")} |`);
  return [`| | ${names.map((name) => FRAMEWORKS[name]!.name).join(" | ")} |`, `| --- |${" ---: |".repeat(names.length)}`, ...lines].join("\n");
}

/** What changed since the last time Doomed was measured on this kind of computer. */
async function changes(report: Report): Promise<string> {
  const files = existsSync(RESULTS) ? (await readdir(RESULTS)).filter((file) => file.endsWith(".json")).sort().reverse() : [];
  for (const file of files) {
    const earlier: Report = await Bun.file(join(RESULTS, file)).json();
    const [before, after] = [earlier.metrics.doomed, report.metrics.doomed];
    if (earlier.computer.model !== report.computer.model || !before || !after) continue;
    const lines = Object.entries(METRICS).flatMap(([key, metric]) => {
      const [from, to] = [before[key as keyof Metrics], after[key as keyof Metrics]];
      if (Math.abs(to - from) <= from * metric.noise) return [];
      const better = to > from === "more" in metric;
      return [`${better ? "better" : "WORSE "}  ${metric.label}: ${show(from)} to ${show(to)} ${metric.unit}`];
    });
    return [`Doomed since ${earlier.commit} (${file}):`, ...(lines.length > 0 ? lines : ["no change larger than the noise"])].join("\n");
  }
  return "There is no earlier result for this kind of computer.";
}

if (process.platform !== "darwin") throw new Error("This measures macOS apps, so it only runs on a Mac");
const { values: options, positionals } = parseArgs({
  allowPositionals: true,
  options: { rounds: { type: "string", default: "2" }, launches: { type: "string", default: "4" }, "keep-builds": { type: "boolean", default: false } },
});
const names = positionals.length > 0 ? positionals : Object.keys(FRAMEWORKS);
for (const name of names) if (!FRAMEWORKS[name]) throw new Error(`There is no "${name}". There are: ${Object.keys(FRAMEWORKS).join(", ")}`);

await mkdir(BUILD, { recursive: true });
const observer = await buildObserver();
for (const name of names) {
  const framework = FRAMEWORKS[name]!;
  if (options["keep-builds"] && existsSync(bundle(framework.file))) continue;
  console.log(`Building ${framework.name}`);
  await framework.build();
}

const observe = async (name: string, launches: number): Promise<Observed> => {
  const { file, tabFirst } = FRAMEWORKS[name]!;
  const pictures = join(BUILD, "pictures", name);
  await mkdir(pictures, { recursive: true });
  return Bun.$`${observer} ${bundle(file)} ${launches} ${tabFirst ? "tab-first" : "focused"} ${pictures}`.json();
};

const started = new Date().toISOString().slice(0, 19).replaceAll(":", "-");
const observed: Report["observed"] = Object.fromEntries(names.map((name) => [name, []]));
for (let round = 1; round <= Number(options.rounds); round++) {
  for (const name of names) {
    console.log(`Round ${round}: ${FRAMEWORKS[name]!.name}`);
    // macOS checks a new app when it opens for the first time, so that launch doesn't count.
    const run = await observe(name, Number(options.launches) + (round === 1 ? 1 : 0));
    if (round === 1) run.launches.shift();
    if (run.typingMissed + run.filteringMissed > 0) console.log(`  ${run.typingMissed} of the typing and ${run.filteringMissed} of the filtering keys had no visible result in time`);
    observed[name]!.push(run);
    // So that a stop later on doesn't lose what is already measured.
    await Bun.write(join(BUILD, "runs", `${started}-${round}-${name}.json`), JSON.stringify(run));
  }
}

const metrics: Report["metrics"] = {};
for (const name of names) metrics[name] = summarize(observed[name]!, await sizes(FRAMEWORKS[name]!));

const [commit, model, system] = await Promise.all([
  Bun.$`git describe --always --dirty`.cwd(HERE).text(),
  Bun.$`sysctl -n machdep.cpu.brand_string`.text(),
  Bun.$`sw_vers -productVersion`.text(),
]);
const report: Report = {
  commit: commit.trim(),
  date: new Date().toISOString(),
  computer: { model: model.trim(), system: `macOS ${system.trim()}`, refreshRate: observed[names[0]!]![0]!.refreshRate },
  metrics,
  observed,
};
console.log(`\n${table(metrics)}\n`);
if (metrics.doomed) console.log(await changes(report));
const file = join(RESULTS, `${report.date.slice(0, 19).replaceAll(":", "-")}.json`);
await Bun.write(file, `${JSON.stringify(report)}\n`);
console.log(`\nSaved ${file}`);
