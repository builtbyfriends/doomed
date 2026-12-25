// Normalized collection schemas, deterministic mutator definitions, presence schemas, and deterministic IDs.
import { describe, text, type Field, type Infer, type Shape } from "@doomed/protocol/fields";
import type { CursorPoint, PeerPresence, SyncStatus } from "@doomed/protocol/sync";

export type IndexDefinitions<Fields extends Shape> = Record<string, readonly (keyof Fields & string)[]>;

export interface CollectionOptions<Fields extends Shape, Indexes extends IndexDefinitions<Fields> = {}> {
  /** Secondary indexes for O(1) lookups via `.by(indexName, ...values)`. */
  indexes?: Indexes;
  /** Earlier names of this collection, so cached records survive renames across app updates. */
  was?: string | readonly string[];
}

export interface CollectionSchema<
  Name extends string = string,
  Fields extends Shape = Shape,
  Indexes extends Record<string, readonly string[]> = Record<string, readonly string[]>,
> {
  readonly collection: Name;
  /** Always includes `id: Field<string>` as the primary key. */
  readonly fields: { readonly id: Field<string> } & Fields;
  readonly indexes: Indexes;
  readonly was?: readonly string[];
  /** Phantom type carrier. */
  readonly _row?: { id: string } & Infer<Fields>;
}

/** Row type of a declared collection (always includes `id: string`). */
export type RowOf<C> = C extends CollectionSchema<any, infer Fields, any> ? { id: string } & Infer<Fields> : never;
export type IndexesOf<C> = C extends CollectionSchema<any, any, infer Indexes> ? Indexes : {};

/** Tuple of lookup key types matching an index's declared fields. */
export type IndexLookupArgs<Row, Fields extends readonly (keyof Row & string)[]> = {
  [K in keyof Fields]: Fields[K] extends keyof Row ? Row[Fields[K]] : never;
};

/**
 * Declares a normalized synced collection backed by Doomed's field types.
 * Every record automatically has a primary key `id: text()`.
 */
export function collection<
  const Name extends string,
  Fields extends Shape,
  const Indexes extends Record<string, readonly (keyof ({ id: Field<string> } & Fields) & string)[]> = {},
>(
  name: Name,
  fields: Fields,
  options?: {
    indexes?: Indexes;
    was?: string | readonly string[];
  },
): CollectionSchema<Name, Fields, Indexes> {
  if (!name || !/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(name)) {
    throw new Error(`Collection name "${name}" must start with a letter or underscore and contain only letters, digits, _ or -`);
  }
  if ("id" in fields && fields.id?.kind !== "text") {
    throw new Error(`Collection "${name}" field "id" is the primary key and must be text()`);
  }
  const fullFields = ({ id: text(), ...fields } as unknown) as { readonly id: Field<string> } & Fields;
  const indexes = (options?.indexes ?? {}) as Indexes;
  for (const [indexName, cols] of Object.entries(indexes)) {
    if (!Array.isArray(cols) || cols.length === 0) {
      throw new Error(`Collection "${name}" index "${indexName}" must list at least one field`);
    }
    for (const col of cols) {
      if (!(col in fullFields)) {
        throw new Error(`Collection "${name}" index "${indexName}" references unknown field "${col}"`);
      }
    }
  }
  const was = options?.was === undefined ? undefined : [options.was].flat();
  return { collection: name, fields: fullFields, indexes, was };
}

/** Read-only query handle exposed to views, checks, and actions (`db.<collection>`). */
export interface CollectionView<Row extends { id: string }, Indexes extends Record<string, readonly (keyof Row & string)[]>> {
  get(id: string): Row | undefined;
  has(id: string): boolean;
  all(): readonly Row[];
  count(): number;
  by<K extends keyof Indexes & string>(index: K, ...values: IndexLookupArgs<Row, Indexes[K]>): readonly Row[];
  /** True if any unconfirmed local outbox mutation currently modifies or deletes this record. */
  hasPending(id: string): boolean;
}

