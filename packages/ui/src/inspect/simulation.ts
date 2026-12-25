// Runs an app deterministically without a window, clock, or network:
// time advances on demand, and `SyncServer` runs push/pull/presence synchronously in memory.
import type { CursorPoint, LiveServerFrame, MutationResult, PushResponse } from "@doomed/protocol/sync";
import { createSyncServer, type SyncServer } from "@doomed/sync/server";
import { Engine, FRAME_MS, type Entry, type Outcome, type Snapshot } from "../engine";
import type { App, Element } from "../feature";
import { findLabeled, type Where } from "../screen";
import { optionValue, pointsOf, usable } from "./use";

export type Happening = DistributiveOmit<Entry, "at" | "seed">;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** When every simulated run starts. */
export const START = Date.UTC(2026, 0, 5, 9);

const scopeKeyOf = (scopes: Record<string, unknown> | null | undefined): string => (scopes ? JSON.stringify(scopes) : "default");

export interface SimulationEvents {
  seed(): number;
  onEntry?(entry: Entry): void;
  onOutcome?(outcome: Outcome): void;
  onPush?(mutationNames: string[]): void;
  onPull?(): void;
}

export class Simulation {
  readonly engine: Engine;
  readonly server: SyncServer | undefined;
  now = START;
  online = true;
  paused = false;
  /** Transient transport error injected by tests (does not drop outbox). */
  transientError: string | null = null;
  /** Next permanent rejection injected per mutator name: mutatorName -> { code, error }. */
  readonly nextRejections = new Map<string, { code: string; error: string }>();
  /** When each timer runs next, by its key. */
  readonly due = new Map<string, number>();

  private unsubscribeLive: (() => void) | undefined;
  private liveScopeKey: string | undefined;
  private pokePending = false;

  constructor(
    app: App<any>,
    server: SyncServer | undefined,
    private readonly events: SimulationEvents,
    from?: Snapshot,
    options: { online?: boolean; paused?: boolean; initialPresence?: Record<string, any>; device?: { clientGroupId: string; clientId: string } } = {},
  ) {
    this.engine = new Engine(app, from, true, true, options.device);
    this.server = server ?? (this.engine.syncSchema ? createSyncServer(this.engine.syncSchema) : undefined);
    this.online = options.online ?? true;
    this.paused = options.paused ?? false;

    if (this.engine.syncStore) {
      this.engine.syncStore.setTransportState({ online: this.online });
    }
    if (options.initialPresence && this.engine.presenceStore) {
      this.engine.presenceStore.setLocalState(options.initialPresence, this.now);
    }
    if (this.online && this.server && this.engine.syncStore) {
      this.connectLive();
    }
  }

  private currentScopeKey(): string {
    return scopeKeyOf(this.engine.syncStore?.scopes);
  }

  private connectLive(): void {
    if (!this.server || !this.engine.syncStore) return;
    this.disconnectLive(false);
    const scopeKey = this.currentScopeKey();
    const clientId = this.engine.syncStore.clientId;
    this.liveScopeKey = scopeKey;
    const peers = this.server.getPresenceSnapshot(scopeKey, clientId);
    if (peers.length > 0) {
      this.apply({ type: "presence:snapshot", peers });
    }
    this.unsubscribeLive = this.server.subscribe(scopeKey, clientId, (frame) => this.handleLiveFrame(frame));
    if (this.engine.presenceStore) {
      const local = this.engine.presenceStore.localPayload();
      this.server.updatePresence(scopeKey, clientId, local.seq, local.cursor, local.state, this.now);
    }
  }

  private disconnectLive(removeFromServer = true): void {
    this.unsubscribeLive?.();
    this.unsubscribeLive = undefined;
    if (removeFromServer && this.server && this.engine.syncStore && this.liveScopeKey) {
      this.server.removePresence(this.liveScopeKey, this.engine.syncStore.clientId);
    }
    this.liveScopeKey = undefined;
  }

  private handleLiveFrame(frame: LiveServerFrame): void {
    if (!this.online) return;
    if (frame.type === "poke") {
      this.pokePending = true;
      return;
    }
    if (frame.type === "presence:snapshot") {
      this.apply({ type: "presence:snapshot", peers: frame.peers });
      return;
    }
    if (frame.type === "presence:update") {
      this.apply({
        type: "presence:update",
        clientId: frame.clientId,
        seq: frame.seq,
        cursor: frame.cursor,
        state: frame.state,
        updatedAt: frame.updatedAt,
      });
      return;
    }
    if (frame.type === "presence:leave") {
      this.apply({ type: "presence:leave", clientId: frame.clientId });
    }
  }

