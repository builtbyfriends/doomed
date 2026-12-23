// Fuzzes the app at random — including offline/online partitions, delayed push/pull,
// server rejections, and timers — until a check fails, then shrinks to the shortest repro.
import { availableParallelism } from "node:os";
import { FRAME_MS, type Entry } from "../../src/ui/engine";
import type { Element } from "../../src/ui/feature";
import { controls, optionsOf } from "../../src/ui/screen";
import { Simulation } from "../../src/ui/simulation";
import type { LoadedApp } from "./load";

/** Steps name what is on the screen or network, so a shorter list is still something real. */
type Step =
  | { kind: "use"; type: string; label: string; value?: string }
  | { kind: "submit"; label: string }
  | { kind: "sync"; action: "push" | "pull" | "offline" | "online" }
  | { kind: "timer"; name: string };

export interface Run {
  steps: Step[];
  entries: Entry[];
  problem?: string;
}

interface Found {
  run: number;
  found: Run;
}

export interface ExploreTask {
  entry: string;
  run: number;
}

export interface ExploreResult {
  run: number;
  /** Only if it ended in a problem. */
  found?: Run;
  error?: string;
}

const STEPS = 40;
const STEP_MS = 700;
/** Text that often finds mistakes, next to the values that the server has. */
const TEXTS = ["", "a", "5", "zz"];
const MAX_VALUES = 200;
/** Each has the whole app in memory. */
const MAX_THREADS = 8;

/** A run's number says all of its steps, so it's the same run in every thread. */
export type Explorer = (run: number) => Run;

export function explorerOf(loaded: LoadedApp): Explorer {
  const srv = loaded.createServer();
  const values = [...TEXTS, ...textsOf(srv?.data ?? {})];
  return (run) => perform(loaded, randomSteps(randomFrom(run * 7919), values));
}

export async function explore(loaded: LoadedApp, runs: number, aloneMs = 1_000): Promise<Found | undefined> {
  const perform = explorerOf(loaded);
  const start = performance.now();
  for (let run = 1; run <= runs; run++) {
    if (loaded.entry && performance.now() - start >= aloneMs) {
      const first = await exploreInThreads(loaded.entry, run, runs);
      return first && { run: first.run, found: shorten(loaded, first.found) };
    }
    const found = perform(run);
    if (found.problem) return { run, found: shorten(loaded, found) };
  }
}

async function exploreInThreads(entry: string, from: number, to: number): Promise<Found | undefined> {
  let next = from;
  let first: Found | undefined;
  const threads = Math.min(availableParallelism(), MAX_THREADS, to - from + 1);
  const workers = Array.from({ length: threads }, () => new Worker(new URL("./explore-worker.ts", import.meta.url).href));
  const work = (worker: Worker) =>
    new Promise<void>((resolve, reject) => {
      const giveNext = () => {
        if (first || next > to) return resolve();
        worker.postMessage({ entry, run: next++ } satisfies ExploreTask);
      };
      worker.onmessage = ({ data: { run, found, error } }: MessageEvent<ExploreResult>) => {
        if (error !== undefined) return reject(new Error(error));
        if (found && !(first && first.run < run)) first = { run, found };
        giveNext();
      };
      worker.onerror = ({ message }) => reject(new Error(message));
      worker.addEventListener("close", () => reject(new Error("A thread of explore stopped before its run was done")));
      giveNext();
    });
  try {
    await Promise.all(workers.map(work));
    return first;
  } finally {
    for (const worker of workers) worker.terminate();
  }
}

function textsOf(data: any): string[] {
  const found = new Set<string>();
  const visit = (value: any) => {
    if (found.size >= MAX_VALUES) return;
    if (typeof value === "string" && value.length <= 40) found.add(value);
    if (typeof value !== "object" || value === null) return;
    if (!Array.isArray(value)) Object.keys(value).forEach((key) => found.add(key));
    Object.values(value).forEach(visit);
  };
  visit(data);
  return [...found];
}

const usableOf = new WeakMap<Element[], Element[]>();

function usableOn(screen: Element[]): Element[] {
  let found = usableOf.get(screen);
  if (!found) usableOf.set(screen, (found = controls(screen).filter(({ props }) => !props.disabled)));
  return found;
}

type Next = (simulation: Simulation, index: number) => Step | undefined;

