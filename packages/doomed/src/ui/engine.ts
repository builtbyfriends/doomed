// Runs an app's features. Everything that happens is an entry, and the same entries always give the same state.
import { Components } from "./components";
import type { App, Element, Feature, GetRequest, Node, WriteRequest } from "./feature";
import { carryShape, firstValues, normalize, problem, shapeProblem } from "./fields";
import { readOnly, Recorder, unwrap } from "./recorder";
import { reuse } from "./reuse";

export type Entry = (
  | { type: "action"; name: string; input?: any; by: string }
  | { type: "timer"; name: string }
  | { type: "reply"; id: number; ok: true; value: any }
  | { type: "reply"; id: number; ok: false; error: string }
  | { type: "set"; name: string; value: any }
) & { at: number; seed: number };

export interface Pending {
  id: number;
  kind: "read" | "write";
  name: string;
  request: GetRequest | WriteRequest;
  input?: any;
  /** Of the writes with the same one, only one is on its way at a time. */
  queue?: string;
}

/** A write that wasn't sent yet. */
interface Unsent extends Pending {
  /** Milliseconds, while it waits for a later call to replace it. After that it only waits for its queue. */
  wait?: number;
}

/** What `data` says about a write. */
interface WriteStatus {
  running: boolean;
  sent: boolean;
  error: string | null;
  result: any;
}

/** What an entry did. */
export interface Outcome {
  number: number;
  entry: Entry;
  label: string;
  changes: string[];
  started: Pending[];
  failedChecks: string[];
  error?: string;
  /** Why the entry had no effect. */
  ignored?: string;
}

/** Everything that the engine knows, as plain data. An update continues from it. */
export interface Snapshot {
  state: Record<string, any>;
  replies: [slot: string, data: any][];
  newest: [slot: string, id: number][];
  shown: [read: string, value: any][];
  oldestThatCounts: [write: string, id: number][];
  pending: Pending[];
  /** Missing in what an earlier version of Doomed saved. */
  unsent?: Unsent[];
  results?: [write: string, result: Pick<WriteStatus, "error" | "result">][];
  nextId: number;
}

type Call = (name: string, input: any) => void;

/** What the view of a feature returned, and what it was made from. */
interface View {
  from: any[];
  /** A feature inside it is still an element of its own, because it can change without this one. */
  elements: Element[];
  components: Components;
}

/** Simulated step for a `"frame"` timer when there is no display. */
export const FRAME_MS = 16;

const IDLE = { status: "idle", ready: false, value: undefined, error: undefined, refreshing: false };
const LOADING = { ...IDLE, status: "loading" };
const NO_RESULT = { error: null, result: null };
/** `changed` can lead to other requests and values, but not forever. */
const MAX_ROUNDS = 10;

export function short(value: any, max = 60): string {
  if (value === undefined) return "nothing";
  const json = JSON.stringify(value);
  if (Array.isArray(value) && json.length > max) return `[${value.length} items]`;
  return json.length > max ? `${json.slice(0, max - 1)}…` : json;
}

export function requestText(request: GetRequest | WriteRequest): string {
  if ("post" in request) return `POST ${request.post}${request.body === undefined ? "" : ` ${short(request.body, 100)}`}`;
  return `GET ${request.get}${queryText(request)}`;
}

export function queryText({ query }: GetRequest): string {
  if (!query) return "";
  return `?${new URLSearchParams(Object.entries(query).map(([key, value]): [string, string] => [key, String(value)]))}`;
}

const noActions = (what: string) => () => {
  throw new Error(`${what} can't run actions`);
};

function deepEqualFallback(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqualFallback(a[i], b[i])) return false;
    return true;
  }
  const keysA = Object.keys(a as Record<string, unknown>);
  const keysB = Object.keys(b as Record<string, unknown>);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    if (!deepEqualFallback((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) return false;
  }
  return true;
}

export function deepEquals(a: unknown, b: unknown): boolean {
  return typeof Bun !== "undefined" ? Bun.deepEquals(a, b) : deepEqualFallback(a, b);
}

function mustNotWait(result: any, name: string): void {
  if (typeof result?.then === "function") throw new Error(`${name} is async. App code can't wait. Use a read or a write for requests`);
}

