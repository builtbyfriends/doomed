// Runs an app's features, synced collections, optimistic mutators, and ephemeral presence.
// Everything that happens is an Entry, and the same entries always produce the exact same state.
import { PresenceStore, type PresenceSnapshot } from "../sync/presence";
import type {
  AuthCredentials,
  CursorPoint,
  MutationRejection,
  PeerPresence,
  PersistedSyncData,
  PullResponse,
  PushResponse,
} from "../sync/protocol";
import { deterministicUid, type SyncSchema } from "../sync/schema";
import { SyncStore, type EnqueueDelta, type PullCommitInfo, type StoreSnapshot } from "../sync/store";
import type { InteractionDefinition, InteractionInfo } from "./kit/behaviors";
import { Backdrop } from "./backdrop";
import { Components } from "./components";
import type { App, Element, Feature, Node, UiControls } from "./feature";
import { carryShape, deepEquals, firstValues, shapeProblem, type Shape } from "./fields";
import { readOnly, Recorder, unwrap } from "./inspect/recorder";
import { reuse } from "./reuse";

export { deepEquals };

export type Entry = (
  | { type: "action"; name: string; input?: any; by: string }
  | { type: "widget"; id: string; transition: string; input?: any }
  | { type: "timer"; name: string }
  | { type: "set"; name: string; value: any }
  | { type: "sync:pushed"; response: PushResponse }
  | { type: "sync:pulled"; response: PullResponse }
  | { type: "sync:status"; online?: boolean; syncing?: boolean; authRequired?: boolean; error?: string | null }
  | { type: "presence:snapshot"; peers: PeerPresence[] }
  | { type: "presence:update"; clientId: string; seq: number; cursor?: CursorPoint | null; state?: Record<string, any>; updatedAt: number }
  | { type: "presence:leave"; clientId: string }
) & { at: number; seed: number };

/** Side effects produced by a pure deterministic `Engine.apply(entry)` for storage & transport hosts. */
export interface SyncEffect {
  enqueued: EnqueueDelta[];
  pullCommit?: PullCommitInfo;
  pullRequested?: boolean;
  retryRequested?: boolean;
  dismissedRejections: number[];
  /** `undefined` = unchanged, `null` = signOut(), object = setAuth(). */
  authChanged?: AuthCredentials | null;
  scopesChanged?: { scopes: Record<string, unknown> | null; hash: string | null };
  presenceChanged?: { seq: number; cursor?: CursorPoint | null; state?: Record<string, any> };
  /** True when an incoming remote presence update only moved a cursor (skip full JSX relayout). */
  cursorOnly?: boolean;
}

/** What an entry did. */
export interface Outcome {
  number: number;
  entry: Entry;
  label: string;
  changes: string[];
  syncEffect: SyncEffect;
  failedChecks: string[];
  error?: string;
  /** Why the entry had no effect. */
  ignored?: string;
}

/** Everything that the engine knows, as plain data. Live updates and replays continue from it. */
export interface Snapshot {
  state: Record<string, any>;
  widgets?: Record<string, Record<string, any>>;
  sync?: StoreSnapshot;
  presence?: PresenceSnapshot;
}

type Call = (name: string, input: any) => void;
type WidgetCall = (id: string, transition: string, input: any) => void;

interface WidgetExpandHost {
  prepare(
    id: string,
    name: string,
    definition: InteractionDefinition<any, any, any>,
    label?: string,
  ): { state: any; send: Record<string, (input?: any) => void>; version: number };
  /** The props that its view got. Their functions always call the newest ones. */
  got(id: string, props: any): void;
}

/** What the view of a feature returned, and what it was made from. */
interface View {
  from: any[];
  /** A feature inside it is still an element of its own, because it can change without this one. */
  elements: Element[];
  components: Components;
}

/** Timers of interactions are named `widget:<id>#<timer>`. */
const WIDGET_TIMER = "widget:";
const splitWidgetTimer = (name: string): [id: string, timer: string] => {
  const at = name.lastIndexOf("#");
  return [name.slice(WIDGET_TIMER.length, at), name.slice(at + 1)];
};

/** Simulated step for a `"frame"` timer when there is no display. */
export const FRAME_MS = 16;

export function short(value: any, max = 60): string {
  if (value === undefined) return "nothing";
  const json = JSON.stringify(value);
  if (Array.isArray(value) && json.length > max) return `[${value.length} items]`;
  return json.length > max ? `${json.slice(0, max - 1)}…` : json;
}

const noActions = (what: string) => () => {
  throw new Error(`${what} can't run actions`);
};

function mustNotWait(result: any, name: string): void {
  if (typeof result?.then === "function") throw new Error(`${name} is async. App code can't wait. Use a sync mutator instead`);
}

function resolveSyncSchema(app: App<any>): SyncSchema<any, any, any> | undefined {
  let schema = app.sync;
  for (const { feature, definition } of app.features) {
    if (!definition.sync) continue;
    if (!schema) schema = definition.sync;
    else if (schema !== definition.sync && schema.schemaHash !== definition.sync.schemaHash) {
      throw new Error(`Feature "${feature}" declares a different sync schema than the app`);
    }
  }
  return schema;
}

