// Bounded visited-state FIFO BFS (Layer 2) + Frontier-Launched Swarm DST (Layer 3) over Doomed's real Engine & Simulation.
import type { SyncServer, SyncServerCheckpoint } from "../../../src/sync/server";
import { FRAME_MS, type Entry, type Snapshot } from "../../../src/ui/engine";
import { flagEnabled } from "../../../src/flags";
import { estimatedMetrics } from "../../../src/text";
import type { Element, UiControls } from "../../../src/ui/feature";
import { auditFrame } from "../../../src/ui/inspect/audit";
import { Simulation } from "../../../src/ui/inspect/simulation";
import { Surface } from "../../../src/ui/surface";
import { controls, optionsOf, toText } from "../../../src/ui/screen";
import type { ExploreStep, Run } from "../explore";
import type { LoadedApp } from "../load";
import { canonicalStateHash, coarseStateBucket, screenSignature } from "./canonical";
import {
  auditUiGraph,
  checkForcedRebase,
  checkScopeNonInterference,
  type ControlObservation,
  type UiGraphNode,
  type UniversalOracleFinding,
} from "./oracles";

const STEP_MS = 700;
const BFS_INPUT_VALUES = ["a", "5", ""];
const SWARM_TEXTS = ["", "a", "5", "zz"];
const MAX_VALUES = 200;
/** In how many more states a control that did nothing is tried. */
const LATER_STATES = 100;
const OTHER_USES = ["onKey", "onDragStart", "onDragMove", "onDragEnd"];

export interface FrontierState {
  engineSnapshot: Snapshot;
  serverCheckpoint?: SyncServerCheckpoint;
  online: boolean;
  now: number;
  steps: ExploreStep[];
}

export interface BfsOptions {
  maxStates?: number;
  maxDepth?: number;
  /** Enables universal Layer 1 graph/rebase/scope oracles (default `true`). */
  oracles?: boolean;
  /** When true, fail immediately on universal error findings (dead-end screen, silent-drop control, scope leak). */
  strictOracles?: boolean;
}

export interface BfsOutcome {
  exhaustivelyVerified: boolean;
  statesVisited: number;
  transitionsExplored: number;
  maxDepthReached: number;
  uniqueBuckets: number;
  residualDiscoveryRate: number;
  frontier: FrontierState[];
  oracleFindings: UniversalOracleFinding[];
  found?: Run;
}

export interface SwarmOptions {
  runs: number;
  stepsPerRun?: number;
  frontier?: FrontierState[];
  oracles?: boolean;
  startSeed?: number;
}

export interface SwarmOutcome {
  runsExecuted: number;
  uniqueBuckets: number;
  residualDiscoveryRate: number;
  found?: { run: number; found: Run };
}

function collectCanvases(elements: Element[], out: Element[] = []): Element[] {
  for (const el of elements) {
    if (el.type === "Canvas" && !el.props.disabled && (el.props.onStart || el.props.onMove)) out.push(el);
    else if (el.props.children) collectCanvases(el.props.children, out);
  }
  return out;
}

function usableOn(screen: Element[]): Element[] {
  return controls(screen).filter(({ props }) => !props.disabled);
}

export function textsFromServerData(data: any): string[] {
  const values = new Set<string>();
  const keys = new Set<string>();
  const visit = (value: any) => {
    if (values.size + keys.size >= MAX_VALUES) return;
    if (typeof value === "string" && value.length > 0 && value.length <= 40) values.add(value);
    if (typeof value !== "object" || value === null) return;
    if (!Array.isArray(value)) Object.keys(value).forEach((key) => keys.add(key));
    Object.values(value).forEach(visit);
  };
  visit(data);
  return [...values, ...keys];
}

function makeStrictSimulation(
  loaded: LoadedApp,
  server: SyncServer | undefined,
  run: Run,
  from?: Snapshot,
  opts?: { online?: boolean; paused?: boolean; now?: number },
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
  // Critical Layer 1 oracle: never swallow view render crashes during verification!
  sim.engine.onViewError = (error, feature) => {
    const msg = error instanceof Error ? error.message : String(error);
    run.problem ??= `View error in ${feature}: ${msg}`;
    throw error;
  };
  if (opts?.now !== undefined) sim.now = opts.now;
  watchUi(sim);
  return sim;
}

