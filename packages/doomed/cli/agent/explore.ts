// Uses the app at random, with late and failed replies, until a check fails. Then it finds the shortest way there.
import { availableParallelism } from "node:os";
import { FRAME_MS, type Entry } from "../../src/ui/engine";
import type { Element } from "../../src/ui/feature";
import { controls, optionsOf } from "../../src/ui/screen";
import { callServer, Simulation } from "../../src/ui/simulation";
import type { LoadedApp } from "./load";

/** Steps name what is on the screen, so a shorter list of steps is still something that a person could do. */
type Step =
  | { kind: "use"; type: string; label: string; value?: string }
  | { kind: "submit"; label: string }
  | { kind: "reply"; which: number; ok: boolean }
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
  const values = [...TEXTS, ...textsOf(loaded.createServer().data)];
  return (run) => perform(loaded, randomSteps(randomFrom(run * 7919), values));
}

/**
 * Returns the first run that ends in a problem, with the shortest steps it could find. For most apps all runs take a
 * second or two. With thousands of elements on the screen it's far longer, so after `aloneMs` other threads do the rest.
 */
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

/** Of all runs from `from` to `to`, the first one that ends in a problem, however fast each thread is. */
async function exploreInThreads(entry: string, from: number, to: number): Promise<Found | undefined> {
  let next = from;
  let first: Found | undefined;
  const threads = Math.min(availableParallelism(), MAX_THREADS, to - from + 1);
  const workers = Array.from({ length: threads }, () => new Worker(new URL("./explore-worker.ts", import.meta.url).href));
  const work = (worker: Worker) =>
    new Promise<void>((resolve, reject) => {
      const giveNext = () => {
        // Runs start in order. So once one has a problem, every earlier run is done or on its way.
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

/** The short texts and keys that the server has, such as codes and names. Random text would never be one of them. */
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

/** A screen is the same object until something on it changes, so this looks at thousands of elements only once. */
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
    const { pending } = simulation.engine;
    const timers = simulation.engine.timers();
    const usable = usableOn(simulation.screen());
    const kind = random();
    const reply = (): Step => ({ kind: "reply", which: Math.floor(random() * pending.length), ok: random() > 0.15 });
    if (pending.length > 0 && (kind < 0.4 || usable.length === 0)) return reply();
    if (timers.length > 0 && kind < 0.6) return { kind: "timer", name: pick(timers).name };
    if (usable.length === 0) return undefined;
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
  try {
    const simulation = new Simulation(loaded.app, loaded.createServer(), {
      seed: () => run.entries.length + 1,
      onEntry: (entry) => void run.entries.push(entry),
      onOutcome({ entry, label, error, failedChecks }) {
        if (failedChecks[0]) run.problem ??= `Check failed: ${failedChecks[0]}`;
        if (error && !(entry.type === "reply" && !entry.ok)) run.problem ??= `Error in ${label.split(/[ :]/).slice(0, entry.type === "reply" ? 3 : 1).join(" ")}: ${error}`;
      },
    });
    for (let step = next(simulation, index); step && !run.problem; step = next(simulation, ++index)) {
      simulation.now += STEP_MS;
      if (doStep(simulation, step)) run.steps.push(step);
    }
    if (!run.problem) simulation.screen();
  } catch (error) {
    run.problem ??= `The view failed: ${error instanceof Error ? error.message : error}`;
  }
  return run;
}

/** Returns false if the step isn't possible now. */
function doStep(simulation: Simulation, step: Step): boolean {
  if (step.kind === "reply") {
    const pending = simulation.engine.pending[step.which];
    if (!pending) return false;
    simulation.apply({ type: "reply", id: pending.id, ...(step.ok ? callServer(simulation.server, pending.request) : { ok: false as const, error: "No connection" }) });
    return true;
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

/** Leaves out steps for as long as the same problem still happens. */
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
