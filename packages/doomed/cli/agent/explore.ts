// Fuzzes the app at random — including offline/online partitions, delayed push/pull,
// server rejections, crash relaunches, canvas strokes, and timers — until a check fails,
// shrinks to the shortest repro, and emits a copy-pasteable `dm1_` replay token & test block.
import { availableParallelism } from "node:os";
import { FRAME_MS, type Entry, type Snapshot } from "../../src/ui/engine";
import type { Element } from "../../src/ui/feature";
import { controls, optionsOf } from "../../src/ui/screen";
import { Simulation } from "../../src/ui/inspect/simulation";
import type { LoadedApp } from "./load";

/** Steps name what is on the screen or network, so a shorter list is still something real. */
export type ExploreStep =
  | { kind: "use"; type: string; label: string; value?: string }
  | { kind: "submit"; label: string }
  | { kind: "draw"; label: string; points: number[] }
  | { kind: "sync"; action: "push" | "pull" | "offline" | "online" | "reject" | "relaunch"; mutator?: string }
  | { kind: "timer"; name: string };

export interface Run {
  steps: ExploreStep[];
  entries: Entry[];
  problem?: string;
}

export interface Found {
  run: number;
  found: Run;
  token: string;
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
const TOKEN_PREFIX = "dm1_";

/** Encodes a deterministic shrunk failing sequence into a copy-pasteable `dm1_...` replay token. */
export function encodeReplayToken(run: number, steps: ExploreStep[]): string {
  const payload = JSON.stringify({ r: run, s: steps });
  return `${TOKEN_PREFIX}${Buffer.from(payload, "utf8").toString("base64url")}`;
}

/** Decodes a `dm1_...` replay token produced by `doomed explore`. */
export function decodeReplayToken(token: string): { run: number; steps: ExploreStep[] } {
  if (!token.startsWith(TOKEN_PREFIX)) throw new Error(`Invalid replay token: expected prefix "${TOKEN_PREFIX}"`);
  try {
    const parsed = JSON.parse(Buffer.from(token.slice(TOKEN_PREFIX.length), "base64url").toString("utf8"));
    if (typeof parsed?.r !== "number" || !Array.isArray(parsed?.s)) throw new Error("malformed payload");
    return { run: parsed.r, steps: parsed.s as ExploreStep[] };
  } catch (error) {
    throw new Error(`Invalid replay token: ${error instanceof Error ? error.message : error}`);
  }
}

/** Formats shrunk exploration steps into a ready-to-paste `doomed/test` snippet. */
export function stepsToTestSnippet(steps: ExploreStep[], name = "repro from explore"): string {
  const lines = steps.map((step) => {
    switch (step.kind) {
      case "use":
        if (step.type === "Press") return `  t.press(${JSON.stringify(step.label)});`;
        if (step.type === "Choice") return `  t.choose(${JSON.stringify(step.label)}, ${JSON.stringify(step.value ?? "")});`;
        return `  t.type(${JSON.stringify(step.label)}, ${JSON.stringify(step.value ?? "")});`;
      case "submit":
        return `  t.submit(${JSON.stringify(step.label)});`;
      case "draw":
        return `  t.draw(${JSON.stringify(step.label)}, ${JSON.stringify(step.points)});`;
      case "timer":
        return `  t.wait(1);`;
      case "sync":
        if (step.action === "reject") return `  t.rejectNext(${JSON.stringify(step.mutator ?? "")}, "rejected", "Injected rejection");`;
        if (step.action === "relaunch") return `  t.relaunch();`;
        return `  t.${step.action}();`;
    }
  });
  return `test(${JSON.stringify(name)}, (t) => {\n${lines.join("\n")}\n});`;
}

/** Replays a `dm1_` replay token deterministically against `loaded`. */
export function replayExplore(loaded: LoadedApp, token: string): { run: number; result: Run } {
  const { run, steps } = decodeReplayToken(token);
  return { run, result: perform(loaded, (_, index) => steps[index]) };
}

/** A run's number says all of its steps, so it's the same run in every thread. */
export type Explorer = (run: number) => Run;

export function explorerOf(loaded: LoadedApp): Explorer {
  const srv = loaded.createServer();
  const values = [...TEXTS, ...textsOf(srv?.data ?? {})];
  return (run) => perform(loaded, randomSteps(randomFrom(run * 7919), values));
}

export async function explore(loaded: LoadedApp, runs: number, aloneMs = 1_000): Promise<Found | undefined> {
  const performRun = explorerOf(loaded);
  const start = performance.now();
  for (let run = 1; run <= runs; run++) {
    if (loaded.entry && performance.now() - start >= aloneMs) {
      const first = await exploreInThreads(loaded.entry, run, runs);
      if (!first) return undefined;
      const found = shorten(loaded, first.found);
      return { run: first.run, found, token: encodeReplayToken(first.run, found.steps) };
    }
    const found = performRun(run);
    if (found.problem) {
      const shrunk = shorten(loaded, found);
      return { run, found: shrunk, token: encodeReplayToken(run, shrunk.steps) };
    }
  }
}

async function exploreInThreads(entry: string, from: number, to: number): Promise<{ run: number; found: Run } | undefined> {
  let next = from;
  let first: { run: number; found: Run } | undefined;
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
const canvasesOf = new WeakMap<Element[], Element[]>();

function collectCanvases(elements: Element[], out: Element[] = []): Element[] {
  for (const el of elements) {
    if (el.type === "Canvas" && !el.props.disabled && (el.props.onStart || el.props.onMove)) out.push(el);
    else if (el.props.children) collectCanvases(el.props.children, out);
  }
  return out;
}

function usableOn(screen: Element[]): Element[] {
  let found = usableOf.get(screen);
  if (!found) usableOf.set(screen, (found = controls(screen).filter(({ props }) => !props.disabled)));
  return found;
}

function usableCanvases(screen: Element[]): Element[] {
  let found = canvasesOf.get(screen);
  if (!found) canvasesOf.set(screen, (found = collectCanvases(screen)));
  return found;
}

type Next = (simulation: Simulation, index: number) => ExploreStep | undefined;

function randomSteps(random: () => number, values: string[]): Next {
  const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)]!;
  return (simulation, index) => {
    if (index >= STEPS) return undefined;
    const hasSync = Boolean(simulation.engine.syncStore);
    const pending = simulation.engine.pendingCount;
    const timers = simulation.engine.timers();
    const screen = simulation.screen();
    const usable = usableOn(screen);
    const canvases = usableCanvases(screen);
    const kind = random();

    if (hasSync && !simulation.engine.syncStore!.bootstrapped && simulation.online && kind < 0.5) {
      return { kind: "sync", action: "pull" };
    }
    if (hasSync && kind < 0.28) {
      const r = random();
      if (!simulation.online) return r < 0.25 ? { kind: "sync", action: "relaunch" } : { kind: "sync", action: "online" };
      if (pending > 0 && r < 0.55) return { kind: "sync", action: "push" };
      if (r < 0.68) {
        const muts = Object.keys(simulation.engine.syncSchema?.mutators ?? {});
        if (muts.length > 0) return { kind: "sync", action: "reject", mutator: pick(muts) };
      }
      if (r < 0.78) return { kind: "sync", action: "relaunch" };
      if (r < 0.9) return { kind: "sync", action: "offline" };
      return { kind: "sync", action: "pull" };
    }
    if (timers.length > 0 && kind < 0.45) return { kind: "timer", name: pick(timers).name };
    if (canvases.length > 0 && kind < 0.52) {
      const c = pick(canvases);
      const w = Math.max(10, Number(c.props.width) || 100);
      const h = Math.max(10, Number(c.props.height) || 100);
      return {
        kind: "draw",
        label: c.props.label,
        points: [
          Math.round(random() * w),
          Math.round(random() * h),
          Math.round(random() * w),
          Math.round(random() * h),
        ],
      };
    }
    if (usable.length === 0) return hasSync && !simulation.online ? { kind: "sync", action: "online" } : undefined;
    const element = pick(usable);
    const { type } = element;
    const { label, onSubmit } = element.props;
    if (type === "Press" || type === "Link") return { kind: "use", type, label };
    if (type === "Choice") return { kind: "use", type, label, value: pick(optionsOf(element)).value };
    if (onSubmit && random() < 0.3) return { kind: "submit", label };
    return { kind: "use", type, label, value: pick(values) };
  };
}