/** Redacts fields declared with `secret()` from a plain object before logging or writing to disk. */
export function redactShapeValues(shape: Shape | undefined, value: any): any {
  if (!shape || typeof value !== "object" || value === null) return value;
  let changed = false;
  const out: Record<string, any> = { ...value };
  for (const [key, field] of Object.entries(shape)) {
    if (field?.secure && out[key]) {
      out[key] = "[redacted]";
      changed = true;
    }
  }
  return changed ? out : value;
}

/** Returns a privacy-safe copy of `entry` with any `secret()` action inputs or state values redacted. */
export function redactEntry(app: App<any>, entry: Entry): Entry {
  if (entry.type === "action") {
    const [fname, aname] = entry.name.split(".");
    const feature = app.features.find((f) => f.feature === fname);
    const inputShape = aname ? feature?.definition.actions?.[aname]?.input : undefined;
    const redacted = redactShapeValues(inputShape, entry.input);
    return redacted === entry.input ? entry : { ...entry, input: redacted };
  }
  if (entry.type === "set") {
    const feature = app.features.find((f) => f.feature === entry.name);
    const redacted = redactShapeValues(feature?.definition.state, entry.value);
    return redacted === entry.value ? entry : { ...entry, value: redacted };
  }
  return entry;
}

export class Engine {
  readonly state: Record<string, any> = {};
  readonly log: Outcome[] = [];
  readonly syncSchema: SyncSchema<any, any, any> | undefined;
  readonly syncStore: SyncStore | undefined;
  readonly presenceStore: PresenceStore | undefined;

  private steps = 0;
  private readonly features = new Map<string, Feature>();
  private readonly checkedFeatures: Feature[] = [];
  private readonly rejectionListeners: Feature[] = [];
  /** How many times the state of each feature changed. */
  private readonly stateChanges = new Map<string, number>();
  private readonly views = new Map<string, View>();
  private screen: Element[] = [];
  /** The components outside of all features. */
  private readonly components = new Components();
  /** Elements without a feature in them. */
  private readonly complete = new WeakSet<Element>();
  private lastCall: Call | undefined;
  private lastWidgetCall: WidgetCall | undefined;
  private readonly noopCall: Call = () => {};
  private readonly defaultWidgetCall: WidgetCall = (id, transition, input) => {
    this.apply({ type: "widget", id, transition, input, at: Date.now(), seed: 1 });
  };
  /** Serializable keyed session state for `defineInteraction` widgets (zero hooks, instant replay). */
  private readonly widgets: Record<string, Record<string, any>> = {};
  private readonly widgetProps = new Map<string, any>();
  private readonly widgetDefs = new Map<string, InteractionDefinition<any, any, any>>();
  private readonly widgetMeta = new Map<string, { id: string; name: string; label?: string; description?: string }>();
  private readonly widgetChanges = new Map<string, number>();
  private widgetVersion = 0;
  /** Cached `db` facade combining collections + `sync` + `presence`. */
  private cachedDb: Record<string, any> | undefined;
  private cachedDbStamp = "";

  constructor(
    readonly app: App<any>,
    from?: Snapshot,
    /** For tests and commands. An app that runs for days would fill memory with it. */
    private readonly keepsLog = true,
    /** Whether each step describes its changes. Only tests, commands and agents read them. */
    private readonly describes = keepsLog,
    /** Optional durable data loaded from SQLite/IndexedDB on cold startup. */
    persistedSync?: PersistedSyncData,
  ) {
    for (const feature of app.features) {
      if (this.features.has(feature.feature)) throw new Error(`Two features are named "${feature.feature}"`);
      this.features.set(feature.feature, feature);
      if (feature.definition.checks && Object.keys(feature.definition.checks).length > 0) this.checkedFeatures.push(feature);
      if (feature.definition.onRejected) this.rejectionListeners.push(feature);
      this.state[feature.feature] = firstValues(feature.definition.state);
    }
    for (const { feature, definition } of app.features) {
      for (const [as, used] of Object.entries<Feature>(definition.uses ?? {})) {
        if (!this.features.has(used.feature)) throw new Error(`${feature} uses ${as}, but ${as} isn't in the app's features list`);
      }
    }

    if (from) {
      this.continueStateFrom(structuredClone(from.state));
      if (from.widgets) Object.assign(this.widgets, structuredClone(from.widgets));
    }

    this.syncSchema = resolveSyncSchema(app);
    if (this.syncSchema) {
      const storeInit = from?.sync ? structuredClone(from.sync) : persistedSync;
      this.syncStore = new SyncStore(this.syncSchema, storeInit);
      this.presenceStore = new PresenceStore(this.syncSchema.presence.state, this.syncStore.clientId, from?.presence);
      if (app.scope) {
        const initialScope = this.computeScope();
        this.syncStore.setScopes(initialScope);
      }
    }
  }

  /** Complete engine snapshot for hot-swapping an open app or time-traveling in replay. */
  snapshot(): Snapshot {
    const hasWidgets = Object.keys(this.widgets).length > 0;
    return {
      state: structuredClone(this.state),
      ...(hasWidgets && { widgets: structuredClone(this.widgets) }),
      ...(this.syncStore && { sync: this.syncStore.snapshot() }),
      ...(this.presenceStore && { presence: this.presenceStore.snapshot() }),
    };
  }