/** Transactional read/write handle exposed inside mutators (`tx.<collection>`). */
export interface CollectionTx<Row extends { id: string }, Indexes extends Record<string, readonly (keyof Row & string)[]>> {
  get(id: string): Row | undefined;
  has(id: string): boolean;
  all(): readonly Row[];
  count(): number;
  by<K extends keyof Indexes & string>(index: K, ...values: IndexLookupArgs<Row, Indexes[K]>): readonly Row[];
  /** Schema-validated upsert (requires `id: string`). */
  put(row: Row): void;
  /** Partial field update. No-ops cleanly if the record was concurrently deleted during rebase. */
  patch(id: string, fields: Partial<Omit<Row, "id">>): void;
  /** Deletes a record by id (no-op if already absent). */
  delete(id: string): void;
}

export type CollectionsMap = Record<string, CollectionSchema<any, any, any>>;

export type SyncTx<Cols extends CollectionsMap> = {
  [K in keyof Cols]: CollectionTx<RowOf<Cols[K]>, IndexesOf<Cols[K]>>;
};

/** Read-only transactional handle passed to mutator `inverse` hooks to capture pre-mutation state cleanly. */
export type SyncReadTx<Cols extends CollectionsMap> = {
  [K in keyof Cols]: Pick<CollectionTx<RowOf<Cols[K]>, IndexesOf<Cols[K]>>, "get" | "has" | "all" | "count" | "by">;
};

/** Semantic inverse mutation returned by a mutator's `inverse` hook for origin-scoped collaborative undo/redo. */
export interface InverseMutation {
  name: string;
  input?: Record<string, any>;
}

export interface MutatorContext {
  /** Authoritative timestamp: deterministic entry timestamp on client, server clock on server. */
  now: number;
  /** Optional authenticated actor identifier (when provided by auth/server). */
  actor?: string | null;
}

export interface MutatorDef<Cols extends CollectionsMap, InputShape extends Shape = Shape> {
  input?: InputShape;
  /**
   * Optional key for coalescing consecutive unsent mutations in the local outbox (e.g. rapid typing or drags).
   * Once a mutation is in-flight, it is frozen and never coalesced.
   */
  coalesceKey?: (input: Infer<InputShape>) => string | null | undefined;
  /** Optional custom merge when coalescing two consecutive unsent mutations with the same `coalesceKey`. */
  coalesce?: (previous: Infer<InputShape>, next: Infer<InputShape>) => Infer<InputShape>;
  /**
   * Optional origin-scoped inverse hook evaluated immediately before `run` executes on the local client.
   * Return `{ name, input }` to enable selective collaborative `sync.undo()` / `sync.redo()` without clobbering peers' edits.
   */
  inverse?: (tx: SyncReadTx<Cols>, input: Infer<InputShape>, context: MutatorContext) => InverseMutation | null | undefined;
  /** Pure deterministic mutation applied optimistically on the client and authoritatively on the server. */
  run: (tx: SyncTx<Cols>, input: Infer<InputShape>, context: MutatorContext) => void;
}

export interface PresenceDefinition<StateShape extends Shape = {}> {
  /** Enables automatic native/web pointer capture and 120 FPS interpolated remote cursor overlays. */
  cursors?: boolean;
  /** Custom typed ephemeral fields shared with peers in the same scope (e.g. `name`, `color`, `typingIn`). */
  state?: StateShape;
  /** Cursor broadcast throttle interval in ms (defaults to 33 ms / ~30 Hz; minimum 16 ms / 60 Hz). */
  cursorThrottleMs?: number;
}

export interface PresenceView<PresenceState = Record<string, any>> {
  readonly self: PeerPresence<PresenceState>;
  readonly peers: readonly PeerPresence<PresenceState>[];
}

export interface SyncDefinition<
  Cols extends CollectionsMap,
  MutatorInputs = {},
  PresenceStateShape extends Shape = {},
  MutatorNames extends PropertyKey = never,
> {
  collections: Cols;
  presence?: PresenceDefinition<PresenceStateShape>;
  mutators: {
    [K in keyof MutatorInputs]: {
      input?: MutatorInputs[K];
      coalesceKey?: (input: Infer<MutatorInputs[K]>) => string | null | undefined;
      coalesce?: (previous: Infer<MutatorInputs[K]>, next: Infer<MutatorInputs[K]>) => Infer<MutatorInputs[K]>;
      inverse?: (
        tx: SyncReadTx<NoInfer<Cols>>,
        input: Infer<MutatorInputs[K]>,
        context: MutatorContext,
      ) => InverseMutation | null | undefined;
      run: (tx: SyncTx<NoInfer<Cols>>, input: Infer<MutatorInputs[K]>, context: MutatorContext) => void;
    };
  } & { [K in MutatorNames]: unknown };
}

