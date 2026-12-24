// Deterministic, zero-sleep, FoundationDB-style multi-client chaos fuzzer for Doomed apps and sync schemas.
// Exercises concurrent mutations, offline partitions, post-commit dropped push ACKs, dropped pull responses,
// duplicate pushes, crash/relaunch with durable outbox recovery, selective undo/redo, out-of-order presence,
// and dynamic ACL/scope flips — verifying invariants at every step and exact convergence after healing.
import { Engine, FRAME_MS, type Snapshot } from "../ui/engine";
import type { App, Element } from "../ui/feature";
import { deepEquals, firstValues, type Field, type Shape } from "../ui/fields";
import { controls, optionsOf } from "../ui/screen";
import { START } from "../ui/inspect/simulation";
import { createRng, type SeededRng } from "./chaos-proxy";
import { PresenceStore } from "./presence";
import { PROTOCOL_VERSION, type LiveServerFrame, type PullResponse } from "./protocol";
import { richTextFrom } from "./richtext";
import type { SyncSchema } from "./schema";
import { createSyncServer, type SyncServer } from "./server";
import { SyncStore } from "./store";

export {
  CHAOS_PROFILES,
  createChaosProxy,
  createRng,
  simulateHttpTraffic,
  type ChaosConfig,
  type ChaosProfileName,
  type ChaosProxy,
  type ChaosProxyStats,
  type ChaosTrafficEvent,
  type HttpTrafficOptions,
  type HttpTrafficReport,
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
    | "timer";
  detail: string;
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
}