  /** Serializable state snapshot for a `defineInteraction` widget instance (e.g. `"combo-picker:fruit-select"`). */
  widgetState(id: string): Record<string, any> | undefined {
    const raw = this.widgets[id];
    return raw ? structuredClone(raw) : undefined;
  }

  /** Semantic ⟨S, T, M⟩ descriptors for every active `defineInteraction` widget on the screen. */
  interactions(): InteractionInfo[] {
    const out: InteractionInfo[] = [];
    for (const [id, meta] of this.widgetMeta) {
      const def = this.widgetDefs.get(id);
      if (!def) continue;
      out.push({
        id,
        name: meta.name,
        ...(meta.label && { label: meta.label }),
        ...(meta.description && { description: meta.description }),
        state: structuredClone(this.widgets[id] ?? {}),
        transitions: Object.keys(def.transitions),
      });
    }
    return out;
  }

  /** Lightweight feature-state snapshot persisted alongside SQLite/IDB sync tables. */
  savedState(): Record<string, any> {
    return structuredClone(this.state);
  }

  /** Convenience helper for tests/CLI to inspect full sync+presence view. */
  db(): Record<string, any> {
    if (!this.syncStore || !this.presenceStore) return {};
    const stamp = `${this.syncStore.versionStamp().join(",")}|${this.presenceStore.stateVersion}:${this.presenceStore.cursorVersion}`;
    if (this.cachedDb && this.cachedDbStamp === stamp) return this.cachedDb;
    this.cachedDb = Object.freeze({
      ...this.syncStore.collectionsView(),
      sync: this.syncStore.status(),
      presence: this.presenceStore.view(),
    });
    this.cachedDbStamp = stamp;
    return this.cachedDb;
  }

  /** Whether any pending outbox mutations await confirmation. */
  get pendingCount(): number {
    return this.syncStore?.pendingMutations().length ?? 0;
  }

  private continueStateFrom(saved: Record<string, any>): void {
    for (const { feature, definition } of this.app.features) {
      const name = [feature, definition.was ?? []].flat().find((n) => n in saved);
      this.state[feature] = carryShape(definition.state, name ? saved[name] : undefined, feature);
    }
  }

  private find(name: string): [feature: Feature, part: string] {
    const [first, part = ""] = name.split(".") as [string, string?];
    const feature = this.features.get(first);
    if (!feature) throw new Error(`There is no feature "${first}". Features: ${[...this.features.keys()].join(", ")}`);
    return [feature, part];
  }

  /** What views get. An object is the same one until something in it changes, so that a component can tell from its props. */
  private readonly readable = new WeakMap<object, any>();
  private readableState = (feature: Feature) => readOnly(this.state[feature.feature], "State", this.readable);
  private uiControls: UiControls = DEFAULT_UI_CONTROLS;

  /** Connects platform runtime UI helpers (clipboard, safe URL opening, runtime theme toggle, programmatic focus). */
  setUi(controls: UiControls): void {
    this.uiControls = controls;
  }

  /** Dispatches a normalized keyboard shortcut (e.g. `"mod+k"`, `"mod+shift+z"`) across registered features. */
  handleShortcut(combo: string, call: Call, _meta?: { at?: number; seed?: number }): boolean {
    const target = normalizeShortcut(combo);
    if (!target) return false;
    for (const feature of this.features.values()) {
      const shortcuts = feature.definition.shortcuts;
      if (!shortcuts) continue;
      for (const [spec, handler] of Object.entries<any>(shortcuts)) {
        if (normalizeShortcut(spec) !== target) continue;
        const db = feature.definition.sync ? this.db() : {};
        handler(this.readableState(feature), this.calls(feature, call), db, this.uses(feature, call));
        return true;
      }
    }
    return false;
  }

  private readonly callers = new WeakMap<Call, Map<string, Record<string, (input?: any) => void>>>();
  private calls({ feature, definition }: Feature, call: Call): Record<string, (input?: any) => void> {
    let callers = this.callers.get(call);
    if (!callers) this.callers.set(call, (callers = new Map()));
    let calls = callers.get(feature);
    if (!calls) {
      calls = Object.fromEntries(Object.keys(definition.actions).map((action) => [action, (input) => call(`${feature}.${action}`, input ?? {})]));
      callers.set(feature, calls);
    }
    return calls;
  }

  private uses(feature: Feature, call: Call): any {
    const map: Record<string, any> = Object.fromEntries(
      Object.entries<Feature>(feature.definition.uses ?? {}).map(([as, used]) => [
        as,
        {
          state: this.readableState(used),
          actions: this.calls(used, call),
        },
      ]),
    );
    if ((feature.definition as any).__readsAllState) {
      map.__allState = Object.fromEntries(
        [...this.features.entries()].map(([name, f]) => [name, this.readableState(f)]),
      );
    }
    return map;
  }

  private computeScope(): Record<string, unknown> | null {
    if (!this.app.scope) return null;
    const map: Record<string, { state: any }> = {};
    for (const [name, feature] of this.features) map[name] = { state: this.readableState(feature) };
    const result = unwrap(this.app.scope(map));
    return result === null || result === undefined ? null : (result as Record<string, unknown>);
  }

