// Deterministic, zero-sleep, FoundationDB-style multi-client chaos fuzzer for Doomed apps and sync schemas.
// Features CanopyCheck-style `ddmin` trace shrinking, mixed-version ("ghost device") chaos, concurrent mutations,
// offline partitions, post-commit dropped push ACKs, dropped pull responses, duplicate pushes, crash/relaunch with
// durable outbox recovery, selective undo/redo, out-of-order presence, and dynamic ACL/scope flips.
import { Engine, FRAME_MS, type Snapshot } from "../engine";
import type { App, Element } from "../feature";
import { deepEquals, firstValues, type Field, type Shape } from "@doomed/protocol/fields";
import { controls, optionsOf } from "../screen";
import { START } from "./simulation";
import { createRng, type SeededRng } from "./chaos-proxy";
import { PresenceStore } from "@doomed/sync/presence";
import { PROTOCOL_VERSION, type LiveServerFrame, type PullResponse } from "@doomed/protocol/sync";
import { richTextFrom } from "@doomed/protocol/richtext";
import type { SyncSchema } from "@doomed/sync/schema";
import { createSyncServer, memorySyncBackend, type SyncServer } from "@doomed/sync/server/core";
import { SyncStore } from "@doomed/sync/store";

export {
  CHAOS_PROFILES,
  createChaosProxy,
  createRng,
  HdrLatencyHistogram,
  runOpenLoopHerdBenchmark,
  simulateHttpTraffic,
  type ChaosConfig,
  type ChaosProfileName,
  type ChaosProxy,
  type ChaosProxyStats,
  type ChaosTrafficEvent,
  type HdrHistogramSummary,
  type HttpTrafficOptions,
  type HttpTrafficReport,
  type OpenLoopHerdOptions,
  type OpenLoopHerdReport,
  type SeededRng,
} from "./chaos-proxy";

export interface ChaosStepTrace {
  step: number;
  client: number;
  kind:
    | "action"
    | "mutate"
    | "undo"
    | "redo"
    | "push"
    | "push_ack_dropped"
    | "push_duplicate"
    | "pull"
    | "pull_dropped"
    | "partition"
    | "heal"
    | "crash_relaunch"
    | "presence"
    | "acl_flip"
    | "timer"
    | "ghost_offline"
    | "ghost_mutate"
    | "ghost_reconnect";
  detail: string;
}

/** Explicit, self-contained replayable chaos step recorded during `runChaos` and minimized by `shrinkChaosScript`. */
export interface ChaosOp {
  step: number;
  client: number;
  clockDeltaMs: number;
  kind:
    | "action"
    | "mutate"
    | "undo"
    | "redo"
    | "push"
    | "pull"
    | "partition"
    | "heal"
    | "crash_relaunch"
    | "presence"
    | "acl_flip"
    | "timer"
    | "ghost_offline"
    | "ghost_mutate"
    | "ghost_reconnect";
  actionName?: string;
  actionInput?: any;
  mutationName?: string;
  mutationInput?: Record<string, any>;
  dropAck?: boolean;
  duplicatePush?: boolean;
  dropPull?: boolean;
  cursor?: { x: number; y: number };
  sendStaleSeq?: boolean;
  timerName?: string;
  aclRollSeed?: number;
}

export interface ChaosCounts {
  actions: number;
  mutations: number;
  undos: number;
  redos: number;
  pushes: number;
  droppedPushAcks: number;
  duplicatePushes: number;
  pulls: number;
  droppedPullResponses: number;
  partitions: number;
  heals: number;
  crashRelaunches: number;
  presenceFrames: number;
  aclFlips: number;
  timers: number;
  rejections: number;
  ghostMutations: number;
  ghostReconnects: number;
}

export interface GhostClientConfig {
  /** Older client sync schema (different `schemaHash`, pre-`was` collection/field names, legacy mutators). */
  schema: SyncSchema<any, any, any>;
  /** Initial legacy records cached offline before the server upgraded. */
  initialConfirmed?: Record<string, Record<string, any>[]>;
  /** Step when this ghost device goes offline (default `0`). */
  offlineAtStep?: number;
  /** Step when this ghost device reconnects and flushes its stale outbox against the upgraded server. */
  reconnectAtStep?: number;
  /** Explicit legacy mutations to enqueue while offline (auto-synthesized from `schema` if omitted). */
  mutations?: Array<{ name: string; input: Record<string, any> }>;
  /** Whether the ghost client upgrades to the server's current schema after reconnecting (default `true`). */
  upgradeAfterReconnect?: boolean;
}

export interface ChaosReport {
  ok: boolean;
  seed: number;
  clients: number;
  stepsExecuted: number;
  converged: boolean;
  problem?: string;
  failingStep?: number;
  counts: ChaosCounts;
  trace: ChaosStepTrace[];
  /** Replayable chaos operation script that produced this report. */
  script?: ChaosOp[];
  /** When `shrink` minimized a failing run, original op count before shrinking. */
  originalSteps?: number;
  /** When `shrink` minimized a failing run, minimal op count after `ddmin` shrinking. */
  shrunkSteps?: number;
  /** Minimal reproducing trace after CanopyCheck-style `ddmin` shrinking. */
  shrunkTrace?: ChaosStepTrace[];
  /** Minimal reproducing `ChaosOp[]` script that can be passed directly to `replayChaosScript`. */
  shrunkScript?: ChaosOp[];
}

