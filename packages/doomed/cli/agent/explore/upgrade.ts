// Layer 4: Live-Upgrade Verification (`hotSwap(vN -> vN+1)` over dirty state & pending outboxes,
// plus Temporal-style historical `recording.jsonl` replay against `vN+1`).
import { Engine, type Entry, type Snapshot } from "../../../src/ui/engine";
import { Simulation } from "../../../src/ui/inspect/simulation";
import type { Recording } from "../../../src/ui/inspect/recording";
import { controls, optionsOf } from "../../../src/ui/screen";
import { lostState, savedShape } from "../../saved-shape";
import type { ExploreStep, Run } from "../explore";
import type { LoadedApp } from "../load";
import { applyExploreStep, exploreBfs, type FrontierState } from "./bfs";
import { canonicalStateHash } from "./canonical";
import { checkForcedRebase } from "./oracles";

export interface LiveUpgradeOptions {
  /** Max dirty `vN` states to harvest via BFS before injecting `hotSwap(vN -> vN+1)` (default `40`). */
  maxPrevStates?: number;
  /** Max depth to explore in `vN` (default `5`). */
  maxPrevDepth?: number;
  /** Also check structural `lostState(savedShape(vN), vN+1)` (default `true`). */
  checkStructural?: boolean;
  /** Run one post-upgrade UI step per migrated state to verify `vN+1` interactivity (default `true`). */
  checkPostSteps?: boolean;
}

export interface LiveUpgradeFailure {
  phase: "structural" | "rehydrate" | "invariants" | "render" | "rebase" | "outbox-flush" | "post-upgrade";
  message: string;
  prevSteps: ExploreStep[];
  postStep?: ExploreStep;
}

export interface LiveUpgradeReport {
  ok: boolean;
  statesTested: number;
  dirtyOutboxStatesTested: number;
  postUpgradeTransitions: number;
  structuralIssues: string[];
  failure?: LiveUpgradeFailure;
}

export interface RecordingReplayOptions {
  /** Fail if a recorded action/timer entry was silently ignored because it disappeared in `vN+1` (default `true`). */
  strictIgnored?: boolean;
}

export interface RecordingReplayReport {
  ok: boolean;
  entriesReplayed: number;
  failure?: {
    entryIndex: number;
    entry: Entry;
    message: string;
  };
}

interface HarvestedState {
  snapshot: Snapshot;
  serverData?: Record<string, Record<string, any>[]>;
  online: boolean;
  now: number;
  steps: ExploreStep[];
  hasPendingOutbox: boolean;
}

function makeStrictUpgradeSim(
  loaded: LoadedApp,
  server: ReturnType<LoadedApp["createServer"]>,
  run: Run,
  from?: Snapshot,
  opts?: { online?: boolean; now?: number },
): Simulation {
  const sim = new Simulation(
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
    { paused: true, online: opts?.online ?? true },
  );
  sim.engine.onViewError = (error, feature) => {
    const msg = error instanceof Error ? error.message : String(error);
    run.problem ??= `View error in ${feature}: ${msg}`;
    throw error;
  };
  if (opts?.now !== undefined) sim.now = opts.now;
  return sim;
}

/**
 * Collects diverse reachable states of `prevApp` (root, dirty feature states, and offline pending-outbox states)
 * via a bounded BFS over `prevApp` so every state becomes a concrete `hotSwap(vN -> vN+1)` test fixture.
 */