/** How often each simulation did something that isn't in the state or on the screen, such as opening a link. */
const uiEffects = new WeakMap<Simulation, number>();

function watchUi(simulation: Simulation): void {
  let theme: UiControls["theme"] = "system";
  const count = () => void uiEffects.set(simulation, uiEffectsOf(simulation) + 1);
  simulation.engine.setUi({
    copy: count,
    openUrl: count,
    focus: count,
    setPalette: count,
    setTheme(next) {
      if (next !== theme) count();
      theme = next;
    },
    get theme() {
      return theme;
    },
  });
  // The look of the first screen isn't an effect of a control.
  simulation.engine.showLook();
  uiEffects.delete(simulation);
}

const uiEffectsOf = (simulation: Simulation): number => uiEffects.get(simulation) ?? 0;

export function applyExploreStep(
  simulation: Simulation,
  step: ExploreStep,
  rebuildOnRelaunch: (saved: Snapshot, meta: { now: number; online: boolean; paused: boolean }) => Simulation,
): { applied: boolean; simulation: Simulation } {
  simulation.now += STEP_MS;
  if (step.kind === "sync" && step.action === "relaunch") {
    const { now, online, paused } = simulation;
    const snap = simulation.engine.snapshot();
    const saved: Snapshot = {
      state: snap.state,
      ...(snap.scoped && { scoped: snap.scoped }),
      ...(snap.pendingReverts && { pendingReverts: snap.pendingReverts }),
      ...(snap.sync && { sync: snap.sync }),
    };
    simulation.disconnect();
    const nextSim = rebuildOnRelaunch(saved, { now, online, paused });
    return { applied: true, simulation: nextSim };
  }
  if (step.kind === "sync") {
    if (!simulation.engine.syncStore) return { applied: false, simulation };
    if (step.action === "offline") {
      if (!simulation.online) return { applied: false, simulation };
      simulation.setOffline();
      return { applied: true, simulation };
    }
    if (step.action === "online") {
      if (simulation.online) return { applied: false, simulation };
      simulation.setOnline();
      return { applied: true, simulation };
    }
    if (step.action === "reject") {
      if (!step.mutator) return { applied: false, simulation };
      simulation.nextRejections.set(step.mutator, { code: "rejected", error: "Injected rejection" });
      return { applied: true, simulation };
    }
    if (step.action === "push") return { applied: simulation.push(), simulation };
    return { applied: simulation.pull(), simulation };
  }
  if (step.kind === "timer") {
    const timer = simulation.engine.timers().find(({ name }) => name === step.name);
    if (!timer) return { applied: false, simulation };
    simulation.now += timer.every === "frame" ? FRAME_MS : timer.every;
    simulation.apply({ type: "timer", name: timer.name });
    return { applied: true, simulation };
  }
  if (step.kind === "draw") {
    const canvas = collectCanvases(simulation.screen()).find(({ props }) => props.label === step.label);
    if (!canvas) return { applied: false, simulation };
    simulation.draw(step.label, [step.points]);
    return { applied: true, simulation };
  }
  const targetType = step.kind === "submit" ? "Input" : step.type;
  const element = usableOn(simulation.screen()).find(({ type: found, props }) => found === targetType && props.label === step.label);
  if (!element) return { applied: false, simulation };
  if (step.kind === "submit") element.props.onSubmit?.();
  else if (targetType === "Press") element.props.onPress();
  else if (targetType === "Link") element.props.onOpen?.(element.props.href);
  else element.props.onChange?.(step.value);
  return { applied: true, simulation };
}