function perform(loaded: LoadedApp, next: Next): Run {
  const run: Run = { steps: [], entries: [] };
  let index = 0;
  const server = loaded.createServer();
  const makeSim = (from?: Snapshot, opts?: { online?: boolean; paused?: boolean }) =>
    new Simulation(
      loaded.app,
      server,
      {
        seed: () => run.entries.length + 1,
        onEntry: (entry) => void run.entries.push(entry),
        onOutcome({ label, error, failedChecks }) {
          if (failedChecks[0]) run.problem ??= `Check failed: ${failedChecks[0]}`;
          if (error) run.problem ??= `Error in ${label}: ${error}`;
        },
      },
      from,
      { paused: true, ...opts },
    );

  let simulation: Simulation | undefined;
  try {
    simulation = makeSim();
    // Initial bootstrap pull if synced
    if (simulation.engine.syncStore) simulation.pull();
    for (let step = next(simulation, index); step && !run.problem; step = next(simulation, ++index)) {
      simulation.now += STEP_MS;
      if (step.kind === "sync" && step.action === "relaunch") {
        const { now, online, paused } = simulation;
        const saved: Snapshot = {
          state: simulation.engine.savedState(),
          ...(simulation.engine.syncStore && { sync: simulation.engine.syncStore.snapshot() }),
        };
        simulation.disconnect();
        simulation = makeSim(saved, { online, paused });
        simulation.now = now;
        run.steps.push(step);
        continue;
      }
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

function doStep(simulation: Simulation, step: ExploreStep): boolean {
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
    if (step.action === "reject") {
      if (!step.mutator) return false;
      simulation.nextRejections.set(step.mutator, { code: "rejected", error: "Injected rejection" });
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
  if (step.kind === "draw") {
    const canvas = usableCanvases(simulation.screen()).find(({ props }) => props.label === step.label);
    if (!canvas) return false;
    simulation.draw(step.label, [step.points]);
    return true;
  }
  const type = step.kind === "submit" ? "Input" : step.type;
  const element = usableOn(simulation.screen()).find(({ type: found, props }) => found === type && props.label === step.label);
  if (!element) return false;
  if (step.kind === "submit") element.props.onSubmit?.();
  else if (type === "Press") element.props.onPress();
  else if (type === "Link") element.props.onOpen?.(element.props.href);
  else element.props.onChange?.(step.value);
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