export class Engine {
  readonly state: Record<string, any> = {};
  readonly log: Outcome[] = [];
  private steps = 0;
  /** Requests that have no reply yet. */
  pending: Pending[] = [];
  private readonly features = new Map<string, Feature>();
  private readonly checkedFeatures: Feature[] = [];
  /** The replies to reads. A slot is the read's name and the request. */
  private readonly replies = new Map<string, any>();
  private readonly newest = new Map<string, number>();
  /** The request that each read needs now. */
  private readonly needed = new Map<string, string | null>();
  /** The value of each read that `changed` last ran for. */
  private readonly shown = new Map<string, any>();
  private readonly oldestThatCounts = new Map<string, number>();
  private unsent: Unsent[] = [];
  /** How the last reply to each write turned out. */
  private readonly results = new Map<string, Pick<WriteStatus, "error" | "result">>();
  /** An object is the same one until the status changes. */
  private readonly statuses = new Map<string, WriteStatus>();
  private nextId = 1;
  /** How many times the state of each feature changed. */
  private readonly stateChanges = new Map<string, number>();
  private readonly views = new Map<string, View>();
  private screen: Element[] = [];
  /** The components outside of all features. */
  private readonly components = new Components();
  /** Elements without a feature in them. */
  private readonly complete = new WeakSet<Element>();
  private lastCall: Call | undefined;

  constructor(
    readonly app: App,
    from?: Snapshot,
    /** For tests and commands. An app that runs for days would fill the memory with it. */
    private readonly keepsLog = true,
    /** Whether each step describes its changes. Only tests, commands and agents read them. */
    private readonly describes = keepsLog,
  ) {
    for (const feature of app.features) {
      if (this.features.has(feature.feature)) throw new Error(`Two features are named "${feature.feature}"`);
      this.features.set(feature.feature, feature);
      if (feature.definition.checks && Object.keys(feature.definition.checks).length > 0) this.checkedFeatures.push(feature);
      this.state[feature.feature] = firstValues(feature.definition.state);
    }
    for (const { feature, definition } of app.features) {
      const twice = Object.keys(definition.writes ?? {}).find((name) => definition.reads?.[name]);
      if (twice) throw new Error(`${feature} has a read and a write named "${twice}". Both are in \`data\`, so rename one`);
      for (const [as, used] of Object.entries<Feature>(definition.uses ?? {})) {
        if (!this.features.has(used.feature)) throw new Error(`${feature} uses ${as}, but ${as} isn't in the app's features list`);
      }
    }
    if (from) this.continueFrom(structuredClone(from));
    this.sendUnsent();
    this.sendNeeded(new Set());
    this.updateStatuses();
  }

  snapshot(): Snapshot {
    return structuredClone({
      state: this.state,
      replies: [...this.replies],
      newest: [...this.newest],
      shown: [...this.shown],
      oldestThatCounts: [...this.oldestThatCounts],
      pending: this.pending,
      unsent: this.unsent,
      results: [...this.results],
      nextId: this.nextId,
    });
  }

  /** What the next launch continues from. It fetches the data again, so only what `last` shows until then is kept. */
  saved(): Snapshot {
    return {
      state: this.state,
      replies: [],
      newest: [],
      shown: [...this.shown],
      oldestThatCounts: [...this.oldestThatCounts],
      pending: this.pending.filter(({ kind }) => kind === "write"),
      unsent: this.unsent,
      results: [...this.results],
      nextId: this.nextId,
    };
  }

  /** After the app was closed: the replies to writes that never arrived. Nobody knows if the server did them. */
  get unanswered() {
    return this.pending
      .filter(({ kind }) => kind === "write")
      .map(({ id }) => ({ type: "reply" as const, id, ok: false as const, error: "The app closed before the server replied" }));
  }