  apply(entry: Entry): Outcome {
    const syncEffect: SyncEffect = { enqueued: [], dismissedRejections: [] };
    const outcome: Outcome = { number: ++this.steps, entry, label: "", changes: [], syncEffect, failedChecks: [] };
    const changes = new Recorder();
    const random = randomFrom(entry.seed);
    let uidSeq = 0;
    const uid = () => deterministicUid(entry.at, entry.seed, uidSeq++);

    const syncControls = {
      pull: () => {
        syncEffect.pullRequested = true;
      },
      retry: () => {
        syncEffect.retryRequested = true;
      },
      dismissRejection: (mutationId: number) => {
        if (this.syncStore?.dismissRejection(mutationId)) {
          syncEffect.dismissedRejections.push(mutationId);
        }
      },
      undo: () => (this.syncStore ? this.syncStore.undo(entry.at) : false),
      redo: () => (this.syncStore ? this.syncStore.redo(entry.at) : false),
      clearHistory: () => {
        this.syncStore?.clearHistory();
      },
      setAuth: (credentials: AuthCredentials) => {
        if (!credentials || typeof credentials.token !== "string") throw new Error("sync.setAuth requires { token: string }");
        syncEffect.authChanged = { token: credentials.token, ...(credentials.refreshToken && { refreshToken: credentials.refreshToken }) };
        this.syncStore?.setTransportState({ authRequired: false, error: null });
      },
      signOut: () => {
        this.syncStore?.clearAll();
        this.presenceStore?.clearPeers();
        syncEffect.authChanged = null;
      },
    };

    const presenceControls = {
      set: (partial: Record<string, any>) => {
        if (!this.presenceStore) throw new Error("This app has no sync schema with presence");
        const delta = this.presenceStore.setLocalState(partial, entry.at);
        if (delta) {
          syncEffect.presenceChanged = {
            seq: delta.seq,
            ...(syncEffect.presenceChanged?.cursor !== undefined && { cursor: syncEffect.presenceChanged.cursor }),
            state: delta.state,
          };
        }
      },
      setCursor: (cursor: CursorPoint | null) => {
        if (!this.presenceStore) throw new Error("This app has no sync schema with presence");
        const delta = this.presenceStore.setLocalCursor(cursor, entry.at);
        if (delta) {
          syncEffect.presenceChanged = {
            seq: delta.seq,
            cursor: delta.cursor,
            ...(syncEffect.presenceChanged?.state !== undefined && { state: syncEffect.presenceChanged.state }),
          };
        }
      },
    };

    const mutateProxy = this.syncStore
      ? Object.fromEntries(
          Object.keys(this.syncSchema!.mutators).map((mutatorName) => [
            mutatorName,
            (input: any = {}) => {
              this.syncStore!.enqueue(mutatorName, input, entry.at);
            },
          ]),
        )
      : {};

    const context = (feature: Feature) => ({
      now: entry.at,
      random,
      uid,
      db: feature.definition.sync ? this.db() : {},
      mutate: feature.definition.sync ? mutateProxy : {},
      sync: syncControls,
      presence: presenceControls,
      ui: this.uiControls,
      uses: this.uses(feature, run),
    });

    const stateOf = (feature: Feature) => changes.record(this.state[feature.feature], feature.feature);

    const run: Call = (name, given) => {
      const [feature, action] = this.find(name);
      const definition = feature.definition.actions[action];
      if (!definition) {
        throw new Error(`${feature.feature} has no action "${action}". Actions: ${Object.keys(feature.definition.actions).join(", ")}`);
      }
      const input = unwrap(given);
      const wrong = shapeProblem((definition.input as any) ?? {}, input, `${name} input`);
      if (wrong) throw new Error(wrong);
      mustNotWait(definition.run(stateOf(feature), input, context(feature)), name);
    };

    /** Runs app code atomically: if it throws or leaves invalid state, state AND optimistic mutations roll back together. */
    const attempt = (body: () => void, what = "") => {
      const before = changes.mark();
      const prevPresence = this.presenceStore?.snapshot();
      this.syncStore?.beginTransaction();
      try {
        body();
        for (const name of changes.changedSince(before)) {
          const wrong = shapeProblem(this.features.get(name)!.definition.state, this.state[name], name);
          if (wrong) throw new Error(wrong);
        }
        const deltas = this.syncStore?.commitTransaction() ?? [];
        if (deltas.length > 0) {
          syncEffect.enqueued.push(...deltas);
          if (this.describes) {
            for (const d of deltas) outcome.changes.push(`${d.kind} ${d.mutation.name}#${d.mutation.id} ${short(d.mutation.input, 80)}`);
          }
        }
      } catch (error) {
        changes.undoTo(before);
        this.syncStore?.rollbackTransaction();
        if (prevPresence && this.presenceStore) {
          this.presenceStore.applySnapshot(prevPresence.peers);
          // Restore local presence state if mutated before throwing
          if (syncEffect.presenceChanged) {
            this.presenceStore.setLocalState(prevPresence.self.state, prevPresence.self.updatedAt);
            this.presenceStore.setLocalCursor(prevPresence.self.cursor, prevPresence.self.updatedAt);
            syncEffect.presenceChanged = undefined;
          }
        }
        outcome.error = `${what}${error instanceof Error ? error.message : error} (state unchanged)`;
      }
    };

    switch (entry.type) {
      case "action": {
        const input = entry.input ?? {};
        const [fname, aname] = entry.name.split(".");
        const inputShape = aname ? this.features.get(fname ?? "")?.definition.actions?.[aname]?.input : undefined;
        const shownInput = redactShapeValues(inputShape, input);
        outcome.label = [entry.name, Object.keys(shownInput).length > 0 && short(shownInput, 100), entry.by !== "person" && `(${entry.by})`].filter(Boolean).join(" ");
        attempt(() => run(entry.name, input));
        break;
      }
      case "widget": {
        const input = entry.input ?? {};
        outcome.label = `widget ${entry.id}.${entry.transition}`;
        if (!this.widgetDefs.has(entry.id)) {
          this.render(this.lastCall ?? this.noopCall, this.lastWidgetCall);
        }
        const def = this.widgetDefs.get(entry.id);
        if (!def) {
          outcome.ignored = `no interaction widget "${entry.id}"`;
          break;
        }
        const fn = def.transitions[entry.transition];
        if (!fn) {
          outcome.error = `Interaction "${entry.id}" has no transition "${entry.transition}". Transitions: ${Object.keys(def.transitions).join(", ")}`;
          break;
        }
        const current = (this.widgets[entry.id] ??= firstValues(def.state));
        const prevClone = structuredClone(current);
        try {
          mustNotWait(fn(current, unwrap(input), { now: entry.at, random, ui: this.uiControls }), `${entry.id}.${entry.transition}`);
          const wrong = shapeProblem(def.state, current, entry.id);
          if (wrong) throw new Error(wrong);
          this.readable.delete(current);
          this.widgetVersion++;
          this.widgetChanges.set(entry.id, (this.widgetChanges.get(entry.id) ?? 0) + 1);
          if (this.describes) outcome.changes.push(`${entry.id}.${entry.transition}`);
        } catch (error) {
          this.widgets[entry.id] = prevClone;
          outcome.error = `${error instanceof Error ? error.message : error} (state unchanged)`;
        }
        break;
      }
      case "timer": {
        outcome.label = `timer ${entry.name}`;
        if (entry.name.startsWith(WIDGET_TIMER)) {
          const [id, part] = splitWidgetTimer(entry.name);
          const transition = this.widgetDefs.get(id)?.timers?.[part]?.send;
          if (!transition) outcome.ignored = "this version has no such timer";
          else {
            const inner = this.apply({ type: "widget", id, transition: String(transition), input: {}, at: entry.at, seed: entry.seed });
            return { ...inner, entry, label: outcome.label };
          }
          break;
        }
        const [name, part] = entry.name.split(".") as [string, string];
        const feature = this.features.get(name);
        const timer = feature?.definition.timers?.[part];
        if (feature && timer) attempt(() => mustNotWait(timer.run(stateOf(feature), context(feature)), entry.name));
        else outcome.ignored = "this version has no such timer";
        break;
      }
      case "set":
        outcome.label = `set ${entry.name}`;
        attempt(() => Object.assign(stateOf(this.find(entry.name)[0]), entry.value));
        break;
      case "sync:pushed": {
        outcome.label = `sync push ack (lastMutationId=${entry.response.lastMutationId})`;
        if (!this.syncStore) {
          outcome.ignored = "this app has no sync schema";
          break;
        }
        try {
          const { rejected, pullCommit } = this.syncStore.applyPushResponse(entry.response, entry.at);
          if (pullCommit) {
            syncEffect.pullCommit = pullCommit;
            if (this.describes && pullCommit.changedCollections.length > 0) {
              outcome.changes.push(`synced: ${pullCommit.changedCollections.join(", ")}`);
            }
          }
          for (const rejection of rejected) {
            if (this.describes) outcome.changes.push(`rejected ${rejection.name}#${rejection.mutationId}: ${rejection.error}`);
            for (const feature of this.rejectionListeners) {
              attempt(() => mustNotWait(feature.definition.onRejected!(stateOf(feature), rejection, context(feature)), `${feature.feature} onRejected`), `${feature.feature} onRejected: `);
            }
          }
        } catch (error) {
          outcome.error = error instanceof Error ? error.message : String(error);
        }
        break;
      }
      case "sync:pulled": {
        outcome.label = `sync pull (${entry.response.patch.length} ops, cookie=${short(entry.response.cookie, 30)})`;
        if (!this.syncStore) {
          outcome.ignored = "this app has no sync schema";
          break;
        }
        try {
          const pullCommit = this.syncStore.applyPullResponse(entry.response, entry.at);
          syncEffect.pullCommit = pullCommit;
          if (this.describes) {
            if (pullCommit.changedCollections.length > 0) outcome.changes.push(`synced: ${pullCommit.changedCollections.join(", ")}`);
            if (pullCommit.prunedMutationIds.length > 0) outcome.changes.push(`confirmed mutations: ${pullCommit.prunedMutationIds.join(", ")}`);
          }
        } catch (error) {
          outcome.error = error instanceof Error ? error.message : String(error);
        }
        break;
      }
      case "sync:status": {
        const parts = [
          entry.online !== undefined && (entry.online ? "online" : "offline"),
          entry.syncing !== undefined && (entry.syncing ? "syncing" : "idle"),
          entry.authRequired && "auth_required",
          entry.error && `error=${short(entry.error, 40)}`,
        ].filter(Boolean);
        outcome.label = `sync status ${parts.join(" ") || "update"}`;
        if (!this.syncStore) {
          outcome.ignored = "this app has no sync schema";
          break;
        }
        this.syncStore.setTransportState({
          online: entry.online,
          syncing: entry.syncing,
          authRequired: entry.authRequired,
          error: entry.error,
        });
        if (entry.online === false) this.presenceStore?.clearPeers();
        break;
      }
      case "presence:snapshot": {
        outcome.label = `presence snapshot (${entry.peers.length} peers)`;
        if (!this.presenceStore) {
          outcome.ignored = "this app has no presence";
          break;
        }
        this.presenceStore.applySnapshot(entry.peers);
        break;
      }
      case "presence:update": {
        outcome.label = `presence ${entry.clientId} #${entry.seq}`;
        if (!this.presenceStore) {
          outcome.ignored = "this app has no presence";
          break;
        }
        const res = this.presenceStore.applyRemoteUpdate(entry.clientId, entry.seq, entry.cursor, entry.state, entry.updatedAt);
        if (!res.applied) outcome.ignored = "stale or own presence frame";
        else if (!res.stateChanged && res.cursorChanged) syncEffect.cursorOnly = true;
        break;
      }
      case "presence:leave": {
        outcome.label = `presence leave ${entry.clientId}`;
        if (!this.presenceStore) {
          outcome.ignored = "this app has no presence";
          break;
        }
        if (!this.presenceStore.applyRemoteLeave(entry.clientId)) outcome.ignored = "unknown peer";
        break;
      }
    }

    // Recompute declarative sync scopes if feature state changed.
    if (this.syncStore && this.app.scope) {
      const nextScope = this.computeScope();
      if (this.syncStore.setScopes(nextScope)) {
        syncEffect.scopesChanged = { scopes: this.syncStore.scopes, hash: this.syncStore.scopesHash };
      }
    }

    for (const object of changes.changedObjects()) this.readable.delete(object);
    for (const name of changes.changedSince(0)) this.stateChanges.set(name, (this.stateChanges.get(name) ?? 0) + 1);
    if (this.describes) {
      const secretPaths = new Set<string>();
      for (const [fname, feature] of this.features) {
        for (const [key, field] of Object.entries<any>(feature.definition.state ?? {})) {
          if (field?.secure) secretPaths.add(`${fname}.${key}`);
        }
      }
      const rawChanges = changes.describe(short);
      outcome.changes.push(
        ...(secretPaths.size === 0
          ? rawChanges
          : rawChanges.map((line) => {
              const colon = line.indexOf(":");
              const p = colon > 0 ? line.slice(0, colon) : "";
              return secretPaths.has(p) ? `${p}: [redacted]` : line;
            })),
      );
    }
    outcome.failedChecks = syncEffect.cursorOnly ? [] : this.failedChecks();
    if (this.keepsLog) this.log.push(outcome);
    return outcome;
  }