export interface RunChaosOptions<S extends SyncSchema<any, any, any> = SyncSchema<any, any, any>> {
  /** Full Doomed `app(...)` to fuzz through UI controls, checks, timers, and sync (mutually optional with `schema`). */
  app?: App<any>;
  /** Raw `SyncSchema` to fuzz directly at the store/server layer when not driving UI controls. */
  schema?: S;
  /** Existing sync server to fuzz against (if omitted, creates an in-memory server from `app.sync` or `schema`). */
  server?: SyncServer<S>;
  /** Factory for fresh servers used during `shrinkChaosScript` / `replayChaosScript` (optional). */
  createServer?: () => SyncServer<S>;
  /** Number of concurrent simulated clients (default `4`). */
  clients?: number;
  /** Number of chaos steps to execute before healing and checking convergence (default `150`). */
  steps?: number;
  /** Deterministic PRNG seed (default `1`). Re-running with the same seed reproduces failures identically. */
  seed?: number;
  /** Probability of dropping a push ACK AFTER the server commits (default `0.2`). */
  dropPushAckRate?: number;
  /** Probability of duplicating a push request to the server (default `0.15`). */
  duplicatePushRate?: number;
  /** Probability of dropping a pull response AFTER the server advances CVR (default `0.15`). */
  dropPullResponseRate?: number;
  /** Probability of taking an online client offline on a network event (default `0.2`). */
  partitionRate?: number;
  /** Probability of crashing and relaunching a client from durable storage snapshot (default `0.06`). */
  crashRelaunchRate?: number;
  /** Optional mixed-version ("ghost device") clients running an older schema with queued offline mutations. */
  ghostClients?: GhostClientConfig[];
  /** Automatically shrink failing chaos traces via `ddmin` delta-debugging (default `true`). */
  shrink?: boolean;
  /** Max candidate executions during shrinking (default `120`). */
  maxShrinkTrials?: number;
  /** Optional custom mutator workload generator (used in schema mode or alongside UI actions). */
  generateMutation?: (ctx: {
    clientIndex: number;
    clientId: string;
    step: number;
    store: SyncStore<S>;
    rng: SeededRng;
  }) => { name: string; input: Record<string, any> } | null;
  /** Optional hook invoked periodically to mutate external ACL/scopeFilter permissions under chaos. */
  mutatePermissions?: (rng: SeededRng, step: number) => void;
  /** Optional filter computing which server rows should be visible to client `clientIndex` during convergence check. */
  expectedRowVisible?: (collection: string, row: Record<string, any>, clientIndex: number, actor: string | null) => boolean;
  /** Optional actor identity assigned to each client index (passed to `server.push` / `server.pull`). */
  actorForClient?: (clientIndex: number) => string | null;
  /** Keep detailed per-step trace in the report (default `true`). */
  keepTrace?: boolean;
}

const SAMPLE_TEXTS = ["", "alpha", "beta", "ship-v2", "urgent", "10"];

function collectServerTexts(data: Record<string, Record<string, any>[]>): string[] {
  const found = new Set<string>(SAMPLE_TEXTS);
  const visit = (v: unknown) => {
    if (found.size >= 80) return;
    if (typeof v === "string" && v.length <= 40) found.add(v);
    if (!v || typeof v !== "object") return;
    if (Array.isArray(v)) for (const x of v) visit(x);
    else for (const x of Object.values(v)) visit(x);
  };
  visit(data);
  return [...found];
}

function synthesizeInput(field: Field<any>, key: string, existingIds: string[], rng: SeededRng, tag: string): any {
  switch (field.kind) {
    case "text":
      if (key === "id" || key.endsWith("Id")) {
        if (existingIds.length > 0 && rng.bool(0.65)) return rng.pick(existingIds);
        return `id_${tag}`;
      }
      return `v_${tag}`;
    case "richtext":
      return richTextFrom(`rt_${tag}`);
    case "number":
      return rng.int(1, 50);
    case "flag":
      return rng.bool(0.5);
    case "choice":
      return rng.pick(field.options!);
    case "optional":
      return rng.bool(0.3) ? null : synthesizeInput(field.of, key, existingIds, rng, tag);
    case "list":
      return [];
    case "map":
      return {};
    case "record": {
      const out: Record<string, any> = {};
      for (const [k, f] of Object.entries<Field<any>>(field.of)) out[k] = synthesizeInput(f, k, existingIds, rng, tag);
      return out;
    }
  }
}