/** Replays a fixed sequence of `ExploreStep`s from fresh boot with strict view-error & GGPO rebase oracles. */
export function replayStepsStrict(loaded: LoadedApp, steps: ExploreStep[], checkOracles = true): Run {
  const run: Run = { steps: [], entries: [] };
  const server = loaded.createServer();
  let simulation: Simulation | undefined;
  try {
    simulation = makeStrictSimulation(loaded, server, run);
    if (simulation.engine.syncStore) simulation.pull();
    const initialScreen = simulation.screen();
    const initialControls = usableOn(initialScreen).length;
    let lastScreen = initialScreen;
    for (const step of steps) {
      if (run.problem) break;
      const res = applyExploreStep(simulation, step, (saved, meta) => makeStrictSimulation(loaded, server, run, saved, meta));
      simulation = res.simulation;
      if (res.applied) run.steps.push(step);
      if (!run.problem) lastScreen = simulation.screen();
      if (!run.problem && checkOracles) {
        const rebaseErr = checkForcedRebase(simulation);
        if (rebaseErr) run.problem = rebaseErr;
      }
    }
    if (!run.problem && checkOracles && steps.length > 0 && initialControls > 0 && simulation.online) {
      if (usableOn(lastScreen).length === 0 && simulation.engine.timers().length === 0) {
        run.problem = `Dead-end screen: reached a state with zero enabled controls or timers and no way back to the initial screen (after ${run.steps.length} step(s))`;
      }
    }
  } catch (error) {
    run.problem ??= `The view failed: ${error instanceof Error ? error.message : error}`;
  } finally {
    simulation?.disconnect();
    server?.stop();
  }
  return run;
}

const isSelectedPress = (screen: Element[], step: ExploreStep) =>
  step.kind === "use" &&
  step.type === "Press" &&
  usableOn(screen).some(({ type, props }) => type === "Press" && props.selected && String(props.label ?? "") === step.label);

/** A press may do nothing on what people drag, hold or use with keys, such as a slider. */
const hasOtherUse = (screen: Element[], step: ExploreStep) =>
  step.kind === "use" &&
  step.type === "Press" &&
  usableOn(screen).some(({ type, props }) => type === "Press" && Boolean(OTHER_USES.some((use) => props[use])) && String(props.label ?? "") === step.label);

function enumerateEnabledSteps(simulation: Simulation, screen: Element[], depth: number, sampleTexts: string[]): ExploreStep[] {
  const steps: ExploreStep[] = [];
  const seenKey = new Set<string>();
  const add = (s: ExploreStep, key: string) => {
    if (seenKey.has(key)) return;
    seenKey.add(key);
    steps.push(s);
  };

  for (const el of usableOn(screen)) {
    const label = String(el.props.label ?? "");
    if (el.type === "Press" || el.type === "Link") {
      add({ kind: "use", type: el.type, label }, `${el.type}:${label}`);
    } else if (el.type === "Choice") {
      const current = String(el.props.value ?? "");
      for (const opt of optionsOf(el)) {
        if (opt.value !== current) add({ kind: "use", type: "Choice", label, value: opt.value }, `Choice:${label}:${opt.value}`);
      }
    } else if (el.type === "Input" || el.type === "TextArea") {
      const cur = String(el.props.value ?? "");
      const candidates = sampleTexts.filter((v) => v !== cur).slice(0, 4);
      if (candidates.length === 0) candidates.push(cur === "" ? "a" : "");
      for (const candidate of candidates) {
        add({ kind: "use", type: el.type, label, value: candidate }, `${el.type}:${label}:${candidate}`);
      }
      if (el.props.onSubmit) add({ kind: "submit", label }, `submit:${label}`);
    }
  }

  for (const canvas of collectCanvases(screen)) {
    const label = String(canvas.props.label ?? "");
    const w = Math.max(10, Number(canvas.props.width) || 100);
    const h = Math.max(10, Number(canvas.props.height) || 100);
    add({ kind: "draw", label, points: [Math.round(w * 0.2), Math.round(h * 0.2), Math.round(w * 0.8), Math.round(h * 0.8)] }, `draw:${label}`);
  }

  for (const timer of simulation.engine.timers()) {
    add({ kind: "timer", name: timer.name }, `timer:${timer.name}`);
  }

  if (simulation.engine.syncStore) {
    if (!simulation.online) {
      add({ kind: "sync", action: "online" }, "sync:online");
    } else {
      if (simulation.engine.pendingCount > 0) {
        add({ kind: "sync", action: "push" }, "sync:push");
        const pendingMut = simulation.engine.syncStore.pendingMutations()[0]?.name;
        if (pendingMut && !simulation.nextRejections.has(pendingMut)) {
          add({ kind: "sync", action: "reject", mutator: pendingMut }, `sync:reject:${pendingMut}`);
        }
      }
      if (depth < 4) add({ kind: "sync", action: "offline" }, "sync:offline");
      if (simulation.engine.pendingCount > 0 || depth === 1) add({ kind: "sync", action: "relaunch" }, "sync:relaunch");
    }
  }

  return steps;
}

