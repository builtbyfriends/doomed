// Normalized two-layer sync store: Confirmed base layer + O(k) copy-on-write optimistic overlay + rebase-on-sync.
import { carryShape, deepEquals, mergeRichTextShape, normalize, shapeHasRichText, shapeProblem } from "@doomed/protocol/fields";
import { readOnly, unwrap } from "@doomed/protocol/recorder";
import type {
  MutationRejection,
  OutboxMutation,
  PatchOp,
  PersistedSyncData,
  PullResponse,
  PushResponse,
  RbsrClientMessage,
  RbsrRangeRequest,
  SyncCookie,
  SyncStatus,
  SyncStatusKind,
} from "@doomed/protocol/sync";
import { buildRbsrClientMessage, compareRbsrKeys, fingerprintRecord, rbsrKey, type RbsrEntry } from "./rbsr";
import {
  indexKeyOf,
  randomDeviceId,
  type CollectionSchema,
  type CollectionTx,
  type CollectionView,
  type InverseMutation,
  type SyncCollectionsView,
  type SyncReadTx,
  type SyncSchema,
  type SyncTx,
} from "./schema";

/** Mutations of one client in the order of their numbers, and those of different clients by time. */
function inOrder(outbox: OutboxMutation[]): OutboxMutation[] {
  const latest = new Map<string, number>();
  return outbox
    .toSorted((a, b) => a.id - b.id)
    .map((mutation) => {
      // The clock can go back, but the numbers of a client can't.
      const at = Math.max(mutation.timestamp, latest.get(mutation.clientId) ?? -Infinity);
      latest.set(mutation.clientId, at);
      return { mutation, at };
    })
    .sort((a, b) => a.at - b.at || (a.mutation.clientId < b.mutation.clientId ? -1 : a.mutation.clientId > b.mutation.clientId ? 1 : a.mutation.id - b.mutation.id))
    .map(({ mutation }) => mutation);
}

/** The group after a sign-out. Tabs that sign out at the same time all get the same one. */
const nextGroupId = (id: string): string => {
  const [base, count = "0"] = id.split(".") as [string, string?];
  return `${base}.${Number(count) + 1}`;
};

const TOMBSTONE = Symbol("TOMBSTONE");
const MAX_HISTORY = 100;
type OverlayValue = Record<string, any> | typeof TOMBSTONE;

export interface HistoryEntry {
  mutationIds: number[];
  steps: InverseMutation[];
}

export interface StoreSnapshot {
  clientGroupId: string;
  clientId: string;
  nextMutationId: number;
  cookie: SyncCookie;
  scopes: Record<string, unknown> | null;
  scopesHash: string | null;
  lastSyncedAt: number | null;
  bootstrapped: boolean;
  online: boolean;
  syncing: boolean;
  authRequired: boolean;
  error: string | null;
  confirmed: Record<string, Record<string, any>[]>;
  outbox: OutboxMutation[];
  rejections: MutationRejection[];
  undoStack?: HistoryEntry[];
  redoStack?: HistoryEntry[];
}

export interface EnqueueDelta {
  kind: "enqueued" | "coalesced";
  mutation: OutboxMutation;
}

export interface PullCommitInfo {
  cookie: SyncCookie;
  scopesHash: string | null;
  lastSyncedAt: number;
  confirmedOps: PatchOp[];
  prunedMutationIds: number[];
  changedCollections: string[];
  newRejections: MutationRejection[];
  /** Present when multi-round RBSR needs another pull round to finish cold reconciliation. */
  nextReconcile?: RbsrClientMessage;
}

interface TransactionBackup {
  outbox: OutboxMutation[];
  nextMutationId: number;
  overlay: Map<string, Map<string, OverlayValue>>;
  touchedIds: Map<string, Set<string>>;
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
  rejections: MutationRejection[];
  /** Only when the action signed out. */
  cleared?: ClearedData;
}

/** What `clearAll()` removes besides the outbox, history and rejections. */
interface ClearedData {
  clientGroupId: string;
  confirmed: Map<string, Record<string, any>[]>;
  inFlightIds: number[];
  status: Pick<SyncStore, "cookie" | "lastSyncedAt" | "bootstrapped" | "error" | "authRequired">;
}

/**
 * High-performance normalized store for Doomed's sync engine.
 *
 * - Confirmed records live in per-collection maps with incrementally maintained secondary indexes.
 * - Pending outbox mutations replay onto a sparse copy-on-write overlay (`O(k)` per rebase, never cloning `N` confirmed rows).
 * - Preserves object reference identity (`===`) on unchanged records so view/row memoization stays 120 FPS.
 */
export class SyncStore<S extends SyncSchema<any, any, any> = SyncSchema<any, any, any>> {
  /** A new one after each `signOut()`, so that nothing that was asked for the last person fits. */
  clientGroupId: string;
  readonly clientId: string;
  nextMutationId = 1;
  cookie: SyncCookie = null;
  scopes: Record<string, unknown> | null = null;
  scopesHash: string | null = null;
  lastSyncedAt: number | null = null;
  bootstrapped = false;
  online = true;
  syncing = false;
  authRequired = false;
  error: string | null = null;