function canonicalData(data: Record<string, Record<string, any>[]>): Record<string, Record<string, any>[]> {
  const out: Record<string, Record<string, any>[]> = {};
  for (const col of Object.keys(data).sort()) {
    const rows = data[col] ?? [];
    if (rows.length === 0) continue;
    out[col] = [...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  return out;
}

const scopeKeyOf = (scopes: Record<string, unknown> | null | undefined): string => (scopes ? JSON.stringify(scopes) : "default");

function emptyCounts(): ChaosCounts {
  return {
    actions: 0,
    mutations: 0,
    undos: 0,
    redos: 0,
    pushes: 0,
    droppedPushAcks: 0,
    duplicatePushes: 0,
    pulls: 0,
    droppedPullResponses: 0,
    partitions: 0,
    heals: 0,
    crashRelaunches: 0,
    presenceFrames: 0,
    aclFlips: 0,
    timers: 0,
    rejections: 0,
    ghostMutations: 0,
    ghostReconnects: 0,
  };
}

interface SimNode<S extends SyncSchema<any, any, any>> {
  index: number;
  actor: string | null;
  online: boolean;
  clockOffsetMs: number;
  isGhost: boolean;
  ghostConfig?: GhostClientConfig;
  ghostUpgraded?: boolean;
  engine?: Engine;
  store: SyncStore<any>;
  presence: PresenceStore;
  pokePending: boolean;
  unsubLive?: () => void;
  liveScopeKey?: string;
}

function executeChaosCore<S extends SyncSchema<any, any, any>>(
  options: RunChaosOptions<S>,
  replayScript?: readonly ChaosOp[],
): { report: ChaosReport; recordedScript: ChaosOp[]; initialServerData: Record<string, Record<string, any>[]> } {
  const appDef = options.app;
  const schema = (options.schema ?? appDef?.sync) as S | undefined;
  if (!schema) throw new Error("runChaos requires either `app` (with `sync`) or `schema`");

  const seed = options.seed ?? 1;
  const rng = createRng(seed);
  const regularClientCount = Math.max(1, options.clients ?? 4);
  const ghostConfigs = options.ghostClients ?? [];
  const totalClientCount = regularClientCount + ghostConfigs.length;
  const totalSteps = replayScript ? replayScript.length : Math.max(1, options.steps ?? 150);
  const dropPushAckRate = options.dropPushAckRate ?? 0.2;
  const duplicatePushRate = options.duplicatePushRate ?? 0.15;
  const dropPullResponseRate = options.dropPullResponseRate ?? 0.15;
  const partitionRate = options.partitionRate ?? 0.2;
  const crashRelaunchRate = options.crashRelaunchRate ?? 0.06;
  const keepTrace = options.keepTrace ?? true;

  const ownsServer = !options.server;
  const server = options.server ?? (options.createServer ? options.createServer() : createSyncServer(schema));
  const initialServerData = structuredClone(server.data);
  const values = collectServerTexts(initialServerData);

  const counts = emptyCounts();
  const trace: ChaosStepTrace[] = [];
  const recordedScript: ChaosOp[] = [];

  let now = START;
  let entrySeed = 0;
  let problem: string | undefined;
  let failingStep: number | undefined;

  const pushTrace = (step: number, client: number, kind: ChaosStepTrace["kind"], detail: string) => {
    if (keepTrace) trace.push({ step, client, kind, detail });
  };

  const applyEngineEntry = (c: SimNode<S>, entry: any, step: number): boolean => {
    if (!c.engine) return true;
    const outcome = c.engine.apply({ ...entry, at: now + c.clockOffsetMs, seed: ++entrySeed });
    if (outcome.failedChecks[0]) {
      problem ??= `Client ${c.index} check failed at step ${step}: ${outcome.failedChecks[0]} (during ${outcome.label})`;
      failingStep ??= step;
      return false;
    }
    if (outcome.error) {
      problem ??= `Client ${c.index} error at step ${step}: ${outcome.error} (during ${outcome.label})`;
      failingStep ??= step;
      return false;
    }
    return true;
  };

  const connectClientLive = (c: SimNode<S>) => {
    c.unsubLive?.();
    const sk = scopeKeyOf(c.store.scopes);
    c.liveScopeKey = sk;
    const snap = server.getPresenceSnapshot(sk, c.store.clientId);
    if (c.engine) c.engine.presenceStore?.applySnapshot(snap);
    else c.presence.applySnapshot(snap);

    c.unsubLive = server.subscribe(sk, c.store.clientId, (frame: LiveServerFrame) => {
      if (!c.online) return;
      if (frame.type === "poke") {
        c.pokePending = true;
      } else if (frame.type === "presence:update") {
        c.presence.applyRemoteUpdate(frame.clientId, frame.seq, frame.cursor, frame.state, frame.updatedAt);
      } else if (frame.type === "presence:leave") {
        c.presence.applyRemoteLeave(frame.clientId);
      }
    });
  };

  const disconnectClientLive = (c: SimNode<S>) => {
    c.unsubLive?.();
    c.unsubLive = undefined;
    if (c.liveScopeKey) server.removePresence(c.liveScopeKey, c.store.clientId);
    c.liveScopeKey = undefined;
  };

  const createRegularClient = (index: number, persisted?: Snapshot, fixedOffset?: number): SimNode<S> => {
    const actor = options.actorForClient ? options.actorForClient(index) : null;
    const clockOffsetMs = fixedOffset ?? rng.int(-5_000, 5_000);
    if (appDef) {
      const engine = new Engine(appDef, persisted, false, false);
      return {
        index,
        actor,
        online: true,
        clockOffsetMs,
        isGhost: false,
        engine,
        store: engine.syncStore as SyncStore<S>,
        presence: engine.presenceStore!,
        pokePending: true,
      };
    }
    const store = new SyncStore(
      schema,
      persisted?.sync ?? {
        clientGroupId: `cg_chaos_${seed}_${index}`,
        clientId: `cl_chaos_${seed}_${index}`,
      },
    );
    const presence = new PresenceStore(schema.presence.state, store.clientId, persisted?.presence);
    return {
      index,
      actor,
      online: true,
      clockOffsetMs,
      isGhost: false,
      store,
      presence,
      pokePending: true,
    };
  };

  const createGhostClient = (index: number, cfg: GhostClientConfig): SimNode<S> => {
    const actor = options.actorForClient ? options.actorForClient(index) : null;
    const store = new SyncStore(cfg.schema, {
      clientGroupId: `cg_ghost_${seed}_${index}`,
      clientId: `cl_ghost_${seed}_${index}`,
      confirmed: cfg.initialConfirmed ?? {},
      cookie: { version: 1, schemaHash: cfg.schema.schemaHash },
      bootstrapped: true,
      online: false,
    });
    const presence = new PresenceStore(cfg.schema.presence.state, store.clientId);
    return {
      index,
      actor,
      online: false,
      clockOffsetMs: -1_500,
      isGhost: true,
      ghostConfig: cfg,
      ghostUpgraded: false,
      store,
      presence,
      pokePending: true,
    };
  };

  const doPull = (c: SimNode<S>, step: number, dropPull: boolean): boolean => {
    if (!c.online) return false;
    const reqSchemaHash = c.isGhost && !c.ghostUpgraded ? c.ghostConfig!.schema.schemaHash : schema.schemaHash;
    const response: PullResponse = server.pull(
      {
        protocolVersion: PROTOCOL_VERSION,
        schemaHash: reqSchemaHash,
        clientGroupId: c.store.clientGroupId,
        clientId: c.store.clientId,
        cookie: c.store.cookie,
        scopes: c.store.scopes,
        reconcile: c.store.buildRbsrMessage(),
      },
      { actor: c.actor },
    );

    if (dropPull) {
      counts.droppedPullResponses++;
      pushTrace(step, c.index, "pull_dropped", `cookie=${JSON.stringify(response.cookie)} ops=${response.patch.length}`);
      return true;
    }

    counts.pulls++;
    c.pokePending = false;
    pushTrace(step, c.index, "pull", `ops=${response.patch.length}`);

    // If a ghost client pulls v2 rows while still on v1 schema, migrate its store to v2 when configured,
    // or ignore unrecognized collections cleanly while pruning its confirmed/rejected outbox watermarks.
    if (c.isGhost && !c.ghostUpgraded) {
      try {
        c.store.applyPullResponse(response, now + c.clockOffsetMs);
      } catch {
        // Expected when v2 server row violates legacy v1 schema before client binary upgrades;
        // prune confirmed watermarks so outbox never wedges.
        c.store.applyPullResponse(
          { cookie: response.cookie, lastMutationIds: response.lastMutationIds, patch: [] },
          now + c.clockOffsetMs,
        );
      }
      return true;
    }

    if (c.engine) {
      let ok = applyEngineEntry(c, { type: "sync:pulled", response }, step);
      // Finish multi-round RBSR if server requested sub-ranges.
      let curRes = response;
      for (let r = 0; ok && curRes.reconcile && !curRes.reconcile.done && curRes.reconcile.ranges && r < 12; r++) {
        const nextReq = c.store.buildRbsrMessage(curRes.reconcile.ranges, curRes.reconcile.round, curRes.reconcile.baseVersion);
        curRes = server.pull(
          {
            protocolVersion: PROTOCOL_VERSION,
            schemaHash: schema.schemaHash,
            clientGroupId: c.store.clientGroupId,
            clientId: c.store.clientId,
            cookie: c.store.cookie,
            scopes: c.store.scopes,
            reconcile: nextReq,
          },
          { actor: c.actor },
        );
        ok = applyEngineEntry(c, { type: "sync:pulled", response: curRes }, step);
      }
      return ok;
    }
    let commit = c.store.applyPullResponse(response, now + c.clockOffsetMs);
    for (let r = 0; commit.nextReconcile && r < 12; r++) {
      const nextRes = server.pull(
        {
          protocolVersion: PROTOCOL_VERSION,
          schemaHash: schema.schemaHash,
          clientGroupId: c.store.clientGroupId,
          clientId: c.store.clientId,
          cookie: c.store.cookie,
          scopes: c.store.scopes,
          reconcile: commit.nextReconcile,
        },
        { actor: c.actor },
      );
      commit = c.store.applyPullResponse(nextRes, now + c.clockOffsetMs);
    }
    return true;
  };

  const doPush = (c: SimNode<S>, step: number, duplicatePush: boolean, dropAck: boolean): boolean => {
    if (!c.online) return false;
    const pending = c.store.pendingMutations();
    if (pending.length === 0) return false;

    const reqSchemaHash = c.isGhost && !c.ghostUpgraded ? c.ghostConfig!.schema.schemaHash : schema.schemaHash;
    const req = {
      protocolVersion: PROTOCOL_VERSION,
      schemaHash: reqSchemaHash,
      clientGroupId: c.store.clientGroupId,
      clientId: c.store.clientId,
      mutations: pending.map(({ id, name, input, timestamp }) => ({ id, name, input, timestamp })),
      cookie: c.store.cookie,
      scopes: c.store.scopes,
    };

    c.store.markInFlight(pending.map((m) => m.id));
    const response = server.push(req, { actor: c.actor, now });

    if (duplicatePush) {
      counts.duplicatePushes++;
      const dup = server.push(req, { actor: c.actor, now });
      if (dup.lastMutationId < response.lastMutationId) {
        problem ??= `Server idempotency violation on client ${c.index}: duplicate push regressed lastMutationId`;
        failingStep ??= step;
        return false;
      }
      pushTrace(step, c.index, "push_duplicate", `count=${pending.length} lastId=${dup.lastMutationId}`);
    }

    if (dropAck) {
      counts.droppedPushAcks++;
      c.store.clearInFlight(pending.map((m) => m.id));
      pushTrace(step, c.index, "push_ack_dropped", `count=${pending.length} committedId=${response.lastMutationId}`);
      return true;
    }

    counts.pushes++;
    const rejectedCount = response.results.filter((r) => r.status === "rejected").length;
    counts.rejections += rejectedCount;
    if (response.pull) c.pokePending = false;
    pushTrace(step, c.index, "push", `count=${pending.length} lastId=${response.lastMutationId} rejected=${rejectedCount}`);

    if (c.isGhost && !c.ghostUpgraded) {
      try {
        c.store.applyPushResponse(response, now + c.clockOffsetMs);
      } catch {
        c.store.applyPushResponse({ lastMutationId: response.lastMutationId, results: response.results }, now + c.clockOffsetMs);
      }
      return true;
    }

    if (c.engine) {
      return applyEngineEntry(c, { type: "sync:pushed", response }, step);
    }
    c.store.applyPushResponse(response, now + c.clockOffsetMs);
    return true;
  };

  const upgradeGhostClient = (c: SimNode<S>) => {
    if (!c.isGhost || c.ghostUpgraded) return;
    const oldSnap = c.store.snapshot();
    const upgraded = new SyncStore(schema, {
      clientGroupId: oldSnap.clientGroupId,
      clientId: oldSnap.clientId,
      nextMutationId: oldSnap.nextMutationId,
      cookie: null,
      scopes: oldSnap.scopes,
      outbox: oldSnap.outbox.filter((m) => Boolean(schema.mutators[m.name])),
      rejections: oldSnap.rejections,
      online: c.online,
    });
    c.store = upgraded;
    c.ghostUpgraded = true;
    c.pokePending = true;
  };

  const executeOp = (op: ChaosOp, clients: SimNode<S>[]): void => {
    now += op.clockDeltaMs;
    const c = clients[op.client];
    if (!c) return;
    const step = op.step;

    switch (op.kind) {
      case "acl_flip": {
        if (options.mutatePermissions) {
          options.mutatePermissions(createRng(op.aclRollSeed ?? step), step);
          counts.aclFlips++;
          pushTrace(step, c.index, "acl_flip", "permissions changed");
        }
        return;
      }
      case "crash_relaunch": {
        const wasOnline = c.online;
        const snap: Snapshot = c.engine
          ? c.engine.snapshot()
          : { state: {}, sync: c.store.snapshot(), presence: c.presence.snapshot() };
        if (snap.sync) {
          delete snap.sync.undoStack;
          delete snap.sync.redoStack;
        }
        delete snap.presence;
        disconnectClientLive(c);
        const rebooted = createRegularClient(c.index, snap, c.clockOffsetMs);
        rebooted.online = wasOnline;
        rebooted.store.setTransportState({ online: wasOnline });
        clients[c.index] = rebooted;
        if (wasOnline) connectClientLive(rebooted);
        counts.crashRelaunches++;
        pushTrace(step, c.index, "crash_relaunch", `online=${wasOnline} pending=${rebooted.store.pendingMutations().length}`);
        return;
      }
      case "partition": {
        if (c.online) {
          c.online = false;
          disconnectClientLive(c);
          if (c.engine) applyEngineEntry(c, { type: "sync:status", online: false, syncing: false }, step);
          else c.store.setTransportState({ online: false, syncing: false });
          counts.partitions++;
          pushTrace(step, c.index, "partition", "went offline");
        }
        return;
      }
      case "heal": {
        if (!c.online) {
          c.online = true;
          if (c.engine) applyEngineEntry(c, { type: "sync:status", online: true }, step);
          else c.store.setTransportState({ online: true });
          connectClientLive(c);
          c.pokePending = true;
          counts.heals++;
          pushTrace(step, c.index, "heal", "back online");
        }
        return;
      }
      case "push": {
        doPush(c, step, Boolean(op.duplicatePush), Boolean(op.dropAck));
        return;
      }
      case "pull": {
        doPull(c, step, Boolean(op.dropPull));
        return;
      }
      case "undo": {
        if (c.store.status().canUndo) {
          c.store.undo(now + c.clockOffsetMs, c.actor);
          counts.undos++;
          pushTrace(step, c.index, "undo", "selective undo");
        }
        return;
      }
      case "redo": {
        if (c.store.status().canRedo) {
          c.store.redo(now + c.clockOffsetMs, c.actor);
          counts.redos++;
          pushTrace(step, c.index, "redo", "selective redo");
        }
        return;
      }
      case "presence": {
        if (c.online && op.cursor) {
          const delta = c.presence.setLocalCursor(op.cursor, now);
          if (delta) {
            const sk = scopeKeyOf(c.store.scopes);
            if (op.sendStaleSeq && delta.seq > 2) {
              server.updatePresence(sk, c.store.clientId, delta.seq - 2, { x: 0, y: 0 }, undefined, now);
            }
            server.updatePresence(sk, c.store.clientId, delta.seq, delta.cursor, undefined, now);
            counts.presenceFrames++;
            pushTrace(step, c.index, "presence", `seq=${delta.seq}`);
          }
        }
        return;
      }
      case "timer": {
        if (c.engine && op.timerName) {
          counts.timers++;
          pushTrace(step, c.index, "timer", op.timerName);
          applyEngineEntry(c, { type: "timer", name: op.timerName }, step);
        }
        return;
      }
      case "action": {
        if (c.engine && op.actionName) {
          counts.actions++;
          pushTrace(step, c.index, "action", op.actionName);
          applyEngineEntry(c, { type: "action", name: op.actionName, input: op.actionInput, by: "person" }, step);
        }
        return;
      }
      case "mutate": {
        if (op.mutationName) {
          try {
            c.store.enqueue(op.mutationName, op.mutationInput ?? {}, now + c.clockOffsetMs, c.actor);
            counts.mutations++;
            pushTrace(step, c.index, "mutate", op.mutationName);
          } catch {}
        }
        return;
      }
      case "ghost_offline": {
        c.online = false;
        c.store.setTransportState({ online: false, syncing: false });
        pushTrace(step, c.index, "ghost_offline", "legacy client offline");
        return;
      }
      case "ghost_mutate": {
        if (op.mutationName) {
          try {
            c.store.enqueue(op.mutationName, op.mutationInput ?? {}, now + c.clockOffsetMs, c.actor);
            counts.ghostMutations++;
            pushTrace(step, c.index, "ghost_mutate", `legacy ${op.mutationName}`);
          } catch {}
        }
        return;
      }
      case "ghost_reconnect": {
        c.online = true;
        c.store.setTransportState({ online: true });
        counts.ghostReconnects++;
        pushTrace(step, c.index, "ghost_reconnect", `flushing ${c.store.pendingMutations().length} legacy mutations`);
        doPush(c, step, false, false);
        doPull(c, step, false);
        if (c.ghostConfig?.upgradeAfterReconnect !== false) {
          upgradeGhostClient(c);
          doPull(c, step, false);
        }
        return;
      }
    }
  };

  const clients: SimNode<S>[] = [];

  try {
    // Boot regular clients & initial bootstrap pull.
    for (let i = 0; i < regularClientCount; i++) {
      const c = createRegularClient(i);
      clients.push(c);
      connectClientLive(c);
      doPull(c, 0, false);
    }

    // Boot mixed-version ("ghost device") clients offline on their legacy schemas.
    for (let g = 0; g < ghostConfigs.length; g++) {
      const idx = regularClientCount + g;
      clients.push(createGhostClient(idx, ghostConfigs[g]!));
    }

    if (replayScript) {
      for (const op of replayScript) {
        if (problem) break;
        executeOp(op, clients);
      }
    } else {
      // Pre-schedule ghost offline mutations & reconnect steps cleanly.
      const ghostOfflineDone = new Set<number>();
      const ghostReconnectDone = new Set<number>();
      const ghostMutIndex = new Map<number, number>();

      for (let step = 1; step <= totalSteps && !problem; step++) {
        const clockDeltaMs = rng.int(50, 500);

        // Check if any ghost device has a scheduled offline/mutate/reconnect event at this step.
        let handledGhost = false;
        for (let g = 0; g < ghostConfigs.length; g++) {
          const cfg = ghostConfigs[g]!;
          const idx = regularClientCount + g;
          const offlineStep = cfg.offlineAtStep ?? 1;
          const reconnectStep = cfg.reconnectAtStep ?? Math.max(2, Math.floor(totalSteps * 0.75));
          if (step === offlineStep && !ghostOfflineDone.has(idx)) {
            ghostOfflineDone.add(idx);
            const op: ChaosOp = { step, client: idx, clockDeltaMs, kind: "ghost_offline" };
            recordedScript.push(op);
            executeOp(op, clients);
            handledGhost = true;
            break;
          }
          if (step > offlineStep && step < reconnectStep) {
            const mutIdx = ghostMutIndex.get(idx) ?? 0;
            const queued = cfg.mutations;
            if (queued && mutIdx < queued.length) {
              ghostMutIndex.set(idx, mutIdx + 1);
              const m = queued[mutIdx]!;
              const op: ChaosOp = {
                step,
                client: idx,
                clockDeltaMs,
                kind: "ghost_mutate",
                mutationName: m.name,
                mutationInput: structuredClone(m.input),
              };
              recordedScript.push(op);
              executeOp(op, clients);
              handledGhost = true;
              break;
            } else if (!queued && mutIdx < 3 && rng.bool(0.35)) {
              ghostMutIndex.set(idx, mutIdx + 1);
              const legacyNames = Object.keys(cfg.schema.mutators);
              if (legacyNames.length > 0) {
                const name = rng.pick(legacyNames);
                const shape: Shape = cfg.schema.mutators[name]!.input ?? {};
                const input: Record<string, any> = {};
                const existingIds: string[] = [];
                for (const col of Object.values(clients[idx]!.store.collectionsView() as Record<string, { all(): readonly { id: string }[] }>)) {
                  for (const row of col.all()) existingIds.push(row.id);
                }
                for (const [k, f] of Object.entries(shape)) input[k] = synthesizeInput(f, k, existingIds, rng, `g_${idx}_${step}`);
                const op: ChaosOp = { step, client: idx, clockDeltaMs, kind: "ghost_mutate", mutationName: name, mutationInput: input };
                recordedScript.push(op);
                executeOp(op, clients);
                handledGhost = true;
                break;
              }
            }
          }
          if (step === reconnectStep && !ghostReconnectDone.has(idx)) {
            ghostReconnectDone.add(idx);
            const op: ChaosOp = { step, client: idx, clockDeltaMs, kind: "ghost_reconnect" };
            recordedScript.push(op);
            executeOp(op, clients);
            handledGhost = true;
            break;
          }
        }
        if (handledGhost) continue;

        const c = clients[rng.int(0, regularClientCount - 1)]!;
        const roll = rng.next();

        // 1. Dynamic ACL / permission flip
        if (options.mutatePermissions && roll < 0.06) {
          const op: ChaosOp = { step, client: c.index, clockDeltaMs, kind: "acl_flip", aclRollSeed: rng.int(1, 1_000_000) };
          recordedScript.push(op);
          executeOp(op, clients);
          continue;
        }

        // 2. Crash & relaunch
        if (roll < 0.06 + crashRelaunchRate) {
          const op: ChaosOp = { step, client: c.index, clockDeltaMs, kind: "crash_relaunch" };
          recordedScript.push(op);
          executeOp(op, clients);
          continue;
        }

        // 3. Partition / heal / push / pull
        if (roll < 0.24) {
          if (c.online && rng.bool(partitionRate)) {
            const op: ChaosOp = { step, client: c.index, clockDeltaMs, kind: "partition" };
            recordedScript.push(op);
            executeOp(op, clients);
          } else if (!c.online) {
            const op: ChaosOp = { step, client: c.index, clockDeltaMs, kind: "heal" };
            recordedScript.push(op);
            executeOp(op, clients);
          } else if (c.store.pendingMutations().length > 0 && rng.bool(0.6)) {
            const op: ChaosOp = {
              step,
              client: c.index,
              clockDeltaMs,
              kind: "push",
              duplicatePush: rng.bool(duplicatePushRate),
              dropAck: rng.bool(dropPushAckRate),
            };
            recordedScript.push(op);
            executeOp(op, clients);
          } else {
            const op: ChaosOp = { step, client: c.index, clockDeltaMs, kind: "pull", dropPull: rng.bool(dropPullResponseRate) };
            recordedScript.push(op);
            executeOp(op, clients);
          }
          continue;
        }

        // 4. Push or pull when online
        if (roll < 0.46 && c.online) {
          if (c.store.pendingMutations().length > 0 && rng.bool(0.6)) {
            const op: ChaosOp = {
              step,
              client: c.index,
              clockDeltaMs,
              kind: "push",
              duplicatePush: rng.bool(duplicatePushRate),
              dropAck: rng.bool(dropPushAckRate),
            };
            recordedScript.push(op);
            executeOp(op, clients);
          } else {
            const op: ChaosOp = { step, client: c.index, clockDeltaMs, kind: "pull", dropPull: rng.bool(dropPullResponseRate) };
            recordedScript.push(op);
            executeOp(op, clients);
          }
          continue;
        }

        // 5. Selective undo / redo
        if (roll < 0.54 && (c.store.status().canUndo || c.store.status().canRedo)) {
          const kind = c.store.status().canUndo && (!c.store.status().canRedo || rng.bool(0.7)) ? "undo" : "redo";
          const op: ChaosOp = { step, client: c.index, clockDeltaMs, kind };
          recordedScript.push(op);
          executeOp(op, clients);
          continue;
        }

        // 6. Ephemeral presence bursts
        if (roll < 0.62 && c.online && (schema.presence.cursors || Object.keys(schema.presence.state).length > 0)) {
          const op: ChaosOp = {
            step,
            client: c.index,
            clockDeltaMs,
            kind: "presence",
            cursor: { x: rng.int(0, 1000), y: rng.int(0, 700) },
            sendStaleSeq: rng.bool(0.25),
          };
          recordedScript.push(op);
          executeOp(op, clients);
          continue;
        }

        // 7. Timers (App mode)
        if (c.engine && roll < 0.68) {
          const timers = c.engine.timers();
          if (timers.length > 0) {
            const t = rng.pick(timers);
            const op: ChaosOp = {
              step,
              client: c.index,
              clockDeltaMs: clockDeltaMs + (t.every === "frame" ? FRAME_MS : t.every),
              kind: "timer",
              timerName: t.name,
            };
            recordedScript.push(op);
            executeOp(op, clients);
            continue;
          }
        }

        // 8. UI Action (App mode) or Direct Mutation (Schema mode)
        if (c.engine && !options.generateMutation) {
          let captured: { name: string; input: any } | undefined;
          const screen: Element[] = c.engine.render((name: string, input: any) => {
            captured = { name, input: structuredClone(input) };
          });
          const usable = controls(screen).filter(({ props }) => !props.disabled);
          if (usable.length > 0) {
            const el = rng.pick(usable);
            if (el.type === "Press") el.props.onPress();
            else if (el.type === "Choice") el.props.onChange(rng.pick(optionsOf(el)).value);
            else if (el.type === "Input") {
              if (el.props.onSubmit && rng.bool(0.3)) el.props.onSubmit();
              else el.props.onChange(rng.pick(values));
            }
          }
          if (captured) {
            const op: ChaosOp = {
              step,
              client: c.index,
              clockDeltaMs,
              kind: "action",
              actionName: captured.name,
              actionInput: captured.input,
            };
            recordedScript.push(op);
            executeOp(op, clients);
          } else if (c.online) {
            const op: ChaosOp = { step, client: c.index, clockDeltaMs, kind: "pull", dropPull: rng.bool(dropPullResponseRate) };
            recordedScript.push(op);
            executeOp(op, clients);
          }
        } else {
          const names = Object.keys(schema.mutators);
          let gen: { name: string; input: Record<string, any> } | null = null;
          if (names.length > 0) {
            const existingIds: string[] = [];
            const views = c.store.collectionsView() as Record<string, { all(): readonly { id: string }[] }>;
            for (const col of Object.values(views)) for (const row of col.all()) existingIds.push(row.id);
            const tag = `${c.index}_${step}_${rng.int(10, 99)}`;
            gen = options.generateMutation
              ? options.generateMutation({ clientIndex: c.index, clientId: c.store.clientId, step, store: c.store, rng })
              : (() => {
                  const name = rng.pick(names);
                  const shape: Shape = schema.mutators[name]!.input ?? {};
                  const input: Record<string, any> = {};
                  for (const [k, f] of Object.entries(shape)) input[k] = synthesizeInput(f, k, existingIds, rng, tag);
                  return { name, input };
                })();
          }
          if (gen) {
            const op: ChaosOp = {
              step,
              client: c.index,
              clockDeltaMs,
              kind: "mutate",
              mutationName: gen.name,
              mutationInput: structuredClone(gen.input),
            };
            recordedScript.push(op);
            executeOp(op, clients);
          } else if (c.online) {
            const op: ChaosOp = { step, client: c.index, clockDeltaMs, kind: "pull", dropPull: rng.bool(dropPullResponseRate) };
            recordedScript.push(op);
            executeOp(op, clients);
          }
        }
      }
    }

    // ---- Heal all clients and settle until full convergence ----
    let converged = false;
    if (!problem) {
      for (const c of clients) {
        if (c.isGhost && !c.online) {
          c.online = true;
          c.store.setTransportState({ online: true });
          doPush(c, totalSteps, false, false);
          doPull(c, totalSteps, false);
          if (c.ghostConfig?.upgradeAfterReconnect !== false) upgradeGhostClient(c);
          continue;
        }
        if (!c.online) {
          c.online = true;
          if (c.engine) applyEngineEntry(c, { type: "sync:status", online: true }, totalSteps);
          else c.store.setTransportState({ online: true });
          connectClientLive(c);
          counts.heals++;
        }
      }

      for (let round = 0; round < 60 && !problem; round++) {
        let didWork = false;
        for (const c of clients) {
          if (c.store.pendingMutations().length > 0) {
            doPush(c, totalSteps, false, false);
            didWork = true;
          }
        }
        for (const c of clients) {
          if (c.pokePending || !c.store.bootstrapped || c.store.pendingMutations().length > 0) {
            doPull(c, totalSteps, false);
            didWork = true;
          }
        }
        if (!didWork) break;
      }

      for (const c of clients) {
        if (!problem) doPull(c, totalSteps, false);
      }

      if (!problem) {
        const rawServerData = server.data;
        converged = true;
        for (const c of clients) {
          if (c.store.pendingMutations().length > 0) {
            converged = false;
            problem = `Client ${c.index} still has ${c.store.pendingMutations().length} wedged outbox mutation(s) after heal`;
            break;
          }
          // Ghost clients that deliberately stayed on legacy v1 schema only require zero wedged outbox mutations;
          // all v2 clients (and upgraded ghost clients) must match exact visible server state!
          if (c.isGhost && !c.ghostUpgraded) continue;

          const expected: Record<string, Record<string, any>[]> = {};
          for (const [col, rows] of Object.entries(rawServerData)) {
            expected[col] = options.expectedRowVisible
              ? rows.filter((row) => options.expectedRowVisible!(col, row, c.index, c.actor))
              : rows;
          }
          const expectedCanon = canonicalData(expected);
          const clientConfirmed = canonicalData(c.store.snapshot().confirmed);
          if (!deepEquals(clientConfirmed, expectedCanon)) {
            converged = false;
            problem = `Client ${c.index} confirmed state diverged from server after healing (seed=${seed})`;
            break;
          }
          if (c.engine) {
            try {
              c.engine.render(() => {});
            } catch (err) {
              converged = false;
              problem = `Client ${c.index} view threw after convergence: ${err instanceof Error ? err.message : err}`;
              break;
            }
          }
        }
      }
    }

    const report: ChaosReport = {
      ok: !problem && converged,
      seed,
      clients: totalClientCount,
      stepsExecuted: failingStep ?? totalSteps,
      converged,
      ...(problem && { problem }),
      ...(failingStep !== undefined && { failingStep }),
      counts,
      trace,
      script: recordedScript,
    };
    return { report, recordedScript, initialServerData };
  } finally {
    for (const c of clients) disconnectClientLive(c);
    if (ownsServer) server.stop();
  }
}

/** Replays an explicit `ChaosOp[]` script deterministically from scratch against a fresh sync server. */
export function replayChaosScript<S extends SyncSchema<any, any, any>>(
  options: Omit<RunChaosOptions<S>, "server" | "shrink"> & {
    seedData?: Record<string, Record<string, any>[]>;
  },
  script: readonly ChaosOp[],
): ChaosReport {
  const schema = (options.schema ?? options.app?.sync) as S;
  const createFresh =
    options.createServer ??
    (() => createSyncServer(schema, { backend: memorySyncBackend(options.seedData ? { seed: options.seedData } : {}) }));
  const { report } = executeChaosCore({ ...options, server: undefined, createServer: createFresh, shrink: false }, script);
  return report;
}

/**
 * CanopyCheck-style delta-debugging (`ddmin`) shrinker: minimizes a failing `ChaosOp[]` script by
 * removing chunks, removing single ops, and stripping unnecessary fault flags while preserving failure.
 */
export function shrinkChaosScript<S extends SyncSchema<any, any, any>>(
  options: Omit<RunChaosOptions<S>, "server" | "shrink"> & {
    seedData?: Record<string, Record<string, any>[]>;
  },
  script: readonly ChaosOp[],
  maxTrials = 120,
): { script: ChaosOp[]; report: ChaosReport; trials: number } | null {
  let trials = 0;
  const testCandidate = (cand: readonly ChaosOp[]): ChaosReport | null => {
    if (trials >= maxTrials) return null;
    trials++;
    const rep = replayChaosScript(options, cand);
    return !rep.ok ? rep : null;
  };

  let bestScript: ChaosOp[] = script.map((op) => ({ ...op }));
  let bestReport = testCandidate(bestScript);
  if (!bestReport) return null;

  // Phase 1: Zeller's ddmin chunk deletion (`n = 2, 4, ...`).
  let n = 2;
  while (bestScript.length >= 2 && trials < maxTrials) {
    const chunkSize = Math.ceil(bestScript.length / n);
    let reduced = false;

    // First try single chunks (jumping straight to tiny repros if one chunk suffices!).
    for (let i = 0; i < bestScript.length && trials < maxTrials; i += chunkSize) {
      const chunk = bestScript.slice(i, i + chunkSize);
      if (chunk.length === bestScript.length) continue;
      const rep = testCandidate(chunk);
      if (rep) {
        bestScript = chunk;
        bestReport = rep;
        n = 2;
        reduced = true;
        break;
      }
    }
    if (reduced) continue;

    // Next try complements (removing one chunk at a time).
    for (let i = 0; i < bestScript.length && trials < maxTrials; i += chunkSize) {
      const complement = [...bestScript.slice(0, i), ...bestScript.slice(i + chunkSize)];
      if (complement.length === 0) continue;
      const rep = testCandidate(complement);
      if (rep) {
        bestScript = complement;
        bestReport = rep;
        n = Math.max(2, n - 1);
        reduced = true;
        break;
      }
    }
    if (reduced) continue;

    if (n >= bestScript.length) break;
    n = Math.min(bestScript.length, n * 2);
  }

  // Phase 2: Simplify fault flags on surviving push/pull ops so minimal repros don't include irrelevant drops.
  for (let i = 0; i < bestScript.length && trials < maxTrials; i++) {
    const op = bestScript[i]!;
    for (const flag of ["dropAck", "duplicatePush", "dropPull", "sendStaleSeq"] as const) {
      if (!op[flag]) continue;
      const cand = bestScript.map((item, idx) => (idx === i ? { ...item, [flag]: false } : item));
      const rep = testCandidate(cand);
      if (rep) {
        bestScript = cand;
        bestReport = rep;
      }
    }
  }

  return { script: bestScript, report: bestReport, trials };
}

/**
 * Runs a deterministic, zero-sleep multi-client chaos simulation verifying invariants at every step
 * and Strong Eventual Consistency (SEC) convergence across all clients after healing.
 * When a failure is found and `shrink !== false`, automatically delta-debugs the trace to a minimal repro.
 */
export function runChaos<S extends SyncSchema<any, any, any>>(options: RunChaosOptions<S>): ChaosReport {
  const { report, recordedScript, initialServerData } = executeChaosCore(options);
  if (!report.ok && options.shrink !== false && recordedScript.length > 1) {
    const shrunk = shrinkChaosScript(
      {
        app: options.app,
        schema: options.schema,
        createServer: options.createServer,
        seedData: initialServerData,
        clients: options.clients,
        seed: options.seed,
        ghostClients: options.ghostClients,
        mutatePermissions: options.mutatePermissions,
        expectedRowVisible: options.expectedRowVisible,
        actorForClient: options.actorForClient,
        keepTrace: true,
      },
      recordedScript,
      options.maxShrinkTrials ?? 120,
    );
    if (shrunk && shrunk.script.length <= recordedScript.length) {
      report.originalSteps = recordedScript.length;
      report.shrunkSteps = shrunk.script.length;
      report.shrunkTrace = shrunk.report.trace;
      report.shrunkScript = shrunk.script;
    }
  }
  return report;
}