function randomSteps(random: () => number, values: string[]): Next {
  const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)]!;
  return (simulation, index) => {
    if (index >= STEPS) return undefined;
    const hasSync = Boolean(simulation.engine.syncStore);
    const pending = simulation.engine.pendingCount;
    const timers = simulation.engine.timers();
    const usable = usableOn(simulation.screen());
    const kind = random();

    if (hasSync && !simulation.engine.syncStore!.bootstrapped && simulation.online && kind < 0.5) {
      return { kind: "sync", action: "pull" };
    }
    if (hasSync && kind < 0.25) {
      if (!simulation.online) return { kind: "sync", action: "online" };
      if (pending > 0 && random() < 0.65) return { kind: "sync", action: "push" };
      if (random() < 0.25) return { kind: "sync", action: "offline" };
      return { kind: "sync", action: "pull" };
    }
    if (timers.length > 0 && kind < 0.45) return { kind: "timer", name: pick(timers).name };
    if (usable.length === 0) return hasSync && !simulation.online ? { kind: "sync", action: "online" } : undefined;
    const element = pick(usable);
    const { type } = element;
    const { label, onSubmit } = element.props;
    if (type === "Press") return { kind: "use", type, label };
    if (type === "Choice") return { kind: "use", type, label, value: pick(optionsOf(element)).value };
    if (onSubmit && random() < 0.3) return { kind: "submit", label };
    return { kind: "use", type, label, value: pick(values) };
  };
}

function perform(loaded: LoadedApp, next: Next): Run {
  const run: Run = { steps: [], entries: [] };
  let index = 0;
  let simulation: Simulation | undefined;
  try {
    simulation = new Simulation(
      loaded.app,
      loaded.createServer(),
      {
        seed: () => run.entries.length + 1,
        onEntry: (entry) => void run.entries.push(entry),
        onOutcome({ label, error, failedChecks }) {
          if (failedChecks[0]) run.problem ??= `Check failed: ${failedChecks[0]}`;
          if (error) run.problem ??= `Error in ${label}: ${error}`;
        },
      },
      undefined,
      { paused: true },
    );
    // Initial bootstrap pull if synced
    if (simulation.engine.syncStore) simulation.pull();
    for (let step = next(simulation, index); step && !run.problem; step = next(simulation, ++index)) {
      simulation.now += STEP_MS;
      if (doStep(simulation, step)) run.steps.push(step);
    }
    if (!run.problem) simulation.screen();
  } catch (error) {
    run.problem ??= `The view failed: ${error instanceof Error ? error.message : error}`;
  } finally {
    simulation?.disconnect();
  }
  return run;
}

function doStep(simulation: Simulation, step: Step): boolean {
  if (step.kind === "sync") {
    if (!simulation.engine.syncStore) return false;
    if (step.action === "offline") {
      if (!simulation.online) return false;
      simulation.setOffline();
      return true;
    }
    if (step.action === "online") {
      if (simulation.online) return false;
      simulation.setOnline();
      return true;
    }
    if (step.action === "push") return simulation.push();
    return simulation.pull();
  }
  if (step.kind === "timer") {
    const timer = simulation.engine.timers().find(({ name }) => name === step.name);
    if (!timer) return false;
    simulation.now += timer.every === "frame" ? FRAME_MS : timer.every;
    simulation.apply({ type: "timer", name: timer.name });
    return true;
  }
  const type = step.kind === "submit" ? "Input" : step.type;
  const element = usableOn(simulation.screen()).find(({ type: found, props }) => found === type && props.label === step.label);
  if (!element) return false;
  if (step.kind === "submit") element.props.onSubmit?.();
  else if (type === "Press") element.props.onPress();
  else element.props.onChange(step.value);
  return true;
}

function shorten(loaded: LoadedApp, found: Run): Run {
  let shortest = found;
  for (let before = Infinity; shortest.steps.length < before; ) {
    before = shortest.steps.length;
    for (const size of [4, 3, 2, 1]) {
      for (let start = shortest.steps.length - size; start >= 0; start--) {
        const steps = shortest.steps.toSpliced(start, size);
        const run = perform(loaded, (_, index) => steps[index]);
        if (run.problem !== found.problem) continue;
        shortest = run;
        start = Math.min(start, shortest.steps.length - size + 1);
      }
    }
  }
  return shortest;
}

function randomFrom(seed: number): () => number {
  let current = seed;
  return () => ((current = (current * 48271) % 2147483647) - 1) / 2147483646;
}