function controlKeyOf(step: ExploreStep): { key: string; type: string; label: string } | undefined {
  if (step.kind === "use") return { key: `${step.type}:${step.label}`, type: step.type, label: step.label };
  if (step.kind === "submit") return { key: `submit:${step.label}`, type: "submit", label: step.label };
  return undefined;
}

function computeResidualRate(bucketCounts: Map<string, number>, totalTransitions: number): number {
  if (totalTransitions === 0) return 0;
  let singletons = 0;
  for (const count of bucketCounts.values()) if (count === 1) singletons++;
  // Good-Turing STADS estimator: probability next transition discovers an unseen state bucket.
  return Math.round((singletons / Math.max(1, totalTransitions)) * 1000) / 1000;
}

/**
 * Layer 2: Bounded Visited-State FIFO BFS Explorer over Doomed's real Engine & SyncServer.
 * Proves invariants exhaustively on finite flows, emits provably shortest counterexamples,
 * runs universal Layer 1 oracles, and exports the unexplored frontier for swarm walks when capped.
 */
export function exploreBfs(loaded: LoadedApp, options: BfsOptions = {}): BfsOutcome {
  const maxStates = Math.max(1, options.maxStates ?? 200);
  const maxDepth = Math.max(1, options.maxDepth ?? 12);
  const runOracles = options.oracles !== false;
  const strictOracles = options.strictOracles !== false;

  const server = loaded.createServer();
  const sampleTexts = [...new Set([...textsFromServerData(server?.data ?? {}).slice(0, 3), ...BFS_INPUT_VALUES])];
  const nodes = new Map<string, UiGraphNode>();
  const edges = new Map<string, Set<string>>();
  const controlStats = new Map<string, ControlObservation>();
  const bucketCounts = new Map<string, number>();

  interface QueueItem {
    hash: string;
    depth: number;
    steps: ExploreStep[];
    engineSnapshot: Snapshot;
    serverCheckpoint?: SyncServerCheckpoint;
    online: boolean;
    now: number;
  }

  const queue: QueueItem[] = [];
  let transitionsExplored = 0;
  let maxDepthReached = 0;
  const auditedSigs = new Set<string>();
  const seenFrameErrors = new Set<string>();

  const countElements = (els: readonly Element[]): number => {
    let n = els.length;
    for (const el of els) {
      const kids = el.props?.children;
      if (Array.isArray(kids)) n += countElements(kids);
    }
    return n;
  };
  const auditReachedScreen = (sim: Simulation, screen: Element[], sig: string, steps: ExploreStep[], findings: UniversalOracleFinding[]) => {
    const keySig = `${sig}\0${countElements(screen)}\0${toText(screen)}`;
    if (!runOracles || !flagEnabled("viewport_bounded_overlays") || auditedSigs.has(keySig)) return;
    auditedSigs.add(keySig);
    for (const [width, height] of [[1024, 768], [640, 400]] as const) {
      const surface = new Surface({
        metrics: estimatedMetrics,
        design: loaded.design,
        isDark: loaded.design?.theme === "dark",
        width,
        height,
        render: () => sim.screen(),
        draw() {},
        copy() {},
      });
      try {
        for (const f of auditFrame(surface, { checkLayoutShift: false })) {
          if (f.severity !== "error") continue;
          const key = `${f.rule}\0${f.label ?? ""}\0${width}x${height}`;
          if (seenFrameErrors.has(key)) continue;
          seenFrameErrors.add(key);
          findings.push({
            kind: "frame-audit",
            severity: "error",
            message: `[${width}×${height}] [${f.rule}] ${f.detail}`,
            steps,
          });
        }
      } finally {
        surface.close();
      }
    }
  };

  try {
    // 1. Cross-tenant scopeFilter oracle (runs upfront once when server has scopeFilter)
    const oracleFindings: UniversalOracleFinding[] = [];
    if (runOracles) {
      const scopeFinding = checkScopeNonInterference(loaded);
      if (scopeFinding) {
        oracleFindings.push(scopeFinding);
        if (strictOracles) {
          return {
            exhaustivelyVerified: false,
            statesVisited: 0,
            transitionsExplored: 0,
            maxDepthReached: 0,
            uniqueBuckets: 0,
            residualDiscoveryRate: 0,
            frontier: [],
            oracleFindings,
            found: { steps: [], entries: [], problem: scopeFinding.message },
          };
        }
      }
    }

    // 2. Initialize root state
    const rootRun: Run = { steps: [], entries: [] };
    let rootSim: Simulation | undefined;
    try {
      rootSim = makeStrictSimulation(loaded, server, rootRun);
      if (rootSim.engine.syncStore) rootSim.pull();
      const rootScreen = rootSim.screen();
      if (rootRun.problem) {
        return {
          exhaustivelyVerified: false,
          statesVisited: 1,
          transitionsExplored: 0,
          maxDepthReached: 0,
          uniqueBuckets: 1,
          residualDiscoveryRate: 0,
          frontier: [],
          oracleFindings,
          found: rootRun,
        };
      }
      const rootHash = canonicalStateHash(rootSim);
      const rootSig = screenSignature(rootScreen);
      const rootBucket = coarseStateBucket(rootSim, rootScreen);
      bucketCounts.set(rootBucket, 1);
      auditReachedScreen(rootSim, rootScreen, rootSig, [], oracleFindings);

      nodes.set(rootHash, {
        hash: rootHash,
        screenSig: rootSig,
        depth: 0,
        steps: [],
        expanded: false,
        enabledControlCount: usableOn(rootScreen).length,
        activeTimerCount: rootSim.engine.timers().length,
        online: rootSim.online,
      });
      edges.set(rootHash, new Set());
      queue.push({
        hash: rootHash,
        depth: 0,
        steps: [],
        engineSnapshot: rootSim.engine.snapshot(),
        serverCheckpoint: server?.checkpoint(),
        online: rootSim.online,
        now: rootSim.now,
      });
    } catch (error) {
      rootRun.problem ??= `The view failed: ${error instanceof Error ? error.message : error}`;
      return {
        exhaustivelyVerified: false,
        statesVisited: 1,
        transitionsExplored: 0,
        maxDepthReached: 0,
        uniqueBuckets: 0,
        residualDiscoveryRate: 0,
        frontier: [],
        oracleFindings,
        found: rootRun,
      };
    } finally {
      rootSim?.disconnect();
    }

    const rootHash = queue[0]!.hash;
    let qHead = 0;

    // 3. FIFO BFS loop
    while (qHead < queue.length && nodes.size <= maxStates) {
      const item = queue[qHead++]!;
      const node = nodes.get(item.hash)!;
      if (item.depth >= maxDepth) continue;

      // Instantiate parent state cleanly to enumerate enabled steps
      if (server && item.serverCheckpoint) server.restore(item.serverCheckpoint);
      const enumRun: Run = { steps: [], entries: [] };
      const enumSim = makeStrictSimulation(loaded, server, enumRun, structuredClone(item.engineSnapshot), {
        online: item.online,
        now: item.now,
      });
      const parentScreen = enumSim.screen();
      const parentSig = node.screenSig;
      const candidateSteps = enumerateEnabledSteps(enumSim, parentScreen, item.depth, sampleTexts);
      enumSim.disconnect();

      let hitStateCap = false;
      for (const step of candidateSteps) {
        if (server && item.serverCheckpoint) server.restore(item.serverCheckpoint);
        const stepRun: Run = { steps: [], entries: [] };
        let childSim: Simulation | undefined;
        let childScreen: Element[] | undefined;
        try {
          childSim = makeStrictSimulation(loaded, server, stepRun, structuredClone(item.engineSnapshot), {
            online: item.online,
            now: item.now,
          });
          childSim.screen();
          const applied = applyExploreStep(childSim, step, (saved, meta) => makeStrictSimulation(loaded, server, stepRun, saved, meta));
          childSim = applied.simulation;
          if (!applied.applied) continue;
          transitionsExplored++;
          if (!stepRun.problem) childScreen = childSim.screen();
          if (!stepRun.problem && runOracles) {
            const rebaseErr = checkForcedRebase(childSim);
            if (rebaseErr) stepRun.problem = rebaseErr;
          }
        } catch (error) {
          stepRun.problem ??= `The view failed: ${error instanceof Error ? error.message : error}`;
        }

        const nextSteps = [...item.steps, step];
        if (stepRun.problem) {
          childSim?.disconnect();
          // Reconstruct full deterministic `Run` from root for exact replay token & log entries!
          const verified = replayStepsStrict(loaded, nextSteps, runOracles);
          if (!verified.problem) verified.problem = stepRun.problem;
          return {
            exhaustivelyVerified: false,
            statesVisited: nodes.size,
            transitionsExplored,
            maxDepthReached: Math.max(maxDepthReached, item.depth + 1),
            uniqueBuckets: bucketCounts.size,
            residualDiscoveryRate: computeResidualRate(bucketCounts, transitionsExplored),
            frontier: [],
            oracleFindings,
            found: verified,
          };
        }

        const childHash = canonicalStateHash(childSim!);
        const childSig = screenSignature(childScreen!);
        const childBucket = coarseStateBucket(childSim!, childScreen!);
        bucketCounts.set(childBucket, (bucketCounts.get(childBucket) ?? 0) + 1);
        edges.get(item.hash)!.add(childHash);

        // Track Layer 1 silent-drop control effect stats
        const ck = controlKeyOf(step);
        const hasEffect = childHash !== item.hash || childSig !== parentSig || uiEffectsOf(childSim!) > 0;
        // What is selected already has nothing left to do, like the option that a Choice shows.
        if (ck && (hasEffect || (!isSelectedPress(parentScreen, step) && !hasOtherUse(parentScreen, step)))) {
          let obs = controlStats.get(ck.key);
          if (!obs) {
            obs = { type: ck.type, label: ck.label, seen: 0, effects: 0, firstSteps: nextSteps };
            controlStats.set(ck.key, obs);
          }
          obs.seen++;
          if (hasEffect) obs.effects++;
        }

        if (!nodes.has(childHash)) {
          auditReachedScreen(childSim!, childScreen!, childSig, nextSteps, oracleFindings);
          const nextDepth = item.depth + 1;
          if (nextDepth > maxDepthReached) maxDepthReached = nextDepth;
          const childNode: UiGraphNode = {
            hash: childHash,
            screenSig: childSig,
            depth: nextDepth,
            steps: nextSteps,
            expanded: false,
            enabledControlCount: usableOn(childScreen!).length,
            activeTimerCount: childSim!.engine.timers().length,
            online: childSim!.online,
          };
          nodes.set(childHash, childNode);
          edges.set(childHash, new Set());
          queue.push({
            hash: childHash,
            depth: nextDepth,
            steps: nextSteps,
            engineSnapshot: childSim!.engine.snapshot(),
            serverCheckpoint: server?.checkpoint(),
            online: childSim!.online,
            now: childSim!.now,
          });
        }
        childSim?.disconnect();

        if (nodes.size >= maxStates) {
          hitStateCap = true;
          break;
        }
      }

      if (!hitStateCap) node.expanded = true;
      else break;
    }

    const exhaustivelyVerified = qHead >= queue.length && [...nodes.values()].every((n) => n.expanded);
    const frontier: FrontierState[] = queue.slice(qHead).map((q) => ({
      engineSnapshot: q.engineSnapshot,
      serverCheckpoint: q.serverCheckpoint,
      online: q.online,
      now: q.now,
      steps: q.steps,
    }));

    // A big app can reach the limit on its first screen, where a button such as "Reset" has nothing to do yet.
    const tryLater = (obs: ControlObservation, step: ExploreStep): void => {
      for (const item of queue.slice(1, 1 + LATER_STATES)) {
        if (server && item.serverCheckpoint) server.restore(item.serverCheckpoint);
        const sim = makeStrictSimulation(loaded, server, { steps: [], entries: [] }, structuredClone(item.engineSnapshot), { online: item.online, now: item.now });
        try {
          const before = screenSignature(sim.screen());
          const applied = applyExploreStep(sim, step, () => sim);
          if (!applied.applied) continue;
          obs.seen++;
          if (uiEffectsOf(sim) > 0 || canonicalStateHash(sim) !== item.hash || screenSignature(sim.screen()) !== before) {
            obs.effects++;
            return;
          }
        } catch {
          // The search itself reports what fails.
        } finally {
          sim.disconnect();
        }
      }
    };
    if (runOracles && !exhaustivelyVerified) {
      for (const obs of controlStats.values()) if (obs.effects === 0) tryLater(obs, obs.firstSteps.at(-1)!);
    }

    if (runOracles) {
      const graphFindings = auditUiGraph({
        rootHash,
        nodes,
        edges,
        controls: controlStats,
        exhaustivelyVerified,
      });
      oracleFindings.push(...graphFindings);
      const blocking = strictOracles ? graphFindings.find((f) => f.severity === "error") : undefined;
      if (blocking) {
        const repro = replayStepsStrict(loaded, blocking.steps, false);
        repro.problem = blocking.message;
        return {
          exhaustivelyVerified,
          statesVisited: nodes.size,
          transitionsExplored,
          maxDepthReached,
          uniqueBuckets: bucketCounts.size,
          residualDiscoveryRate: computeResidualRate(bucketCounts, transitionsExplored),
          frontier,
          oracleFindings,
          found: repro,
        };
      }
    }

    return {
      exhaustivelyVerified,
      statesVisited: nodes.size,
      transitionsExplored,
      maxDepthReached,
      uniqueBuckets: bucketCounts.size,
      residualDiscoveryRate: computeResidualRate(bucketCounts, transitionsExplored),
      frontier,
      oracleFindings,
    };
  } finally {
    server?.stop();
  }
}