export interface RunChaosOptions<S extends SyncSchema<any, any, any> = SyncSchema<any, any, any>> {
  /** Full Doomed `app(...)` to fuzz through UI controls, checks, timers, and sync (mutually optional with `schema`). */
  app?: App<any>;
  /** Raw `SyncSchema` to fuzz directly at the store/server layer when not driving UI controls. */
  schema?: S;
  /** Existing sync server to fuzz against (if omitted, creates an in-memory server from `app.sync` or `schema`). */
  server?: SyncServer<S>;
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

/**
 * Runs a deterministic, zero-sleep multi-client chaos simulation verifying invariants at every step
 * and Strong Eventual Consistency (SEC) convergence across all clients after healing.
 */
export function runChaos<S extends SyncSchema<any, any, any>>(options: RunChaosOptions<S>): ChaosReport {
  const appDef = options.app;
  const schema = (options.schema ?? appDef?.sync) as S | undefined;
  if (!schema) throw new Error("runChaos requires either `app` (with `sync`) or `schema`");

  const seed = options.seed ?? 1;
  const rng = createRng(seed);
  const clientCount = Math.max(1, options.clients ?? 4);
  const totalSteps = Math.max(1, options.steps ?? 150);
  const dropPushAckRate = options.dropPushAckRate ?? 0.2;
  const duplicatePushRate = options.duplicatePushRate ?? 0.15;
  const dropPullResponseRate = options.dropPullResponseRate ?? 0.15;
  const partitionRate = options.partitionRate ?? 0.2;
  const crashRelaunchRate = options.crashRelaunchRate ?? 0.06;
  const keepTrace = options.keepTrace ?? true;

  const ownsServer = !options.server;
  const server = options.server ?? createSyncServer(schema);
  const values = collectServerTexts(server.data);

  const counts: ChaosCounts = {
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
  };
  const trace: ChaosStepTrace[] = [];

  interface ClientNode {
    index: number;
    actor: string | null;
    online: boolean;
    clockOffsetMs: number;
    engine?: Engine;
    store: SyncStore<S>;
    presence: PresenceStore;
    pokePending: boolean;
    unsubLive?: () => void;
    liveScopeKey?: string;
  }

  let now = START;
  let entrySeed = 0;
  let problem: string | undefined;
  let failingStep: number | undefined;

  const pushTrace = (step: number, client: number, kind: ChaosStepTrace["kind"], detail: string) => {
    if (keepTrace) trace.push({ step, client, kind, detail });
  };

  const applyEngineEntry = (c: ClientNode, entry: any, step: number): boolean => {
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

  const connectClientLive = (c: ClientNode) => {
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

  const disconnectClientLive = (c: ClientNode) => {
    c.unsubLive?.();
    c.unsubLive = undefined;
    if (c.liveScopeKey) server.removePresence(c.liveScopeKey, c.store.clientId);
    c.liveScopeKey = undefined;
  };

  const createClient = (index: number, persisted?: Snapshot): ClientNode => {
    const actor = options.actorForClient ? options.actorForClient(index) : null;
    const clockOffsetMs = rng.int(-5_000, 5_000);
    if (appDef) {
      const engine = new Engine(appDef, persisted, false, false);
      const node: ClientNode = {
        index,
        actor,
        online: true,
        clockOffsetMs,
        engine,
        store: engine.syncStore as SyncStore<S>,
        presence: engine.presenceStore!,
        pokePending: true,
      };
      return node;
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
      store,
      presence,
      pokePending: true,
    };
  };

  const doPull = (c: ClientNode, step: number, allowDrop: boolean): boolean => {
    if (!c.online) return false;
    const response: PullResponse = server.pull(
      {
        protocolVersion: PROTOCOL_VERSION,
        schemaHash: schema.schemaHash,
        clientGroupId: c.store.clientGroupId,
        clientId: c.store.clientId,
        cookie: c.store.cookie,
        scopes: c.store.scopes,
      },
      { actor: c.actor },
    );

    if (allowDrop && rng.bool(dropPullResponseRate)) {
      counts.droppedPullResponses++;
      pushTrace(step, c.index, "pull_dropped", `cookie=${JSON.stringify(response.cookie)} ops=${response.patch.length}`);
      return true;
    }

    counts.pulls++;
    c.pokePending = false;
    pushTrace(step, c.index, "pull", `ops=${response.patch.length}`);
    if (c.engine) {
      return applyEngineEntry(c, { type: "sync:pulled", response }, step);
    }
    c.store.applyPullResponse(response, now + c.clockOffsetMs);
    return true;
  };

  const doPush = (c: ClientNode, step: number, allowChaos: boolean): boolean => {
    if (!c.online) return false;
    const pending = c.store.pendingMutations();
    if (pending.length === 0) return false;

    const req = {
      protocolVersion: PROTOCOL_VERSION,
      schemaHash: schema.schemaHash,
      clientGroupId: c.store.clientGroupId,
      clientId: c.store.clientId,
      mutations: pending.map(({ id, name, input, timestamp }) => ({ id, name, input, timestamp })),
      cookie: c.store.cookie,
      scopes: c.store.scopes,
    };

    c.store.markInFlight(pending.map((m) => m.id));
    const response = server.push(req, { actor: c.actor, now });

    // Optional duplicate push delivery (verifies idempotency on the server!)
    if (allowChaos && rng.bool(duplicatePushRate)) {
      counts.duplicatePushes++;
      const dup = server.push(req, { actor: c.actor, now });
      if (dup.lastMutationId < response.lastMutationId) {
        problem ??= `Server idempotency violation on client ${c.index}: duplicate push regressed lastMutationId`;
        failingStep ??= step;
        return false;
      }
      pushTrace(step, c.index, "push_duplicate", `count=${pending.length} lastId=${dup.lastMutationId}`);
    }

    // Optional post-commit ACK drop: server committed, client NEVER hears back and must retry later!
    if (allowChaos && rng.bool(dropPushAckRate)) {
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

    if (c.engine) {
      return applyEngineEntry(c, { type: "sync:pushed", response }, step);
    }
    c.store.applyPushResponse(response, now + c.clockOffsetMs);
    return true;
  };

  const doUiAction = (c: ClientNode, step: number): boolean => {
    if (!c.engine) return false;
    let actionRan = false;
    const act = (name: string, input: any) => {
      actionRan = true;
      counts.actions++;
      pushTrace(step, c.index, "action", `${name}`);
      applyEngineEntry(c, { type: "action", name, input, by: "person" }, step);
    };
    const screen: Element[] = c.engine.render(act);
    const usable = controls(screen).filter(({ props }) => !props.disabled);
    if (usable.length === 0) return false;
    const el = rng.pick(usable);
    if (el.type === "Press") {
      el.props.onPress();
    } else if (el.type === "Choice") {
      el.props.onChange(rng.pick(optionsOf(el)).value);
    } else if (el.type === "Input") {
      if (el.props.onSubmit && rng.bool(0.3)) el.props.onSubmit();
      else el.props.onChange(rng.pick(values));
    }
    return actionRan;
  };

  const doDirectMutation = (c: ClientNode, step: number): boolean => {
    const names = Object.keys(schema.mutators);
    if (names.length === 0) return false;
    const existingIds: string[] = [];
    const views = c.store.collectionsView() as Record<string, { all(): readonly { id: string }[] }>;
    for (const col of Object.values(views)) {
      for (const row of col.all()) existingIds.push(row.id);
    }
    const tag = `${c.index}_${step}_${rng.int(10, 99)}`;
    const gen = options.generateMutation
      ? options.generateMutation({ clientIndex: c.index, clientId: c.store.clientId, step, store: c.store, rng })
      : (() => {
          const name = rng.pick(names);
          const shape: Shape = schema.mutators[name]!.input ?? {};
          const input: Record<string, any> = {};
          for (const [k, f] of Object.entries(shape)) input[k] = synthesizeInput(f, k, existingIds, rng, tag);
          return { name, input };
        })();
    if (!gen) return false;
    try {
      c.store.enqueue(gen.name, gen.input, now + c.clockOffsetMs, c.actor);
      counts.mutations++;
      pushTrace(step, c.index, "mutate", `${gen.name}`);
      return true;
    } catch {
      return false;
    }
  };

  const clients: ClientNode[] = [];

  try {
    // Boot all N clients and perform initial bootstrap pull (some may start partitioned later).
    for (let i = 0; i < clientCount; i++) {
      const c = createClient(i);
      clients.push(c);
      connectClientLive(c);
      doPull(c, 0, false);
    }

    // Main deterministic chaos loop.
    for (let step = 1; step <= totalSteps && !problem; step++) {
      now += rng.int(50, 500);
      const c = rng.pick(clients);
      const roll = rng.next();

      // 1. Dynamic ACL / permission flip (tests CVR revocations & historical grants mid-chaos)
      if (options.mutatePermissions && roll < 0.06) {
        options.mutatePermissions(rng, step);
        counts.aclFlips++;
        pushTrace(step, c.index, "acl_flip", "permissions changed");
        continue;
      }

      // 2. Crash & relaunch from durable storage snapshot (even while offline with pending outbox!)
      if (roll < 0.06 + crashRelaunchRate) {
        const wasOnline = c.online;
        const snap: Snapshot = c.engine
          ? c.engine.snapshot()
          : { state: {}, sync: c.store.snapshot(), presence: c.presence.snapshot() };
        // Real crash loses ephemeral presence & in-memory undo stacks; keeps confirmed + outbox + cookie + rejections + saved UI state!
        if (snap.sync) {
          delete snap.sync.undoStack;
          delete snap.sync.redoStack;
        }
        delete snap.presence;
        disconnectClientLive(c);
        const rebooted = createClient(c.index, snap);
        rebooted.online = wasOnline;
        rebooted.store.setTransportState({ online: wasOnline });
        clients[c.index] = rebooted;
        if (wasOnline) connectClientLive(rebooted);
        counts.crashRelaunches++;
        pushTrace(step, c.index, "crash_relaunch", `online=${wasOnline} pending=${rebooted.store.pendingMutations().length}`);
        continue;
      }

      // 3. Network partition or heal
      if (roll < 0.24) {
        if (c.online && rng.bool(partitionRate)) {
          c.online = false;
          disconnectClientLive(c);
          if (c.engine) applyEngineEntry(c, { type: "sync:status", online: false, syncing: false }, step);
          else c.store.setTransportState({ online: false, syncing: false });
          counts.partitions++;
          pushTrace(step, c.index, "partition", "went offline");
        } else if (!c.online) {
          c.online = true;
          if (c.engine) applyEngineEntry(c, { type: "sync:status", online: true }, step);
          else c.store.setTransportState({ online: true });
          connectClientLive(c);
          c.pokePending = true;
          counts.heals++;
          pushTrace(step, c.index, "heal", "back online");
        } else if (c.store.pendingMutations().length > 0 && rng.bool(0.6)) {
          doPush(c, step, true);
        } else {
          doPull(c, step, true);
        }
        continue;
      }

      // 4. Push or pull when online
      if (roll < 0.46 && c.online) {
        if (c.store.pendingMutations().length > 0 && rng.bool(0.6)) doPush(c, step, true);
        else doPull(c, step, true);
        continue;
      }

      // 5. Selective undo / redo
      if (roll < 0.54 && (c.store.status().canUndo || c.store.status().canRedo)) {
        if (c.store.status().canUndo && (!c.store.status().canRedo || rng.bool(0.7))) {
          c.store.undo(now + c.clockOffsetMs, c.actor);
          counts.undos++;
          pushTrace(step, c.index, "undo", "selective undo");
        } else if (c.store.status().canRedo) {
          c.store.redo(now + c.clockOffsetMs, c.actor);
          counts.redos++;
          pushTrace(step, c.index, "redo", "selective redo");
        }
        continue;
      }

      // 6. Ephemeral presence bursts (including deliberate out-of-order seqs!)
      if (roll < 0.62 && c.online && (schema.presence.cursors || Object.keys(schema.presence.state).length > 0)) {
        const delta = c.presence.setLocalCursor({ x: rng.int(0, 1000), y: rng.int(0, 700) }, now);
        if (delta) {
          const sk = scopeKeyOf(c.store.scopes);
          // Occasionally send a stale seq first to test monotonic filtering.
          if (delta.seq > 2 && rng.bool(0.25)) {
            server.updatePresence(sk, c.store.clientId, delta.seq - 2, { x: 0, y: 0 }, undefined, now);
          }
          server.updatePresence(sk, c.store.clientId, delta.seq, delta.cursor, undefined, now);
          counts.presenceFrames++;
          pushTrace(step, c.index, "presence", `seq=${delta.seq}`);
        }
        continue;
      }

      // 7. Timers (App mode)
      if (c.engine && roll < 0.68) {
        const timers = c.engine.timers();
        if (timers.length > 0) {
          const t = rng.pick(timers);
          now += t.every === "frame" ? FRAME_MS : t.every;
          counts.timers++;
          pushTrace(step, c.index, "timer", t.name);
          applyEngineEntry(c, { type: "timer", name: t.name }, step);
          continue;
        }
      }

      // 8. Drive UI action (App mode) or direct mutator (Schema mode)
      if (c.engine && !options.generateMutation) {
        if (!doUiAction(c, step) && c.online) doPull(c, step, true);
      } else {
        if (!doDirectMutation(c, step) && c.online) doPull(c, step, true);
      }
    }

    // ---- Heal all clients and settle until full convergence ----
    let converged = false;
    if (!problem) {
      for (const c of clients) {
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
            doPush(c, totalSteps, false);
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

      // Final clean pull pass so every client is guaranteed at the latest server version & ACLs.
      for (const c of clients) {
        if (!problem) doPull(c, totalSteps, false);
      }

      // Verify convergence invariants across all clients!
      if (!problem) {
        const rawServerData = server.data;
        converged = true;
        for (const c of clients) {
          if (c.store.pendingMutations().length > 0) {
            converged = false;
            problem = `Client ${c.index} still has ${c.store.pendingMutations().length} wedged outbox mutation(s) after heal`;
            break;
          }
          // Compute expected visible server slice for this client.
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
          // Also ensure view renders cleanly on converged state in App mode.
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

    return {
      ok: !problem && converged,
      seed,
      clients: clientCount,
      stepsExecuted: failingStep ?? totalSteps,
      converged,
      ...(problem && { problem }),
      ...(failingStep !== undefined && { failingStep }),
      counts,
      trace,
    };
  } finally {
    for (const c of clients) disconnectClientLive(c);
    if (ownsServer) server.stop();
  }
}
