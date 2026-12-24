// Layer 5: Scoped In-Memory Semantic Mutation Gate for Signed Receipts (Meta ACH / MutGen style).
// Temporarily swaps deterministic semantic mutants (`drop-body`, `invert-effect`, `drop-mutator`)
// onto feature actions & sync mutators inside `try/finally` (preserving exact `Feature` & `SyncSchema`
// referential identity required by `Engine`), then measures how many mutants are killed by the app's
// own `.test.ts` suite and feature `checks` (never using universal framework oracles to inflate the score).
import { AppTest } from "../../../src/test";
import type { App } from "../../../src/ui/feature";
import type { Project } from "../../project";
import type { LoadedApp } from "../load";
import { exploreBfs } from "./bfs";

export interface MutationTarget {
  feature: string;
  target: string;
  kind: "drop-body" | "invert-effect" | "drop-mutator";
}

export interface MutationGateOptions {
  /** Minimum fraction of mutants that must be killed (`0..1`, default `0.5`). */
  minKillRate?: number;
  /** Maximum mutants to evaluate (keeps gate latency well under 500ms; default `24`). */
  maxMutants?: number;
  /** Max BFS states per mutant when checking if feature `checks` kill it (default `30`). */
  bfsStatesPerMutant?: number;
}

export interface MutationGateReport {
  ok: boolean;
  totalMutants: number;
  killedMutants: number;
  killRate: number;
  minKillRate: number;
  durationMs: number;
  survived: MutationTarget[];
}

export interface TestCaseLike {
  name: string;
  run: (t: AppTest) => void;
}

function withMutatedTarget<R>(app: App<any>, target: MutationTarget, fn: () => R): R {
  if (target.kind === "drop-mutator") {
    const sync = app.sync ?? app.features.find((f) => f.definition.sync)?.definition.sync;
    const mut = sync?.mutators?.[target.target];
    if (!mut) return fn();
    const origRun = mut.run;
    mut.run = () => {};
    try {
      return fn();
    } finally {
      mut.run = origRun;
    }
  }

  const feat = app.features.find((f) => f.feature === target.feature);
  const action = feat?.definition.actions?.[target.target];
  if (!action) return fn();
  const origRun = action.run;
  action.run =
    target.kind === "drop-body"
      ? () => {}
      : (state: Record<string, any>, input: any, ctx: any) => {
          const before: Record<string, any> = {};
          for (const [k, v] of Object.entries(state)) {
            if (typeof v === "number" || typeof v === "boolean" || typeof v === "string" || v === null) {
              before[k] = v;
            } else if (Array.isArray(v)) {
              before[k] = v.length;
            }
          }
          const res = origRun(state, input, ctx);
          let inverted = false;
          for (const [k, prev] of Object.entries(before)) {
            const cur = state[k];
            if (typeof prev === "number" && typeof cur === "number" && cur !== prev) {
              state[k] = prev - (cur - prev);
              inverted = true;
            } else if (typeof prev === "boolean" && typeof cur === "boolean" && cur !== prev) {
              state[k] = prev;
              inverted = true;
            } else if (typeof prev === "string" && typeof cur === "string" && cur !== prev) {
              state[k] = cur.length > 0 ? "" : "__mutated__";
              inverted = true;
            } else if (typeof prev === "number" && Array.isArray(cur) && cur.length > prev) {
              cur.pop();
              inverted = true;
            }
          }
          if (!inverted) {
            for (const [k, v] of Object.entries(state)) {
              if (typeof v === "number") {
                state[k] = v - 1;
                break;
              }
              if (typeof v === "boolean") {
                state[k] = !v;
                break;
              }
            }
          }
          return res;
        };
  try {
    return fn();
  } finally {
    action.run = origRun;
  }
}

function collectTargets(app: App<any>, maxMutants: number): MutationTarget[] {
  const targets: MutationTarget[] = [];
  for (const feat of app.features) {
    // Skip internal router features so we focus on app domain logic
    if ((feat as any).router) continue;
    const actions = Object.keys(feat.definition.actions ?? {}).sort();
    for (const actionName of actions) {
      targets.push({ feature: feat.feature, target: actionName, kind: "drop-body" });
      targets.push({ feature: feat.feature, target: actionName, kind: "invert-effect" });
    }
  }
  const sync = app.sync ?? app.features.find((f) => f.definition.sync)?.definition.sync;
  if (sync) {
    for (const mutName of Object.keys(sync.mutators ?? {}).sort()) {
      targets.push({ feature: "sync", target: mutName, kind: "drop-mutator" });
    }
  }
  if (targets.length <= maxMutants) return targets;
  // Deterministic even sampling across all features/mutators when exceeding `maxMutants`
  const picked: MutationTarget[] = [];
  const stride = targets.length / maxMutants;
  for (let i = 0; i < maxMutants; i++) {
    picked.push(targets[Math.floor(i * stride)]!);
  }
  return picked;
}

function isMutantKilled(
  loaded: LoadedApp,
  testCases: TestCaseLike[],
  design: Project["config"]["design"],
  bfsStatesPerMutant: number,
): boolean {
  // 1. Run the project's own `.test.ts` cases against the mutant (fast early-exit on first kill).
  for (const tc of testCases) {
    try {
      tc.run(new AppTest(loaded.app, loaded.createServer, { design }));
    } catch {
      return true;
    }
  }

  // 2. Run a tight bounded BFS with `oracles: false` so ONLY the app's own `checks` (or action/view errors)
  //    can kill the mutant — never inflating kill score with framework-level silent-drop detection!
  const bfs = exploreBfs(loaded, {
    maxStates: bfsStatesPerMutant,
    maxDepth: 4,
    oracles: false,
    strictOracles: false,
  });
  return Boolean(bfs.found);
}

/**
 * Evaluates oracle strength (`.test.ts` + feature `checks`) by injecting deterministic in-memory
 * semantic mutants into actions and sync mutators and verifying the test/check suite kills them.
 */
export function runMutationGate(
  loaded: LoadedApp,
  testCases: TestCaseLike[],
  design: Project["config"]["design"],
  options: MutationGateOptions = {},
): MutationGateReport {
  const start = performance.now();
  const minKillRate = options.minKillRate ?? 0.5;
  const maxMutants = Math.max(1, options.maxMutants ?? 24);
  const bfsStatesPerMutant = Math.max(5, options.bfsStatesPerMutant ?? 30);

  const targets = collectTargets(loaded.app, maxMutants);
  if (targets.length === 0) {
    return {
      ok: true,
      totalMutants: 0,
      killedMutants: 0,
      killRate: 1,
      minKillRate,
      durationMs: Math.round(performance.now() - start),
      survived: [],
    };
  }

  let killed = 0;
  const survived: MutationTarget[] = [];

  for (const t of targets) {
    const didKill = withMutatedTarget(loaded.app, t, () => isMutantKilled(loaded, testCases, design, bfsStatesPerMutant));
    if (didKill) killed++;
    else survived.push(t);
  }

  const total = killed + survived.length;
  const killRate = total === 0 ? 1 : Math.round((killed / total) * 1000) / 1000;
  return {
    ok: killRate >= minKillRate,
    totalMutants: total,
    killedMutants: killed,
    killRate,
    minKillRate,
    durationMs: Math.round(performance.now() - start),
    survived,
  };
}
