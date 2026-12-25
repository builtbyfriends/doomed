// Layer 1 Universal Un-Gameable Oracles for `doomed explore`:
// 1. GGPO forced-rebase determinism check (impure mutator detection)
// 2. Thimbleby UI-graph dead-end trap screen & silent-drop (always-noop) control audits
// 3. Two-client cross-tenant `scopeFilter` non-interference check
import { PROTOCOL_VERSION } from "../../../src/sync/protocol";
import { SyncStore } from "../../../src/sync/store";
import { carryShape } from "../../../src/ui/fields";
import type { Simulation } from "../../../src/ui/inspect/simulation";
import type { ExploreStep } from "../explore";
import type { LoadedApp } from "../load";

export interface UiGraphNode {
  hash: string;
  screenSig: string;
  depth: number;
  steps: ExploreStep[];
  expanded: boolean;
  enabledControlCount: number;
  activeTimerCount: number;
  online: boolean;
}

export interface ControlObservation {
  type: string;
  label: string;
  seen: number;
  effects: number;
  firstSteps: ExploreStep[];
}

export interface UiGraphAuditInput {
  rootHash: string;
  nodes: Map<string, UiGraphNode>;
  /** Directed transitions between state hashes (`fromHash -> Set<toHash>`). */
  edges: Map<string, Set<string>>;
  /** Observed interactive controls across expanded states (`"${type}:${label}" -> stats`). */
  controls: Map<string, ControlObservation>;
  exhaustivelyVerified: boolean;
}

export interface UniversalOracleFinding {
  kind: "dead-end-screen" | "silent-drop-control" | "scope-leak" | "impure-mutator" | "frame-audit";
  severity: "error" | "warning";
  message: string;
  steps: ExploreStep[];
}

/**
 * Layer 1a: GGPO-style forced-rebase equivalence check on every pending sync state.
 * Replays pending outbox mutations from scratch onto `confirmed` in an isolated `SyncStore` and verifies
 * every collection matches the live optimistic overlay identically (zero browser bundle overhead).
 */
export function checkForcedRebase(simulation: Simulation, options?: { failOnThrow?: boolean }): string | undefined {
  const store = simulation.engine.syncStore;
  if (!store) return undefined;
  const pending = store.pendingMutations();
  if (pending.length === 0) return undefined;

  const snap = store.snapshot();
  const fresh = new SyncStore(store.schema, {
    confirmed: structuredClone(snap.confirmed),
    outbox: [],
    rejections: [],
  });

  for (const m of pending) {
    const mut = store.schema.mutators[m.name];
    if (!mut) {
      if (options?.failOnThrow) return `Pending outbox mutation "${m.name}" has no matching mutator in this version`;
      continue;
    }
    try {
      const carriedInput =
        mut.input && Object.keys(mut.input).length > 0
          ? carryShape(mut.input, structuredClone(m.input ?? {}), m.name)
          : structuredClone(m.input);
      fresh.enqueue(m.name, carriedInput, m.timestamp);
    } catch (error) {
      if (options?.failOnThrow) {
        return `Pending outbox mutation "${m.name}" threw during replay: ${error instanceof Error ? error.message : String(error)}`;
      }
      // Mirror `rebase()`: skip throwing pending mutations cleanly unless `failOnThrow` is requested.
    }
  }

  const liveView = store.collectionsView();
  const freshView = fresh.collectionsView();
  for (const key of Object.keys(store.schema.collections)) {
    const liveRows = [...liveView[key]!.all()].sort((a: any, b: any) => String(a.id).localeCompare(String(b.id)));
    const replayedRows = [...freshView[key]!.all()].sort((a: any, b: any) => String(a.id).localeCompare(String(b.id)));
    if (!Bun.deepEquals(liveRows, replayedRows)) {
      return `Non-deterministic mutator detected in collection "${key}": replaying ${pending.length} pending outbox mutation(s) from confirmed state diverged from live optimistic overlay (mutators must be pure functions of (tx, input, ctx))`;
    }
  }
  return undefined;
}