function harvestPrevStates(prev: LoadedApp, maxStates: number, maxDepth: number): HarvestedState[] {
  const harvested: HarvestedState[] = [];
  const seen = new Set<string>();
  const server = prev.createServer();

  const record = (sim: Simulation, steps: ExploreStep[]): boolean => {
    const hash = canonicalStateHash(sim);
    if (seen.has(hash)) return false;
    seen.add(hash);
    harvested.push({
      snapshot: sim.engine.snapshot(),
      serverData: server ? structuredClone(server.data) : undefined,
      online: sim.online,
      now: sim.now,
      steps,
      hasPendingOutbox: sim.engine.pendingCount > 0,
    });
    return true;
  };

  try {
    // 1. Harvest root + BFS frontier from `prev` (disable strict oracles on `prev` so we focus on upgrade behavior).
    const rootRun: Run = { steps: [], entries: [] };
    const rootSim = makeStrictUpgradeSim(prev, server, rootRun);
    if (rootSim.engine.syncStore) rootSim.pull();
    rootSim.screen();
    record(rootSim, []);

    const queue: Array<{ state: HarvestedState; depth: number; serverCheckpoint?: unknown }> = [
      { state: harvested[0]!, depth: 0, serverCheckpoint: server?.checkpoint() },
    ];
    rootSim.disconnect();

    let head = 0;
    while (head < queue.length && harvested.length < maxStates) {
      const cur = queue[head++]!;
      if (cur.depth >= maxDepth) continue;

      if (server && cur.serverCheckpoint) server.restore(cur.serverCheckpoint as any);
      const probeRun: Run = { steps: [], entries: [] };
      const probeSim = makeStrictUpgradeSim(prev, server, probeRun, structuredClone(cur.state.snapshot), {
        online: cur.state.online,
        now: cur.state.now,
      });
      const scr = probeSim.screen();
      const steps: ExploreStep[] = [];
      for (const el of controls(scr).filter((c) => !c.props.disabled)) {
        const label = String(el.props.label ?? "");
        if (el.type === "Press" || el.type === "Link") steps.push({ kind: "use", type: el.type, label });
        else if (el.type === "Choice") {
          const opt = optionsOf(el).find((o) => o.value !== String(el.props.value ?? ""));
          if (opt) steps.push({ kind: "use", type: "Choice", label, value: opt.value });
        } else if (el.type === "Input" || el.type === "TextArea") {
          const val = String(el.props.value ?? "") === "" ? "draft" : "";
          steps.push({ kind: "use", type: el.type, label, value: val });
          if (el.props.onSubmit) steps.push({ kind: "submit", label });
        }
      }
      if (probeSim.engine.syncStore) {
        if (probeSim.online) {
          // Deliberately step offline so we harvest pending offline outbox mutations for `vN -> vN+1`!
          steps.push({ kind: "sync", action: "offline" });
          if (probeSim.engine.pendingCount > 0) steps.push({ kind: "sync", action: "push" });
        } else {
          steps.push({ kind: "sync", action: "online" });
        }
      }
      probeSim.disconnect();

      for (const step of steps) {
        if (harvested.length >= maxStates) break;
        if (server && cur.serverCheckpoint) server.restore(cur.serverCheckpoint as any);
        const stepRun: Run = { steps: [], entries: [] };
        let childSim: Simulation | undefined;
        try {
          childSim = makeStrictUpgradeSim(prev, server, stepRun, structuredClone(cur.state.snapshot), {
            online: cur.state.online,
            now: cur.state.now,
          });
          childSim.screen();
          const applied = applyExploreStep(childSim, step, (saved, meta) => makeStrictUpgradeSim(prev, server, stepRun, saved, meta));
          childSim = applied.simulation;
          if (!applied.applied || stepRun.problem) continue;
          childSim.screen();
          if (stepRun.problem) continue;
          const nextSteps = [...cur.state.steps, step];
          if (record(childSim, nextSteps)) {
            queue.push({
              state: harvested[harvested.length - 1]!,
              depth: cur.depth + 1,
              serverCheckpoint: server?.checkpoint(),
            });
          }
        } catch {
          // Ignore states where `prev` itself threw
        } finally {
          childSim?.disconnect();
        }
      }
    }
  } finally {
    server?.stop();
  }

  void exploreBfs;
  void (undefined as FrontierState | undefined);
  return harvested;
}

