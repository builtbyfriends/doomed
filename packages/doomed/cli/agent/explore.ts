// Bounded visited-state BFS (Layer 2) + Frontier-launched swarm DST (Layer 3) + universal un-gameable
// oracles (Layer 1) over Doomed's real Engine & SyncServer, with shrinking and `dm1_` replay tokens.
import { availableParallelism } from "node:os";
import type { Entry } from "../../src/ui/engine";
import { exploreBfs, exploreSwarmFromFrontier, replayStepsStrict } from "./explore/bfs";
import type { UniversalOracleFinding } from "./explore/oracles";
import type { LoadedApp } from "./load";

export type { UniversalOracleFinding } from "./explore/oracles";
export { canonicalStateHash, coarseStateBucket, screenSignature } from "./explore/canonical";
export {
  exploreBfs,
  exploreSwarmFromFrontier,
  replayStepsStrict,
  type BfsOptions,
  type BfsOutcome,
} from "./explore/bfs";
export {
  replayRecordingAgainst,
  verifyLiveUpgrade,
  type LiveUpgradeFailure,
  type LiveUpgradeOptions,
  type LiveUpgradeReport,
  type RecordingReplayOptions,
  type RecordingReplayReport,
} from "./explore/upgrade";
export {
  runMutationGate,
  type MutationGateOptions,
  type MutationGateReport,
  type MutationTarget,
  type TestCaseLike,
} from "./explore/mutation";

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

export interface ExploreOptions {
  runs?: number;
  aloneMs?: number;
  /** Enables deep exhaustive BFS (defaults to `maxStates: 2000` when true, `120` when false). */
  exhaustive?: boolean;
  /** Maximum unique canonical states to explore during BFS (`0` disables BFS). */
  maxStates?: number;
  /** Maximum transition depth to explore during BFS (default `12`). */
  maxDepth?: number;
  /** Enables Layer 1 universal oracles (strict view errors, GGPO rebase, UI graph, scopeFilter). Default `true`. */
  oracles?: boolean;
  /** Fails exploration on Layer 1 UI-graph error findings (dead-end screens, silent-drop controls). Default `true`. */
  strictOracles?: boolean;
}