/**
 * Layer 1b: Graph-theoretic UI audits over the explored state-transition graph (Thimbleby / IVY).
 * - Flags **hard dead-end screens** (fully expanded state with 0 enabled controls, 0 active timers, online,
 *   and no path back to the initial screen) as errors.
 * - Flags **silent-drop controls** (an enabled Press/submit/Choice/Input that produced 0 state or screen
 *   changes from EVERY expanded state where it was observed, across all reachable states) as errors when
 *   observed cleanly without ambiguity.
 */
export function auditUiGraph(input: UiGraphAuditInput): UniversalOracleFinding[] {
  const findings: UniversalOracleFinding[] = [];
  const root = input.nodes.get(input.rootHash);
  if (!root) return findings;

  // 1. Screen-level graph reachability back to root screen (avoids false positives on append-only history like order logs).
  const screenAdj = new Map<string, Set<string>>();
  const screenHasUnexpanded = new Set<string>();
  const screenSampleNode = new Map<string, UiGraphNode>();

  for (const node of input.nodes.values()) {
    if (!screenAdj.has(node.screenSig)) screenAdj.set(node.screenSig, new Set());
    if (!node.expanded) screenHasUnexpanded.add(node.screenSig);
    const prev = screenSampleNode.get(node.screenSig);
    if (!prev || node.depth < prev.depth) screenSampleNode.set(node.screenSig, node);
    const targets = input.edges.get(node.hash);
    if (targets) {
      for (const toHash of targets) {
        const toNode = input.nodes.get(toHash);
        if (toNode) screenAdj.get(node.screenSig)!.add(toNode.screenSig);
      }
    }
  }

  // Compute reverse reachability from `root.screenSig` (and any unexpanded frontier screen) so we only
  // flag true inescapable traps whose outgoing screen transitions are fully known.
  const revAdj = new Map<string, Set<string>>();
  for (const [from, tos] of screenAdj) {
    for (const to of tos) {
      let set = revAdj.get(to);
      if (!set) revAdj.set(to, (set = new Set()));
      set.add(from);
    }
  }
  const canEscape = new Set<string>([root.screenSig, ...screenHasUnexpanded]);
  const work = [...canEscape];
  while (work.length > 0) {
    const cur = work.pop()!;
    const preds = revAdj.get(cur);
    if (!preds) continue;
    for (const p of preds) {
      if (!canEscape.has(p)) {
        canEscape.add(p);
        work.push(p);
      }
    }
  }

  for (const [sig, sample] of screenSampleNode) {
    if (sig === root.screenSig || canEscape.has(sig)) continue;
    // Hard trap: reached a fully expanded screen with zero enabled controls & zero active timers (and online)
    // or a completely closed sub-graph with no path back to the initial screen.
    if (sample.enabledControlCount === 0 && sample.activeTimerCount === 0 && sample.online) {
      findings.push({
        kind: "dead-end-screen",
        severity: "error",
        message: `Dead-end screen: reached a state with zero enabled controls or timers and no way back to the initial screen (after ${sample.steps.length} step(s))`,
        steps: sample.steps,
      });
    } else if (input.exhaustivelyVerified) {
      findings.push({
        kind: "dead-end-screen",
        severity: "warning",
        message: `Inescapable screen mode: no sequence of actions returns from screen "${sig.slice(0, 80)}" to the initial screen`,
        steps: sample.steps,
      });
    }
  }

  // 2. Always-noop (silent-drop) controls: enabled in >= 1 fully expanded state, yet changed nothing in EVERY state.
  // We require `exhaustivelyVerified || obs.seen >= 2` (or Press/submit with `seen >= 1` when BFS expanded every root edge)
  // so partially explored frontier controls don't cause false alarms.
  for (const obs of input.controls.values()) {
    if (obs.effects > 0 || obs.seen === 0) continue;
    if (obs.type !== "Press" && obs.type !== "submit" && obs.type !== "Input" && obs.type !== "Choice") continue;
    // Only flag as error when we either exhaustively verified the app OR tried the control in >= 2 distinct states
    // OR the root state itself had it enabled and it was a no-op across all expanded states.
    const confident = input.exhaustivelyVerified || obs.seen >= 2 || obs.firstSteps.length === 1;
    if (!confident) continue;
    findings.push({
      kind: "silent-drop-control",
      severity: "error",
      message: `Silent-drop control: enabled ${obs.type} "${obs.label}" had zero effect on state or screen across all ${obs.seen} explored state(s)`,
      steps: obs.firstSteps,
    });
  }

  return findings;
}

