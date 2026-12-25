// Runs an app's features, synced collections, optimistic mutators, and ephemeral presence.
// Everything that happens is an Entry, and the same entries always produce the exact same state.
import { PresenceStore, type PresenceSnapshot } from "@doomed/sync/presence";
import type {
  AuthCredentials,
  CursorPoint,
  MutationRejection,
  PeerPresence,
  PersistedSyncData,
  PullResponse,
  PushResponse,
} from "@doomed/protocol/sync";
import { deterministicUid, type SyncSchema } from "@doomed/sync/schema";
import { SyncStore, type EnqueueDelta, type PullCommitInfo, type StoreSnapshot } from "@doomed/sync/store";
import type { InteractionDefinition, InteractionInfo } from "./kit/behaviors";
import { Backdrop } from "./backdrop";
import { Components } from "./components";
import type { App, Element, EventSchema, Feature, Node, UiControls } from "./feature";
import { carryShape, deepEquals, firstValues, problem, shapeProblem, type Field, type Shape } from "@doomed/protocol/fields";
import { readOnly, Recorder, unwrap } from "@doomed/protocol/recorder";
import { reuse } from "./reuse";

export { deepEquals };

export type Entry = (
  | { type: "action"; name: string; input?: any; by: string }
  | { type: "widget"; id: string; transition: string; input?: any }
  | { type: "timer"; name: string }
  | { type: "set"; name: string; value: any }
  /** `clientId` made the mutations. `quiet` is for a tab that shows a rejection that another tab handles. */
  | { type: "sync:pushed"; response: PushResponse; clientId?: string; quiet?: boolean }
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
  /** Someone signed out. `authChanged` can still have credentials, if someone else signed in right after. */
  signedOut?: boolean;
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

/** Serializable mutation-bound UI rollback patch applied automatically if the server permanently rejects `mutationId`. */
export interface PendingRevert {
  mutationId: number;
  target: string;
  patch: Record<string, any>;
}

/** Mounted `scoped: true` feature instance descriptor for inspection & agent tooling. */
export interface ScopedInstanceInfo {
  id: string;
  feature: string;
  scopeId: string;
  state: Record<string, any>;
}

/** Everything that the engine knows, as plain data. Live updates and replays continue from it. */
export interface Snapshot {
  state: Record<string, any>;
  scoped?: Record<string, Record<string, any>>;
  widgets?: Record<string, Record<string, any>>;
  pendingReverts?: PendingRevert[];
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

/** Fine-grained sync/presence dependencies observed while rendering a feature's view or derived selector. */
interface SyncDeps {
  collections: Map<string, number>;
  syncStatus?: number;
  presence?: number;
  all?: boolean;
  allStamp?: number[];
}

/** Active read-tracking context shared by Salsa `derived` cells and feature `view()` renders. */
interface ReadTracker {
  stateDeps: Map<string, Map<string, number>>;
  derivedDeps: Map<string, number>;
  syncDeps?: SyncDeps;
  active: boolean;
}

/** Salsa incremental derived cache entry with early-cutoff version counter. */
interface DerivedCell {
  value: any;
  version: number;
  stateDeps: Map<string, Map<string, number>>;
  derivedDeps: Map<string, number>;
  syncDeps?: SyncDeps;
}

/** What the view of a feature (or scoped instance) returned, and its exact fine-grained read dependencies. */
interface View {
  stateDeps: Map<string, Map<string, number>>;
  derivedDeps: Map<string, number>;
  /** Exact `defineInteraction` widget IDs mounted inside this view and their last observed versions. */
  usedWidgets: Map<string, number>;
  /** Exact synced collections, `db.sync`, and `db.presence` read during this view. */
  syncDeps?: SyncDeps;
  /** Snapshot of all singleton feature `stateChanges` for `__readsAllState` features (e.g. Router) or error recovery. */
  allStateStamp?: (number | undefined)[];
  /** Last JSX props passed to a `scoped: true` feature instance. */
  scopedProps?: Record<string, any>;
  /** Target state change version captured when `view()` threw, so error boundaries retry only on state/sync changes. */
  errorTargetChange?: number;
  /** A feature inside it is still an element of its own, because it can change without this one. */
  elements: Element[];
  components: Components;
}

const MAX_EVENT_DEPTH = 16;
const EMPTY_OBJ: Record<string, any> = Object.freeze({});

function recordFieldDep(deps: Map<string, Map<string, number>>, targetKey: string, field: string, version: number): void {
  let map = deps.get(targetKey);
  if (!map) deps.set(targetKey, (map = new Map()));
  if (!map.has(field)) map.set(field, version);
}

function sameShallowProps(a: Record<string, any> | undefined, b: Record<string, any> | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  let count = 0;
  for (const key in b) {
    count++;
    if (!Object.is(a[key], b[key])) return false;
  }
  for (const _ in a) count--;
  return count === 0;
}

function splitMemberName(full: string): [targetKey: string, member: string] {
  const dot = full.lastIndexOf(".");
  return dot >= 0 ? [full.slice(0, dot), full.slice(dot + 1)] : [full, ""];
}

function baseFeatureName(targetKey: string): string {
  const colon = targetKey.indexOf(":");
  return colon > 0 ? targetKey.slice(0, colon) : targetKey;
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

export const REDACTED = "[redacted]";

/** Whether it is a `secret()` or has one in it. */
const isSecret = ({ kind, of, secure }: Field<any>): boolean =>
  secure || (of ? (kind === "record" ? hasSecret(of) : isSecret(of)) : false);
export const hasSecret = (shape: Shape = {}): boolean => Object.values(shape).some(isSecret);

function redactField(field: Field<any>, value: any): any {
  if (!value || !isSecret(field)) return value;
  // Also when it isn't what the field says, because the secret can be anywhere in it.
  if (field.secure || typeof value !== "object") return REDACTED;
  if (field.kind === "optional") return redactField(field.of, value);
  const redacted = Object.entries(value).map(([key, item]) => [key, redactField(field.kind === "record" ? (field.of[key] ?? {}) : field.of, item)]);
  return Array.isArray(value) ? redacted.map(([, item]) => item) : Object.fromEntries(redacted);
}

/** Redacts fields declared with `secret()`, at any depth, before logging or writing to disk. */
export const redactShapeValues = (shape: Shape | undefined, value: any): any =>
  shape && typeof value === "object" ? redactField({ kind: "record", of: shape, first: {} }, value) : value;

/** Returns a privacy-safe copy of `entry` with any `secret()` action inputs or state values redacted. */
export function redactEntry(app: App<any>, entry: Entry): Entry {
  if (entry.type === "action") {
    const [targetKey, aname] = splitMemberName(entry.name);
    const fname = baseFeatureName(targetKey);
    const feature = app.features.find((f) => f.feature === fname);
    const inputShape = aname ? feature?.definition.actions?.[aname]?.input : undefined;
    const redacted = redactShapeValues(inputShape, entry.input);
    return redacted === entry.input ? entry : { ...entry, input: redacted };
  }
  if (entry.type === "set") {
    const fname = baseFeatureName(entry.name);
    const feature = app.features.find((f) => f.feature === fname);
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
  /** How many times the state of each feature or scoped instance changed. */
  private readonly stateChanges = new Map<string, number>();
  /** Per-field monotonic version counters (`targetKey -> field -> version`) for Salsa derived & fine-grained views. */
  private readonly fieldVersions = new Map<string, Map<string, number>>();
  /** Salsa incremental derived cache (`"${targetKey}\0${name}" -> DerivedCell`). */
  private readonly derivedCache = new Map<string, DerivedCell>();
  private readonly derivedStack: string[] = [];
  /** Serializable keyed state for mounted `scoped: true` feature instances (`"${feature}:${scopeId}"`). */
  private readonly scopedStates: Record<string, Record<string, any>> = {};
  /** Currently mounted scoped instance keys (updated on each `render()`). */
  private mountedScoped = new Set<string>();
  /** Mutation-bound UI rollback patches awaiting confirmation or permanent rejection. */
  private pendingReverts: PendingRevert[] = [];
  private readonly views = new Map<string, View>();
  private screen: Element[] = [];
  /** The components outside of all features. */
  private readonly components = new Components();
  /** The palettes of `look`, as text. */
  private readonly shownPalettes = new Map<string, string>();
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
    persistedSync?: PersistedSyncData | Pick<PersistedSyncData, "clientGroupId" | "clientId">,
  ) {
    for (const feature of app.features) {
      if (this.features.has(feature.feature)) throw new Error(`Two features are named "${feature.feature}"`);
      this.features.set(feature.feature, feature);
      if (feature.definition.checks && Object.keys(feature.definition.checks).length > 0) this.checkedFeatures.push(feature);
      if (feature.definition.onRejected) this.rejectionListeners.push(feature);
      if (!feature.definition.scoped) {
        this.state[feature.feature] = firstValues(feature.definition.state);
      }
    }
    for (const { feature, definition } of app.features) {
      for (const [as, used] of Object.entries<Feature>(definition.uses ?? {})) {
        const reg = this.features.get(used.feature);
        if (!reg) throw new Error(`${feature} uses ${as}, but ${as} isn't in the app's features list`);
        if (reg.definition.scoped) {
          throw new Error(`${feature} can't declare scoped feature "${used.feature}" in uses; use typed events instead`);
        }
      }
    }

    if (from) {
      this.continueStateFrom(structuredClone(from.state));
      if (from.scoped) {
        for (const [instanceKey, saved] of Object.entries(from.scoped)) {
          const resolved = this.parseTargetKey(instanceKey);
          if (!resolved || resolved.scopeId === undefined) continue;
          this.scopedStates[instanceKey] = carryShape(resolved.feature.definition.state, structuredClone(saved), instanceKey);
          this.mountedScoped.add(instanceKey);
        }
      }
      if (from.widgets) Object.assign(this.widgets, structuredClone(from.widgets));
      if (from.pendingReverts) this.pendingReverts = structuredClone(from.pendingReverts);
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
    const hasScoped = Object.keys(this.scopedStates).length > 0;
    const hasWidgets = Object.keys(this.widgets).length > 0;
    const hasReverts = this.pendingReverts.length > 0;
    return {
      state: structuredClone(this.state),
      ...(hasScoped && { scoped: structuredClone(this.scopedStates) }),
      ...(hasWidgets && { widgets: structuredClone(this.widgets) }),
      ...(hasReverts && { pendingReverts: structuredClone(this.pendingReverts) }),
      ...(this.syncStore && { sync: this.syncStore.snapshot() }),
      ...(this.presenceStore && { presence: this.presenceStore.snapshot() }),
    };
  }

  /** Serializable state snapshot for a mounted `scoped: true` feature instance (e.g. `"editor:doc-1"`). */
  scopedState(id: string): Record<string, any> | undefined {
    const raw = this.scopedStates[id];
    return raw ? structuredClone(raw) : undefined;
  }

  /** Descriptors for every mounted `scoped: true` feature instance. */
  scopedInstances(): ScopedInstanceInfo[] {
    const out: ScopedInstanceInfo[] = [];
    for (const id of [...this.mountedScoped].sort()) {
      const raw = this.scopedStates[id];
      const resolved = this.parseTargetKey(id);
      if (!raw || !resolved || resolved.scopeId === undefined) continue;
      out.push({
        id,
        feature: resolved.feature.feature,
        scopeId: resolved.scopeId,
        state: structuredClone(raw),
      });
    }
    return out;
  }

  /** Evaluates and returns a feature's (or scoped instance's) memoized `derived` values cleanly for tests & inspection. */
  derivedOf(targetKey: string): Record<string, any> {
    const resolved = this.parseTargetKey(targetKey);
    if (!resolved || !this.stateObjectFor(targetKey)) return {};
    const defs = resolved.feature.definition.derived;
    if (!defs) return {};
    const out: Record<string, any> = {};
    for (const key of Object.keys(defs)) {
      out[key] = this.evalDerived(targetKey, resolved.feature, key).value;
    }
    return out;
  }

  /** Serializable state snapshot for a `defineInteraction` widget instance (e.g. `"combo-picker:fruit-select"`). */
  widgetState(id: string): Record<string, any> | undefined {
    const raw = this.widgets[id];
    return raw ? structuredClone(raw) : undefined;
  }

  /** The declared state of a `defineInteraction` widget that was on the screen. */
  interactionShape(id: string): Shape | undefined {
    return this.widgetDefs.get(id)?.state;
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
      if (definition.scoped) continue;
      const name = [feature, definition.was ?? []].flat().find((n) => n in saved);
      this.state[feature] = carryShape(definition.state, name ? saved[name] : undefined, feature);
    }
  }

  private parseTargetKey(targetKey: string): { feature: Feature; scopeId?: string } | undefined {
    const direct = this.features.get(targetKey);
    if (direct && !direct.definition.scoped) return { feature: direct };
    const colon = targetKey.indexOf(":");
    if (colon > 0) {
      const base = targetKey.slice(0, colon);
      const feat = this.features.get(base);
      if (feat?.definition.scoped) return { feature: feat, scopeId: targetKey.slice(colon + 1) };
    }
    return undefined;
  }

  private stateObjectFor(targetKey: string): Record<string, any> | undefined {
    return targetKey in this.state ? this.state[targetKey] : this.scopedStates[targetKey];
  }

  private fieldVersion(targetKey: string, field: string): number {
    return this.fieldVersions.get(targetKey)?.get(field) ?? 0;
  }

  private bumpFieldVersion(targetKey: string, field: string): void {
    let map = this.fieldVersions.get(targetKey);
    if (!map) this.fieldVersions.set(targetKey, (map = new Map()));
    map.set(field, (map.get(field) ?? 0) + 1);
  }

  private findTarget(targetKey: string): { targetKey: string; feature: Feature; scopeId?: string } {
    const resolved = this.parseTargetKey(targetKey);
    if (resolved) return { targetKey, ...resolved };
    if (this.features.get(targetKey)?.definition.scoped) {
      throw new Error(`Feature "${targetKey}" is scoped; address an instance like "${targetKey}:<id>"`);
    }
    throw new Error(`There is no feature "${targetKey}". Features: ${[...this.features.keys()].join(", ")}`);
  }

  /** What views get. An object is the same one until something in it changes, so that a component can tell from its props. */
  private readonly readable = new WeakMap<object, any>();
  private readableStateOf = (targetKey: string) => readOnly(this.stateObjectFor(targetKey), "State", this.readable);
  private uiControls: UiControls = DEFAULT_UI_CONTROLS;

  private makeTrackedState(targetKey: string, feature: Feature, tracker: ReadTracker): any {
    const raw = this.stateObjectFor(targetKey);
    if (!raw || Object.keys(feature.definition.state ?? {}).length === 0) return EMPTY_OBJ;
    const base = readOnly(raw, "State", this.readable);
    return new Proxy(base, {
      get: (target, prop) => {
        if (tracker.active && typeof prop === "string" && raw && Object.prototype.hasOwnProperty.call(raw, prop)) {
          recordFieldDep(tracker.stateDeps, targetKey, prop, this.fieldVersion(targetKey, prop));
        }
        return target[prop as string];
      },
      ownKeys: (target) => {
        if (tracker.active) {
          for (const k of Object.keys(feature.definition.state ?? {})) {
            recordFieldDep(tracker.stateDeps, targetKey, k, this.fieldVersion(targetKey, k));
          }
        }
        return Reflect.ownKeys(target);
      },
    });
  }

  private makeTrackedDb(tracker: ReadTracker): Record<string, any> {
    if (!this.syncStore || !this.presenceStore) return {};
    const store = this.syncStore;
    const presence = this.presenceStore;
    const baseDb = this.db();
    const deps: SyncDeps = (tracker.syncDeps ??= { collections: new Map() });
    return new Proxy(baseDb, {
      get: (target, prop) => {
        if (tracker.active && typeof prop === "string" && Object.prototype.hasOwnProperty.call(target, prop)) {
          if (prop === "sync") {
            deps.syncStatus = store.getSyncStatusVersion();
          } else if (prop === "presence") {
            deps.presence = presence.stateVersion;
          } else {
            deps.collections.set(prop, store.collectionVersion(prop));
          }
        }
        return target[prop as string];
      },
    });
  }

  private makeDerivedProxy(targetKey: string, feature: Feature, tracker?: ReadTracker): Record<string, any> {
    const defs = feature.definition.derived;
    if (!defs) return EMPTY_OBJ;
    const keys = Object.keys(defs);
    if (keys.length === 0) return EMPTY_OBJ;
    return new Proxy(
      {},
      {
        get: (_, prop) => {
          if (typeof prop !== "string" || !(prop in defs)) return undefined;
          const cell = this.evalDerived(targetKey, feature, prop);
          if (tracker?.active) tracker.derivedDeps.set(`${targetKey}\0${prop}`, cell.version);
          return cell.value;
        },
        has: (_, prop) => typeof prop === "string" && prop in defs,
        ownKeys: () => keys,
        getOwnPropertyDescriptor: (_, prop) =>
          typeof prop === "string" && prop in defs ? { configurable: true, enumerable: true, writable: false } : undefined,
      },
    );
  }

  private depsValid(
    stateDeps: Map<string, Map<string, number>>,
    derivedDeps: Map<string, number>,
    syncDeps: SyncDeps | undefined,
    hasSync: boolean,
  ): boolean {
    for (const [targetKey, fields] of stateDeps) {
      const current = this.fieldVersions.get(targetKey);
      for (const [field, ver] of fields) {
        if ((current?.get(field) ?? 0) !== ver) return false;
      }
    }
    if (hasSync && this.syncStore && this.presenceStore && syncDeps) {
      if (syncDeps.all) {
        const stamp = this.syncStore.versionStamp();
        if (!syncDeps.allStamp || syncDeps.allStamp.length !== stamp.length + 1) return false;
        for (let i = 0; i < stamp.length; i++) if (syncDeps.allStamp[i] !== stamp[i]) return false;
        if (syncDeps.allStamp[stamp.length] !== this.presenceStore.stateVersion) return false;
      } else {
        if (syncDeps.syncStatus !== undefined && syncDeps.syncStatus !== this.syncStore.getSyncStatusVersion()) return false;
        if (syncDeps.presence !== undefined && syncDeps.presence !== this.presenceStore.stateVersion) return false;
        for (const [col, ver] of syncDeps.collections) {
          if (this.syncStore.collectionVersion(col) !== ver) return false;
        }
      }
    }
    for (const [depKey, ver] of derivedDeps) {
      const sep = depKey.indexOf("\0");
      const depTarget = depKey.slice(0, sep);
      const depName = depKey.slice(sep + 1);
      const resolved = this.parseTargetKey(depTarget);
      if (!resolved || !this.stateObjectFor(depTarget)) return false;
      const cell = this.evalDerived(depTarget, resolved.feature, depName);
      if (cell.version !== ver) return false;
    }
    return true;
  }

  /** Evaluates one Salsa incremental `derived` selector with automatic dependency tracking & `deepEquals` early-cutoff. */
  private evalDerived(targetKey: string, feature: Feature, name: string): DerivedCell {
    const fn = feature.definition.derived?.[name];
    if (!fn) throw new Error(`${targetKey} has no derived selector "${name}"`);
    const cacheKey = `${targetKey}\0${name}`;
    if (this.derivedStack.includes(cacheKey)) {
      const chain = [...this.derivedStack, cacheKey].map((k) => k.replace("\0", ".")).join(" -> ");
      throw new Error(`Circular derived dependency: ${chain}`);
    }
    const existing = this.derivedCache.get(cacheKey);
    const hasSync = Boolean(feature.definition.sync);
    if (existing && this.depsValid(existing.stateDeps, existing.derivedDeps, existing.syncDeps, hasSync)) {
      return existing;
    }
    const tracker: ReadTracker = {
      stateDeps: new Map(),
      derivedDeps: new Map(),
      ...(hasSync && { syncDeps: { collections: new Map() } }),
      active: true,
    };
    const state = this.makeTrackedState(targetKey, feature, tracker);
    const db = hasSync ? this.makeTrackedDb(tracker) : {};
    const uses = this.uses(feature, noActions("A derived selector"), tracker);
    const ownDerived = this.makeDerivedProxy(targetKey, feature, tracker);

    this.derivedStack.push(cacheKey);
    let nextValue: any;
    try {
      nextValue = fn(state, db, uses, ownDerived);
      mustNotWait(nextValue, `${targetKey}.derived.${name}`);
    } finally {
      tracker.active = false;
      this.derivedStack.pop();
    }

    if (!existing) {
      const cell: DerivedCell = {
        value: nextValue,
        version: 1,
        stateDeps: tracker.stateDeps,
        derivedDeps: tracker.derivedDeps,
        syncDeps: tracker.syncDeps,
      };
      this.derivedCache.set(cacheKey, cell);
      return cell;
    }

    // Salsa early-cutoff: if recomputed output equals the cached value, preserve object identity & version!
    if (Object.is(existing.value, nextValue) || deepEquals(existing.value, nextValue)) {
      existing.stateDeps = tracker.stateDeps;
      existing.derivedDeps = tracker.derivedDeps;
      existing.syncDeps = tracker.syncDeps;
      return existing;
    }
    existing.value = nextValue;
    existing.version++;
    existing.stateDeps = tracker.stateDeps;
    existing.derivedDeps = tracker.derivedDeps;
    existing.syncDeps = tracker.syncDeps;
    return existing;
  }

  /** Connects platform runtime UI helpers (clipboard, safe URL opening, runtime theme toggle, programmatic focus). */
  setUi(controls: UiControls): void {
    this.shownPalettes.clear();
    this.uiControls = controls;
  }

  /** Dispatches a normalized keyboard shortcut (e.g. `"mod+k"`, `"mod+shift+z"`) across registered features. */
  handleShortcut(combo: string, call: Call, _meta?: { at?: number; seed?: number }): boolean {
    const target = normalizeShortcut(combo);
    if (!target) return false;
    for (const feature of this.features.values()) {
      if (feature.definition.scoped) continue;
      const shortcuts = feature.definition.shortcuts;
      if (!shortcuts) continue;
      for (const [spec, handler] of Object.entries<any>(shortcuts)) {
        if (normalizeShortcut(spec) !== target) continue;
        const db = feature.definition.sync ? this.db() : {};
        handler(
          this.readableStateOf(feature.feature),
          this.callsFor(feature.feature, feature, call),
          db,
          this.uses(feature, call),
          this.makeDerivedProxy(feature.feature, feature),
        );
        return true;
      }
    }
    return false;
  }

  private readonly callers = new WeakMap<Call, Map<string, Record<string, (input?: any) => void>>>();
  private callsFor(targetKey: string, { definition }: Feature, call: Call): Record<string, (input?: any) => void> {
    let callers = this.callers.get(call);
    if (!callers) this.callers.set(call, (callers = new Map()));
    let calls = callers.get(targetKey);
    if (!calls) {
      calls = Object.fromEntries(
        Object.keys(definition.actions).map((action) => [action, (input) => call(`${targetKey}.${action}`, input ?? {})]),
      );
      callers.set(targetKey, calls);
    }
    return calls;
  }

  private uses(feature: Feature, call: Call, tracker?: ReadTracker): any {
    const declared = feature.definition.uses;
    const readsAll = Boolean((feature.definition as any).__readsAllState);
    if (!declared && !readsAll) return EMPTY_OBJ;
    const map: Record<string, any> = declared
      ? Object.fromEntries(
          Object.entries<Feature>(declared).map(([as, used]) => [
            as,
            {
              state: tracker ? this.makeTrackedState(used.feature, used, tracker) : this.readableStateOf(used.feature),
              actions: this.callsFor(used.feature, used, call),
              derived: this.makeDerivedProxy(used.feature, used, tracker),
            },
          ]),
        )
      : {};
    if (readsAll) {
      map.__allState = Object.fromEntries(
        [...this.features.entries()]
          .filter(([, f]) => !f.definition.scoped)
          .map(([name]) => [name, this.readableStateOf(name)]),
      );
    }
    return map;
  }

  private computeScope(): Record<string, unknown> | null {
    if (!this.app.scope) return null;
    const result = unwrap(this.app.scope(this.featureStates()));
    return result === null || result === undefined ? null : (result as Record<string, unknown>);
  }

  private featureStates(): Record<string, { state: any }> {
    const map: Record<string, { state: any }> = {};
    for (const [name, feature] of this.features) {
      if (!feature.definition.scoped) map[name] = { state: this.readableStateOf(name) };
    }
    return map;
  }

  /** Shows the theme and the palettes that `look` of the app makes of the state. A host also calls it before it draws first. */
  showLook(): void {
    const ui = this.uiControls;
    const { theme, palettes } = this.app.look?.(this.featureStates()) ?? {};
    if (theme && theme !== ui.theme) ui.setTheme(theme);
    if (!palettes) return;
    for (const [name, colors] of Object.entries(palettes)) {
      const now = JSON.stringify(colors);
      if (this.shownPalettes.get(name) === now) continue;
      this.shownPalettes.set(name, now);
      ui.setPalette(name, colors);
    }
  }

  apply(entry: Entry): Outcome {
    const syncEffect: SyncEffect = { enqueued: [], dismissedRejections: [] };
    const outcome: Outcome = { number: ++this.steps, entry, label: "", changes: [], syncEffect, failedChecks: [] };
    const changes = new Recorder((root, field) => this.bumpFieldVersion(root, field));
    const random = randomFrom(entry.seed);
    let uidSeq = 0;
    const uid = () => deterministicUid(entry.at, entry.seed, uidSeq++);

    let beforePresenceMutate: (() => void) | undefined;
    let beforeRevertsMutate: (() => void) | undefined;

    const baseSyncControls = {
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
        beforePresenceMutate?.();
        beforeRevertsMutate?.();
        this.syncStore?.clearAll();
        this.presenceStore?.clearPeers();
        this.pendingReverts = [];
        syncEffect.authChanged = null;
        syncEffect.signedOut = true;
      },
    };

    const presenceControls = {
      set: (partial: Record<string, any>) => {
        if (!this.presenceStore) throw new Error("This app has no sync schema with presence");
        beforePresenceMutate?.();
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
        beforePresenceMutate?.();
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

    let mutateProxyCache: Record<string, any> | undefined;
    const getMutateProxy = () => {
      if (!this.syncStore) return EMPTY_OBJ;
      return (mutateProxyCache ??= Object.fromEntries(
        Object.keys(this.syncSchema!.mutators).map((mutatorName) => [
          mutatorName,
          (input: any = {}) => this.syncStore!.enqueue(mutatorName, input, entry.at).mutation.id,
        ]),
      ));
    };

    let emitDepth = 0;
    const emitCache = new WeakMap<EventSchema<any>, Record<string, (payload?: any) => void>>();
    const makeEmit = (schema: EventSchema<any> | undefined): Record<string, (payload?: any) => void> => {
      if (!schema) return {};
      const cached = emitCache.get(schema);
      if (cached) return cached;
      const proxy = Object.fromEntries(
        Object.keys(schema.events).map((eventName) => [
          eventName,
          (rawPayload: any = {}) => {
            const payload = unwrap(rawPayload ?? {});
            const wrong = shapeProblem(schema.events[eventName] ?? {}, payload, `event "${eventName}" payload`);
            if (wrong) throw new Error(wrong);
            if (emitDepth >= MAX_EVENT_DEPTH) {
              throw new Error(`Event loop detected while emitting "${eventName}" (exceeded depth ${MAX_EVENT_DEPTH})`);
            }
            emitDepth++;
            try {
              for (const listenerFeature of this.app.features) {
                if (listenerFeature.definition.scoped) continue;
                if (listenerFeature.definition.events !== schema) continue;
                const handler = (listenerFeature.definition.on as Record<string, any> | undefined)?.[eventName];
                if (!handler) continue;
                const key = listenerFeature.feature;
                mustNotWait(
                  handler(stateOf(key), structuredClone(payload), context(key, listenerFeature)),
                  `${key}.on.${eventName}`,
                );
              }
              for (const instanceKey of [...this.mountedScoped].sort()) {
                const resolved = this.parseTargetKey(instanceKey);
                if (!resolved || resolved.scopeId === undefined) continue;
                if (resolved.feature.definition.events !== schema) continue;
                const handler = (resolved.feature.definition.on as Record<string, any> | undefined)?.[eventName];
                if (!handler || !(instanceKey in this.scopedStates)) continue;
                mustNotWait(
                  handler(stateOf(instanceKey), structuredClone(payload), context(instanceKey, resolved.feature, resolved.scopeId)),
                  `${instanceKey}.on.${eventName}`,
                );
              }
            } finally {
              emitDepth--;
            }
          },
        ]),
      );
      emitCache.set(schema, proxy);
      return proxy;
    };

    const stateOf = (targetKey: string) => {
      const obj = this.stateObjectFor(targetKey);
      if (!obj) throw new Error(`Target "${targetKey}" has no active state`);
      return changes.record(obj, targetKey);
    };

    const context = (targetKey: string, feature: Feature, scopeId?: string) => ({
      now: entry.at,
      random,
      uid,
      ...(scopeId !== undefined && { scopeId }),
      db: feature.definition.sync ? this.db() : EMPTY_OBJ,
      mutate: feature.definition.sync ? getMutateProxy() : EMPTY_OBJ,
      sync: {
        ...baseSyncControls,
        revertOnReject: (mutationId: number, patch: Record<string, any>) => {
          if (typeof mutationId !== "number" || !Number.isInteger(mutationId)) {
            throw new Error("sync.revertOnReject requires a numeric mutationId returned by mutate.<name>()");
          }
          const clean = unwrap(patch);
          if (typeof clean !== "object" || clean === null || Array.isArray(clean)) {
            throw new Error("sync.revertOnReject patch must be a plain object");
          }
          const shape = feature.definition.state;
          for (const key of Object.keys(clean)) {
            if (!(key in shape)) {
              throw new Error(`${targetKey}.${key} isn't declared. Declared: ${Object.keys(shape).join(", ") || "nothing"}`);
            }
            const err = problem(shape[key]!, clean[key], `${targetKey}.${key}`);
            if (err) throw new Error(err);
          }
          beforeRevertsMutate?.();
          this.pendingReverts.push({ mutationId, target: targetKey, patch: structuredClone(clean) });
        },
      },
      presence: presenceControls,
      derived: this.makeDerivedProxy(targetKey, feature),
      emit: makeEmit(feature.definition.events),
      ui: this.uiControls,
      uses: this.uses(feature, run),
    });

    const run: Call = (name, given) => {
      const [targetKey, action] = splitMemberName(name);
      const { feature, scopeId } = this.findTarget(targetKey);
      const definition = feature.definition.actions[action];
      if (!definition) {
        throw new Error(`${feature.feature} has no action "${action}". Actions: ${Object.keys(feature.definition.actions).join(", ")}`);
      }
      const input = unwrap(given);
      const wrong = shapeProblem((definition.input as any) ?? {}, input, `${name} input`);
      if (wrong) throw new Error(wrong);
      mustNotWait(definition.run(stateOf(targetKey), input, context(targetKey, feature, scopeId)), name);
    };

    const pruneConfirmedReverts = (prunedIds: readonly number[]) => {
      if (prunedIds.length === 0 || this.pendingReverts.length === 0) return;
      const pruned = new Set(prunedIds);
      this.pendingReverts = this.pendingReverts.filter((r) => !pruned.has(r.mutationId));
    };

    /** Runs app code atomically: if it throws or leaves invalid state, state AND optimistic mutations roll back together. */
    const attempt = (body: () => void, what = "") => {
      const before = changes.mark();
      let prevPresence: PresenceSnapshot | undefined;
      let prevReverts: PendingRevert[] | undefined;
      const { authChanged: prevAuth, signedOut: prevSignedOut } = syncEffect;
      const prevPresenceHook = beforePresenceMutate;
      const prevRevertsHook = beforeRevertsMutate;
      beforePresenceMutate = () => {
        if (!prevPresence && this.presenceStore) prevPresence = this.presenceStore.snapshot();
      };
      beforeRevertsMutate = () => {
        if (!prevReverts) prevReverts = structuredClone(this.pendingReverts);
      };
      this.syncStore?.beginTransaction();
      try {
        body();
        for (const [name, dirtyFields] of changes.changedFieldsSince(before)) {
          const resolved = this.parseTargetKey(name);
          const stateObj = this.stateObjectFor(name);
          if (!resolved || !stateObj) continue;
          const shape = resolved.feature.definition.state;
          for (const [key, indices] of dirtyFields) {
            if (!(key in shape)) {
              if (key in stateObj) {
                throw new Error(`${name}.${key} isn't declared. Declared: ${Object.keys(shape).join(", ") || "nothing"}`);
              }
              continue;
            }
            const field = shape[key]!;
            const val = stateObj[key];
            if (indices !== null && field.kind === "list" && Array.isArray(val)) {
              for (const idx of indices) {
                if (idx < val.length) {
                  const wrong = problem(field.of, val[idx], `${name}.${key}[${idx}]`);
                  if (wrong) throw new Error(wrong);
                }
              }
            } else {
              const wrong = problem(field, val, `${name}.${key}`);
              if (wrong) throw new Error(wrong);
            }
          }
        }
        if (syncEffect.signedOut && !prevSignedOut) {
          // These were for the person who signed out.
          syncEffect.enqueued = [];
          syncEffect.pullCommit = undefined;
        }
        const deltas = this.syncStore?.commitTransaction() ?? [];
        if (deltas.length > 0) {
          syncEffect.enqueued.push(...deltas);
          if (this.describes) {
            for (const d of deltas) {
              const input = redactShapeValues(this.syncSchema?.mutators[d.mutation.name]?.input, d.mutation.input);
              outcome.changes.push(`${d.kind} ${d.mutation.name}#${d.mutation.id} ${short(input, 80)}`);
            }
          }
        }
      } catch (error) {
        changes.undoTo(before);
        this.syncStore?.rollbackTransaction();
        if (prevReverts) this.pendingReverts = prevReverts;
        // A sign-out that didn't happen must not wipe the storage either.
        if (syncEffect.signedOut && !prevSignedOut) {
          syncEffect.authChanged = prevAuth;
          syncEffect.signedOut = undefined;
        }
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
      } finally {
        beforePresenceMutate = prevPresenceHook;
        beforeRevertsMutate = prevRevertsHook;
      }
    };

    switch (entry.type) {
      case "action": {
        const input = entry.input ?? {};
        const [targetKey, aname] = splitMemberName(entry.name);
        const resolved = this.parseTargetKey(targetKey);
        const inputShape = aname ? resolved?.feature.definition.actions?.[aname]?.input : undefined;
        const shownInput = redactShapeValues(inputShape, input);
        outcome.label = [entry.name, Object.keys(shownInput).length > 0 && short(shownInput, 100), entry.by !== "person" && `(${entry.by})`].filter(Boolean).join(" ");
        if (resolved?.scopeId !== undefined && !(targetKey in this.scopedStates)) {
          this.render(this.lastCall ?? this.noopCall, this.lastWidgetCall);
          if (!(targetKey in this.scopedStates)) {
            outcome.ignored = `scoped feature "${targetKey}" is not mounted`;
            break;
          }
        }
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
        const [targetKey, part] = splitMemberName(entry.name);
        const resolved = this.parseTargetKey(targetKey);
        const timer = resolved?.feature.definition.timers?.[part];
        if (resolved && timer && this.stateObjectFor(targetKey)) {
          attempt(() => mustNotWait(timer.run(stateOf(targetKey), context(targetKey, resolved.feature, resolved.scopeId)), entry.name));
        } else {
          outcome.ignored = "this version has no such timer";
        }
        break;
      }
      case "set":
        outcome.label = `set ${entry.name}`;
        attempt(() => {
          const { targetKey } = this.findTarget(entry.name);
          Object.assign(stateOf(targetKey), entry.value);
        });
        break;
      case "sync:pushed": {
        outcome.label = `sync push ack (lastMutationId=${entry.response.lastMutationId})`;
        if (!this.syncStore) {
          outcome.ignored = "this app has no sync schema";
          break;
        }
        try {
          const { rejected, pullCommit } = this.syncStore.applyPushResponse(entry.response, entry.at, entry.clientId);
          if (pullCommit) {
            syncEffect.pullCommit = pullCommit;
            if (this.describes && pullCommit.changedCollections.length > 0) {
              outcome.changes.push(`synced: ${pullCommit.changedCollections.join(", ")}`);
            }
          }
          for (const rejection of rejected) {
            if (this.describes) outcome.changes.push(`rejected ${rejection.name}#${rejection.mutationId}: ${rejection.error}`);
            if (entry.quiet) continue;
            // Automatically unwind any mutation-bound local UI state registered via `sync.revertOnReject`.
            if (this.pendingReverts.length > 0) {
              const matching = this.pendingReverts.filter((r) => r.mutationId === rejection.mutationId);
              if (matching.length > 0) {
                this.pendingReverts = this.pendingReverts.filter((r) => r.mutationId !== rejection.mutationId);
                for (const rev of matching) {
                  if (!this.stateObjectFor(rev.target)) continue;
                  attempt(() => Object.assign(stateOf(rev.target), rev.patch), `${rev.target} revertOnReject: `);
                }
              }
            }
            for (const feature of this.rejectionListeners) {
              if (feature.definition.scoped) continue;
              attempt(
                () => mustNotWait(feature.definition.onRejected!(stateOf(feature.feature), rejection, context(feature.feature, feature)), `${feature.feature} onRejected`),
                `${feature.feature} onRejected: `,
              );
            }
            for (const instanceKey of [...this.mountedScoped].sort()) {
              const resolved = this.parseTargetKey(instanceKey);
              if (!resolved || resolved.scopeId === undefined || !resolved.feature.definition.onRejected || !(instanceKey in this.scopedStates)) continue;
              attempt(
                () =>
                  mustNotWait(
                    resolved.feature.definition.onRejected!(stateOf(instanceKey), rejection, context(instanceKey, resolved.feature, resolved.scopeId)),
                    `${instanceKey} onRejected`,
                  ),
                `${instanceKey} onRejected: `,
              );
            }
          }
          // Only now, because an inline pull also prunes the mutations that the server rejected.
          if (pullCommit) pruneConfirmedReverts(pullCommit.prunedMutationIds);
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
          pruneConfirmedReverts(pullCommit.prunedMutationIds);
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
    this.showLook();
    if (this.describes) {
      outcome.changes.push(
        ...changes.describe(short, (target, field) => isSecret(this.features.get(baseFeatureName(target))!.definition.state![field]!)),
      );
    }
    outcome.failedChecks = syncEffect.cursorOnly ? [] : this.failedChecks();
    if (this.keepsLog) this.log.push(outcome);
    return outcome;
  }

  /** Evaluates all declared feature `checks` against current state & synced collections (used by hot-swap verification). */
  checkInvariants(): string[] {
    return this.failedChecks();
  }

  private failedChecks(): string[] {
    if (this.checkedFeatures.length === 0) return [];
    const failed: string[] = [];
    const runChecks = (targetKey: string, feature: Feature) => {
      const db = feature.definition.sync ? this.db() : {};
      const state = this.readableStateOf(targetKey);
      const uses = this.uses(feature, noActions("A check"));
      const derived = this.makeDerivedProxy(targetKey, feature);
      for (const [name, check] of Object.entries<any>(feature.definition.checks!)) {
        try {
          if (!check(state, db, uses, derived)) failed.push(`${targetKey}: ${name}`);
        } catch (error) {
          failed.push(`${targetKey}: ${name}: ${error instanceof Error ? error.message : error}`);
        }
      }
    };
    for (const feature of this.checkedFeatures) {
      if (!feature.definition.scoped) {
        runChecks(feature.feature, feature);
        continue;
      }
      for (const instanceKey of [...this.mountedScoped].sort()) {
        const resolved = this.parseTargetKey(instanceKey);
        if (resolved?.feature === feature && instanceKey in this.scopedStates) runChecks(instanceKey, feature);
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
    const out: { name: string; every: number | "frame"; key: string }[] = [];
    const collectTimers = (targetKey: string, feature: Feature) => {
      const timers = feature.definition.timers;
      if (!timers) return;
      const db = feature.definition.sync ? this.db() : {};
      const state = this.readableStateOf(targetKey);
      for (const [timer, definition] of Object.entries<any>(timers)) {
        const every = definition.every(state, db);
        if (every !== null && every !== undefined) {
          const name = `${targetKey}.${timer}`;
          out.push({ name, every: every as number | "frame", key: name });
        }
      }
    };
    for (const feature of this.features.values()) {
      if (!feature.definition.scoped) collectTimers(feature.feature, feature);
    }
    for (const instanceKey of [...this.mountedScoped].sort()) {
      const resolved = this.parseTargetKey(instanceKey);
      if (resolved && instanceKey in this.scopedStates) collectTimers(instanceKey, resolved.feature);
    }
    for (const [id, definition] of this.widgetDefs) {
      for (const [timer, { every: due }] of Object.entries(definition.timers ?? {})) {
        const state = this.widgets[id];
        const every = state && due(readOnly(state, "WidgetState", this.readable) as any);
        if (typeof every === "number" || every === "frame") {
          const name = `${WIDGET_TIMER}${id}#${timer}`;
          out.push({ name, every, key: name });
        }
      }
    }
    return out;
  }

  private allSingletonStateStamp(): (number | undefined)[] {
    const stamp: (number | undefined)[] = [];
    for (const [name, f] of this.features) {
      if (!f.definition.scoped) stamp.push(this.stateChanges.get(name));
    }
    return stamp;
  }

  /** Returns true when a cached view's exact state fields, derived cells, widgets, sync/presence, and scoped props are unchanged. */
  private viewMatches(targetKey: string, known: View, hasSync: boolean, readsAllState: boolean, scopedProps?: Record<string, any>): boolean {
    if (known.errorTargetChange !== undefined && (this.stateChanges.get(targetKey) ?? 0) !== known.errorTargetChange) return false;
    if (scopedProps !== undefined && !sameShallowProps(known.scopedProps, scopedProps)) return false;
    if (readsAllState || known.errorTargetChange !== undefined) {
      const stamp = this.allSingletonStateStamp();
      if (!known.allStateStamp || known.allStateStamp.length !== stamp.length) return false;
      for (let i = 0; i < stamp.length; i++) if (known.allStateStamp[i] !== stamp[i]) return false;
    }
    for (const [id, ver] of known.usedWidgets) {
      if (!this.widgetDefs.has(id) || (this.widgetChanges.get(id) ?? 0) !== ver) return false;
    }
    try {
      return this.depsValid(known.stateDeps, known.derivedDeps, known.syncDeps, hasSync);
    } catch {
      return false;
    }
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

  private viewInstance(
    targetKey: string,
    feature: Feature,
    call: Call,
    host: WidgetExpandHost,
    scopedProps?: Record<string, any>,
  ): Element[] {
    if (this.features.get(feature.feature) !== feature) throw new Error(`Add ${feature.feature} to the app's features list`);
    const { definition } = feature;
    if (definition.scoped && !(targetKey in this.scopedStates)) {
      this.scopedStates[targetKey] = firstValues(definition.state);
    }
    const hasSync = Boolean(definition.sync && this.syncStore && this.presenceStore);
    const readsAllState = Boolean((definition as any).__readsAllState);
    const known = this.views.get(targetKey);
    if (known && this.viewMatches(targetKey, known, hasSync, readsAllState, scopedProps)) return known.elements;

    const components = known?.components ?? new Components();
    const usedWidgets = new Map<string, number>();
    const tracker: ReadTracker = {
      stateDeps: new Map(),
      derivedDeps: new Map(),
      ...(hasSync && { syncDeps: { collections: new Map() } }),
      active: true,
    };
    const trackedState = this.makeTrackedState(targetKey, feature, tracker);
    const trackedDb = hasSync ? this.makeTrackedDb(tracker) : {};
    const trackedUses = this.uses(feature, call, tracker);
    const trackedDerived = this.makeDerivedProxy(targetKey, feature, tracker);
    let allStateStamp = readsAllState ? this.allSingletonStateStamp() : undefined;

    let made: Element[];
    let errorTargetChange: number | undefined;
    const getWidgetVer = (id: string) => (this.widgetDefs.has(id) ? (this.widgetChanges.get(id) ?? 0) : -1);
    try {
      made = components.update(
        () =>
          expand(
            definition.view(trackedState, this.callsFor(targetKey, feature, call), trackedDb, trackedUses, trackedDerived, scopedProps ?? EMPTY_OBJ),
            components,
            components,
            [],
            host,
          ),
        getWidgetVer,
        (id, ver) => usedWidgets.set(id, ver),
      );
    } catch (error) {
      errorTargetChange = this.stateChanges.get(targetKey) ?? 0;
      allStateStamp = this.allSingletonStateStamp();
      if (tracker.syncDeps && this.syncStore && this.presenceStore) {
        tracker.syncDeps.all = true;
        tracker.syncDeps.allStamp = [...this.syncStore.versionStamp(), this.presenceStore.stateVersion];
      }
      const msg = error instanceof Error ? error.message : String(error);
      if (this.onViewError) this.onViewError(error, targetKey);
      else console.error(`View error in feature "${targetKey}":`, error);
      made = [
        {
          type: "Surface",
          props: {
            color: "danger",
            label: `${targetKey} error`,
            children: [
              {
                type: "Text",
                props: {
                  role: "alert",
                  color: "danger",
                  children: [{ type: "text", props: { value: `Render error in ${targetKey}: ${msg}` } }],
                },
              },
            ],
          },
        },
      ];
    } finally {
      tracker.active = false;
    }
    const elements = reuse(known?.elements ?? [], made);
    this.views.set(targetKey, {
      stateDeps: tracker.stateDeps,
      derivedDeps: tracker.derivedDeps,
      usedWidgets,
      syncDeps: tracker.syncDeps,
      allStateStamp,
      scopedProps: scopedProps ? { ...scopedProps } : undefined,
      errorTargetChange,
      elements,
      components,
    });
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
    const placedSingletons = new Set<Feature>();
    const placedScoped = new Set<string>();
    const fillOne = (element: Element): Element | Element[] => {
      const feature: Feature = element.type;
      if (feature.feature) {
        if (feature.definition.scoped) {
          const props = element.props ?? {};
          const scopeId = String(props.id ?? props.key ?? "default");
          const instanceKey = `${feature.feature}:${scopeId}`;
          const view = this.viewInstance(instanceKey, feature, call, host, props);
          const inside = fill(placedScoped.has(instanceKey) ? copy(view) : view);
          placedScoped.add(instanceKey);
          return inside;
        }
        const view = this.viewInstance(feature.feature, feature, call, host);
        const inside = fill(placedSingletons.has(feature) ? copy(view) : view);
        placedSingletons.add(feature);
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
    const getWidgetVer = (id: string) => (this.widgetDefs.has(id) ? (this.widgetChanges.get(id) ?? 0) : -1);
    const mountedWidgets = new Set<string>();
    const nextScreen = reuse(
      this.screen,
      fill(
        this.components.update(
          () => expand(this.app.view(), this.components, this.components, [], host),
          getWidgetVer,
          (id) => mountedWidgets.add(id),
        ),
      ),
    );
    this.screen = nextScreen;
    this.mountedScoped = placedScoped;

    // Garbage-collect unmounted `defineInteraction` widget instances so dynamic lists/drawers stay O(mounted).
    if (this.widgetDefs.size > 0 || Object.keys(this.widgets).length > 0) {
      for (const f of placedSingletons) {
        const v = this.views.get(f.feature);
        if (v) for (const id of v.usedWidgets.keys()) mountedWidgets.add(id);
      }
      for (const instanceKey of placedScoped) {
        const v = this.views.get(instanceKey);
        if (v) for (const id of v.usedWidgets.keys()) mountedWidgets.add(id);
      }
      const evict = (id: string) => {
        if (mountedWidgets.has(id)) return;
        this.widgetDefs.delete(id);
        this.widgetMeta.delete(id);
        this.widgetChanges.delete(id);
        delete this.widgets[id];
      };
      for (const id of this.widgetDefs.keys()) evict(id);
      for (const id of Object.keys(this.widgets)) evict(id);
    }

    // Garbage-collect unmounted `scoped: true` feature instances (unless `keepAlive: true`).
    for (const instanceKey of Object.keys(this.scopedStates)) {
      if (placedScoped.has(instanceKey)) continue;
      if (this.parseTargetKey(instanceKey)?.feature.definition.keepAlive) continue;
      delete this.scopedStates[instanceKey];
      this.views.delete(instanceKey);
      this.stateChanges.delete(instanceKey);
      this.fieldVersions.delete(instanceKey);
      const prefix = `${instanceKey}\0`;
      for (const key of this.derivedCache.keys()) {
        if (key.startsWith(prefix)) this.derivedCache.delete(key);
      }
      if (this.pendingReverts.length > 0) {
        this.pendingReverts = this.pendingReverts.filter((r) => r.target !== instanceKey);
      }
    }

    return nextScreen;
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
  if (type.feature) elements.push({ type, props: type.definition.scoped ? { ...props } : {}, by });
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
  setPalette() {},
  focus() {},
};
function randomFrom(seed: number): () => number {
  let current = (seed % 2147483646) + 1;
  const next = () => ((current = (current * 48271) % 2147483647) - 1) / 2147483646;
  next();
  return next;
}