interface SwarmProfile {
  syncWeight: number;
  offlineWeight: number;
  rejectWeight: number;
  relaunchWeight: number;
  timerWeight: number;
  canvasWeight: number;
  submitWeight: number;
  /** Optional random control subset mask (Holzmann/TigerBeetle swarm feature skewing). */
  labelBiasSeed: number;
}

function makeSwarmProfile(random: () => number): SwarmProfile {
  // Each seed activates a different combination of fault/feature weights so rare combos aren't diluted!
  const mode = Math.floor(random() * 5);
  return {
    syncWeight: mode === 0 ? 0.55 : mode === 1 ? 0.45 : 0.15 + random() * 0.25,
    offlineWeight: mode === 0 ? 0.45 : random() * 0.25,
    rejectWeight: mode === 1 ? 0.45 : random() * 0.2,
    relaunchWeight: mode === 2 ? 0.35 : random() * 0.15,
    timerWeight: mode === 3 ? 0.4 : random() * 0.2,
    canvasWeight: random() * 0.15,
    submitWeight: 0.2 + random() * 0.4,
    labelBiasSeed: Math.floor(random() * 10_000),
  };
}

function randomFrom(seed: number): () => number {
  let current = (seed % 2147483646) + 1;
  return () => ((current = (current * 48271) % 2147483647) - 1) / 2147483646;
}