type AllMutators<Cols extends CollectionsMap, Inputs, Names extends PropertyKey> = {
  [K in Names | keyof Inputs]: MutatorDef<Cols, K extends keyof Inputs ? (Inputs[K] extends Shape ? Inputs[K] : {}) : {}>;
};

export interface SyncSchema<
  Cols extends CollectionsMap = CollectionsMap,
  Mutators extends Record<string, MutatorDef<Cols, any>> = Record<string, MutatorDef<Cols, any>>,
  PresenceStateShape extends Shape = {},
> {
  readonly collections: Cols;
  readonly mutators: Mutators;
  readonly presence: {
    readonly cursors: boolean;
    readonly state: PresenceStateShape;
    readonly cursorThrottleMs: number;
  };
  /** Deterministic schema fingerprint across collection shapes, indexes, presence, and mutator input shapes. */
  readonly schemaHash: string;
}

export type SyncCollectionsView<S extends SyncSchema<any, any, any>> = S extends SyncSchema<infer Cols, any, any>
  ? { readonly [K in keyof Cols]: CollectionView<RowOf<Cols[K]>, IndexesOf<Cols[K]>> }
  : {};

export type SyncPresenceStateOf<S extends SyncSchema<any, any, any>> = S extends SyncSchema<any, any, infer P> ? Infer<P> : {};

export type SyncDbView<S extends SyncSchema<any, any, any>> = SyncCollectionsView<S> & {
  readonly sync: SyncStatus;
  readonly presence: PresenceView<SyncPresenceStateOf<S>>;
};

type MutatorInputOf<M> = M extends MutatorDef<any, infer I> ? Infer<I> : {};
type MutatorCaller<Input> = {} extends Input ? (input?: {}) => number : (input: Input) => number;

export type SyncMutateCalls<S extends SyncSchema<any, any, any>> = S extends SyncSchema<any, infer Mutators, any>
  ? { readonly [K in keyof Mutators]: MutatorCaller<MutatorInputOf<Mutators[K]>> }
  : {};

export interface SyncActionControls<State = Record<string, any>> {
  /** Triggers an immediate pull from the server (when online). */
  pull(): void;
  /** Retries pushing pending mutations or reconnecting immediately. */
  retry(): void;
  /** Dismisses one permanent rejection banner from `db.sync.rejections`. */
  dismissRejection(mutationId: number): void;
  /**
   * Binds a local UI state rollback patch to a pending optimistic mutation ID.
   * Automatically restored if the server permanently rejects that mutation, and discarded when confirmed.
   */
  revertOnReject(mutationId: number, patch: Partial<State>): void;
  /** Selectively undoes this client's latest reversible mutation without clobbering remote peers' edits. */
  undo(): boolean;
  /** Reapplies this client's latest undone mutation. */
  redo(): boolean;
  /** Clears this client's local undo/redo history stacks. */
  clearHistory(): void;
  /** Sets or updates bearer auth credentials for the sync transport (kept out of recordings). */
  setAuth(credentials: { token: string; refreshToken?: string }): void;
  /** Signs out: disconnects live stream, clears auth credentials, and wipes synced local data. */
  signOut(): void;
}

export interface PresenceActionControls<PresenceState = Record<string, any>> {
  /** Updates local ephemeral presence fields (never persisted to disk or outbox). */
  set(partial: Partial<PresenceState>): void;
  /** Explicitly sets local cursor coordinates (useful in custom canvas tools or tests). */
  setCursor(cursor: CursorPoint | null): void;
}

/** Declares a complete sync schema shared between Doomed clients and the sync server. */
export function defineSync<
  Cols extends CollectionsMap,
  MutatorInputs = {},
  PresenceStateShape extends Shape = {},
  MutatorNames extends PropertyKey = never,