  /** The snapshot can be from another version of the app, so keep only what fits this one. */
  private continueFrom(from: Snapshot): void {
    for (const { feature, definition } of this.app.features) {
      const name = [feature, definition.was ?? []].flat().find((name) => name in from.state);
      this.state[feature] = carryShape(definition.state, name && from.state[name], feature);
    }
    this.nextId = from.nextId;
    this.pending = from.pending.filter(({ kind, name }) => this.definitionOf(kind, name));
    for (const [write, id] of from.oldestThatCounts) this.oldestThatCounts.set(write, id);
    this.unsent = (from.unsent ?? []).filter(({ name }) => this.definitionOf("write", name));
    for (const [name, { error, result }] of from.results ?? []) {
      const write = this.definitionOf("write", name);
      if (!write) continue;
      const value = write.result && result !== null ? normalize(write.result, result) : null;
      this.results.set(name, { error, result: value === null || problem(write.result, value, "") ? null : value });
    }

    const waiting = new Set(this.pending.map(({ id }) => id));
    const newest = new Map(from.newest);
    for (const [slot, data] of from.replies) {
      const read = this.definitionOf("read", slot.slice(0, slot.indexOf(" ")));
      if (!read) continue;
      if (!data.ready && !waiting.has(newest.get(slot)!)) continue;
      const value = data.ready ? normalize(read.value, data.value) : undefined;
      if (data.ready && problem(read.value, value, "")) continue;
      this.replies.set(slot, { ...data, value, refreshing: data.refreshing && waiting.has(newest.get(slot)!) });
      this.newest.set(slot, newest.get(slot)!);
    }
    for (const [name, last] of from.shown) {
      const read = this.definitionOf("read", name);
      const value = read && normalize(read.value, last);
      if (read && !problem(read.value, value, "")) this.shown.set(name, value);
    }
  }

  private definitionOf(kind: "read" | "write", name: string): any {
    const [feature, part] = name.split(".") as [string, string];
    return this.features.get(feature)?.definition[kind === "read" ? "reads" : "writes"]?.[part];
  }

  private find(name: string): [feature: Feature, part: string] {
    const [first, part = ""] = name.split(".") as [string, string?];
    const feature = this.features.get(first);
    if (!feature) throw new Error(`There is no feature "${first}". Features: ${[...this.features.keys()].join(", ")}`);
    return [feature, part];
  }

  /** The reads and writes of a feature. */
  data(feature: Feature): Record<string, any> {
    const writes = Object.keys(feature.definition.writes ?? {}).map((write) => [write, this.statuses.get(`${feature.feature}.${write}`)]);
    return { ...this.reads(feature), ...Object.fromEntries(writes) };
  }

  private reads({ feature, definition }: Feature): Record<string, any> {
    return Object.fromEntries(
      Object.keys(definition.reads ?? {}).map((read) => {
        const name = `${feature}.${read}`;
        const request = this.needed.get(name);
        const data = request ? (this.replies.get(`${name} ${request}`) ?? LOADING) : IDLE;
        return [read, { ...data, last: data.ready ? data.value : this.shown.get(name) }];
      }),
    );
  }

  /** What views get. An object is the same one until something in it changes, so that a component can tell from its props. */
  private readonly readable = new WeakMap<object, any>();
  private readonly readableReplies = new WeakMap<object, any>();
  private readableState = (feature: Feature) => readOnly(this.state[feature.feature], "State", this.readable);
  private readableData = (feature: Feature) => readOnly(this.data(feature), "Fetched data", this.readableReplies);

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

  private uses(feature: Feature, call: Call, refresh?: (feature: Feature, read: string) => void): any {
    return Object.fromEntries(
      Object.entries<Feature>(feature.definition.uses ?? {}).map(([as, used]) => [
        as,
        {
          state: this.readableState(used),
          data: this.readableData(used),
          actions: this.calls(used, call),
          refresh: (read: string) => {
            if (!refresh) throw new Error(`Only an action can refresh ${as}'s data`);
            refresh(used, read);
          },
        },
      ]),
    );
  }