  /** Confirmed server mirror keyed by schema key -> id -> plain validated row. */
  private readonly confirmed = new Map<string, Map<string, Record<string, any>>>();
  /** Incrementally maintained confirmed secondary indexes: colKey -> indexName -> indexKey -> Set<id>. */
  private readonly confirmedIndexes = new Map<string, Map<string, Map<string, Set<string>>>>();
  /** Maps wire collection name (`col.collection`) -> schema key in `schema.collections`. */
  private readonly wireToKey = new Map<string, string>();
  /** Collections containing at least one `richText()` field (enables automatic Eg-walker CRDT merge). */
  private readonly richTextCollections = new Set<string>();
  /** Durable pending/rejected outbox ordered by ascending `id`. */
  outbox: OutboxMutation[] = [];
  /** Mutations currently in flight to `POST /sync/push` (frozen against coalescing). */
  private readonly inFlightIds = new Set<number>();
  /** Permanent server rejections surfaced in `db.sync.rejections`. */
  rejections: MutationRejection[] = [];
  /** Origin-scoped local undo/redo stacks capturing semantic inverse mutations. */
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];

  /** Sparse copy-on-write optimistic overlay over `confirmed`. */
  private overlay = new Map<string, Map<string, OverlayValue>>();
  /** Record IDs touched by at least one active pending outbox mutation. */
  private touchedIds = new Map<string, Set<string>>();

  /** Monotonic version counter per collection key (only bumps when that collection's effective view changes). */
  private readonly versions = new Map<string, number>();
  private statusVersion = 1;
  private cachedStatus: SyncStatus | undefined;

  /** Per-collection memoized query caches (invalidated only when `versions.get(key)` changes). */
  private readonly allCache = new Map<string, { version: number; rows: readonly Record<string, any>[] }>();
  private readonly byCache = new Map<string, { version: number; buckets: Map<string, readonly Record<string, any>[]> }>();
  private readonly readableRows = new WeakMap<object, any>();
  private readonly collectionViews = new Map<string, CollectionView<any, any>>();

  /** Active action transaction state (copy-on-write: `txBackup` is only materialized if a sync mutation occurs). */
  private txActive = false;
  private readonly txDeltas: EnqueueDelta[] = [];
  private txPendingHistory: HistoryEntry | null = null;
  private txBackup: TransactionBackup | undefined;

  constructor(
    readonly schema: S,
    initial?: Partial<StoreSnapshot> | PersistedSyncData,
  ) {
    this.clientGroupId = initial?.clientGroupId || randomDeviceId("cg");
    this.clientId = initial?.clientId || randomDeviceId("cl");
    this.nextMutationId = initial?.nextMutationId ?? 1;
    this.cookie = initial?.cookie ?? null;
    this.scopesHash = initial?.scopesHash ?? null;
    this.lastSyncedAt = initial?.lastSyncedAt ?? null;

    if (initial && "bootstrapped" in initial) {
      this.scopes = initial.scopes ?? null;
      this.bootstrapped = initial.bootstrapped ?? this.cookie !== null;
      this.online = initial.online ?? true;
      this.syncing = initial.syncing ?? false;
      this.authRequired = initial.authRequired ?? false;
      this.error = initial.error ?? null;
    } else {
      this.bootstrapped = this.cookie !== null;
    }

    for (const [key, col] of Object.entries<CollectionSchema>(schema.collections)) {
      this.confirmed.set(key, new Map());
      this.overlay.set(key, new Map());
      this.touchedIds.set(key, new Set());
      this.versions.set(key, 1);
      this.wireToKey.set(col.collection, key);
      this.wireToKey.set(key, key);
      for (const old of col.was ?? []) this.wireToKey.set(old, key);
      if (shapeHasRichText(col.fields)) this.richTextCollections.add(key);

      const idxMap = new Map<string, Map<string, Set<string>>>();
      for (const indexName of Object.keys(col.indexes)) idxMap.set(indexName, new Map());
      this.confirmedIndexes.set(key, idxMap);
      this.collectionViews.set(key, this.makeCollectionView(key, col));
    }

    // Hydrate confirmed records cleanly (carrying across schema evolutions via `carryShape`).
    const rawRecords = initial && "confirmed" in initial ? initial.confirmed : initial && "records" in initial ? initial.records : undefined;
    if (rawRecords) {
      for (const [rawCol, rows] of Object.entries(rawRecords)) {
        const key = this.wireToKey.get(rawCol);
        if (!key || !Array.isArray(rows)) continue;
        const col = schema.collections[key]!;
        for (const raw of rows) {
          if (!raw || typeof raw.id !== "string") continue;
          const carried = carryShape(col.fields, raw, key);
          this.setConfirmed(key, col, carried);
        }
      }
    }

    // Hydrate durable outbox & rejections.
    if (initial?.outbox) {
      this.outbox = inOrder(initial.outbox.filter((m) => Boolean(schema.mutators[m.name])).map((m) => structuredClone(m)));
      const maxId = this.outbox.reduce((max, m) => (m.clientId === this.clientId ? Math.max(max, m.id) : max), 0);
      if (this.nextMutationId <= maxId) this.nextMutationId = maxId + 1;
    }
    if (initial?.rejections) {
      this.rejections = initial.rejections.map((r) => structuredClone(r));
    }
    if (initial && "undoStack" in initial && Array.isArray(initial.undoStack)) {
      this.undoStack = structuredClone(initial.undoStack);
    }
    if (initial && "redoStack" in initial && Array.isArray(initial.redoStack)) {
      this.redoStack = structuredClone(initial.redoStack);
    }

    // Recompute optimistic overlay from hydrated outbox.
    this.rebase(new Set());
  }

  /** Serializes full store state for hot-swaps, replay snapshots, and tests. */
  snapshot(): StoreSnapshot {
    const confirmed: Record<string, Record<string, any>[]> = {};
    for (const [key, map] of this.confirmed) confirmed[key] = [...map.values()].map((row) => structuredClone(row));
    return {
      clientGroupId: this.clientGroupId,
      clientId: this.clientId,
      nextMutationId: this.nextMutationId,
      cookie: structuredClone(this.cookie),
      scopes: structuredClone(this.scopes),
      scopesHash: this.scopesHash,
      lastSyncedAt: this.lastSyncedAt,
      bootstrapped: this.bootstrapped,
      online: this.online,
      syncing: this.syncing,
      authRequired: this.authRequired,
      error: this.error,
      confirmed,
      outbox: structuredClone(this.outbox),
      rejections: structuredClone(this.rejections),
      undoStack: structuredClone(this.undoStack),
      redoStack: structuredClone(this.redoStack),
    };
  }

  /** Current status object (identity-stable until a status field changes). */
  status(): SyncStatus {
    if (this.cachedStatus) return this.cachedStatus;
    const pendingCount = this.pendingMutations().length;
    let status: SyncStatusKind = "idle";
    if (this.authRequired) status = "auth_required";
    else if (!this.online) status = "offline";
    else if (!this.bootstrapped && this.syncing) status = "booting";
    else if (this.syncing) status = "syncing";
    else if (this.error) status = "error";
    this.cachedStatus = Object.freeze({
      status,
      online: this.online,
      bootstrapped: this.bootstrapped,
      pendingCount,
      lastSyncedAt: this.lastSyncedAt,
      error: this.error,
      rejections: Object.freeze([...this.rejections]),
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
    });
    return this.cachedStatus;
  }

  /** Version stamp vector for `Engine.shownBy()` view memoization. */
  versionStamp(): number[] {
    const stamp: number[] = [this.statusVersion];
    for (const version of this.versions.values()) stamp.push(version);
    return stamp;
  }

  collectionVersion(key: string): number {
    return this.versions.get(key) ?? 0;
  }

  getSyncStatusVersion(): number {
    return this.statusVersion;
  }

  /** Returns the read-only `db.<col>` view handle for every declared collection. */
  collectionsView(): SyncCollectionsView<S> {
    return Object.fromEntries(this.collectionViews) as SyncCollectionsView<S>;
  }

  /** Pending (non-rejected) mutations awaiting server confirmation. */
  pendingMutations(): OutboxMutation[] {
    return this.outbox.filter((m) => m.status === "pending");
  }

  /** Marks mutations as in-flight so they cannot be mutated by `coalesceKey`. */
  markInFlight(ids: readonly number[]): void {
    for (const id of ids) this.inFlightIds.add(id);
  }

  clearInFlight(ids?: readonly number[]): void {
    if (!ids) this.inFlightIds.clear();
    else for (const id of ids) this.inFlightIds.delete(id);
  }

  /** Adopts an outbox mutation broadcast by another tab sharing the same local storage. */
  adoptExternalMutation(mutation: OutboxMutation): boolean {
    const idx = this.outbox.findIndex((m) => m.clientId === mutation.clientId && m.id === mutation.id);
    if (idx >= 0) {
      this.outbox[idx] = structuredClone(mutation);
    } else {
      this.outbox = inOrder([...this.outbox, structuredClone(mutation)]);
    }
    if (mutation.clientId === this.clientId) this.nextMutationId = Math.max(this.nextMutationId, mutation.id + 1);
    const affected = this.rebase(new Set());
    for (const key of affected) this.bumpCollection(key);
    this.bumpStatus();
    return true;
  }

  /** Starts an atomic savepoint around an action's optimistic mutations (lazy: zero clones unless sync state is mutated). */
  beginTransaction(): void {
    this.txActive = true;
    this.txDeltas.length = 0;
    this.txPendingHistory = null;
    this.txBackup = undefined;
  }

  /** Lazily snapshots pre-action sync state the first time an action actually mutates outbox/history/rejections. */
  private ensureTxBackup(): void {
    if (!this.txActive || this.txBackup) return;
    const overlayCopy = new Map<string, Map<string, OverlayValue>>();
    for (const [k, m] of this.overlay) overlayCopy.set(k, new Map(m));
    const touchedCopy = new Map<string, Set<string>>();
    for (const [k, s] of this.touchedIds) touchedCopy.set(k, new Set(s));
    this.txBackup = {
      outbox: structuredClone(this.outbox),
      nextMutationId: this.nextMutationId,
      overlay: overlayCopy,
      touchedIds: touchedCopy,
      undoStack: structuredClone(this.undoStack),
      redoStack: structuredClone(this.redoStack),
      rejections: structuredClone(this.rejections),
    };
  }

  /** Commits the active action transaction and returns the outbox mutations added or coalesced. */
  commitTransaction(): EnqueueDelta[] {
    const pendingHistory = this.txPendingHistory;
    const deltas = this.txDeltas.length > 0 ? this.txDeltas.splice(0) : [];
    this.txActive = false;
    this.txPendingHistory = null;
    this.txBackup = undefined;
    if (pendingHistory && pendingHistory.steps.length > 0) {
      this.pushHistory(this.undoStack, pendingHistory);
      this.redoStack = [];
      this.bumpStatus();
    }
    return deltas;
  }

  /** Atomically rolls back all optimistic mutations enqueued since `beginTransaction()`. */
  rollbackTransaction(): void {
    const backup = this.txBackup;
    this.txActive = false;
    this.txDeltas.length = 0;
    this.txPendingHistory = null;
    this.txBackup = undefined;
    if (!backup) return;
    this.outbox = backup.outbox;
    this.nextMutationId = backup.nextMutationId;
    this.overlay = backup.overlay;
    this.touchedIds = backup.touchedIds;
    this.undoStack = backup.undoStack;
    this.redoStack = backup.redoStack;
    this.rejections = backup.rejections;
    if (backup.cleared) {
      for (const [key, rows] of backup.cleared.confirmed) {
        for (const row of rows) this.setConfirmed(key, this.schema.collections[key]!, row);
      }
      for (const id of backup.cleared.inFlightIds) this.inFlightIds.add(id);
      this.clientGroupId = backup.cleared.clientGroupId;
      Object.assign(this, backup.cleared.status);
    }
    for (const key of this.versions.keys()) this.bumpCollection(key);
    this.bumpStatus();
  }

  private pushHistory(stack: HistoryEntry[], entry: HistoryEntry): void {
    stack.push(entry);
    if (stack.length > MAX_HISTORY) stack.splice(0, stack.length - MAX_HISTORY);
  }

  /**
   * Synchronously validates and applies an optimistic mutation, appending (or coalescing) into the outbox.
   * Throws cleanly with zero side effects if input validation or mutator execution fails.
   */
  enqueue(name: string, rawInput: unknown, timestamp: number, actor?: string | null): EnqueueDelta {
    return this.enqueueInternal(name, rawInput, timestamp, actor, true, true).delta;
  }

  /** Selectively undoes this client's latest reversible mutation without clobbering peers' concurrent edits. */
  undo(timestamp: number, actor?: string | null): boolean {
    if (this.undoStack.length === 0) return false;
    this.ensureTxBackup();
    const entry = this.undoStack.pop()!;
    const redoSteps: InverseMutation[] = [];
    const redoIds: number[] = [];
    for (const step of entry.steps) {
      const { delta, capturedInverse } = this.enqueueInternal(step.name, step.input ?? {}, timestamp, actor, false, false);
      redoIds.push(delta.mutation.id);
      if (capturedInverse) redoSteps.unshift(capturedInverse);
    }
    if (redoSteps.length > 0) this.pushHistory(this.redoStack, { mutationIds: redoIds, steps: redoSteps });
    this.bumpStatus();
    return true;
  }

  /** Reapplies this client's latest selectively undone mutation. */
  redo(timestamp: number, actor?: string | null): boolean {
    if (this.redoStack.length === 0) return false;
    this.ensureTxBackup();
    const entry = this.redoStack.pop()!;
    const undoSteps: InverseMutation[] = [];
    const undoIds: number[] = [];
    for (const step of entry.steps) {
      const { delta, capturedInverse } = this.enqueueInternal(step.name, step.input ?? {}, timestamp, actor, false, false);
      undoIds.push(delta.mutation.id);
      if (capturedInverse) undoSteps.unshift(capturedInverse);
    }
    if (undoSteps.length > 0) this.pushHistory(this.undoStack, { mutationIds: undoIds, steps: undoSteps });
    this.bumpStatus();
    return true;
  }

  /** Clears local undo and redo history stacks. */
  clearHistory(): void {
    if (this.undoStack.length === 0 && this.redoStack.length === 0) return;
    this.ensureTxBackup();
    this.undoStack = [];
    this.redoStack = [];
    this.bumpStatus();
  }

  private enqueueInternal(
    name: string,
    rawInput: unknown,
    timestamp: number,
    actor: string | null | undefined,
    allowCoalesce: boolean,
    recordToUndoStack: boolean,
  ): { delta: EnqueueDelta; capturedInverse: InverseMutation | null } {
    const mutator = this.schema.mutators[name];
    if (!mutator) throw new Error(`Unknown mutator "${name}". Declared: ${Object.keys(this.schema.mutators).join(", ")}`);
    const input = unwrap(rawInput ?? {});
    const inputErr = shapeProblem(mutator.input ?? {}, input, `mutators.${name} input`);
    if (inputErr) throw new Error(inputErr);

    // Check if the tail unsent mutation can be coalesced.
    const last = this.outbox.at(-1);
    const tail = last?.clientId === this.clientId ? last : undefined;
    let canCoalesce = false;
    let mergedInput = input;
    if (allowCoalesce && tail && tail.status === "pending" && tail.name === name && !this.inFlightIds.has(tail.id) && mutator.coalesceKey) {
      const prevKey = mutator.coalesceKey(tail.input);
      const nextKey = mutator.coalesceKey(input);
      if (prevKey != null && prevKey === nextKey) {
        canCoalesce = true;
        mergedInput = mutator.coalesce ? unwrap(mutator.coalesce(structuredClone(tail.input), input)) : input;
        const mergedErr = shapeProblem(mutator.input ?? {}, mergedInput, `mutators.${name} coalesced input`);
        if (mergedErr) throw new Error(mergedErr);
      }
    }

    if (canCoalesce && tail) {
      // Snapshot tail & recompute overlay cleanly; preserve original pre-coalesce undo inverse!
      this.ensureTxBackup();
      const prevInput = tail.input;
      const prevTimestamp = tail.timestamp;
      tail.input = structuredClone(mergedInput);
      tail.timestamp = timestamp;
      try {
        this.rebase(new Set(), actor, tail.id);
      } catch (err) {
        tail.input = prevInput;
        tail.timestamp = prevTimestamp;
        this.rebase(new Set(), actor);
        throw err;
      }
      const delta: EnqueueDelta = { kind: "coalesced", mutation: structuredClone(tail) };
      if (this.txActive) this.txDeltas.push(delta);
      this.bumpStatus();
      return { delta, capturedInverse: null };
    }

    // Evaluate optional semantic `inverse` hook against pre-mutation read-only state before applying `run`.
    let capturedInverse: InverseMutation | null = null;
    if (mutator.inverse) {
      const readTx = this.createReadTx();
      const inv = mutator.inverse(readTx as SyncReadTx<S["collections"]>, structuredClone(input), { now: timestamp, actor });
      if (typeof (inv as any)?.then === "function") {
        throw new Error(`Mutator "${name}" inverse hook is async. Inverse hooks must be synchronous`);
      }
      if (inv && typeof inv.name === "string") {
        if (!this.schema.mutators[inv.name]) {
          throw new Error(`Mutator "${name}" inverse returned unknown mutator "${inv.name}"`);
        }
        capturedInverse = { name: inv.name, input: structuredClone(unwrap(inv.input ?? {})) };
      }
    }

    // Fast path: test-apply the single new mutation on a scratch overlay layered over current overlay!
    const scratch = new Map<string, Map<string, OverlayValue>>();
    const touched = new Map<string, Set<string>>();
    for (const key of this.confirmed.keys()) {
      scratch.set(key, new Map());
      touched.set(key, new Set());
    }
    const tx = this.createTx(scratch, touched, /* readCurrentOverlay */ true);
    const result = mutator.run(tx as SyncTx<S["collections"]>, structuredClone(input), { now: timestamp, actor });
    if (typeof (result as any)?.then === "function") {
      throw new Error(`Mutator "${name}" is async. Mutators must be synchronous and deterministic`);
    }

    // Commit scratch into live overlay and append to outbox.
    this.ensureTxBackup();
    const mutation: OutboxMutation = {
      id: this.nextMutationId++,
      clientId: this.clientId,
      name,
      input: structuredClone(input),
      timestamp,
      status: "pending",
      attempts: 0,
      lastError: null,
      errorCode: null,
    };
    this.outbox.push(mutation);

    for (const [key, changes] of scratch) {
      if (changes.size === 0) continue;
      const targetOverlay = this.overlay.get(key)!;
      const targetTouched = this.touchedIds.get(key)!;
      let changed = false;
      for (const [id, val] of changes) {
        const prevEffective = this.effectiveRow(key, id);
        if (val !== TOMBSTONE && prevEffective && deepEquals(prevEffective, val)) {
          targetOverlay.set(id, prevEffective);
        } else {
          targetOverlay.set(id, val);
          changed = true;
        }
        targetTouched.add(id);
      }
      if (changed || changes.size > 0) this.bumpCollection(key);
    }

    if (recordToUndoStack && capturedInverse) {
      if (this.txActive) {
        this.txPendingHistory ??= { mutationIds: [], steps: [] };
        this.txPendingHistory.mutationIds.push(mutation.id);
        this.txPendingHistory.steps.unshift(capturedInverse);
      } else {
        this.pushHistory(this.undoStack, { mutationIds: [mutation.id], steps: [capturedInverse] });
        this.redoStack = [];
      }
    }

    const delta: EnqueueDelta = { kind: "enqueued", mutation: structuredClone(mutation) };
    if (this.txActive) this.txDeltas.push(delta);
    this.bumpStatus();
    return { delta, capturedInverse };
  }

  /**
   * Handles a `POST /sync/push` response: marks permanently rejected mutations (and surfaces them in `rejections`),
   * rebases immediately so rejected optimistic edits roll back cleanly, and applies any optional inline `pull`.
   */
  applyPushResponse(
    response: PushResponse,
    at: number,
    clientId = this.clientId,
  ): { rejected: MutationRejection[]; pullCommit?: PullCommitInfo } {
    const newRejections: MutationRejection[] = [];
    const resultsById = new Map(response.results.map((r) => [r.id, r]));

    for (const m of this.outbox) {
      if (m.clientId !== clientId) continue;
      if (m.id <= response.lastMutationId) this.inFlightIds.delete(m.id);
      const res = resultsById.get(m.id);
      if (res && res.status === "rejected" && m.status !== "rejected") {
        m.status = "rejected";
        m.errorCode = res.code;
        m.lastError = res.error;
        const rejection: MutationRejection = {
          mutationId: m.id,
          name: m.name,
          input: structuredClone(m.input),
          code: res.code,
          error: res.error,
          at,
        };
        this.rejections.push(rejection);
        newRejections.push(rejection);
      }
    }

    if (newRejections.length > 0) {
      // Remove rejected mutations from local undo/redo stacks so users never undo a mutation that never landed.
      const rejectedIdSet = new Set(newRejections.map((r) => r.mutationId));
      const pruneStack = (stack: HistoryEntry[]) =>
        stack.filter((entry) => !entry.mutationIds.some((id) => rejectedIdSet.has(id)));
      this.undoStack = pruneStack(this.undoStack);
      this.redoStack = pruneStack(this.redoStack);
    }

    if (response.pull) {
      const pullCommit = this.applyPullResponse(response.pull, at, newRejections);
      return { rejected: newRejections, pullCommit };
    }

    if (newRejections.length > 0) {
      // Immediately drop rejected mutations from optimistic overlay!
      this.rebase(new Set());
      this.bumpStatus();
    }
    return { rejected: newRejections };
  }

  /**
   * Applies a `POST /sync/pull` response atomically to the confirmed layer, prunes all outbox mutations confirmed by
   * `lastMutationIds[clientId]`, and rebases remaining pending mutations in O(k) time.
   */
  applyPullResponse(
    response: PullResponse,
    at: number,
    extraRejections: MutationRejection[] = [],
  ): PullCommitInfo {
    const confirmedChanged = new Set<string>();
    const normalizedOps: PatchOp[] = [];

    for (const op of response.patch) {
      if (op.op === "clear") {
        for (const [key, map] of this.confirmed) {
          if (map.size > 0) confirmedChanged.add(key);
          map.clear();
          for (const idx of this.confirmedIndexes.get(key)!.values()) idx.clear();
        }
        normalizedOps.push(op);
        continue;
      }
      if (op.op === "clearCollection") {
        const key = this.wireToKey.get(op.collection);
        if (!key) continue;
        const map = this.confirmed.get(key)!;
        if (map.size > 0) confirmedChanged.add(key);
        map.clear();
        for (const idx of this.confirmedIndexes.get(key)!.values()) idx.clear();
        normalizedOps.push({ op: "clearCollection", collection: key });
        continue;
      }
      const key = this.wireToKey.get(op.collection);
      if (!key) continue;
      const col = this.schema.collections[key]!;
      if (op.op === "put") {
        let value = normalize({ kind: "record", of: col.fields, first: {} }, op.value);
        if (shapeProblem(col.fields, value, "")) {
          value = carryShape(col.fields, op.value, `pull.${key}`);
        }
        const err = shapeProblem(col.fields, value, `pull.${key}`);
        if (err) throw new Error(err);
        const existing = this.confirmed.get(key)!.get(value.id);
        if (!existing || !deepEquals(existing, value)) {
          this.setConfirmed(key, col, value);
          confirmedChanged.add(key);
        }
        normalizedOps.push({ op: "put", collection: key, value });
      } else if (op.op === "patch") {
        const existing = this.confirmed.get(key)!.get(op.id);
        if (!existing) continue;
        let merged = normalize({ kind: "record", of: col.fields, first: {} }, { ...existing, ...op.fields, id: op.id });
        if (shapeProblem(col.fields, merged, "")) {
          merged = carryShape(col.fields, { ...existing, ...op.fields, id: op.id }, `pull.${key}`);
        }
        const err = shapeProblem(col.fields, merged, `pull.${key}`);
        if (err) throw new Error(err);
        if (!deepEquals(existing, merged)) {
          this.setConfirmed(key, col, merged);
          confirmedChanged.add(key);
        }
        normalizedOps.push({ op: "put", collection: key, value: merged });
      } else if (op.op === "del") {
        if (this.deleteConfirmed(key, col, op.id)) confirmedChanged.add(key);
        normalizedOps.push({ op: "del", collection: key, id: op.id });
      }
    }

    // Prune all outbox mutations whose id <= lastMutationIds[m.clientId].
    const prunedMutationIds: number[] = [];
    this.outbox = this.outbox.filter((m) => {
      const watermark = response.lastMutationIds[m.clientId] ?? 0;
      if (m.id <= watermark) {
        prunedMutationIds.push(m.id);
        this.inFlightIds.delete(m.id);
        return false;
      }
      return true;
    });

    const reconcileInProgress = Boolean(response.reconcile && !response.reconcile.done && response.reconcile.ranges?.length);
    if (!reconcileInProgress) {
      this.cookie = structuredClone(response.cookie);
      this.bootstrapped = true;
    }
    this.lastSyncedAt = at;
    this.error = null;
    this.authRequired = false;

    const changedCollections = this.rebase(confirmedChanged);
    this.bumpStatus();

    const nextReconcile = reconcileInProgress
      ? this.buildRbsrMessage(response.reconcile!.ranges, response.reconcile!.round, response.reconcile!.baseVersion)
      : undefined;

    return {
      cookie: this.cookie,
      scopesHash: this.scopesHash,
      lastSyncedAt: at,
      confirmedOps: normalizedOps,
      prunedMutationIds,
      changedCollections,
      newRejections: extraRejections,
      ...(nextReconcile && { nextReconcile }),
    };
  }

  /** Total confirmed record count across all synced collections. */
  confirmedCount(): number {
    let total = 0;
    for (const map of this.confirmed.values()) total += map.size;
    return total;
  }

  /**
   * Builds a Range-Based Set Reconciliation (RBSR) payload over the local confirmed mirror so a server whose
   * CVR was evicted (or restarted) can compute minimal `put`/`del` diffs without sending `{ op: "clear" }`.
   * Returns `undefined` when local confirmed state is empty and no explicit sub-ranges were requested.
   */
  buildRbsrMessage(
    requests?: readonly RbsrRangeRequest[],
    round = 0,
    baseVersion?: number,
  ): RbsrClientMessage | undefined {
    if ((!requests || requests.length === 0) && this.confirmedCount() === 0) return undefined;
    const entries: RbsrEntry[] = [];
    for (const [colKey, map] of this.confirmed) {
      for (const [id, row] of map) {
        entries.push({
          key: rbsrKey(colKey, id),
          collection: colKey,
          id,
          fp: fingerprintRecord(colKey, id, row),
        });
      }
    }
    entries.sort((a, b) => compareRbsrKeys(a.key, b.key));
    return buildRbsrClientMessage(entries, requests, round, baseVersion);
  }

  /** Updates transport-driven status fields (online, syncing, error, authRequired). */
  setTransportState(patch: Partial<Pick<SyncStore, "online" | "syncing" | "authRequired" | "error">>): boolean {
    let changed = false;
    if (patch.online !== undefined && patch.online !== this.online) {
      this.online = patch.online;
      changed = true;
    }
    if (patch.syncing !== undefined && patch.syncing !== this.syncing) {
      this.syncing = patch.syncing;
      changed = true;
    }
    if (patch.authRequired !== undefined && patch.authRequired !== this.authRequired) {
      this.authRequired = patch.authRequired;
      changed = true;
    }
    if (patch.error !== undefined && patch.error !== this.error) {
      this.error = patch.error;
      changed = true;
    }
    if (changed) this.bumpStatus();
    return changed;
  }

  /** Updates current scopes; returns true if scopes changed. */
  setScopes(scopes: Record<string, unknown> | null): boolean {
    const hash = scopes === null ? null : JSON.stringify(scopes);
    if (hash === this.scopesHash) return false;
    this.scopes = structuredClone(scopes);
    this.scopesHash = hash;
    return true;
  }

  dismissRejection(mutationId: number): boolean {
    if (!this.rejections.some((r) => r.mutationId === mutationId)) return false;
    this.ensureTxBackup();
    this.rejections = this.rejections.filter((r) => r.mutationId !== mutationId);
    this.bumpStatus();
    return true;
  }

  /** Clears all synced data, cookie, outbox, and rejections, and starts a new client group (used on `signOut()`). */
  clearAll(clientGroupId = nextGroupId(this.clientGroupId)): void {
    this.ensureTxBackup();
    if (this.txBackup) {
      this.txBackup.cleared ??= {
        clientGroupId: this.clientGroupId,
        confirmed: new Map([...this.confirmed].map(([key, map]) => [key, [...map.values()]])),
        inFlightIds: [...this.inFlightIds],
        status: {
          cookie: this.cookie,
          lastSyncedAt: this.lastSyncedAt,
          bootstrapped: this.bootstrapped,
          error: this.error,
          authRequired: this.authRequired,
        },
      };
    }
    for (const [key, map] of this.confirmed) {
      map.clear();
      this.overlay.get(key)!.clear();
      this.touchedIds.get(key)!.clear();
      for (const idx of this.confirmedIndexes.get(key)!.values()) idx.clear();
      this.bumpCollection(key);
    }
    this.clientGroupId = clientGroupId;
    this.txDeltas.length = 0;
    this.txPendingHistory = null;
    this.outbox = [];
    this.inFlightIds.clear();
    this.rejections = [];
    this.undoStack = [];
    this.redoStack = [];
    this.cookie = null;
    this.lastSyncedAt = null;
    this.bootstrapped = false;
    this.error = null;
    this.authRequired = false;
    this.bumpStatus();
  }

  // ---- Rebase engine ----

  /**
   * Recomputes the sparse optimistic overlay by replaying all active pending outbox mutations over `confirmed`.
   * Preserves object reference identity (`===`) on unchanged records and returns the list of collections that changed.
   */
  private rebase(confirmedChanged: Set<string>, actor?: string | null, strictMutationId?: number): string[] {
    const prevOverlay = this.overlay;
    const prevTouched = this.touchedIds;

    const nextOverlay = new Map<string, Map<string, OverlayValue>>();
    const nextTouched = new Map<string, Set<string>>();
    for (const key of this.confirmed.keys()) {
      nextOverlay.set(key, new Map());
      nextTouched.set(key, new Set());
    }

    for (const m of this.outbox) {
      if (m.status !== "pending") continue;
      const mutator = this.schema.mutators[m.name];
      if (!mutator) continue;

      // Apply each mutation into a scratch layer so a failed rebase of one mutation doesn't corrupt the rest.
      const scratch = new Map<string, Map<string, OverlayValue>>();
      const scratchTouched = new Map<string, Set<string>>();
      for (const key of this.confirmed.keys()) {
        scratch.set(key, new Map());
        scratchTouched.set(key, new Set());
      }
      const tx = this.createTx(scratch, scratchTouched, false, nextOverlay);
      try {
        mutator.run(tx as SyncTx<S["collections"]>, structuredClone(m.input), { now: m.timestamp, actor });
        for (const [key, changes] of scratch) {
          const dest = nextOverlay.get(key)!;
          for (const [id, val] of changes) dest.set(id, val);
        }
        for (const [key, ids] of scratchTouched) {
          const dest = nextTouched.get(key)!;
          for (const id of ids) dest.add(id);
        }
      } catch (err) {
        if (strictMutationId !== undefined && m.id === strictMutationId) throw err;
        // On rebase after remote changes, an earlier pending mutation may throw (e.g. parent deleted remotely);
        // keep it in outbox for server verdict while skipping its optimistic patch cleanly.
      }
    }

    const changedCollections: string[] = [];
    for (const key of this.confirmed.keys()) {
      const oldOv = prevOverlay.get(key)!;
      const newOv = nextOverlay.get(key)!;
      const oldT = prevTouched.get(key)!;
      const newT = nextTouched.get(key)!;
      const conf = this.confirmed.get(key)!;

      let colChanged = confirmedChanged.has(key) || oldT.size !== newT.size;
      if (!colChanged) {
        for (const id of oldT) {
          if (!newT.has(id)) {
            colChanged = true;
            break;
          }
        }
      }

      // Preserve exact object reference identity for unchanged overlay entries!
      for (const [id, nextVal] of newOv) {
        const prevVal = oldOv.has(id) ? oldOv.get(id) : conf.get(id);
        if (nextVal === TOMBSTONE) {
          if (prevVal !== TOMBSTONE && prevVal !== undefined) colChanged = true;
        } else if (prevVal && prevVal !== TOMBSTONE && deepEquals(prevVal, nextVal)) {
          newOv.set(id, prevVal);
        } else {
          colChanged = true;
        }
      }
      // Check keys that were in oldOv but removed in newOv (confirmed or rolled back).
      if (!colChanged) {
        for (const [id, oldVal] of oldOv) {
          if (newOv.has(id)) continue;
          const nowVal = conf.get(id);
          if (oldVal === TOMBSTONE ? nowVal !== undefined : !nowVal || !deepEquals(oldVal, nowVal)) {
            colChanged = true;
            break;
          }
        }
      }

      if (colChanged) {
        changedCollections.push(key);
      }
    }

    this.overlay = nextOverlay;
    this.touchedIds = nextTouched;
    for (const key of changedCollections) this.bumpCollection(key);
    return changedCollections;
  }

  // ---- Internal helpers ----

  private bumpCollection(key: string): void {
    this.versions.set(key, (this.versions.get(key) ?? 0) + 1);
  }

  private bumpStatus(): void {
    this.statusVersion++;
    this.cachedStatus = undefined;
  }

  private effectiveRow(key: string, id: string, customOverlay?: Map<string, Map<string, OverlayValue>>): Record<string, any> | undefined {
    const ov = (customOverlay ?? this.overlay).get(key);
    if (ov?.has(id)) {
      const val = ov.get(id);
      return val === TOMBSTONE ? undefined : val;
    }
    return this.confirmed.get(key)?.get(id);
  }

  private setConfirmed(key: string, col: CollectionSchema, row: Record<string, any>): void {
    const map = this.confirmed.get(key)!;
    const prev = map.get(row.id);
    if (prev) this.removeFromConfirmedIndexes(key, col, prev);
    map.set(row.id, row);
    this.addToConfirmedIndexes(key, col, row);
  }

  private deleteConfirmed(key: string, col: CollectionSchema, id: string): boolean {
    const map = this.confirmed.get(key)!;
    const prev = map.get(id);
    if (!prev) return false;
    this.removeFromConfirmedIndexes(key, col, prev);
    map.delete(id);
    return true;
  }

  private addToConfirmedIndexes(key: string, col: CollectionSchema, row: Record<string, any>): void {
    const idxMap = this.confirmedIndexes.get(key)!;
    for (const [indexName, fields] of Object.entries<readonly string[]>(col.indexes)) {
      const k = indexKeyOf(fields.map((f) => row[f]));
      const buckets = idxMap.get(indexName)!;
      let bucket = buckets.get(k);
      if (!bucket) buckets.set(k, (bucket = new Set()));
      bucket.add(row.id);
    }
  }

  private removeFromConfirmedIndexes(key: string, col: CollectionSchema, row: Record<string, any>): void {
    const idxMap = this.confirmedIndexes.get(key)!;
    for (const [indexName, fields] of Object.entries<readonly string[]>(col.indexes)) {
      const k = indexKeyOf(fields.map((f) => row[f]));
      const buckets = idxMap.get(indexName)!;
      const bucket = buckets.get(k);
      if (!bucket) continue;
      bucket.delete(row.id);
      if (bucket.size === 0) buckets.delete(k);
    }
  }

  private computeAll(key: string, overlays: Map<string, OverlayValue>[]): Record<string, any>[] {
    const conf = this.confirmed.get(key)!;
    let nonEmpty = 0;
    for (let i = 0; i < overlays.length; i++) if (overlays[i]!.size > 0) nonEmpty++;
    if (nonEmpty === 0) return [...conf.values()];

    const rows: Record<string, any>[] = [];
    if (overlays.length === 1) {
      const ov = overlays[0]!;
      for (const [id, row] of conf) {
        if (ov.has(id)) {
          const val = ov.get(id);
          if (val !== TOMBSTONE) rows.push(val!);
        } else {
          rows.push(row);
        }
      }
      for (const [id, val] of ov) {
        if (!conf.has(id) && val !== TOMBSTONE) rows.push(val);
      }
      return rows;
    }

    const seen = new Set<string>();
    for (const [id, row] of conf) {
      let hit = false;
      let val: OverlayValue | undefined;
      for (let i = overlays.length - 1; i >= 0; i--) {
        const ov = overlays[i]!;
        if (ov.has(id)) {
          hit = true;
          val = ov.get(id);
          break;
        }
      }
      if (hit) {
        seen.add(id);
        if (val !== TOMBSTONE) rows.push(val!);
      } else {
        rows.push(row);
      }
    }
    for (let o = 0; o < overlays.length; o++) {
      for (const [id] of overlays[o]!) {
        if (seen.has(id) || conf.has(id)) continue;
        seen.add(id);
        for (let i = overlays.length - 1; i >= 0; i--) {
          const ov = overlays[i]!;
          if (ov.has(id)) {
            const val = ov.get(id);
            if (val !== TOMBSTONE) rows.push(val!);
            break;
          }
        }
      }
    }
    return rows;
  }

  /** O(overlay) count without materializing confirmed rows. */
  private computeCount(key: string, overlays: Map<string, OverlayValue>[]): number {
    const conf = this.confirmed.get(key)!;
    let count = conf.size;
    if (overlays.length === 1) {
      for (const [id, val] of overlays[0]!) {
        const inConf = conf.has(id);
        if (val === TOMBSTONE && inConf) count--;
        else if (val !== TOMBSTONE && !inConf) count++;
      }
      return count;
    }
    const seen = new Set<string>();
    for (let i = overlays.length - 1; i >= 0; i--) {
      for (const [id, val] of overlays[i]!) {
        if (seen.has(id)) continue;
        seen.add(id);
        const inConf = conf.has(id);
        if (val === TOMBSTONE && inConf) count--;
        else if (val !== TOMBSTONE && !inConf) count++;
      }
    }
    return count;
  }

  /** O(matches + k) secondary index lookup combining confirmed index + sparse overlay(s). */
  private computeBy(
    key: string,
    col: CollectionSchema,
    indexName: string,
    values: readonly unknown[],
    overlays: Map<string, OverlayValue>[],
  ): Record<string, any>[] {
    const fields = (col.indexes as Record<string, readonly string[]>)[indexName];
    if (!fields) throw new Error(`Collection "${key}" has no index "${indexName}". Indexes: ${Object.keys(col.indexes).join(", ") || "none"}`);
    if (values.length !== fields.length) {
      throw new Error(`Index "${key}.${indexName}" expects ${fields.length} key value(s), got ${values.length}`);
    }
    const lookupKey = indexKeyOf(values);
    const conf = this.confirmed.get(key)!;
    const confirmedBucket = this.confirmedIndexes.get(key)!.get(indexName)!.get(lookupKey);

    const lookupOverlay = (id: string): { hit: boolean; value?: OverlayValue } => {
      for (let i = overlays.length - 1; i >= 0; i--) {
        const ov = overlays[i]!;
        if (ov.has(id)) return { hit: true, value: ov.get(id) };
      }
      return { hit: false };
    };

    const matches: Record<string, any>[] = [];
    const seen = new Set<string>();

    if (confirmedBucket) {
      for (const id of confirmedBucket) {
        const ov = lookupOverlay(id);
        if (ov.hit) {
          seen.add(id);
          if (ov.value !== TOMBSTONE && indexKeyOf(fields.map((f) => (ov.value as any)[f])) === lookupKey) {
            matches.push(ov.value!);
          }
        } else {
          const row = conf.get(id);
          if (row) matches.push(row);
        }
      }
    }

    for (const ov of overlays) {
      for (const [id] of ov) {
        if (seen.has(id)) continue;
        seen.add(id);
        const latest = lookupOverlay(id);
        if (latest.hit && latest.value !== TOMBSTONE) {
          if (indexKeyOf(fields.map((f) => (latest.value as any)[f])) === lookupKey) {
            matches.push(latest.value!);
          }
        }
      }
    }

    return matches;
  }

  private createReadTx(): Record<string, Pick<CollectionTx<any, any>, "get" | "has" | "all" | "count" | "by">> {
    const out: Record<string, Pick<CollectionTx<any, any>, "get" | "has" | "all" | "count" | "by">> = {};
    for (const [key, col] of Object.entries<CollectionSchema>(this.schema.collections)) {
      const ov = [this.overlay.get(key)!];
      const ro = (row: Record<string, any> | undefined) => (row ? readOnly(row, `Collection "${key}"`, this.readableRows) : undefined);
      out[key] = {
        get: (id) => ro(this.effectiveRow(key, id)),
        has: (id) => this.effectiveRow(key, id) !== undefined,
        all: () => this.computeAll(key, ov).map((r) => ro(r)!),
        count: () => this.computeCount(key, ov),
        by: (indexName, ...values) => this.computeBy(key, col, indexName, values, ov).map((r) => ro(r)!),
      };
    }
    return out;
  }

  private createTx(
    scratch: Map<string, Map<string, OverlayValue>>,
    touched: Map<string, Set<string>>,
    readCurrentOverlay: boolean,
    baseOverlay?: Map<string, Map<string, OverlayValue>>,
  ): Record<string, CollectionTx<any, any>> {
    const out: Record<string, CollectionTx<any, any>> = {};
    for (const [key, col] of Object.entries<CollectionSchema>(this.schema.collections)) {
      const baseOv = readCurrentOverlay ? this.overlay.get(key)! : baseOverlay?.get(key);
      const scratchOv = scratch.get(key)!;
      const ovStack = baseOv ? [baseOv, scratchOv] : [scratchOv];
      const ro = (row: Record<string, any> | undefined) => (row ? readOnly(row, `Collection "${key}"`, this.readableRows) : undefined);
      const getRow = (id: string): Record<string, any> | undefined => {
        if (scratchOv.has(id)) {
          const val = scratchOv.get(id);
          return val === TOMBSTONE ? undefined : val;
        }
        if (baseOv?.has(id)) {
          const val = baseOv.get(id);
          return val === TOMBSTONE ? undefined : val;
        }
        return this.confirmed.get(key)!.get(id);
      };

      out[key] = {
        get: (id) => ro(getRow(id)),
        has: (id) => getRow(id) !== undefined,
        all: () => this.computeAll(key, ovStack).map((r) => ro(r)!),
        count: () => this.computeCount(key, ovStack),
        by: (indexName, ...values) => this.computeBy(key, col, indexName, values, ovStack).map((r) => ro(r)!),
        put: (rawRow) => {
          const unwrapped = unwrap(rawRow);
          let normalized = normalize({ kind: "record", of: col.fields, first: {} }, unwrapped);
          const err = shapeProblem(col.fields, normalized, `${key}.put`);
          if (err) throw new Error(err);
          if (this.richTextCollections.has(key)) {
            const existing = getRow(normalized.id);
            if (existing) normalized = mergeRichTextShape(col.fields, existing, normalized);
          }
          scratch.get(key)!.set(normalized.id, normalized);
          touched.get(key)!.add(normalized.id);
        },
        patch: (id, rawFields) => {
          const existing = getRow(id);
          if (!existing) return;
          const fields = unwrap(rawFields);
          let merged = normalize({ kind: "record", of: col.fields, first: {} }, { ...existing, ...fields, id });
          const err = shapeProblem(col.fields, merged, `${key}.patch`);
          if (err) throw new Error(err);
          if (this.richTextCollections.has(key)) {
            merged = mergeRichTextShape(col.fields, existing, merged);
          }
          scratch.get(key)!.set(id, merged);
          touched.get(key)!.add(id);
        },
        delete: (id) => {
          if (getRow(id) === undefined) return;
          scratch.get(key)!.set(id, TOMBSTONE);
          touched.get(key)!.add(id);
        },
      };
    }
    return out;
  }

  private makeCollectionView(key: string, col: CollectionSchema): CollectionView<any, any> {
    const ro = (row: Record<string, any> | undefined) => (row ? readOnly(row, `Collection "${key}"`, this.readableRows) : undefined);

    return {
      get: (id) => ro(this.effectiveRow(key, id)),
      has: (id) => this.effectiveRow(key, id) !== undefined,
      count: () => {
        const conf = this.confirmed.get(key)!;
        const ov = this.overlay.get(key)!;
        let count = conf.size;
        for (const [id, val] of ov) {
          const inConf = conf.has(id);
          if (val === TOMBSTONE && inConf) count--;
          else if (val !== TOMBSTONE && !inConf) count++;
        }
        return count;
      },
      all: () => {
        const version = this.versions.get(key)!;
        const cached = this.allCache.get(key);
        if (cached && cached.version === version) return cached.rows;
        const rows = Object.freeze(this.computeAll(key, [this.overlay.get(key)!]).map((r) => ro(r)!));
        this.allCache.set(key, { version, rows });
        return rows;
      },
      by: (indexName, ...values) => {
        const version = this.versions.get(key)!;
        let entry = this.byCache.get(key);
        if (!entry || entry.version !== version) {
          entry = { version, buckets: new Map() };
          this.byCache.set(key, entry);
        }
        const cacheKey = `${indexName}\0${indexKeyOf(values)}`;
        const hit = entry.buckets.get(cacheKey);
        if (hit) return hit;
        const rows = Object.freeze(this.computeBy(key, col, indexName, values, [this.overlay.get(key)!]).map((r) => ro(r)!));
        entry.buckets.set(cacheKey, rows);
        return rows;
      },
      hasPending: (id) => this.touchedIds.get(key)!.has(id),
    };
  }
}