function nextSwarmStep(
  simulation: Simulation,
  random: () => number,
  profile: SwarmProfile,
  values: string[],
): ExploreStep | undefined {
  const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)]!;
  const hasSync = Boolean(simulation.engine.syncStore);
  const pending = simulation.engine.pendingCount;
  const timers = simulation.engine.timers();
  const screen = simulation.screen();
  const usable = usableOn(screen);
  const canvases = collectCanvases(screen);
  const roll = random();

  if (hasSync && !simulation.engine.syncStore!.bootstrapped && simulation.online && roll < 0.5) {
    return { kind: "sync", action: "pull" };
  }
  if (hasSync && roll < profile.syncWeight) {
    const r = random();
    if (!simulation.online) return r < profile.relaunchWeight ? { kind: "sync", action: "relaunch" } : { kind: "sync", action: "online" };
    if (r < profile.rejectWeight) {
      const muts = Object.keys(simulation.engine.syncSchema?.mutators ?? {});
      if (muts.length > 0) return { kind: "sync", action: "reject", mutator: pick(muts) };
    }
    if (pending > 0 && r < profile.rejectWeight + 0.35) return { kind: "sync", action: "push" };
    if (r < profile.rejectWeight + 0.35 + profile.relaunchWeight) return { kind: "sync", action: "relaunch" };
    if (r < profile.rejectWeight + 0.35 + profile.relaunchWeight + profile.offlineWeight) return { kind: "sync", action: "offline" };
    return { kind: "sync", action: "pull" };
  }
  if (timers.length > 0 && roll < profile.syncWeight + profile.timerWeight) {
    return { kind: "timer", name: pick(timers).name };
  }
  if (canvases.length > 0 && roll < profile.syncWeight + profile.timerWeight + profile.canvasWeight) {
    const c = pick(canvases);
    const w = Math.max(10, Number(c.props.width) || 100);
    const h = Math.max(10, Number(c.props.height) || 100);
    return {
      kind: "draw",
      label: c.props.label,
      points: [Math.round(random() * w), Math.round(random() * h), Math.round(random() * w), Math.round(random() * h)],
    };
  }
  if (usable.length === 0) return hasSync && !simulation.online ? { kind: "sync", action: "online" } : undefined;
  const element = pick(usable);
  const { type } = element;
  const { label, onSubmit } = element.props;
  if (type === "Press" || type === "Link") return { kind: "use", type, label };
  if (type === "Choice") return { kind: "use", type, label, value: pick(optionsOf(element)).value };
  if (onSubmit && random() < profile.submitWeight) return { kind: "submit", label };
  return { kind: "use", type, label, value: pick(values) };
}