  /** Finds which requests the state needs now, and starts those that are missing. */
  private sendNeeded(refresh: Set<string>): Pending[] {
    const started: Pending[] = [];
    for (const feature of this.features.values()) {
      for (const [read, definition] of Object.entries<any>(feature.definition.reads ?? {})) {
        const name = `${feature.feature}.${read}`;
        const request = unwrap(definition.request(this.readableState(feature), this.uses(feature, noActions(`The request of ${name}`))));
        const key = request ? JSON.stringify(request) : null;
        this.needed.set(name, key);
        if (key === null) continue;
        const slot = `${name} ${key}`;
        if (refresh.has(name)) this.forgetOthers(name, slot);
        const kept = this.replies.get(slot);
        if (kept && !refresh.has(name)) continue;
        const pending: Pending = { id: this.nextId++, kind: "read", name, request };
        this.replies.set(slot, kept?.ready ? { ...kept, refreshing: true } : LOADING);
        this.newest.set(slot, pending.id);
        started.push(pending);
      }
    }
    this.pending.push(...started);
    return started;
  }

  /** Sends each write whose turn it is. */
  private sendUnsent(): Pending[] {
    const started: Pending[] = [];
    this.unsent = this.unsent.filter((write) => {
      const isBusy = write.queue !== undefined && this.pending.some(({ queue }) => queue === write.queue);
      if (write.wait !== undefined || isBusy) return true;
      this.pending.push(write);
      started.push(write);
      return false;
    });
    return started;
  }

  private updateStatuses(): void {
    for (const { feature, definition } of this.features.values()) {
      for (const write of Object.keys(definition.writes ?? {})) {
        const name = `${feature}.${write}`;
        const sent = this.pending.some((pending) => pending.name === name && this.counts(pending));
        const running = sent || this.unsent.some((unsent) => unsent.name === name);
        const status = { running, sent, ...(this.results.get(name) ?? NO_RESULT) };
        const known = this.statuses.get(name);
        if (known && known.running === running && known.sent === sent && known.error === status.error && known.result === status.result) continue;
        this.statuses.set(name, status);
      }
    }
  }

  private counts = ({ id, name }: Pending): boolean => id >= (this.oldestThatCounts.get(name) ?? 0);

  private forgetOthers(read: string, slot: string): void {
    for (const other of [...this.replies.keys()]) {
      if (other === slot || !other.startsWith(`${read} `)) continue;
      this.replies.delete(other);
      this.newest.delete(other);
    }
  }