export interface ExploreReport {
  ok: boolean;
  exhaustivelyVerified: boolean;
  statesVisited: number;
  transitionsExplored: number;
  maxDepthReached: number;
  uniqueBuckets: number;
  residualDiscoveryRate: number;
  swarmRuns: number;
  oracleFindings: UniversalOracleFinding[];
  found?: Found;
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

/** Each has the whole app in memory. */
const MAX_THREADS = 8;
const TOKEN_PREFIX = "dm1_";
const SWARM_BATCH = 16;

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

/** Replays a `dm1_` replay token deterministically against `loaded` with strict Layer 1 oracles. */
export function replayExplore(loaded: LoadedApp, token: string): { run: number; result: Run } {
  const { run, steps } = decodeReplayToken(token);
  return { run, result: replayStepsStrict(loaded, steps, true) };
}

/** A run's number determines all of its swarm weights and steps, so it's identical in every worker thread. */
export type Explorer = (run: number) => Run;

export function explorerOf(loaded: LoadedApp): Explorer {
  return (run) => {
    const out = exploreSwarmFromFrontier(loaded, { runs: 1, startSeed: run, oracles: true });
    return out.found?.found ?? { steps: [], entries: [] };
  };
}

/**
 * Full Layers 1–3 verification pass:
 * 1. Bounded visited-state FIFO BFS with strict Layer 1 universal oracles (view errors, GGPO rebase, UI graph, scopeFilter).
 * 2. If BFS proves the entire finite state space, finishes immediately with `exhaustivelyVerified: true`.
 * 3. Otherwise, launches frontier-seeded swarm-weighted DST walks (spilling to worker threads past `aloneMs`).
 */
export async function exploreDetailed(loaded: LoadedApp, options: ExploreOptions = {}): Promise<ExploreReport> {
  const runs = options.runs ?? 300;
  const aloneMs = options.aloneMs ?? 1_000;
  const exhaustive = Boolean(options.exhaustive);
  const maxStates = options.maxStates ?? (exhaustive ? 2_000 : 120);
  const maxDepth = options.maxDepth ?? 12;
  const oracles = options.oracles !== false;
  const strictOracles = options.strictOracles !== false;

  let statesVisited = 0;
  let transitionsExplored = 0;
  let maxDepthReached = 0;
  let uniqueBuckets = 0;
  let residualDiscoveryRate = 0;
  let oracleFindings: UniversalOracleFinding[] = [];
  let frontier: ReturnType<typeof exploreBfs>["frontier"] = [];

  if (maxStates > 0) {
    const bfs = exploreBfs(loaded, { maxStates, maxDepth, oracles, strictOracles });
    statesVisited = bfs.statesVisited;
    transitionsExplored = bfs.transitionsExplored;
    maxDepthReached = bfs.maxDepthReached;
    uniqueBuckets = bfs.uniqueBuckets;
    residualDiscoveryRate = bfs.residualDiscoveryRate;
    oracleFindings = bfs.oracleFindings;
    frontier = bfs.frontier;

    if (bfs.found) {
      const shrunk = shorten(loaded, bfs.found, oracles);
      return {
        ok: false,
        exhaustivelyVerified: bfs.exhaustivelyVerified,
        statesVisited,
        transitionsExplored,
        maxDepthReached,
        uniqueBuckets,
        residualDiscoveryRate,
        swarmRuns: 0,
        oracleFindings,
        found: { run: 0, found: shrunk, token: encodeReplayToken(0, shrunk.steps) },
      };
    }

    if (bfs.exhaustivelyVerified) {
      return {
        ok: true,
        exhaustivelyVerified: true,
        statesVisited,
        transitionsExplored,
        maxDepthReached,
        uniqueBuckets,
        residualDiscoveryRate: 0,
        swarmRuns: 0,
        oracleFindings,
      };
    }
  }

  if (runs <= 0) {
    return {
      ok: true,
      exhaustivelyVerified: false,
      statesVisited,
      transitionsExplored,
      maxDepthReached,
      uniqueBuckets,
      residualDiscoveryRate,
      swarmRuns: 0,
      oracleFindings,
    };
  }

  const start = performance.now();
  let executed = 0;
  while (executed < runs) {
    if (loaded.entry && performance.now() - start >= aloneMs) {
      const first = await exploreInThreads(loaded.entry, executed + 1, runs);
      if (first) {
        const shrunk = shorten(loaded, first.found, oracles);
        return {
          ok: false,
          exhaustivelyVerified: false,
          statesVisited,
          transitionsExplored,
          maxDepthReached,
          uniqueBuckets,
          residualDiscoveryRate,
          swarmRuns: first.run,
          oracleFindings,
          found: { run: first.run, found: shrunk, token: encodeReplayToken(first.run, shrunk.steps) },
        };
      }
      executed = runs;
      break;
    }

    const batch = Math.min(SWARM_BATCH, runs - executed);
    const swarm = exploreSwarmFromFrontier(loaded, {
      runs: batch,
      frontier,
      oracles,
      startSeed: executed + 1,
    });
    executed += swarm.runsExecuted;
    uniqueBuckets = Math.max(uniqueBuckets, swarm.uniqueBuckets);
    if (swarm.runsExecuted > 0) residualDiscoveryRate = swarm.residualDiscoveryRate;

    if (swarm.found) {
      const shrunk = shorten(loaded, swarm.found.found, oracles);
      return {
        ok: false,
        exhaustivelyVerified: false,
        statesVisited,
        transitionsExplored,
        maxDepthReached,
        uniqueBuckets,
        residualDiscoveryRate,
        swarmRuns: swarm.found.run,
        oracleFindings,
        found: { run: swarm.found.run, found: shrunk, token: encodeReplayToken(swarm.found.run, shrunk.steps) },
      };
    }
  }

  return {
    ok: true,
    exhaustivelyVerified: false,
    statesVisited,
    transitionsExplored,
    maxDepthReached,
    uniqueBuckets,
    residualDiscoveryRate,
    swarmRuns: executed,
    oracleFindings,
  };
}

export async function explore(
  loaded: LoadedApp,
  runs: number,
  aloneMs = 1_000,
  options?: Omit<ExploreOptions, "runs" | "aloneMs">,
): Promise<Found | undefined> {
  const report = await exploreDetailed(loaded, { ...options, runs, aloneMs });
  return report.found;
}

async function exploreInThreads(entry: string, from: number, to: number): Promise<{ run: number; found: Run } | undefined> {
  let next = from;
  let first: { run: number; found: Run } | undefined;
  const threads = Math.min(availableParallelism(), MAX_THREADS, to - from + 1);
  const workers = Array.from({ length: threads }, () => new Worker(new URL("./explore/worker.ts", import.meta.url).href));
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

function shorten(loaded: LoadedApp, found: Run, checkOracles: boolean): Run {
  // Only delta-minimize when step-by-step replay reproduces the exact problem string
  // (graph-level findings like silent-drop controls already hold their shortest BFS witness).
  const check = replayStepsStrict(loaded, found.steps, checkOracles);
  if (check.problem !== found.problem) return found;

  let shortest = check;
  for (let before = Infinity; shortest.steps.length < before; ) {
    before = shortest.steps.length;
    for (const size of [4, 3, 2, 1]) {
      for (let start = shortest.steps.length - size; start >= 0; start--) {
        const steps = shortest.steps.toSpliced(start, size);
        const run = replayStepsStrict(loaded, steps, checkOracles);
        if (run.problem !== found.problem) continue;
        shortest = run;
        start = Math.min(start, shortest.steps.length - size + 1);
      }
    }
  }
  return shortest;
}