/**
 * Layer 4a: Behavioral Live-Upgrade Verification (`hotSwap(vN -> vN+1)`).
 * Harvests reachable dirty states (including unacked offline outboxes) from `prev`, hot-swaps every
 * snapshot directly into `next`, and checks:
 * 1. Structural `lostState` compatibility (optional)
 * 2. Rehydration (`was`/`convert` + `SyncStore` outbox replay without throwing)
 * 3. Immediate `next.engine.checkInvariants()` on migrated dirty state
 * 4. Strict `next.screen()` render (`onViewError` throws)
 * 5. GGPO forced-rebase equivalence on migrated pending outbox
 * 6. Online flush of migrated `vN` offline outbox against `next`'s sync server
 * 7. Post-upgrade interactive UI transition smoke check
 */
export function verifyLiveUpgrade(
  prev: LoadedApp,
  next: LoadedApp,
  options: LiveUpgradeOptions = {},
): LiveUpgradeReport {
  const maxPrevStates = Math.max(1, options.maxPrevStates ?? 40);
  const maxPrevDepth = Math.max(1, options.maxPrevDepth ?? 5);
  const checkStructural = options.checkStructural !== false;
  const checkPostSteps = options.checkPostSteps !== false;

  const structuralIssues = checkStructural ? lostState(savedShape(prev.app), next.app) : [];
  if (structuralIssues.length > 0) {
    return {
      ok: false,
      statesTested: 0,
      dirtyOutboxStatesTested: 0,
      postUpgradeTransitions: 0,
      structuralIssues,
      failure: {
        phase: "structural",
        message: `Structural saved-shape incompatibility: ${structuralIssues.join("; ")}`,
        prevSteps: [],
      },
    };
  }

  const prevStates = harvestPrevStates(prev, maxPrevStates, maxPrevDepth);
  let statesTested = 0;
  let dirtyOutboxStatesTested = 0;
  let postUpgradeTransitions = 0;

  for (const st of prevStates) {
    statesTested++;
    if (st.hasPendingOutbox) dirtyOutboxStatesTested++;

    const nextServer = next.createServer();
    if (nextServer && st.serverData) nextServer.data = structuredClone(st.serverData);
    const run: Run = { steps: [], entries: [] };
    let nextSim: Simulation | undefined;
    try {
      // 1. Hot-swap rehydration (`was`/`convert` + `SyncStore` optimistic outbox replay!)
      try {
        nextSim = makeStrictUpgradeSim(next, nextServer, run, structuredClone(st.snapshot), {
          online: st.online,
          now: st.now,
        });
      } catch (error) {
        return {
          ok: false,
          statesTested,
          dirtyOutboxStatesTested,
          postUpgradeTransitions,
          structuralIssues,
          failure: {
            phase: "rehydrate",
            message: `Hot-swap rehydration failed on vN state: ${error instanceof Error ? error.message : error}`,
            prevSteps: st.steps,
          },
        };
      }

      // 2. Immediate invariant check on migrated dirty state
      const failedChecks = nextSim.engine.checkInvariants();
      if (failedChecks.length > 0) {
        return {
          ok: false,
          statesTested,
          dirtyOutboxStatesTested,
          postUpgradeTransitions,
          structuralIssues,
          failure: {
            phase: "invariants",
            message: `Post-upgrade invariant failed immediately after hot-swap: ${failedChecks[0]}`,
            prevSteps: st.steps,
          },
        };
      }

      // 3. Strict view render on migrated dirty state
      let nextScreen;
      try {
        nextScreen = nextSim.screen();
      } catch (error) {
        return {
          ok: false,
          statesTested,
          dirtyOutboxStatesTested,
          postUpgradeTransitions,
          structuralIssues,
          failure: {
            phase: "render",
            message: `Post-upgrade view crashed on migrated state: ${error instanceof Error ? error.message : error}`,
            prevSteps: st.steps,
          },
        };
      }
      if (run.problem) {
        return {
          ok: false,
          statesTested,
          dirtyOutboxStatesTested,
          postUpgradeTransitions,
          structuralIssues,
          failure: {
            phase: "render",
            message: run.problem,
            prevSteps: st.steps,
          },
        };
      }

      // 4. GGPO forced-rebase equivalence + strict non-throwing replay on migrated pending outbox
      const rebaseErr = nextSim.engine.syncStore?.verifyRebaseDeterminism({ failOnThrow: true });
      if (rebaseErr) {
        return {
          ok: false,
          statesTested,
          dirtyOutboxStatesTested,
          postUpgradeTransitions,
          structuralIssues,
          failure: {
            phase: rebaseErr.includes("threw during replay") || rebaseErr.includes("no matching mutator") ? "rehydrate" : "rebase",
            message: rebaseErr,
            prevSteps: st.steps,
          },
        };
      }

      // 5. Flush migrated pending offline outbox against `next` server
      if (nextSim.engine.syncStore && nextSim.engine.pendingCount > 0) {
        const rejectionsBefore = nextSim.engine.syncStore.rejections.length;
        try {
          if (!nextSim.online) nextSim.setOnline();
          nextSim.push();
          nextSim.pull();
          nextSim.screen();
        } catch (error) {
          return {
            ok: false,
            statesTested,
            dirtyOutboxStatesTested,
            postUpgradeTransitions,
            structuralIssues,
            failure: {
              phase: "outbox-flush",
              message: `Flushing migrated vN outbox failed under vN+1: ${error instanceof Error ? error.message : error}`,
              prevSteps: st.steps,
            },
          };
        }
        const newRej = nextSim.engine.syncStore.rejections.slice(rejectionsBefore);
        const postFlushChecks = nextSim.engine.checkInvariants();
        if (run.problem || postFlushChecks.length > 0 || newRej.length > 0) {
          return {
            ok: false,
            statesTested,
            dirtyOutboxStatesTested,
            postUpgradeTransitions,
            structuralIssues,
            failure: {
              phase: "outbox-flush",
              message:
                run.problem ??
                (newRej[0] ? `Migrated vN outbox mutation "${newRej[0].name}" rejected by vN+1 server: ${newRej[0].error}` : undefined) ??
                `Post-flush invariant failed: ${postFlushChecks[0]}`,
              prevSteps: st.steps,
            },
          };
        }
      }

      // 6. Post-upgrade smoke transitions (verify `vN+1` UI controls work on migrated state)
      if (checkPostSteps) {
        const usable = controls(nextScreen).filter((c) => !c.props.disabled).slice(0, 4);
        const migratedSnap = nextSim.engine.snapshot();
        const migratedServer = nextServer ? structuredClone(nextServer.data) : undefined;
        const migratedOnline = nextSim.online;
        const migratedNow = nextSim.now;
        for (const el of usable) {
          const label = String(el.props.label ?? "");
          const postStep: ExploreStep | undefined =
            el.type === "Press" || el.type === "Link"
              ? { kind: "use", type: el.type, label }
              : el.type === "Input" || el.type === "TextArea"
                ? { kind: "use", type: el.type, label, value: "post" }
                : undefined;
          if (!postStep) continue;

          const subServer = next.createServer();
          if (subServer && migratedServer) subServer.data = structuredClone(migratedServer);
          const subRun: Run = { steps: [], entries: [] };
          let subSim: Simulation | undefined;
          try {
            subSim = makeStrictUpgradeSim(next, subServer, subRun, structuredClone(migratedSnap), {
              online: migratedOnline,
              now: migratedNow,
            });
            subSim.screen();
            const applied = applyExploreStep(subSim, postStep, (saved, meta) => makeStrictUpgradeSim(next, subServer, subRun, saved, meta));
            subSim = applied.simulation;
            if (applied.applied) {
              postUpgradeTransitions++;
              if (!subRun.problem) subSim.screen();
              const subRebase = !subRun.problem ? checkForcedRebase(subSim) : undefined;
              if (subRebase) subRun.problem = subRebase;
            }
          } catch (error) {
            subRun.problem ??= `Post-upgrade transition failed: ${error instanceof Error ? error.message : error}`;
          } finally {
            subSim?.disconnect();
            subServer?.stop();
          }

          if (subRun.problem) {
            return {
              ok: false,
              statesTested,
              dirtyOutboxStatesTested,
              postUpgradeTransitions,
              structuralIssues,
              failure: {
                phase: "post-upgrade",
                message: subRun.problem,
                prevSteps: st.steps,
                postStep,
              },
            };
          }
        }
      }
    } finally {
      nextSim?.disconnect();
      nextServer?.stop();
    }
  }

  return {
    ok: true,
    statesTested,
    dirtyOutboxStatesTested,
    postUpgradeTransitions,
    structuralIssues,
  };
}