>(
  definition: SyncDefinition<Cols, MutatorInputs, PresenceStateShape, MutatorNames>,
): SyncSchema<Cols, AllMutators<Cols, MutatorInputs, MutatorNames>, PresenceStateShape> {
  for (const [key, col] of Object.entries(definition.collections)) {
    if (key === "sync" || key === "presence") {
      throw new Error(`Collection key "${key}" is reserved. Pick another name in defineSync({ collections })`);
    }
    if (!col?.collection || !col?.fields) {
      throw new Error(`Invalid collection "${key}". Create it with collection("${key}", { ... })`);
    }
  }
  const presence = {
    cursors: Boolean(definition.presence?.cursors),
    state: (definition.presence?.state ?? {}) as PresenceStateShape,
    cursorThrottleMs: Math.max(16, definition.presence?.cursorThrottleMs ?? 33),
  };
  const mutators = definition.mutators as unknown as AllMutators<Cols, MutatorInputs, MutatorNames>;
  const schemaHash = computeSchemaHash(definition.collections, mutators, presence.state);
  return {
    collections: definition.collections,
    mutators,
    presence,
    schemaHash,
  };
}

/** Builds a canonical composite index lookup key from typed field values. */
export function indexKeyOf(values: readonly unknown[]): string {
  if (values.length === 1) {
    const v = values[0];
    if (typeof v === "string") return `s:${v}`;
    if (typeof v === "number") return `n:${v}`;
    if (typeof v === "boolean") return `b:${v ? 1 : 0}`;
    if (v === null) return "null";
  }
  return JSON.stringify(values);
}

/** Deterministic FNV-1a 64-bit hex digest (zero Node/crypto imports so desktop & web match identically). */
function computeSchemaHash(collections: CollectionsMap, mutators: Record<string, MutatorDef<any, any>>, presenceState: Shape): string {
  const canonical = JSON.stringify({
    collections: Object.keys(collections)
      .sort()
      .map((key) => {
        const col = collections[key]!;
        return [
          key,
          col.collection,
          Object.keys(col.fields)
            .sort()
            .map((f) => [f, describe(col.fields[f]!)]),
          Object.keys(col.indexes)
            .sort()
            .map((idx) => [idx, col.indexes[idx]]),
        ];
      }),
    mutators: Object.keys(mutators)
      .sort()
      .map((name) => {
        const input = mutators[name]!.input ?? {};
        return [
          name,
          Object.keys(input)
            .sort()
            .map((f) => [f, describe(input[f]!)]),
        ];
      }),
    presence: Object.keys(presenceState)
      .sort()
      .map((f) => [f, describe(presenceState[f]!)]),
  });

  let h1 = 0x811c9dc5n;
  let h2 = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask64 = 0xffffffffffffffffn;
  for (let i = 0; i < canonical.length; i++) {
    const c = BigInt(canonical.charCodeAt(i));
    h1 = ((h1 ^ c) * 0x01000193n) & 0xffffffffn;
    h2 = ((h2 ^ c) * prime) & mask64;
  }
  return h2.toString(16).padStart(16, "0").slice(0, 12) + h1.toString(16).padStart(8, "0").slice(0, 4);
}

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/**
 * Generates a deterministic, lexicographically sortable 22-char ULID-style ID from `(at, seed, seq)`.
 * Identical across client replay, `doomed test`, `doomed rewind`, and server execution.
 */
export function deterministicUid(at: number, seed: number, seq: number): string {
  // 48-bit timestamp -> 10 base32 chars
  let ts = Math.max(0, Math.floor(at));
  let out = "";
  for (let i = 9; i >= 0; i--) {
    out = CROCKFORD[ts % 32]! + out;
    ts = Math.floor(ts / 32);
  }
  // 60 bits of deterministic entropy mixed from (seed, seq) -> 12 base32 chars
  let s = ((seed ^ Math.imul(seq + 1, 0x9e3779b1)) >>> 0) || 1;
  for (let i = 0; i < 12; i++) {
    s = Math.imul(s ^ (s >>> 15), 0x85ebca6b) >>> 0;
    s = (s ^ (s >>> 13)) >>> 0;
    out += CROCKFORD[s & 31]!;
    s = (s + 0x7f4a7c15 + seq) >>> 0;
  }
  return out;
}

/** Generates a non-deterministic unique client/group identifier (for persistent local device identity). */
export function randomDeviceId(prefix: string): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let body = "";
  for (const b of bytes) body += CROCKFORD[b & 31]!;
  return `${prefix}_${body}`;
}