/**
 * Layer 3: Frontier-Launched Swarm DST.
 * Launches seeded swarm-weighted random walks starting from the BFS frontier states (or root if empty),
 * tracking Good-Turing state-bucket coverage and strict Layer 1 oracles on every step.
 */
export function exploreSwarmFromFrontier(loaded: LoadedApp, options: SwarmOptions): SwarmOutcome {
  const runs = Math.max(0, options.runs);
  const stepsPerRun = options.stepsPerRun ?? 40;
  const frontier = options.frontier ?? [];
  const checkOracles = options.oracles !== false;
  const startSeed = options.startSeed ?? 1;

  const probeServer = loaded.createServer();
  const values = [...SWARM_TEXTS, ...textsFromServerData(probeServer?.data ?? {})];
  probeServer?.stop();

  const bucketCounts = new Map<string, number>();
  let totalSteps = 0;

  for (let i = 0; i < runs; i++) {
    const runNumber = startSeed + i;
    const random = randomFrom(runNumber * 7919);
    const profile = makeSwarmProfile(random);
    const startNode = frontier.length > 0 ? frontier[i % frontier.length]! : undefined;

    const server = loaded.createServer();
    if (server && startNode?.serverCheckpoint) server.restore(startNode.serverCheckpoint);
    const run: Run = { steps: [...(startNode?.steps ?? [])], entries: [] };
    let simulation: Simulation | undefined;
    try {
      simulation = startNode
        ? makeStrictSimulation(loaded, server, run, structuredClone(startNode.engineSnapshot), {
            online: startNode.online,
            now: startNode.now,
          })
        : makeStrictSimulation(loaded, server, run);
      if (!startNode && simulation.engine.syncStore) simulation.pull();
      simulation.screen();

      for (let s = 0; s < stepsPerRun && !run.problem; s++) {
        const step = nextSwarmStep(simulation, random, profile, values);
        if (!step) break;
        const applied = applyExploreStep(simulation, step, (saved, meta) => makeStrictSimulation(loaded, server, run, saved, meta));
        simulation = applied.simulation;
        if (!applied.applied) continue;
        run.steps.push(step);
        totalSteps++;
        if (!run.problem) {
          const scr = simulation.screen();
          const bucket = coarseStateBucket(simulation, scr);
          bucketCounts.set(bucket, (bucketCounts.get(bucket) ?? 0) + 1);
          if (checkOracles) {
            const rebaseErr = checkForcedRebase(simulation);
            if (rebaseErr) run.problem = rebaseErr;
          }
        }
      }
    } catch (error) {
      run.problem ??= `The view failed: ${error instanceof Error ? error.message : error}`;
    } finally {
      simulation?.disconnect();
      server?.stop();
    }

    if (run.problem) {
      const verified = replayStepsStrict(loaded, run.steps, checkOracles);
      if (!verified.problem) verified.problem = run.problem;
      return {
        runsExecuted: i + 1,
        uniqueBuckets: bucketCounts.size,
        residualDiscoveryRate: computeResidualRate(bucketCounts, totalSteps),
        found: { run: runNumber, found: verified },
      };
    }
  }

  return {
    runsExecuted: runs,
    uniqueBuckets: bucketCounts.size,
    residualDiscoveryRate: computeResidualRate(bucketCounts, totalSteps),
  };
}
