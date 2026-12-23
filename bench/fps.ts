// Finds how many moving squares each framework can show before it drops frames, on this Mac.
//
//   bun bench:fps                     all frameworks
//   bun bench:fps doomed blood        only these
//   bun bench:fps --keep-builds       don't build again what is already built
//
// Like `bun bench`, it opens the apps in front of everything else, so leave the Mac alone while it runs.
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { buildObserver, bundle, FRAMEWORKS } from "./build";

/** What observe.swift prints. */
interface Moving {
  refreshRate: number;
  levels: { squares: number; framesPerSecond: number; longest: number; cpuPercent: number; late: number }[];
}

const BUILD = join(import.meta.dir, "build");

if (process.platform !== "darwin") throw new Error("This measures macOS apps, so it only runs on a Mac");
const { values: options, positionals } = parseArgs({ allowPositionals: true, options: { "keep-builds": { type: "boolean", default: false } } });
// The bare AppKit app has no squares.
const names = positionals.length > 0 ? positionals : Object.keys(FRAMEWORKS).filter((name) => name !== "control");
for (const name of names) if (!FRAMEWORKS[name] || name === "control") throw new Error(`There is no "${name}" for this`);

await mkdir(BUILD, { recursive: true });
const observer = await buildObserver();
for (const name of names) {
  const framework = FRAMEWORKS[name]!;
  if (options["keep-builds"] && existsSync(bundle(framework.file))) continue;
  console.log(`Building ${framework.name}`);
  await framework.build();
}

const started = new Date().toISOString().slice(0, 19).replaceAll(":", "-");
const observed: Record<string, Moving> = {};
for (const name of names) {
  const { name: title, file, tabFirst } = FRAMEWORKS[name]!;
  console.log(`Measuring ${title}`);
  const pictures = join(BUILD, "pictures", name);
  await mkdir(pictures, { recursive: true });
  observed[name] = await Bun.$`${observer} ${bundle(file)} fps ${tabFirst ? "tab-first" : "focused"} ${pictures}`.json();
  // So that a stop later on doesn't lose what is already measured.
  await Bun.write(join(BUILD, "runs", `fps-${started}-${name}.json`), JSON.stringify(observed[name]));
}

const counts = [...new Set(names.flatMap((name) => observed[name]!.levels.map(({ squares }) => squares)))];
const cell = (name: string, squares: number) => observed[name]!.levels.find((level) => level.squares === squares)?.framesPerSecond.toFixed(0) ?? "";
const lines = [
  `| Squares | ${names.map((name) => FRAMEWORKS[name]!.name).join(" | ")} |`,
  `| ---: |${" ---: |".repeat(names.length)}`,
  ...counts.map((squares) => `| ${squares.toLocaleString("en-US")} | ${names.map((name) => cell(name, squares)).join(" | ")} |`),
];
console.log(`\nNew frames in each second\n\n${lines.join("\n")}\n`);

const [commit, model, system] = await Promise.all([
  Bun.$`git describe --always --dirty`.cwd(import.meta.dir).text(),
  Bun.$`sysctl -n machdep.cpu.brand_string`.text(),
  Bun.$`sw_vers -productVersion`.text(),
]);
const date = new Date().toISOString();
const file = join(import.meta.dir, "results", "fps", `${date.slice(0, 19).replaceAll(":", "-")}.json`);
await Bun.write(file, `${JSON.stringify({ commit: commit.trim(), date, computer: { model: model.trim(), system: `macOS ${system.trim()}` }, observed })}\n`);
console.log(`Saved ${file}`);