  apply(entry: Entry): Outcome {
    const outcome: Outcome = { number: ++this.steps, entry, label: "", changes: [], started: [], failedChecks: [] };
    const changes = new Recorder();
    const refresh = new Set<string>();
    const ignore = new Set<string>();
    let writes: Omit<Unsent, "id">[] = [];
    const random = randomFrom(entry.seed);

    const refreshRead = ({ feature, definition }: Feature, read: string) => {
      if (!definition.reads?.[read]) throw new Error(`${feature} has no read "${read}"`);
      refresh.add(`${feature}.${read}`);
    };
    const ignoreEarlier = (write: string) => {
      writes = writes.filter(({ name }) => name !== write);
      ignore.add(write);
    };
    const startWrite = (feature: Feature, write: string, definition: any, given: any, { wait = definition.wait }: { wait?: number } = {}) => {
      const input = unwrap(given);
      const wrong = shapeProblem(definition.input ?? {}, input, `writes.${write} input`);
      if (wrong) throw new Error(wrong);
      const name = `${feature.feature}.${write}`;
      if (definition.latest) ignoreEarlier(name);
      writes.push({
        kind: "write",
        name,
        input,
        request: unwrap(definition.request(input)),
        ...(definition.queue !== undefined && { queue: `${feature.feature}.${definition.queue}` }),
        ...(wait > 0 && { wait }),
      });
    };
    const context = (feature: Feature) => ({
      now: entry.at,
      random,
      data: this.readableData(feature),
      uses: this.uses(feature, run, refreshRead),
      refresh: (read: string) => refreshRead(feature, read),
      ignore: (write: string) => {
        const name = `${feature.feature}.${write}`;
        if (!this.definitionOf("write", name)) throw new Error(`${feature.feature} has no write "${write}"`);
        ignoreEarlier(name);
      },
      writes: Object.fromEntries(
        Object.entries<any>(feature.definition.writes ?? {}).map(([write, definition]) => [
          write,
          (input: any = {}, options?: { wait?: number }) => startWrite(feature, write, definition, input, options),
        ]),
      ),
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
    /** Runs app code. If it fails, or leaves a value that doesn't fit, nothing of it stays. */
    const attempt = (body: () => void, what = "") => {
      const before = changes.mark();
      refresh.clear();
      ignore.clear();
      writes = [];
      try {
        body();
        for (const name of changes.changedSince(before)) {
          const wrong = shapeProblem(this.features.get(name)!.definition.state, this.state[name], name);
          if (wrong) throw new Error(wrong);
        }
      } catch (error) {
        changes.undoTo(before);
        refresh.clear();
        ignore.clear();
        writes = [];
        outcome.error = `${what}${error instanceof Error ? error.message : error} (state unchanged)`;
      }
      // The writes that start now have this id or a later one, so they do count.
      for (const name of ignore) {
        this.oldestThatCounts.set(name, this.nextId);
        this.results.delete(name);
        this.unsent = this.unsent.filter((unsent) => unsent.name !== name);
      }
      for (const write of writes) {
        if (this.definitionOf("write", write.name).wait !== undefined) this.unsent = this.unsent.filter(({ name }) => name !== write.name);
        if (write.wait === undefined) this.results.delete(write.name);
        this.unsent.push({ id: this.nextId++, ...write });
      }
      outcome.started.push(...this.sendUnsent(), ...this.sendNeeded(refresh));
      this.updateStatuses();
    };

    switch (entry.type) {
      case "action": {
        const input = entry.input ?? {};
        outcome.label = [entry.name, Object.keys(input).length > 0 && short(input, 100), entry.by !== "person" && `(${entry.by})`].filter(Boolean).join(" ");
        attempt(() => run(entry.name, input));
        break;
      }
      case "timer": {
        outcome.label = `timer ${entry.name}`;
        const [name, part] = entry.name.split(".") as [string, string];
        const feature = this.features.get(name);
        const timer = feature?.definition.timers?.[part];
        const unsent = this.unsent.find((write) => write.name === entry.name && write.wait !== undefined);
        if (unsent) {
          delete unsent.wait;
          // Behind the writes that were called while it waited.
          this.unsent = [...this.unsent.filter((other) => other !== unsent), unsent];
          this.results.delete(unsent.name);
          attempt(() => {});
        } else if (feature && timer) attempt(() => mustNotWait(timer.run(stateOf(feature), context(feature)), entry.name));
        else outcome.ignored = "this version has no such timer";
        break;
      }
      case "set":
        outcome.label = `set ${entry.name}`;
        attempt(() => Object.assign(stateOf(this.find(entry.name)[0]), entry.value));
        break;
      case "reply":
        this.receive(entry, outcome, (feature, reply) => attempt(() => reply(stateOf(feature), context(feature), (read) => refreshRead(feature, read))));
        break;
    }
    this.runChanged((feature, name, changed, value) =>
      attempt(() => mustNotWait(changed(stateOf(feature), readOnly(value, "Fetched data"), context(feature)), `${name} changed`), `${name} changed: `),
    );

    for (const object of changes.changedObjects()) this.readable.delete(object);
    for (const name of changes.changedSince(0)) this.stateChanges.set(name, (this.stateChanges.get(name) ?? 0) + 1);
    if (this.describes) outcome.changes.push(...changes.describe(short));
    outcome.failedChecks = this.failedChecks();
    if (this.keepsLog) this.log.push(outcome);
    return outcome;
  }

  private receive(
    entry: Extract<Entry, { type: "reply" }>,
    outcome: Outcome,
    attempt: (feature: Feature, reply: (state: any, context: any, refresh: (read: string) => void) => void) => void,
  ): void {
    const pending = this.pending.find(({ id }) => id === entry.id);
    if (!pending) {
      outcome.label = `reply to request ${entry.id}`;
      outcome.ignored = "this version didn't send that request";
      return;
    }
    outcome.label = `reply to ${pending.name}: ${entry.ok ? short(entry.value) : `failed, ${entry.error}`}`;
    this.pending = this.pending.filter((other) => other !== pending);
    const definition = this.definitionOf(pending.kind, pending.name);
    const field = pending.kind === "read" ? definition.value : definition.result;
    const value = entry.ok && field ? normalize(field, entry.value) : undefined;
    const wrong = entry.ok && field ? problem(field, value, `${pending.name} reply`) : undefined;
    if (wrong) outcome.error = wrong;
    const error = entry.ok ? wrong : entry.error;

    if (pending.kind === "write") {
      const counts = this.counts(pending);
      if (counts) this.results.set(pending.name, { error: error ?? null, result: value ?? null });
      else outcome.ignored = "the app no longer waits for this reply";
      this.updateStatuses();
      attempt(this.find(pending.name)[0], (state, context, refresh) => {
        const { input } = pending;
        if (counts && error === undefined) mustNotWait(definition.done?.(state, { input, result: value }, context), `${pending.name} done`);
        if (counts && error !== undefined) mustNotWait(definition.failed?.(state, { input, error }, context), `${pending.name} failed`);
        // The server changed, whether or not the app still waits for it.
        if (error === undefined) (definition.refresh ?? []).forEach(refresh);
      });
      return;
    }
    const request = JSON.stringify(pending.request);
    const slot = `${pending.name} ${request}`;
    if (this.newest.get(slot) !== pending.id) {
      outcome.ignored = "a newer request replaced it";
      return;
    }
    this.replies.set(slot, error === undefined ? { ...IDLE, status: "ready", ready: true, value } : { ...IDLE, status: "failed", error });
    if (this.needed.get(pending.name) !== request) outcome.ignored = "kept, but the app now needs a different request";
    else outcome.changes.push(`${pending.name} is ${error === undefined ? "ready" : "failed"}`);
    // The request of another read can depend on this one.
    outcome.started.push(...this.sendNeeded(new Set()));
  }

  /** Runs `changed` for each read that has a different value than before. */
  private runChanged(run: (feature: Feature, name: string, changed: any, value: any) => void): void {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      let again = false;
      for (const feature of this.features.values()) {
        for (const [read, definition] of Object.entries<any>(feature.definition.reads ?? {})) {
          const name = `${feature.feature}.${read}`;
          const data = this.reads(feature)[read];
          const last = this.shown.get(name);
          if (!data.ready || last === data.value) continue;
          this.shown.set(name, data.value);
          if (!definition.changed || deepEquals(last, data.value)) continue;
          run(feature, name, definition.changed, data.value);
          again = true;
        }
      }
      if (!again) return;
    }
  }

  private failedChecks(): string[] {
    if (this.checkedFeatures.length === 0) return [];
    const failed: string[] = [];
    for (const feature of this.checkedFeatures) {
      for (const [name, check] of Object.entries<any>(feature.definition.checks!)) {
        try {
          if (!check(this.readableState(feature), this.readableData(feature), this.uses(feature, noActions("A check")))) {
            failed.push(`${feature.feature}: ${name}`);
          }
        } catch (error) {
          failed.push(`${feature.feature}: ${name}: ${error instanceof Error ? error.message : error}`);
        }
      }
    }
    return failed;
  }

  /** The timers that run now, and the writes that wait. Two with the same name but another key are not the same one. */
  timers(): { name: string; every: number | "frame"; key: string }[] {
    const waits = this.unsent.flatMap(({ name, id, wait }) => (wait === undefined ? [] : [{ name, every: wait as number | "frame", key: `${name}#${id}` }]));
    const timers = [...this.features.values()].flatMap((feature) =>
      Object.entries<any>(feature.definition.timers ?? {}).flatMap(([timer, definition]) => {
        const every = definition.every(this.readableState(feature));
        const name = `${feature.feature}.${timer}`;
        return every === null || every === undefined ? [] : [{ name, every: every as number | "frame", key: name }];
      }),
    );
    return [...timers, ...waits];
  }

  /** Everything that a view of this feature can show. The values are other objects after each change. */
  private shownBy({ feature, definition }: Feature): any[] {
    const reads = Object.keys(definition.reads ?? {}).flatMap((read) => {
      const name = `${feature}.${read}`;
      const request = this.needed.get(name);
      return [request, request && this.replies.get(`${name} ${request}`), this.shown.get(name)];
    });
    const writes = Object.keys(definition.writes ?? {}).map((write) => this.statuses.get(`${feature}.${write}`));
    return [this.stateChanges.get(feature), ...reads, ...writes];
  }

  private view(feature: Feature, call: Call): Element[] {
    if (this.features.get(feature.feature) !== feature) throw new Error(`Add ${feature.feature} to the app's features list`);
    const { definition } = feature;
    const from = [feature, ...Object.values<Feature>(definition.uses ?? {})].flatMap((used) => this.shownBy(used));
    const known = this.views.get(feature.feature);
    if (known && known.from.every((value, index) => value === from[index])) return known.elements;
    const components = known?.components ?? new Components();
    const made = components.update(() =>
      expand(definition.view(this.readableState(feature), this.calls(feature, call), this.readableData(feature), this.uses(feature, call)), components),
    );
    const elements = reuse(known?.elements ?? [], made);
    this.views.set(feature.feature, { from, elements, components });
    return elements;
  }

  /**
   * The screen, made only of foundations and plain text. `call` runs when someone uses it. Only the views that show
   * something that changed run again, and an element that is the same as last time is the same object.
   */
  render(call: Call): Element[] {
    if (call !== this.lastCall) this.views.clear();
    this.lastCall = call;
    const placed = new Set<Feature>();
    /** The elements of a feature, or the same element or one with other children. */
    const fillOne = (element: Element): Element | Element[] => {
      const feature: Feature = element.type;
      if (feature.feature) {
        const view = this.view(feature, call);
        // Each place needs its own elements, because the focus is on one of them.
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
    /** The same list if nothing in it changed. */
    const fill = (elements: Element[]): Element[] => {
      let filled: Element[] | undefined;
      elements.forEach((element, index) => {
        // Nothing on the last screen has a feature in it any more. Most rows of a long list are at the same place as then.
        const inside = element === this.screen[filled?.length ?? index] ? element : fillOne(element);
        if (inside === element) return void filled?.push(element);
        filled ??= elements.slice(0, index);
        if (Array.isArray(inside)) for (const one of inside) filled.push(one);
        else filled.push(inside);
      });
      return filled ?? elements;
    };
    return (this.screen = reuse(this.screen, fill(this.components.update(() => expand(this.app.view(), this.components)))));
  }
}

/** Runs components, and leaves foundations, plain text and features. */
function expand(node: Node, components: Components, by: object = components, elements: Element[] = []): Element[] {
  if (node === null || node === undefined || typeof node === "boolean" || node === "") return elements;
  if (Array.isArray(node)) {
    for (const item of node) expand(item, components, by, elements);
    return elements;
  }
  if (typeof node !== "object") {
    elements.push({ type: "text", props: { value: String(node) }, by });
    return elements;
  }
  const { type, props } = node;
  if (type === "fragment") return expand(props.children, components, by, elements);
  if (type.feature) elements.push({ type, props: {}, by });
  else if (type.foundation) {
    if (type.foundation === "Stack" && (props.start !== undefined || props.end !== undefined)) {
      const { start, end, children, ...rest } = props;
      const startItems = expand(start, components, by);
      const bodyItems = expand(children, components, by);
      const endItems = expand(end, components, by);
      const combined = [...startItems, ...bodyItems, ...endItems];
      elements.push({
        type: type.foundation,
        props: { ...rest, children: combined, ...(endItems.length > 0 && { endCount: endItems.length }) },
        by,
      });
    } else {
      elements.push({ type: type.foundation, props: { ...props, children: expand(props.children, components, by) }, by });
    }
  } else if (typeof type === "function") {
    const shown = components.elements(type, props, (props, before, by) => reuse(before, expand(type(props), components, by)));
    for (const element of shown) elements.push(element);
  } else throw new Error(`<${type}> isn't an element. Use the foundations: Text, Stack, Surface, Press, Input, Choice, Canvas`);
  return elements;
}

const copy = (elements: Element[]): Element[] =>
  elements.map(({ type, props, by }) => ({ type, by, props: props.children ? { ...props, children: copy(props.children) } : { ...props } }));

/** Always gives the same numbers for the same seed, so that a replay does what the app did. */
function randomFrom(seed: number): () => number {
  let current = (seed % 2147483646) + 1;
  const next = () => ((current = (current * 48271) % 2147483647) - 1) / 2147483646;
  next();
  return next;
}