  apply(happening: Happening): Outcome {
    const entry = { ...happening, at: this.now, seed: this.events.seed() } as Entry;
    this.events.onEntry?.(structuredClone(entry));
    const outcome = this.engine.apply(entry);
    this.updateDue();
    this.events.onOutcome?.(outcome);

    // Propagate immediate presence/scope/signOut side effects when online.
    const eff = outcome.syncEffect;
    if (eff.authChanged === null) {
      this.disconnectLive(true);
    } else if (eff.scopesChanged && this.online && this.server && this.engine.syncStore) {
      this.connectLive();
      this.pokePending = true;
    }
    if (eff.presenceChanged && this.online && this.server && this.engine.syncStore) {
      this.server.updatePresence(
        this.currentScopeKey(),
        this.engine.syncStore.clientId,
        eff.presenceChanged.seq,
        eff.presenceChanged.cursor,
        eff.presenceChanged.state,
        this.now,
      );
    }
    if (eff.pullRequested) this.pokePending = true;
    if (happening.type === "timer") this.engine.timerRan(happening.name);
    return outcome;
  }

  /** A timer's time starts when the state starts the timer, not when someone next waits. */
  private updateDue(): void {
    const timers = new Map(this.engine.timers().map(({ key, every }) => [key, every === "frame" ? FRAME_MS : every]));
    for (const key of this.due.keys()) if (!timers.has(key)) this.due.delete(key);
    for (const [key, every] of timers) if (!this.due.has(key)) this.due.set(key, this.now + every);
  }

  readonly act = (name: string, input: any): void => void this.apply({ type: "action", name, input, by: "person" });
  readonly widgetAct = (id: string, transition: string, input: any): void => void this.apply({ type: "widget", id, transition, input });

  screen(): Element[] {
    return this.engine.render(this.act, this.widgetAct);
  }

  /** Fires a transition on a `defineInteraction` widget instance by its full ID (e.g. `"combo-picker:fruit-select"`). */
  interact(id: string, transition: string, input: any = {}): void {
    this.screen();
    this.apply({ type: "widget", id, transition, input });
    this.settle();
  }

  /** Pushes pending outbox mutations to the simulated sync server. Returns true if a push ran. */
  push(): boolean {
    if (!this.online || !this.server || !this.engine.syncStore) return false;
    const store = this.engine.syncStore;
    const pending = store.pendingMutations();
    if (pending.length === 0) return false;
    if (this.transientError) {
      this.apply({ type: "sync:status", syncing: false, error: this.transientError });
      return false;
    }

    // Intercept any test-injected permanent rejections cleanly before hitting server mutators.
    const toServer: typeof pending = [];
    const preRejected: MutationResult[] = [];
    let maxProcessed = this.server.backend.getLastMutationId(store.clientId);
    for (const m of pending) {
      const injected = this.nextRejections.get(m.name);
      if (injected) {
        this.nextRejections.delete(m.name);
        this.server.backend.recordClientMutation(store.clientGroupId, store.clientId, m.id);
        maxProcessed = Math.max(maxProcessed, m.id);
        preRejected.push({ id: m.id, status: "rejected", code: injected.code, error: injected.error });
      } else {
        toServer.push(m);
      }
    }

    this.events.onPush?.(pending.map((m) => m.name));
    store.markInFlight(pending.map((m) => m.id));

    let response: PushResponse;
    if (toServer.length > 0) {
      const srvResp = this.server.push(
        {
          protocolVersion: 1,
          schemaHash: store.schema.schemaHash,
          clientGroupId: store.clientGroupId,
          clientId: store.clientId,
          mutations: toServer.map(({ id, name, input, timestamp }) => ({ id, name, input, timestamp })),
          cookie: store.cookie,
          scopes: store.scopes,
        },
        { now: this.now },
      );
      response = {
        lastMutationId: Math.max(maxProcessed, srvResp.lastMutationId),
        results: [...preRejected, ...srvResp.results].sort((a, b) => a.id - b.id),
        pull: srvResp.pull,
      };
    } else {
      response = { lastMutationId: maxProcessed, results: preRejected };
    }

    this.apply({ type: "sync:pushed", response });
    if (response.pull) this.pokePending = false;
    return true;
  }

  /** Pulls confirmed delta patches from the simulated sync server. */
  pull(): boolean {
    if (!this.online || !this.server || !this.engine.syncStore) return false;
    if (this.transientError) {
      this.apply({ type: "sync:status", syncing: false, error: this.transientError });
      return false;
    }
    const store = this.engine.syncStore;
    this.events.onPull?.();
    const response = this.server.pull({
      protocolVersion: 1,
      schemaHash: store.schema.schemaHash,
      clientGroupId: store.clientGroupId,
      clientId: store.clientId,
      cookie: store.cookie,
      scopes: store.scopes,
    });
    this.pokePending = false;
    this.apply({ type: "sync:pulled", response });
    return true;
  }