  private failedChecks(): string[] {
    if (this.checkedFeatures.length === 0) return [];
    const failed: string[] = [];
    for (const feature of this.checkedFeatures) {
      for (const [name, check] of Object.entries<any>(feature.definition.checks!)) {
        try {
          const db = feature.definition.sync ? this.db() : {};
          if (!check(this.readableState(feature), db, this.uses(feature, noActions("A check")))) {
            failed.push(`${feature.feature}: ${name}`);
          }
        } catch (error) {
          failed.push(`${feature.feature}: ${name}: ${error instanceof Error ? error.message : error}`);
        }
      }
    }
    return failed;
  }

  /**
   * Call it after a timer ran live. It lets the timer of an interaction call the functions in its props.
   * What they do gets entries of its own, so a replay must not call it.
   */
  timerRan(name: string): void {
    if (!name.startsWith(WIDGET_TIMER)) return;
    const [id, part] = splitWidgetTimer(name);
    const tell = this.widgetDefs.get(id)?.timers?.[part]?.tell;
    if (!tell) return;
    // Another timer can have run since the last render, and its functions would then have an old state.
    this.render(this.lastCall ?? this.noopCall, this.lastWidgetCall);
    const state = this.widgets[id];
    const props = this.widgetProps.get(id);
    if (state && props) tell(readOnly(state, "WidgetState", this.readable) as any, props);
  }