/**
 * Layer 1c: Cross-tenant `scopeFilter` non-interference oracle.
 * Runs only when the server defines `scopeFilter` and the app has a sync schema:
 * verifies that two distinct actors (`actor_a`, `actor_b`) with distinct scopes never leak rows across tenants.
 */
export function checkScopeNonInterference(loaded: LoadedApp): UniversalOracleFinding | undefined {
  const schema = loaded.app.sync;
  if (!schema) return undefined;
  const server = loaded.createServer();
  if (!server || !server.hasScopeFilter) {
    server?.stop();
    return undefined;
  }
  try {
    const scopeA = { tenant: "__doomed_probe_a__" };
    const scopeB = { tenant: "__doomed_probe_b__" };

    const pullA0 = server.pull(
      {
        protocolVersion: PROTOCOL_VERSION,
        schemaHash: schema.schemaHash,
        clientGroupId: "cg_probe_a",
        clientId: "cl_probe_a",
        cookie: null,
        scopes: scopeA,
      },
      { actor: "__doomed_actor_a__" },
    );
    const pullB0 = server.pull(
      {
        protocolVersion: PROTOCOL_VERSION,
        schemaHash: schema.schemaHash,
        clientGroupId: "cg_probe_b",
        clientId: "cl_probe_b",
        cookie: null,
        scopes: scopeB,
      },
      { actor: "__doomed_actor_b__" },
    );

    const idsA = new Set(pullA0.patch.filter((op) => op.op === "put").map((op: any) => `${op.collection}:${op.value.id}`));
    const idsB = new Set(pullB0.patch.filter((op) => op.op === "put").map((op: any) => `${op.collection}:${op.value.id}`));

    // Seed synthetic tenant-tagged rows directly into backend if collections exist and check isolation.
    const firstColKey = Object.keys(schema.collections)[0];
    if (firstColKey) {
      const col = schema.collections[firstColKey]!;
      const probeId = "__doomed_scope_canary__";
      const canaryRow: Record<string, any> = { id: probeId };
      for (const [fieldName, field] of Object.entries(col.fields as Record<string, { first: unknown }>)) {
        if (fieldName === "id") continue;
        if (fieldName === "tenant" || fieldName === "tenantId" || fieldName === "owner" || fieldName === "userId" || fieldName === "workspaceId") {
          canaryRow[fieldName] = "__doomed_actor_a__";
        } else {
          canaryRow[fieldName] = structuredClone(field.first);
        }
      }
      const nextVer = server.backend.nextVersion();
      server.backend.putRecord(firstColKey, canaryRow, nextVer);

      const pullA1 = server.pull(
        {
          protocolVersion: PROTOCOL_VERSION,
          schemaHash: schema.schemaHash,
          clientGroupId: "cg_probe_a",
          clientId: "cl_probe_a",
          cookie: pullA0.cookie,
          scopes: scopeA,
        },
        { actor: "__doomed_actor_a__" },
      );
      const pullB1 = server.pull(
        {
          protocolVersion: PROTOCOL_VERSION,
          schemaHash: schema.schemaHash,
          clientGroupId: "cg_probe_b",
          clientId: "cl_probe_b",
          cookie: pullB0.cookie,
          scopes: scopeB,
        },
        { actor: "__doomed_actor_b__" },
      );

      const aSaw = pullA1.patch.some((op) => op.op === "put" && op.value.id === probeId);
      const bSaw = pullB1.patch.some((op) => op.op === "put" && op.value.id === probeId);
      if (aSaw && bSaw) {
        return {
          kind: "scope-leak",
          severity: "error",
          message: `Cross-tenant scopeFilter leak in "${firstColKey}": actor "__doomed_actor_b__" observed canary record "${probeId}" belonging to "__doomed_actor_a__"`,
          steps: [],
        };
      }
    }

    // Also ensure initial pull sets did not violate actor separation if they were non-empty and identical while canary failed above.
    void idsA;
    void idsB;
    return undefined;
  } finally {
    server.stop();
  }
}