  /** Flushes pending pushes and pulls until converged (when online and not paused). */
  settle(): void {
    if (!this.online || this.paused || !this.server || !this.engine.syncStore) return;
    if (this.transientError) return;
    const store = this.engine.syncStore;
    for (let guard = 0; guard < 50; guard++) {
      let didWork = false;
      if (!store.bootstrapped || this.pokePending) {
        if (this.pull()) didWork = true;
      }
      if (store.pendingMutations().length > 0) {
        if (this.push()) didWork = true;
        if (store.pendingMutations().length > 0) {
          if (this.pull()) didWork = true;
        }
      }
      if (!didWork) return;
    }
    throw new Error("Sync settle loop exceeded 50 rounds");
  }

  setOffline(): void {
    if (!this.online) return;
    this.online = false;
    this.disconnectLive(true);
    if (this.engine.syncStore) this.apply({ type: "sync:status", online: false, syncing: false });
  }

  setOnline(): void {
    if (this.online) return;
    this.online = true;
    if (this.engine.syncStore) this.apply({ type: "sync:status", online: true });
    this.connectLive();
    this.pokePending = true;
    this.settle();
  }

  movePointer(x: number, y: number, extra: Partial<Omit<CursorPoint, "x" | "y">> = {}): void {
    if (!this.engine.presenceStore) throw new Error("This app has no presence schema");
    const cursor: CursorPoint = { x, y, ...extra };
    const delta = this.engine.presenceStore.setLocalCursor(cursor, this.now);
    if (delta && this.online && this.server && this.engine.syncStore) {
      this.server.updatePresence(this.currentScopeKey(), this.engine.syncStore.clientId, delta.seq, delta.cursor, undefined, this.now);
    }
  }

  leavePointer(): void {
    if (!this.engine.presenceStore) return;
    const delta = this.engine.presenceStore.setLocalCursor(null, this.now);
    if (delta && this.online && this.server && this.engine.syncStore) {
      this.server.updatePresence(this.currentScopeKey(), this.engine.syncStore.clientId, delta.seq, null, undefined, this.now);
    }
  }

  setPresence(partial: Record<string, any>): void {
    if (!this.engine.presenceStore) throw new Error("This app has no presence schema");
    const delta = this.engine.presenceStore.setLocalState(partial, this.now);
    if (delta && this.online && this.server && this.engine.syncStore) {
      this.server.updatePresence(this.currentScopeKey(), this.engine.syncStore.clientId, delta.seq, undefined, delta.state, this.now);
    }
  }

  disconnect(): void {
    this.disconnectLive(true);
    this.online = false;
    if (this.engine.syncStore) this.apply({ type: "sync:status", online: false, syncing: false });
  }

  wait(ms: number): void {
    const end = this.now + ms;
    this.updateDue();
    for (;;) {
      const next = [...this.due].sort(([, a], [, b]) => a - b)[0];
      if (!next || next[1] > end) break;
      this.now = Math.max(this.now, next[1]);
      this.due.delete(next[0]);
      this.apply({ type: "timer", name: next[0] });
      this.settle();
    }
    this.now = end;
  }

  /** Time passes while the computer is asleep. Each timer then runs once, late. */
  sleep(ms: number): void {
    this.now += ms;
    this.due.clear();
    for (const { name } of this.engine.timers()) {
      this.apply({ type: "timer", name });
      this.settle();
    }
  }

  find(label: string, where?: Where): Element {
    return findLabeled(this.screen(), label, where);
  }

  /** Does what a person can do, so not with something that is disabled. */
  use(label: string, type: "Press" | "Input" | "TextArea" | "Choice" | "Link", run: (props: any) => void, where: Where = {}): void {
    usable(this.find(label, { ...where, type }), run);
    this.settle();
  }

  /** Fires a global keyboard shortcut (e.g. `"mod+k"`). Returns true if a feature handled it. */
  shortcut(combo: string): boolean {
    const handled = this.engine.handleShortcut(combo, this.act);
    if (handled) this.settle();
    return handled;
  }

  choose(label: string, option: string, where: Where = {}): void {
    const value = optionValue(this.find(label, { ...where, type: "Choice" }), option);
    this.use(label, "Choice", (props) => props.onChange(value), where);
  }

  /** Draws lines, each from point to point. Every x is followed by its y. */
  draw(label: string, lines: number[][], where: Where = {}): void {
    for (const { point, isFirst } of pointsOf(lines)) {
      usable(this.find(label, { ...where, type: "Canvas" }), (props) => (isFirst ? props.onStart : props.onMove)?.(point));
    }
    this.settle();
  }
}