  /** The timers that run now. */
  timers(): { name: string; every: number | "frame"; key: string }[] {
    const inWidgets = [...this.widgetDefs].flatMap(([id, definition]) =>
      Object.entries(definition.timers ?? {}).flatMap(([timer, { every: due }]) => {
        const state = this.widgets[id];
        const every = state && due(readOnly(state, "WidgetState", this.readable) as any);
        const name = `${WIDGET_TIMER}${id}#${timer}`;
        return typeof every === "number" || every === "frame" ? [{ name, every, key: name }] : [];
      }),
    );
    const inFeatures = [...this.features.values()].flatMap((feature) =>
      Object.entries<any>(feature.definition.timers ?? {}).flatMap(([timer, definition]) => {
        const db = feature.definition.sync ? this.db() : {};
        const every = definition.every(this.readableState(feature), db);
        const name = `${feature.feature}.${timer}`;
        return every === null || every === undefined ? [] : [{ name, every: every as number | "frame", key: name }];
      }),
    );
    return inWidgets.length > 0 ? [...inFeatures, ...inWidgets] : inFeatures;
  }

  /** Everything that a view of this feature can show. Identity/version stamps avoid unnecessary re-renders. */
  private shownBy({ feature, definition }: Feature): any[] {
    const base: any[] = [this.stateChanges.get(feature), this.widgetVersion];
    if ((definition as any).__readsAllState) {
      for (const name of this.features.keys()) base.push(this.stateChanges.get(name));
    }
    if (definition.sync && this.syncStore && this.presenceStore) {
      base.push(...this.syncStore.versionStamp(), this.presenceStore.stateVersion);
    }
    return base;
  }