/**
 * Layer 4b: Temporal-style Historical Recording Replay.
 * Replays a captured `vN` `Recording` (`recording.jsonl` or crash-incident recording) against `nextApp`
 * and verifies rehydration, every recorded action/timer/sync entry, invariants, and strict view rendering.
 */
export function replayRecordingAgainst(
  recording: Recording,
  next: LoadedApp,
  options: RecordingReplayOptions = {},
): RecordingReplayReport {
  const strictIgnored = options.strictIgnored !== false;
  let engine: Engine;
  try {
    engine = new Engine(next.app, recording.from ? structuredClone(recording.from) : undefined);
  } catch (error) {
    return {
      ok: false,
      entriesReplayed: 0,
      failure: {
        entryIndex: -1,
        entry: recording.entries[0] ?? ({ type: "set", name: "", value: {}, at: 0, seed: 0 } as Entry),
        message: `Failed to initialize engine from recording snapshot: ${error instanceof Error ? error.message : error}`,
      },
    };
  }

  let viewError: string | undefined;
  engine.onViewError = (error, feature) => {
    const msg = error instanceof Error ? error.message : String(error);
    viewError = `View error in ${feature}: ${msg}`;
    throw error;
  };

  // Initial invariant & view check on recording's starting snapshot
  const initialChecks = engine.checkInvariants();
  if (initialChecks.length > 0) {
    return {
      ok: false,
      entriesReplayed: 0,
      failure: {
        entryIndex: -1,
        entry: recording.entries[0] ?? ({ type: "set", name: "", value: {}, at: 0, seed: 0 } as Entry),
        message: `Initial recording snapshot failed invariant under new version: ${initialChecks[0]}`,
      },
    };
  }
  try {
    engine.render(() => {});
  } catch (error) {
    return {
      ok: false,
      entriesReplayed: 0,
      failure: {
        entryIndex: -1,
        entry: recording.entries[0] ?? ({ type: "set", name: "", value: {}, at: 0, seed: 0 } as Entry),
        message: viewError ?? `Initial view render failed: ${error instanceof Error ? error.message : error}`,
      },
    };
  }

  for (let i = 0; i < recording.entries.length; i++) {
    const entry = recording.entries[i]!;
    const outcome = engine.apply(structuredClone(entry));
    if (outcome.error) {
      return {
        ok: false,
        entriesReplayed: i + 1,
        failure: {
          entryIndex: i,
          entry,
          message: `Recorded entry #${i + 1} (${outcome.label || entry.type}) errored under new version: ${outcome.error}`,
        },
      };
    }
    if (outcome.failedChecks.length > 0) {
      return {
        ok: false,
        entriesReplayed: i + 1,
        failure: {
          entryIndex: i,
          entry,
          message: `Recorded entry #${i + 1} (${outcome.label || entry.type}) failed check: ${outcome.failedChecks[0]}`,
        },
      };
    }
    if (strictIgnored && outcome.ignored && (entry.type === "action" || entry.type === "timer")) {
      return {
        ok: false,
        entriesReplayed: i + 1,
        failure: {
          entryIndex: i,
          entry,
          message: `Recorded entry #${i + 1} (${entry.name}) was ignored under new version: ${outcome.ignored}`,
        },
      };
    }
    try {
      engine.render(() => {});
    } catch (error) {
      return {
        ok: false,
        entriesReplayed: i + 1,
        failure: {
          entryIndex: i,
          entry,
          message: viewError ?? `View render crashed after recorded entry #${i + 1}: ${error instanceof Error ? error.message : error}`,
        },
      };
    }
  }

  return {
    ok: true,
    entriesReplayed: recording.entries.length,
  };
}