  private widgetHost(widgetCall: WidgetCall): WidgetExpandHost {
    return {
      prepare: (id, name, definition, label) => {
        this.widgetDefs.set(id, definition);
        this.widgetMeta.set(id, { id, name, ...(label && { label }), ...(definition.description && { description: definition.description }) });
        if (!(id in this.widgets)) {
          this.widgets[id] = firstValues(definition.state);
        }
        const raw = this.widgets[id]!;
        const state = readOnly(raw, "WidgetState", this.readable);
        const send = Object.fromEntries(
          Object.keys(definition.transitions).map((t) => [t, (input?: any) => widgetCall(id, t, input ?? {})]),
        );
        return { state, send, version: this.widgetChanges.get(id) ?? 0 };
      },
      got: (id, props) => void this.widgetProps.set(id, props),
    };
  }

  /** Gets each error that a view had. If it throws, `render` does too. Otherwise the screen shows the error in place of the view. */
  onViewError?: (error: unknown, feature: string) => void;

  private view(feature: Feature, call: Call, host: WidgetExpandHost): Element[] {
    if (this.features.get(feature.feature) !== feature) throw new Error(`Add ${feature.feature} to the app's features list`);
    const { definition } = feature;
    const from = [feature, ...Object.values<Feature>(definition.uses ?? {})].flatMap((used) => this.shownBy(used));
    const known = this.views.get(feature.feature);
    if (known && known.from.length === from.length && known.from.every((value, index) => value === from[index])) return known.elements;
    const components = known?.components ?? new Components();
    const db = definition.sync ? this.db() : {};
    let made: Element[];
    const getWidgetVer = (id: string) => this.widgetChanges.get(id) ?? 0;
    try {
      made = components.update(
        () => expand(definition.view(this.readableState(feature), this.calls(feature, call), db, this.uses(feature, call)), components, components, [], host),
        getWidgetVer,
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (this.onViewError) this.onViewError(error, feature.feature);
      else console.error(`View error in feature "${feature.feature}":`, error);
      made = [
        {
          type: "Surface",
          props: {
            color: "danger",
            label: `${feature.feature} error`,
            children: [
              {
                type: "Text",
                props: {
                  role: "alert",
                  color: "danger",
                  children: [{ type: "text", props: { value: `Render error in ${feature.feature}: ${msg}` } }],
                },
              },
            ],
          },
        },
      ];
    }
    const elements = reuse(known?.elements ?? [], made);
    this.views.set(feature.feature, { from, elements, components });
    return elements;
  }

  /**
   * The screen, made only of foundations and plain text. `call` runs when someone uses it. Only the views that show
   * something that changed run again, and an element that is the same as last time is the same object.
   */
  render(call: Call, widgetCall?: WidgetCall): Element[] {
    const resolvedWidgetCall: WidgetCall = widgetCall ?? this.defaultWidgetCall;
    if (call !== this.lastCall || resolvedWidgetCall !== this.lastWidgetCall) this.views.clear();
    this.lastCall = call;
    this.lastWidgetCall = resolvedWidgetCall;
    const host = this.widgetHost(resolvedWidgetCall);
    const placed = new Set<Feature>();
    const fillOne = (element: Element): Element | Element[] => {
      const feature: Feature = element.type;
      if (feature.feature) {
        const view = this.view(feature, call, host);
        const inside = fill(placed.has(feature) ? copy(view) : view);
        placed.add(feature);
        return inside;
      }
      const { children } = element.props;
      if (!children || this.complete.has(element)) return element;
      const inside = fill(children);
      if (inside === children && children.every((child: Element) => !child.type.feature && (!child.props.children || this.complete.has(child)))) this.complete.add(element);
      return inside === children ? element : { ...element, props: { ...element.props, children: inside } };
    };
    const fill = (elements: Element[]): Element[] => {
      let filled: Element[] | undefined;
      elements.forEach((element, index) => {
        const inside = element === this.screen[filled?.length ?? index] ? element : fillOne(element);
        if (inside === element) return void filled?.push(element);
        filled ??= elements.slice(0, index);
        if (Array.isArray(inside)) for (const one of inside) filled.push(one);
        else filled.push(inside);
      });
      return filled ?? elements;
    };
    const getWidgetVer = (id: string) => this.widgetChanges.get(id) ?? 0;
    return (this.screen = reuse(
      this.screen,
      fill(this.components.update(() => expand(this.app.view(), this.components, this.components, [], host), getWidgetVer)),
    ));
  }
}

/** What a `Text` inside a `Text` can have. The rest is for the whole paragraph. */
const PART_PROPS = ["key", "children", "color", "weight", "mono", "serif", "italic", "mark", "bar"];

function checkPart({ type, props }: Element): void {
  if (type !== "Text") return;
  const wrong = Object.keys(props).find((name) => props[name] !== undefined && !PART_PROPS.includes(name));
  if (wrong) throw new Error(`A <Text> inside a <Text> can't have ${wrong}. Put it on the outer <Text>. The inner one can have ${PART_PROPS.slice(2).join(", ")}`);
}

/** Runs components, and leaves foundations, plain text and features. */
function expand(node: Node, components: Components, by: object = components, elements: Element[] = [], host?: WidgetExpandHost): Element[] {
  if (node === null || node === undefined || typeof node === "boolean" || node === "") return elements;
  if (Array.isArray(node)) {
    for (const item of node) expand(item, components, by, elements, host);
    return elements;
  }
  if (typeof node !== "object") {
    elements.push({ type: "text", props: { value: String(node) }, by });
    return elements;
  }
  const { type, props } = node;
  if (type === "fragment") return expand(props.children, components, by, elements, host);
  if (type.feature) elements.push({ type, props: {}, by });
  else if (type.foundation) {
    if (type.foundation === "Overlay" && !props.open) {
      return elements;
    }
    if (type.foundation === "Stack" && (props.start !== undefined || props.end !== undefined || props.dock !== undefined)) {
      const { start, end, dock, children, ...rest } = props;
      const startItems = expand(start, components, by, [], host);
      const bodyItems = expand(children, components, by, [], host);
      const endItems = expand(end, components, by, [], host);
      const docked = expand(dock, components, by, [], host);
      const combined = [...startItems, ...bodyItems, ...endItems, ...(docked.length > 0 ? [{ type: "Stack", props: { gap: "none", children: docked }, by }] : [])];
      elements.push({
        type: type.foundation,
        props: { ...ownProps(rest), children: combined, ...(endItems.length > 0 && { endCount: endItems.length }), ...(docked.length > 0 && { isDocked: true }) },
        by,
      });
    } else {
      const children = expand(props.children, components, by, [], host);
      if (type.foundation === "Text") for (const child of children) checkPart(child);
      elements.push({ type: type.foundation, props: { ...ownProps(props), children }, by });
    }
  } else if (type.interaction && host) {
    const { name, definition } = type.interaction;
    const instanceId = `${name}:${String(props.id ?? props.key ?? "default")}`;
    const { state, send, version } = host.prepare(instanceId, name, definition, props.label);
    components.recordWidget(instanceId, version);
    const cacheProps = { ...props, __dmWidgetVersion: version };
    const shown = components.elements(type, cacheProps, (p, before, b) => {
      host.got(instanceId, p);
      return reuse(before, expand(definition.view(state, send, p), components, b, [], host));
    });
    for (const element of shown) elements.push(element);
  } else if (typeof type === "function") {
    const shown = components.elements(type, props, (p, before, b) => reuse(before, expand(type(p), components, b, [], host)));
    for (const element of shown) elements.push(element);
  } else throw new Error(`<${type}> isn't an element. Use the foundations: Text, Icon, Stack, Grid, Scroll, Divider, Surface, Overlay, Press, Link, Input, TextArea, Choice, Image, Sound, Canvas`);
  return elements;
}

/** The props of a foundation. A backdrop is an object, so that it can stay the same when the function changes. */
const ownProps = (props: any): any => (typeof props.backdrop === "function" ? { ...props, backdrop: new Backdrop(props.backdrop) } : props);

const copy = (elements: Element[]): Element[] =>
  elements.map(({ type, props, by }) => ({
    type,
    by,
    props: { ...props, ...(props.children && { children: copy(props.children) }), ...(props.backdrop && { backdrop: props.backdrop.copy() }) },
  }));

/** Always gives the same numbers for the same seed, so that a replay does what the app did. */

/** Normalizes shortcut strings (e.g. `"Shift+Mod+Z"` -> `"mod+shift+z"`). */
export function normalizeShortcut(combo: string): string {
  // The key of the space bar is a space, which would be cut off below.
  const parts = combo
    .replace(/ $/, "space")
    .toLowerCase()
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);
  const mods: string[] = [];
  let key = "";
  for (const part of parts) {
    if (part === "cmd" || part === "meta" || part === "command" || part === "mod") {
      if (!mods.includes("mod")) mods.push("mod");
    } else if (part === "ctrl" || part === "control") {
      if (!mods.includes("ctrl")) mods.push("ctrl");
    } else if (part === "alt" || part === "option") {
      if (!mods.includes("alt")) mods.push("alt");
    } else if (part === "shift") {
      if (!mods.includes("shift")) mods.push("shift");
    } else {
      key = part === "esc" ? "escape" : part === "space" ? " " : part;
    }
  }
  const order = ["mod", "ctrl", "alt", "shift"];
  mods.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return [...mods, key].filter(Boolean).join("+");
}

const DEFAULT_UI_CONTROLS: UiControls = {
  copy() {},
  openUrl() {},
  setTheme() {},
  theme: "system",
  focus() {},
};
function randomFrom(seed: number): () => number {
  let current = (seed % 2147483646) + 1;
  const next = () => ((current = (current * 48271) % 2147483647) - 1) / 2147483646;
  next();
  return next;
}
