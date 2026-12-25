// Runtime-agnostic Doomed Sync Server Core (zero `bun:*` or `node:*` imports).
// Implements HTTP push/pull + WebSocket live / SSE fallback + presence rooms + CVR diffing + RBSR cold recovery.
import { carryShape, deepEquals, firstValues, mergeRichTextShape, normalize, shapeHasRichText, shapeProblem } from "@doomed/protocol/fields";
import { unwrap } from "@doomed/protocol/recorder";
import {
  PROTOCOL_VERSION,
  type CursorPoint,
  type LiveClientFrame,
  type LiveServerFrame,
  type MutationResult,
  type PatchOp,
  type PeerPresence,
  type PullRequest,
  type PullResponse,
  type PushRequest,
  type PushResponse,
} from "@doomed/protocol/sync";
import {
  compareRbsrKeys,
  fingerprintRecord,
  rbsrKey,
  reconcileRbsrServerStep,
  type RbsrServerEntry,
  type RbsrServerStepOptions,
} from "../rbsr";
import { indexKeyOf, type CollectionSchema, type CollectionTx, type MutatorContext, type SyncSchema, type SyncTx } from "../schema";

/** Permanent domain rejection thrown inside a server mutator (advances `lastMutationId` and rolls back client). */
export class SyncRejectError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "SyncRejectError";
  }
}

/** Rejects a client mutation permanently with a typed error code (e.g., `"conflict"`, `"forbidden"`, `"not_found"`). */
export function reject(code: string, message: string): SyncRejectError {
  return new SyncRejectError(code, message);
}

export interface SyncBackend {
  getVersion(): number;
  nextVersion(): number;
  getLastMutationId(clientId: string): number;
  getLastMutationIds(clientGroupId: string): Record<string, number>;
  recordClientMutation(clientGroupId: string, clientId: string, mutationId: number): void;
  getRecord(collection: string, id: string): Record<string, any> | undefined;
  getAllRecords(collection: string): Record<string, any>[];
  /** Returns all live records with their last-modified version (used by per-client CVR diffing). */
  getAllVersionedRecords?(): Array<{ collection: string; id: string; row: Record<string, any>; version: number }>;
  putRecord(collection: string, row: Record<string, any>, version: number): void;
  deleteRecord(collection: string, id: string, version: number): void;
  getChangesSince(sinceVersion: number): { full: boolean; version: number; patch: PatchOp[] };
  getAllAsPatch(): { version: number; patch: PatchOp[] };
  transaction<T>(fn: () => T): T;
  /** Plain snapshot of all collections (used by `AppTest.server` and `doomed data`). */
  snapshotData(): Record<string, Record<string, any>[]>;
  /** Replaces all records from a plain snapshot (used by `Session` replay and `doomed data`). */
  restoreData(data: Record<string, Record<string, any>[]>): void;
  /** Full exact state checkpoint (version, records, tombstones, client mutation watermarks) for BFS branching. */
  checkpoint?(): unknown;
  /** Restores exact backend state from a prior `checkpoint()`. */
  restore?(snap: unknown): void;
  close?(): void;
}

/** In-memory sync backend ideal for deterministic `doomed test`, `doomed explore`, and fast local prototypes. */
export function memorySyncBackend(options: { seed?: Record<string, Record<string, any>[]> } = {}): SyncBackend {
  let version = 0;
  let records = new Map<string, Map<string, { row: Record<string, any>; version: number }>>();
  let tombstones = new Map<string, Map<string, number>>();
  const clientGroups = new Map<string, Map<string, number>>();
  const clientToGroup = new Map<string, string>();

  const colMap = (col: string) => {
    let m = records.get(col);
    if (!m) records.set(col, (m = new Map()));
    return m;
  };
  const tombMap = (col: string) => {
    let m = tombstones.get(col);
    if (!m) tombstones.set(col, (m = new Map()));
    return m;
  };

  if (options.seed) {
    version = 1;
    for (const [col, rows] of Object.entries(options.seed)) {
      const m = colMap(col);
      for (const row of rows) {
        if (row && typeof row.id === "string") m.set(row.id, { row: structuredClone(row), version });
      }
    }
  }

  return {
    getVersion: () => version,
    nextVersion: () => ++version,
    getLastMutationId(clientId) {
      const groupId = clientToGroup.get(clientId);
      if (!groupId) return 0;
      return clientGroups.get(groupId)?.get(clientId) ?? 0;
    },
    getLastMutationIds(clientGroupId) {
      const g = clientGroups.get(clientGroupId);
      return g ? Object.fromEntries(g) : {};
    },
    recordClientMutation(clientGroupId, clientId, mutationId) {
      let g = clientGroups.get(clientGroupId);
      if (!g) clientGroups.set(clientGroupId, (g = new Map()));
      const prev = g.get(clientId) ?? 0;
      if (mutationId > prev) g.set(clientId, mutationId);
      clientToGroup.set(clientId, clientGroupId);
    },
    getRecord(collection, id) {
      const entry = records.get(collection)?.get(id);
      return entry ? structuredClone(entry.row) : undefined;
    },
    getAllRecords(collection) {
      const m = records.get(collection);
      return m ? [...m.values()].map((e) => structuredClone(e.row)) : [];
    },
    getAllVersionedRecords() {
      const out: Array<{ collection: string; id: string; row: Record<string, any>; version: number }> = [];
      for (const [col, m] of records) {
        for (const [id, entry] of m) {
          out.push({ collection: col, id, row: structuredClone(entry.row), version: entry.version });
        }
      }
      return out;
    },
    putRecord(collection, row, ver) {
      colMap(collection).set(row.id, { row: structuredClone(row), version: ver });
      tombstones.get(collection)?.delete(row.id);
    },
    deleteRecord(collection, id, ver) {
      if (records.get(collection)?.delete(id)) {
        tombMap(collection).set(id, ver);
      }
    },
    getChangesSince(sinceVersion) {
      if (sinceVersion <= 0 || sinceVersion > version) return { full: true, ...this.getAllAsPatch() };
      const patch: PatchOp[] = [];
      for (const [col, m] of records) {
        for (const entry of m.values()) {
          if (entry.version > sinceVersion) patch.push({ op: "put", collection: col, value: structuredClone(entry.row) });
        }
      }
      for (const [col, t] of tombstones) {
        for (const [id, delVer] of t) {
          if (delVer > sinceVersion) patch.push({ op: "del", collection: col, id });
        }
      }
      return { full: false, version, patch };
    },
    getAllAsPatch() {
      const patch: PatchOp[] = [{ op: "clear" }];
      for (const [col, m] of records) {
        for (const entry of m.values()) patch.push({ op: "put", collection: col, value: structuredClone(entry.row) });
      }
      return { version, patch };
    },
    transaction<T>(fn: () => T): T {
      const snapVersion = version;
      const snapRecords = new Map<string, Map<string, { row: Record<string, any>; version: number }>>();
      for (const [col, m] of records) snapRecords.set(col, new Map(m));
      const snapTombs = new Map<string, Map<string, number>>();
      for (const [col, m] of tombstones) snapTombs.set(col, new Map(m));
      try {
        return fn();
      } catch (err) {
        version = snapVersion;
        records = snapRecords;
        tombstones = snapTombs;
        throw err;
      }
    },
    snapshotData() {
      const out: Record<string, Record<string, any>[]> = {};
      for (const [col, m] of records) out[col] = [...m.values()].map((e) => structuredClone(e.row));
      return out;
    },
    restoreData(data) {
      version++;
      const nextRecords = new Map<string, Map<string, { row: Record<string, any>; version: number }>>();
      for (const [col, rows] of Object.entries(data)) {
        const m = new Map<string, { row: Record<string, any>; version: number }>();
        for (const row of rows) {
          if (row && typeof row.id === "string") m.set(row.id, { row: structuredClone(row), version });
        }
        nextRecords.set(col, m);
      }
      records = nextRecords;
      tombstones = new Map();
    },
    checkpoint() {
      const recSnap: [string, [string, { row: Record<string, any>; version: number }][]][] = [];
      for (const [col, m] of records) {
        const entries: [string, { row: Record<string, any>; version: number }][] = [];
        for (const [id, e] of m) entries.push([id, { row: structuredClone(e.row), version: e.version }]);
        recSnap.push([col, entries]);
      }
      const tombSnap: [string, [string, number][]][] = [];
      for (const [col, m] of tombstones) tombSnap.push([col, [...m.entries()]]);
      const groupSnap: [string, [string, number][]][] = [];
      for (const [g, m] of clientGroups) groupSnap.push([g, [...m.entries()]]);
      return {
        version,
        records: recSnap,
        tombstones: tombSnap,
        clientGroups: groupSnap,
        clientToGroup: [...clientToGroup.entries()],
      };
    },
    restore(raw: any) {
      version = raw.version;
      records = new Map();
      for (const [col, entries] of raw.records) {
        const m = new Map<string, { row: Record<string, any>; version: number }>();
        for (const [id, e] of entries) m.set(id, { row: structuredClone(e.row), version: e.version });
        records.set(col, m);
      }
      tombstones = new Map();
      for (const [col, entries] of raw.tombstones) tombstones.set(col, new Map(entries));
      clientGroups.clear();
      for (const [g, entries] of raw.clientGroups) clientGroups.set(g, new Map(entries));
      clientToGroup.clear();
      for (const [c, g] of raw.clientToGroup) clientToGroup.set(c, g);
    },
  };
}

export interface ServerMutatorContext extends MutatorContext {
  clientId: string;
  clientGroupId: string;
}

export type ServerMutatorOverrides<S extends SyncSchema<any, any, any>> = S extends SyncSchema<infer Cols, infer Mutators, any>
  ? {
      [K in keyof Mutators]?: (tx: SyncTx<Cols>, input: any, context: ServerMutatorContext) => void;
    }
  : Record<string, (tx: any, input: any, context: ServerMutatorContext) => void>;

export interface SyncServerOptions<S extends SyncSchema<any, any, any>> {
  backend?: SyncBackend;
  /** Optional server-only overrides for permissions, validation, inventory checks, or authoritative fields. */
  mutators?: ServerMutatorOverrides<S>;
  /** Optional auth validator for HTTP & WebSocket connections. Return `null` to reject with 401. */
  authenticate?: (request: Request, token?: string | null) => { actor: string } | null | Promise<{ actor: string } | null>;
  /** Optional row-level scope filter applied during `pull`. */
  scopeFilter?: (collection: string, row: Record<string, any>, scopes: Record<string, unknown> | null, actor: string | null) => boolean;
  /**
   * Whether someone may see and send presence in a scope, such as cursors and selections. Without it, everyone who is
   * signed in may. Required with `authenticate` and `scopeFilter` if the schema has presence, because `scopeFilter` only
   * decides about rows. Someone who may not join still gets their rows live.
   */
  canJoin?: (scopes: Record<string, unknown> | null, actor: string | null) => boolean | Promise<boolean>;
  /**
   * How many times a mutator can throw an error other than `reject()` for one mutation before that mutation is rejected
   * with the code `"failed"` (default `5`). Errors of the backend don't count, so an outage rejects nothing.
   */
  maxMutationAttempts?: number;
  /**
   * Enables per-client Client View Record (CVR) diffing so dynamic `scopeFilter` permission changes emit
   * explicit `{ op: "del" }` revocations and `{ op: "put" }` grants without `{ op: "clear" }` re-bootstraps.
   * Defaults to `true` whenever `scopeFilter` is provided.
   */
  cvr?: boolean;
  /** Enables Range-Based Set Reconciliation (RBSR) for zero-clear recovery when CVR is evicted or server restarts (default `true`). */
  rbsr?: boolean | RbsrServerStepOptions;
  /** Maximum number of client groups retained in the CVR LRU cache (default `10_000`). Cold evicted clients fall back to RBSR or full resync. */
  maxCvrClients?: number;
  /** Return an inline `pull` delta inside `POST /sync/push` responses to cut writes to 1 RTT (default `true`). */
  inlinePullOnPush?: boolean;
  /** Max cold-bootstrap pulls that run or wait before shedding with HTTP 503 + `Retry-After` (default `64`). */
  maxConcurrentBootstraps?: number;
  /** Base `Retry-After` seconds sent when shedding excess bootstraps (default `1`). */
  bootstrapRetryAfterSec?: number;
  /** Optional per-clientGroup token-bucket rate limits returning HTTP 429 + `Retry-After`. */
  rateLimit?: {
    pushPerSec?: number;
    pullPerSec?: number;
    burst?: number;
  };
  /**
   * Drops ephemeral `presence:update` WebSocket frames when a slow client's outbound buffer exceeds this byte limit
   * (default `65_536`). Durable `poke`, `presence:snapshot`, `presence:leave`, and `auth_required` frames are never dropped.
   */
  maxPresenceBackpressureBytes?: number;
  /** Maximum mutations accepted in a single `POST /sync/push` request (default `500`). */
  maxMutationsPerPush?: number;
  /** URL prefix for sync routes (default `"/sync"`). */
  basePath?: string;
  /** Idle TTL in ms for HTTP-fallback presence entries (default `8000`). */
  presenceTtlMs?: number;
  /** Optional background timers opt-out (useful for short-lived edge isolates / Cloudflare Durable Objects). */
  enableBackgroundTimers?: boolean;
  /** Optional external hook invoked whenever `push()` commits (e.g., to poke hibernated Cloudflare DO WebSockets). */
  onPoke?: (cookie: number) => void;
  now?: () => number;
}

export type LiveSubscriber = (frame: LiveServerFrame) => void;

export interface SyncServerStats {
  activeBootstraps: number;
  cvrCount: number;
  droppedPresenceFrames: number;
  rateLimitedRequests: number;
  rbsrReconciliations: number;
  rbsrSkippedItems: number;
}

export interface SyncServerCheckpoint {
  backend: unknown;
  cvrSeq: number;
  cvrById: Array<{
    id: string;
    clientKey: string;
    version: number;
    scopesHash: string;
    schemaHash: string;
    rows: [string, [string, number][]][];
  }>;
  clientCvrLru: [string, string[]][];
}

export interface SyncServer<S extends SyncSchema<any, any, any> = SyncSchema<any, any, any>> {
  readonly schema: S;
  readonly backend: SyncBackend;
  readonly hasScopeFilter: boolean;
  /** Plain data view (useful in tests `t.server` and `doomed data`). */
  get data(): Record<string, Record<string, any>[]>;
  set data(next: Record<string, Record<string, any>[]>);
  /** Exact state checkpoint for fast visited-state BFS branching and rollback. */
  checkpoint(): SyncServerCheckpoint;
  /** Restores exact server + CVR state from a prior `checkpoint()`. */
  restore(snap: SyncServerCheckpoint): void;
  push(req: PushRequest, opts?: { actor?: string | null; now?: number }): PushResponse;
  pull(req: PullRequest, opts?: { actor?: string | null }): PullResponse;
  updatePresence(
    scopeKey: string,
    clientId: string,
    seq: number,
    cursor: CursorPoint | null | undefined,
    state: Record<string, any> | undefined,
    now?: number,
  ): PeerPresence | undefined;
  removePresence(scopeKey: string, clientId: string): boolean;
  getPresenceSnapshot(scopeKey: string, excludeClientId?: string): PeerPresence[];
  subscribe(scopeKey: string, clientId: string, listener: LiveSubscriber): () => void;
  /** Runtime health/backpressure counters for observability and tests. */
  stats(): SyncServerStats;
  /** Web-standard fetch handler (pass optional Bun `server` as 2nd arg to enable WebSocket `/sync/live` upgrade). */
  fetch(request: Request, server?: any): Promise<Response>;
  /** Ready-to-use Bun `websocket` handler object for `Bun.serve({ fetch, websocket })`. */
  websocket: {
    open(ws: any): void;
    message(ws: any, message: string | Uint8Array): void;
    close(ws: any): void;
  };
  stop(): void;
}

export const SYNC_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Doomed-Protocol, X-Doomed-Schema",
  "Access-Control-Expose-Headers": "Retry-After",
};

export const syncJsonResponse = (body: unknown, status = 200, extraHeaders?: Record<string, string>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...SYNC_CORS_HEADERS, ...extraHeaders },
  });

export const syncScopeKeyOf = (scopes: Record<string, unknown> | null | undefined): string =>
  scopes ? JSON.stringify(scopes) : "default";

export const isPresence = (frame: LiveServerFrame): boolean => frame.type.startsWith("presence:");

const encoder = new TextEncoder();
const sseFrame = (event: string, data: unknown) => encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
const sseKeepalive = encoder.encode(": keepalive\n\n");

/** Creates a complete Doomed Sync Server handling push, pull, WebSocket live, SSE stream, CVR, RBSR, and presence rooms. */
export function createSyncServer<S extends SyncSchema<any, any, any>>(
  schema: S,
  options: SyncServerOptions<S> = {},
): SyncServer<S> {
  const backend = options.backend ?? memorySyncBackend();
  const basePath = (options.basePath ?? "/sync").replace(/\/$/, "");
  const inlinePullOnPush = options.inlinePullOnPush ?? true;
  const presenceTtlMs = options.presenceTtlMs ?? 8_000;
  const nowFn = options.now ?? (() => Date.now());
  const useCvr = options.cvr ?? Boolean(options.scopeFilter);
  const useRbsr = options.rbsr !== false;
  const rbsrOpts: RbsrServerStepOptions = typeof options.rbsr === "object" ? options.rbsr : {};
  const maxCvrClients = Math.max(0, options.maxCvrClients ?? 10_000);
  const maxConcurrentBootstraps = Math.max(0, options.maxConcurrentBootstraps ?? 64);
  const bootstrapRetryAfterSec = Math.max(1, options.bootstrapRetryAfterSec ?? 1);
  const maxPresenceBackpressureBytes = Math.max(0, options.maxPresenceBackpressureBytes ?? 65_536);
  const maxMutationsPerPush = Math.max(1, options.maxMutationsPerPush ?? 500);
  const maxMutationAttempts = Math.max(1, options.maxMutationAttempts ?? 5);
  const enableBackgroundTimers = options.enableBackgroundTimers ?? true;
  const { cursors, state: presenceState } = schema.presence;
  if (options.authenticate && options.scopeFilter && !options.canJoin && (cursors || Object.keys(presenceState).length > 0)) {
    throw new Error(
      "createSyncServer needs `canJoin: (scopes, actor) => boolean`. `scopeFilter` only decides who gets rows, so without it everyone who is signed in sees the presence of every scope. Return true to allow that",
    );
  }
  const canJoin = async (scopes: Record<string, unknown> | null | undefined, actor: string | null): Promise<boolean> =>
    options.canJoin ? await options.canJoin(scopes ?? null, actor) : true;

  const scopedClientId = (clientId: string, actor: string | null) => (actor ? `${actor}\0${clientId}` : clientId);
  const scopedGroupId = (groupId: string, actor: string | null) => (actor ? `${actor}\0${groupId}` : groupId);
  const lastMutationIdsFor = (req: PullRequest, internalGroupId: string, actor: string | null): Record<string, number> => {
    const prefix = actor ? `${actor}\0` : "";
    const asked = req.clientIds && new Set([...req.clientIds, req.clientId]);
    const out: Record<string, number> = {};
    for (const [key, id] of Object.entries(backend.getLastMutationIds(internalGroupId))) {
      const clientId = key.startsWith(prefix) ? key.slice(prefix.length) : key;
      if (!asked || asked.has(clientId)) out[clientId] = id;
    }
    return out;
  };

  // Per-clientGroup token-bucket rate limiter (bounded map to avoid memory growth from arbitrary client IDs).
  const rateBuckets = new Map<string, { tokens: number; lastRefillMs: number }>();

  function consumeRateLimit(kind: "push" | "pull", clientGroupId: string): { allowed: true } | { allowed: false; retryAfterSec: number } {
    const rate = kind === "push" ? options.rateLimit?.pushPerSec : options.rateLimit?.pullPerSec;
    if (!rate || rate <= 0) return { allowed: true };
    const now = nowFn();
    const capacity = Math.max(1, options.rateLimit?.burst ?? Math.max(5, Math.ceil(rate * 2)));
    const key = `${kind}:${clientGroupId || "anon"}`;

    if (rateBuckets.size > 10_000 && !rateBuckets.has(key)) {
      const staleCutoff = now - 60_000;
      for (const [k, b] of rateBuckets) {
        if (b.lastRefillMs < staleCutoff || rateBuckets.size > 10_000) rateBuckets.delete(k);
        if (rateBuckets.size <= 8_000) break;
      }
    }

    const existing = rateBuckets.get(key);
    const elapsedSec = existing ? Math.max(0, (now - existing.lastRefillMs) / 1000) : 0;
    const refilled = existing ? Math.min(capacity, existing.tokens + elapsedSec * rate) : capacity;
    if (refilled >= 1) {
      rateBuckets.set(key, { tokens: refilled - 1, lastRefillMs: now });
      return { allowed: true };
    }
    rateBuckets.set(key, { tokens: refilled, lastRefillMs: now });
    rateLimitedRequests++;
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((1 - refilled) / rate)) };
  }

  function isBootstrapPull(req: PullRequest): boolean {
    // Continuation rounds of an already-admitted RBSR reconciliation are not new cold bootstraps.
    if (req.reconcile && req.reconcile.round > 0) return false;
    const raw = req.cookie;
    if (raw === null || raw === undefined) return true;
    if (typeof raw === "object") {
      const c = raw as { version?: number; schemaHash?: string; cvrId?: string };
      if (typeof c.version !== "number") return true;
      if (c.schemaHash !== undefined && c.schemaHash !== req.schemaHash) return true;
      if (useCvr && backend.getAllVersionedRecords && (!c.cvrId || !cvrById.has(c.cvrId))) return true;
    }
    return false;
  }

  interface ClientViewRecord {
    id: string;
    clientKey: string;
    version: number;
    scopesHash: string;
    schemaHash: string;
    rows: Map<string, Map<string, number>>;
  }
  let cvrSeq = 0;
  const cvrById = new Map<string, ClientViewRecord>();
  const clientCvrLru = new Map<string, string[]>();
  let activeBootstraps = 0;
  let lastBootstrap: Promise<void> = Promise.resolve();
  let droppedPresenceFrames = 0;
  let rateLimitedRequests = 0;
  let rbsrReconciliations = 0;
  let rbsrSkippedItems = 0;

  function touchClientCvr(clientKey: string): void {
    const existing = clientCvrLru.get(clientKey);
    if (!existing) return;
    clientCvrLru.delete(clientKey);
    clientCvrLru.set(clientKey, existing);
  }

  function storeCvr(
    clientKey: string,
    keepPrevId: string | undefined,
    data: Omit<ClientViewRecord, "id" | "clientKey">,
  ): string | undefined {
    if (maxCvrClients <= 0) return undefined;
    const prevIds = clientCvrLru.get(clientKey) ?? [];
    for (const oldId of prevIds) {
      if (oldId !== keepPrevId) cvrById.delete(oldId);
    }
    const id = `cvr_${++cvrSeq}`;
    cvrById.set(id, { id, clientKey, ...data });
    const retained = keepPrevId && cvrById.has(keepPrevId) ? [keepPrevId, id] : [id];
    clientCvrLru.delete(clientKey);
    clientCvrLru.set(clientKey, retained);
    while (clientCvrLru.size > maxCvrClients) {
      const oldest = clientCvrLru.entries().next().value;
      if (!oldest) break;
      clientCvrLru.delete(oldest[0]);
      for (const oldId of oldest[1]) cvrById.delete(oldId);
    }
    return id;
  }

  const wireToKey = new Map<string, string>();
  const richTextCollections = new Set<string>();
  for (const [key, col] of Object.entries<CollectionSchema>(schema.collections)) {
    wireToKey.set(col.collection, key);
    wireToKey.set(key, key);
    for (const alias of col.was ?? []) wireToKey.set(alias, key);
    if (shapeHasRichText(col.fields)) richTextCollections.add(key);
  }

  function migrateRow(key: string, row: Record<string, any>): Record<string, any> {
    const col = schema.collections[key];
    if (!col) return row;
    if (!shapeProblem(col.fields, row, "")) return row;
    try {
      return carryShape(col.fields, row, key);
    } catch {
      return row;
    }
  }

  // Migrate any pre-upgrade records stored under renamed (`was`) collection keys into their canonical key.
  for (const [key, col] of Object.entries<CollectionSchema>(schema.collections)) {
    const aliases = [...new Set([...(col.was ?? []), ...(col.collection !== key ? [col.collection] : [])])].filter((a) => a !== key);
    for (const alias of aliases) {
      const legacyRows = backend.getAllRecords(alias);
      if (legacyRows.length === 0) continue;
      backend.transaction(() => {
        const writeVersion = backend.nextVersion();
        for (const row of legacyRows) {
          if (typeof row?.id !== "string") continue;
          if (!backend.getRecord(key, row.id)) {
            backend.putRecord(key, migrateRow(key, row), writeVersion);
          }
          backend.deleteRecord(alias, row.id, writeVersion);
        }
      });
    }
  }

  const presenceRooms = new Map<string, Map<string, PeerPresence>>();
  const presenceOwners = new Map<string, string>();
  /** The newest live connection of each client in a scope. When an older one closes, the client is still there. */
  const presenceConnections = new Map<string, object>();
  const presenceOwnerKey = (scopeKey: string, clientId: string) => `${scopeKey}\0${clientId}`;
  const subscribers = new Map<string, Set<{ clientId: string; listener: LiveSubscriber }>>();

  function broadcast(scopeKey: string, frame: LiveServerFrame, excludeClientId?: string): void {
    const subs = subscribers.get(scopeKey);
    if (!subs) return;
    for (const sub of subs) {
      if (excludeClientId && sub.clientId === excludeClientId) continue;
      try {
        sub.listener(frame);
      } catch {}
    }
  }

  function broadcastPokeAll(cookie: number): void {
    const frame: LiveServerFrame = { type: "poke", cookie };
    for (const subs of subscribers.values()) {
      for (const sub of subs) {
        try {
          sub.listener(frame);
        } catch {}
      }
    }
    options.onPoke?.(cookie);
  }

  /** Errors of the backend, such as a full disk. The mutation that ran into one can still work later. */
  const backendErrors = new WeakSet<object>();
  function stored<T>(use: () => T): T {
    try {
      return use();
    } catch (error) {
      if (typeof error === "object" && error !== null) backendErrors.add(error);
      throw error;
    }
  }

  /** How often each mutation that throws was tried. Only the newest ones, because it is in memory. */
  const failedAttempts = new Map<string, number>();
  function countFailure(key: string): number {
    const count = (failedAttempts.get(key) ?? 0) + 1;
    failedAttempts.delete(key);
    failedAttempts.set(key, count);
    if (failedAttempts.size > 10_000) failedAttempts.delete(failedAttempts.keys().next().value!);
    return count;
  }

  function createServerTx(writeVersion: number): SyncTx<S["collections"]> {
    const out: Record<string, CollectionTx<any, any>> = {};
    for (const [key, col] of Object.entries<CollectionSchema>(schema.collections)) {
      const readRow = (id: string) => {
        const raw = stored(() => backend.getRecord(key, id));
        return raw ? migrateRow(key, raw) : undefined;
      };
      const readAll = () => stored(() => backend.getAllRecords(key)).map((row) => migrateRow(key, row));
      out[key] = {
        get: readRow,
        has: (id) => stored(() => backend.getRecord(key, id)) !== undefined,
        all: readAll,
        count: () => stored(() => backend.getAllRecords(key)).length,
        by: (indexName, ...values) => {
          const fields = (col.indexes as Record<string, readonly string[]>)[indexName];
          if (!fields) throw new Error(`Collection "${key}" has no index "${indexName}"`);
          const target = indexKeyOf(values);
          return readAll().filter((row) => indexKeyOf(fields.map((f) => row[f])) === target);
        },
        put: (rawRow) => {
          let normalized = normalize({ kind: "record", of: col.fields, first: {} }, unwrap(rawRow));
          const err = shapeProblem(col.fields, normalized, `${key}.put`);
          if (err) throw reject("validation", err);
          if (richTextCollections.has(key)) {
            const existing = readRow(normalized.id);
            if (existing) normalized = mergeRichTextShape(col.fields, existing, normalized);
          }
          stored(() => backend.putRecord(key, normalized, writeVersion));
        },
        patch: (id, rawFields) => {
          const existing = readRow(id);
          if (!existing) return;
          let merged = normalize({ kind: "record", of: col.fields, first: {} }, { ...existing, ...unwrap(rawFields), id });
          const err = shapeProblem(col.fields, merged, `${key}.patch`);
          if (err) throw reject("validation", err);
          if (richTextCollections.has(key)) {
            merged = mergeRichTextShape(col.fields, existing, merged);
          }
          stored(() => backend.putRecord(key, merged, writeVersion));
        },
        delete: (id) => stored(() => backend.deleteRecord(key, id, writeVersion)),
      };
    }
    return out as SyncTx<S["collections"]>;
  }

  function push(req: PushRequest, opts: { actor?: string | null; now?: number } = {}): PushResponse {
    const actor = opts.actor ?? null;
    const { clientGroupId, clientId, mutations } = req;
    const internalGroupId = scopedGroupId(clientGroupId, actor);
    const internalClientId = scopedClientId(clientId, actor);
    const results: MutationResult[] = [];
    let lastMutationId = backend.getLastMutationId(internalClientId);
    let anyCommitted = false;

    for (const m of mutations) {
      if (m.id <= lastMutationId) {
        results.push({ id: m.id, status: "ok" });
        continue;
      }
      const def = schema.mutators[m.name];
      const handler = (options.mutators as Record<string, any> | undefined)?.[m.name] ?? def?.run;
      if (!def || !handler) {
        backend.recordClientMutation(internalGroupId, internalClientId, m.id);
        lastMutationId = m.id;
        results.push({ id: m.id, status: "rejected", code: "unknown_mutator", error: `Unknown mutator "${m.name}"` });
        continue;
      }
      const input = normalize({ kind: "record", of: def.input ?? {}, first: {} }, m.input ?? {});
      const inputErr = shapeProblem(def.input ?? {}, input, `mutators.${m.name} input`);
      if (inputErr) {
        backend.recordClientMutation(internalGroupId, internalClientId, m.id);
        lastMutationId = m.id;
        results.push({ id: m.id, status: "rejected", code: "validation", error: inputErr });
        continue;
      }

      const attemptKey = `${internalClientId}\0${m.id}`;
      let mutatorError: { error: unknown } | undefined;
      try {
        backend.transaction(() => {
          const writeVersion = backend.nextVersion();
          const tx = createServerTx(writeVersion);
          const ctx: ServerMutatorContext = {
            now: opts.now ?? nowFn(),
            actor,
            clientId,
            clientGroupId,
          };
          try {
            handler(tx, input, ctx);
          } catch (error) {
            mutatorError = { error };
            throw error;
          }
          backend.recordClientMutation(internalGroupId, internalClientId, m.id);
        });
        failedAttempts.delete(attemptKey);
        lastMutationId = m.id;
        anyCommitted = true;
        results.push({ id: m.id, status: "ok" });
      } catch (err) {
        if (err instanceof SyncRejectError) {
          backend.recordClientMutation(internalGroupId, internalClientId, m.id);
          lastMutationId = m.id;
          results.push({ id: m.id, status: "rejected", code: err.code, error: err.message });
          failedAttempts.delete(attemptKey);
          continue;
        }
        const isOfMutator = mutatorError?.error === err && !backendErrors.has(err as object);
        if (isOfMutator && countFailure(attemptKey) >= maxMutationAttempts) {
          console.error(`Mutator "${m.name}" failed ${maxMutationAttempts} times, so the mutation is rejected:`, err);
          failedAttempts.delete(attemptKey);
          backend.recordClientMutation(internalGroupId, internalClientId, m.id);
          lastMutationId = m.id;
          results.push({ id: m.id, status: "rejected", code: "failed", error: err instanceof Error ? err.message : String(err) });
          continue;
        }
        // The client must hear what became of the ones before this one. It sends the rest again.
        if (results.length === 0) throw err;
        break;
      }
    }

    if (anyCommitted) {
      broadcastPokeAll(backend.getVersion());
    }

    const response: PushResponse = { lastMutationId, results };
    if (inlinePullOnPush && req.cookie !== undefined) {
      response.pull = pull(
        {
          protocolVersion: req.protocolVersion ?? PROTOCOL_VERSION,
          schemaHash: req.schemaHash,
          clientGroupId,
          clientId,
          cookie: req.cookie,
          scopes: req.scopes ?? null,
          ...(req.clientIds && { clientIds: req.clientIds }),
        },
        { actor: opts.actor },
      );
    }
    return response;
  }

  function tryRbsrColdRecovery(
    req: PullRequest,
    actor: string | null,
    internalGroupId: string,
    reqScopesHash: string,
    currentVersion: number,
    visibleRows: Map<string, Map<string, { row: Record<string, any>; version: number }>>,
    visibleVersions?: Map<string, Map<string, number>>,
  ): PullResponse | null {
    if (!useRbsr || !req.reconcile || req.reconcile.ranges.length === 0) return null;
    const entries: RbsrServerEntry[] = [];
    for (const [col, curCol] of visibleRows) {
      for (const [id, entry] of curCol) {
        entries.push({
          key: rbsrKey(col, id),
          collection: col,
          id,
          row: entry.row,
          fp: fingerprintRecord(col, id, entry.row),
        });
      }
    }
    entries.sort((a, b) => compareRbsrKeys(a.key, b.key));
    const step = reconcileRbsrServerStep(entries, req.reconcile, currentVersion, rbsrOpts);
    if (step.fallbackToClear) return null;
    rbsrReconciliations++;
    rbsrSkippedItems += step.reconcile.skippedItems;

    const lastMutationIds = lastMutationIdsFor(req, internalGroupId, actor);
    if (!step.done) {
      return {
        cookie: req.cookie,
        lastMutationIds,
        patch: step.patch,
        reconcile: step.reconcile,
      };
    }

    const cvrId =
      useCvr && visibleVersions
        ? storeCvr(internalGroupId, undefined, {
            version: currentVersion,
            scopesHash: reqScopesHash,
            schemaHash: req.schemaHash,
            rows: visibleVersions,
          })
        : undefined;

    return {
      cookie: { version: currentVersion, scopesHash: reqScopesHash, schemaHash: req.schemaHash, ...(cvrId && { cvrId }) },
      lastMutationIds,
      patch: step.patch,
      reconcile: step.reconcile,
    };
  }

  function pull(req: PullRequest, opts: { actor?: string | null } = {}): PullResponse {
    const actor = opts.actor ?? null;
    const internalGroupId = scopedGroupId(req.clientGroupId, actor);
    const rawCookie = req.cookie;
    const cookieObj =
      typeof rawCookie === "object" && rawCookie !== null
        ? (rawCookie as { version?: number; scopesHash?: string; schemaHash?: string; cvrId?: string })
        : typeof rawCookie === "number"
          ? { version: rawCookie }
          : null;
    const reqScopesHash = syncScopeKeyOf(req.scopes);

    if (useCvr && backend.getAllVersionedRecords) {
      const prevCvr = typeof cookieObj?.cvrId === "string" ? cvrById.get(cookieObj.cvrId) : undefined;
      const canDiffCvr = Boolean(prevCvr && prevCvr.clientKey === internalGroupId && prevCvr.schemaHash === req.schemaHash);
      const currentVersion = backend.getVersion();

      if (canDiffCvr && !options.scopeFilter && prevCvr!.version === currentVersion && prevCvr!.scopesHash === reqScopesHash) {
        touchClientCvr(internalGroupId);
        return {
          cookie: { version: prevCvr!.version, scopesHash: reqScopesHash, schemaHash: req.schemaHash, cvrId: prevCvr!.id },
          lastMutationIds: lastMutationIdsFor(req, internalGroupId, actor),
          patch: [],
        };
      }

      const visibleRows = new Map<string, Map<string, { row: Record<string, any>; version: number }>>();
      const visibleVersions = new Map<string, Map<string, number>>();
      for (const rec of backend.getAllVersionedRecords()) {
        const colKey = wireToKey.get(rec.collection) ?? rec.collection;
        const row = migrateRow(colKey, rec.row);
        if (options.scopeFilter && !options.scopeFilter(colKey, row, req.scopes, actor)) continue;
        let rowMap = visibleRows.get(colKey);
        let verMap = visibleVersions.get(colKey);
        if (!rowMap) {
          visibleRows.set(colKey, (rowMap = new Map()));
          visibleVersions.set(colKey, (verMap = new Map()));
        }
        rowMap.set(rec.id, { row, version: rec.version });
        verMap!.set(rec.id, rec.version);
      }

      if (canDiffCvr) {
        const patch: PatchOp[] = [];
        for (const [col, prevCol] of prevCvr!.rows) {
          const curCol = visibleVersions.get(col);
          for (const id of prevCol.keys()) {
            if (!curCol?.has(id)) patch.push({ op: "del", collection: col, id });
          }
        }
        for (const [col, curCol] of visibleRows) {
          const prevCol = prevCvr!.rows.get(col);
          for (const [id, entry] of curCol) {
            const prevVer = prevCol?.get(id);
            if (prevVer === undefined || entry.version > prevVer) {
              patch.push({ op: "put", collection: col, value: entry.row });
            }
          }
        }

        if (patch.length === 0 && currentVersion === prevCvr!.version && reqScopesHash === prevCvr!.scopesHash) {
          touchClientCvr(internalGroupId);
          return {
            cookie: { version: prevCvr!.version, scopesHash: reqScopesHash, schemaHash: req.schemaHash, cvrId: prevCvr!.id },
            lastMutationIds: lastMutationIdsFor(req, internalGroupId, actor),
            patch: [],
          };
        }

        const cvrId = storeCvr(internalGroupId, prevCvr!.id, {
          version: currentVersion,
          scopesHash: reqScopesHash,
          schemaHash: req.schemaHash,
          rows: visibleVersions,
        });
        return {
          cookie: { version: currentVersion, scopesHash: reqScopesHash, schemaHash: req.schemaHash, ...(cvrId && { cvrId }) },
          lastMutationIds: lastMutationIdsFor(req, internalGroupId, actor),
          patch,
        };
      }

      // Cold bootstrap, evicted CVR, or schema change: try zero-clear RBSR first when client sent range fingerprints!
      const rbsrRes = tryRbsrColdRecovery(req, actor, internalGroupId, reqScopesHash, currentVersion, visibleRows, visibleVersions);
      if (rbsrRes) return rbsrRes;

      const patch: PatchOp[] = [{ op: "clear" }];
      for (const [col, curCol] of visibleRows) {
        for (const entry of curCol.values()) patch.push({ op: "put", collection: col, value: entry.row });
      }
      const cvrId = storeCvr(internalGroupId, undefined, {
        version: currentVersion,
        scopesHash: reqScopesHash,
        schemaHash: req.schemaHash,
        rows: visibleVersions,
      });
      return {
        cookie: { version: currentVersion, scopesHash: reqScopesHash, schemaHash: req.schemaHash, ...(cvrId && { cvrId }) },
        lastMutationIds: lastMutationIdsFor(req, internalGroupId, actor),
        patch,
      };
    }

    const needsFull =
      !cookieObj ||
      typeof cookieObj.version !== "number" ||
      (cookieObj.scopesHash !== undefined && cookieObj.scopesHash !== reqScopesHash) ||
      (cookieObj.schemaHash !== undefined && cookieObj.schemaHash !== req.schemaHash);

    if (needsFull && useRbsr && req.reconcile && req.reconcile.ranges.length > 0) {
      const currentVersion = backend.getVersion();
      const visibleRows = new Map<string, Map<string, { row: Record<string, any>; version: number }>>();
      const snap = backend.snapshotData();
      for (const [rawCol, rows] of Object.entries(snap)) {
        const colKey = wireToKey.get(rawCol) ?? rawCol;
        for (const rawRow of rows) {
          const row = migrateRow(colKey, rawRow);
          if (options.scopeFilter && !options.scopeFilter(colKey, row, req.scopes, actor)) continue;
          let m = visibleRows.get(colKey);
          if (!m) visibleRows.set(colKey, (m = new Map()));
          m.set(row.id, { row, version: currentVersion });
        }
      }
      const rbsrRes = tryRbsrColdRecovery(req, actor, internalGroupId, reqScopesHash, currentVersion, visibleRows);
      if (rbsrRes) return rbsrRes;
    }

    const delta = needsFull ? backend.getAllAsPatch() : backend.getChangesSince(cookieObj.version!);
    let patch: PatchOp[] = delta.patch.map((op) => {
      if (op.op === "put") {
        const colKey = wireToKey.get(op.collection) ?? op.collection;
        return { op: "put", collection: colKey, value: migrateRow(colKey, op.value) };
      }
      if (op.op === "del") {
        const colKey = wireToKey.get(op.collection) ?? op.collection;
        return { op: "del", collection: colKey, id: op.id };
      }
      return op;
    });
    if (options.scopeFilter) {
      patch = patch.filter((op) => {
        if (op.op === "put") return options.scopeFilter!(op.collection, op.value, req.scopes, actor);
        return true;
      });
    }

    return {
      cookie: { version: delta.version, scopesHash: reqScopesHash, schemaHash: req.schemaHash },
      lastMutationIds: lastMutationIdsFor(req, internalGroupId, actor),
      patch,
    };
  }

  function updatePresence(
    scopeKey: string,
    clientId: string,
    seq: number,
    cursor: CursorPoint | null | undefined,
    state: Record<string, any> | undefined,
    now = nowFn(),
  ): PeerPresence | undefined {
    let room = presenceRooms.get(scopeKey);
    if (!room) presenceRooms.set(scopeKey, (room = new Map()));
    const existing = room.get(clientId);
    if (existing && seq <= existing.seq) return undefined;

    const mergedState =
      state !== undefined
        ? carryShape(schema.presence.state, { ...(existing?.state ?? {}), ...state }, "presence")
        : existing
          ? existing.state
          : firstValues(schema.presence.state);
    const nextCursor = cursor !== undefined ? cursor : (existing?.cursor ?? null);
    const peer: PeerPresence = { clientId, seq, cursor: nextCursor, state: mergedState, updatedAt: now };
    room.set(clientId, peer);

    broadcast(
      scopeKey,
      {
        type: "presence:update",
        clientId,
        seq,
        ...(cursor !== undefined && { cursor }),
        ...(state !== undefined && { state: mergedState }),
        updatedAt: now,
      },
      clientId,
    );
    return peer;
  }

  /** What someone shows as they connect. If an older connection of theirs is still open, only what changed since then. */
  function joinPresence(scopeKey: string, clientId: string, { cursor, state }: { cursor?: CursorPoint | null; state?: Record<string, any> }): void {
    const before = presenceRooms.get(scopeKey)?.get(clientId);
    if (!before) return void updatePresence(scopeKey, clientId, 1, cursor, state);
    const isSame = deepEquals([before.cursor, before.state], [cursor === undefined ? before.cursor : cursor, { ...before.state, ...state }]);
    if (!isSame) updatePresence(scopeKey, clientId, before.seq + 1, cursor, state);
  }

  function removePresence(scopeKey: string, clientId: string): boolean {
    presenceOwners.delete(presenceOwnerKey(scopeKey, clientId));
    const room = presenceRooms.get(scopeKey);
    if (!room || !room.delete(clientId)) return false;
    if (room.size === 0) presenceRooms.delete(scopeKey);
    broadcast(scopeKey, { type: "presence:leave", clientId }, clientId);
    return true;
  }

  function leavePresence(scopeKey: string, clientId: string, connection: object): void {
    const key = presenceOwnerKey(scopeKey, clientId);
    if (presenceConnections.get(key) !== connection) return;
    presenceConnections.delete(key);
    removePresence(scopeKey, clientId);
  }

  function claimPresenceOwner(scopeKey: string, clientId: string, actor: string | null): boolean {
    if (!actor || !clientId) return true;
    const key = presenceOwnerKey(scopeKey, clientId);
    const existing = presenceOwners.get(key);
    if (existing !== undefined && existing !== actor) return false;
    presenceOwners.set(key, actor);
    return true;
  }

  function canModifyPresence(scopeKey: string, clientId: string, actor: string | null): boolean {
    if (!actor || !clientId) return true;
    const existing = presenceOwners.get(presenceOwnerKey(scopeKey, clientId));
    return existing === undefined || existing === actor;
  }

  function getPresenceSnapshot(scopeKey: string, excludeClientId?: string): PeerPresence[] {
    const room = presenceRooms.get(scopeKey);
    if (!room) return [];
    const peers: PeerPresence[] = [];
    for (const peer of room.values()) {
      if (peer.clientId !== excludeClientId) peers.push(structuredClone(peer));
    }
    return peers;
  }

  function subscribe(scopeKey: string, clientId: string, listener: LiveSubscriber): () => void {
    let set = subscribers.get(scopeKey);
    if (!set) subscribers.set(scopeKey, (set = new Set()));
    const entry = { clientId, listener };
    set.add(entry);
    return () => {
      set.delete(entry);
      if (set.size === 0) subscribers.delete(scopeKey);
    };
  }

  const sseStreams = new Set<{ controller: ReadableStreamDefaultController<Uint8Array>; cleanup: () => void }>();
  const sweepTimer = enableBackgroundTimers
    ? setInterval(() => {
        const cutoff = nowFn() - presenceTtlMs;
        for (const [scopeKey, room] of presenceRooms) {
          for (const [clientId, peer] of room) {
            const subs = subscribers.get(scopeKey);
            const connected = subs && [...subs].some((s) => s.clientId === clientId);
            if (!connected && peer.updatedAt < cutoff) removePresence(scopeKey, clientId);
          }
        }
      }, Math.max(1_000, Math.floor(presenceTtlMs / 2)))
    : undefined;
  (sweepTimer as any)?.unref?.();

  const heartbeatTimer = enableBackgroundTimers
    ? setInterval(() => {
        for (const entry of [...sseStreams]) {
          try {
            entry.controller.enqueue(sseKeepalive);
          } catch {
            entry.cleanup();
          }
        }
      }, 15_000)
    : undefined;
  (heartbeatTimer as any)?.unref?.();

  async function checkAuth(request: Request, explicitToken?: string | null): Promise<{ ok: true; actor: string | null } | { ok: false }> {
    if (!options.authenticate) return { ok: true, actor: null };
    const authHeader = request.headers.get("authorization");
    const token = explicitToken ?? (authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null);
    const result = await options.authenticate(request, token);
    if (!result) return { ok: false };
    return { ok: true, actor: result.actor };
  }

  interface WsState {
    request: Request;
    authenticated: boolean;
    actor: string | null;
    scopeKey?: string;
    clientId?: string;
    canJoin?: boolean;
    unsubscribe?: () => void;
    queue?: Promise<void>;
    closed?: boolean;
  }

  async function handleWsMessage(ws: any, data: WsState, raw: string | Uint8Array): Promise<void> {
    if (data.closed) return;
    let frame: LiveClientFrame;
    try {
      frame = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw));
    } catch {
      return;
    }
    if (frame.type === "auth") {
      const res = await checkAuth(data.request, frame.token);
      if (data.closed) return;
      if (!res.ok) {
        ws.send(JSON.stringify({ type: "auth_required", error: "Unauthorized" } satisfies LiveServerFrame));
        ws.close(4401, "Unauthorized");
        return;
      }
      data.authenticated = true;
      data.actor = res.actor;
      return;
    }
    if (!data.authenticated) {
      const res = await checkAuth(data.request);
      if (data.closed) return;
      if (!res.ok) {
        ws.send(JSON.stringify({ type: "auth_required", error: "Unauthorized" } satisfies LiveServerFrame));
        ws.close(4401, "Unauthorized");
        return;
      }
      data.authenticated = true;
      data.actor = res.actor;
    }
    if (frame.type === "ping") {
      ws.send(JSON.stringify({ type: "pong" } satisfies LiveServerFrame));
      return;
    }
    if (frame.type === "join") {
      const scopeKey = syncScopeKeyOf(frame.scopes);
      const isAllowed = await canJoin(frame.scopes, data.actor);
      if (data.closed) return;
      if (isAllowed && !claimPresenceOwner(scopeKey, frame.clientId, data.actor)) {
        ws.close(4403, "Forbidden");
        return;
      }
      if (data.unsubscribe) {
        data.unsubscribe();
        if (data.scopeKey && data.clientId) leavePresence(data.scopeKey, data.clientId, data);
      }
      data.scopeKey = scopeKey;
      data.clientId = frame.clientId;
      data.canJoin = isAllowed;
      if (isAllowed) presenceConnections.set(presenceOwnerKey(scopeKey, frame.clientId), data);
      data.unsubscribe = subscribe(scopeKey, frame.clientId, (out) => {
        if (!isAllowed && isPresence(out)) return;
        if (out.type === "presence:update") {
          const buffered = typeof ws.getBufferedAmount === "function" ? ws.getBufferedAmount() : (ws.bufferedAmount ?? 0);
          if (buffered > maxPresenceBackpressureBytes) {
            droppedPresenceFrames++;
            return;
          }
        }
        try {
          ws.send(JSON.stringify(out));
        } catch {}
      });
      ws.send(JSON.stringify({ type: "presence:snapshot", peers: isAllowed ? getPresenceSnapshot(scopeKey, frame.clientId) : [] } satisfies LiveServerFrame));
      if (isAllowed && frame.presence) joinPresence(scopeKey, frame.clientId, frame.presence);
      return;
    }
    if (frame.type === "presence" && data.canJoin && data.scopeKey && data.clientId) {
      if (!canModifyPresence(data.scopeKey, data.clientId, data.actor)) return;
      updatePresence(data.scopeKey, data.clientId, frame.seq, frame.cursor, frame.state);
    }
  }

  const websocket = {
    open(ws: any) {
      const data = ws.data as WsState;
      if (!options.authenticate) data.authenticated = true;
    },
    message(ws: any, raw: string | Uint8Array) {
      const data = ws.data as WsState;
      data.queue = (data.queue ?? Promise.resolve()).then(() => handleWsMessage(ws, data, raw)).catch((error) => {
        // The client connects again and starts over. An open socket that lost a message would look fine and do nothing.
        console.error("Doomed sync connection failed:", error);
        ws.close(1011, "Internal error");
      });
      return data.queue;
    },
    close(ws: any) {
      const data = ws.data as WsState | undefined;
      if (!data) return;
      data.closed = true;
      data.unsubscribe?.();
      if (data.scopeKey && data.clientId) leavePresence(data.scopeKey, data.clientId, data);
    },
  };

  async function fetchHandler(request: Request, server?: any): Promise<Response> {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: SYNC_CORS_HEADERS });
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === `${basePath}/live` && server?.upgrade) {
      const upgraded = server.upgrade(request, { data: { request, authenticated: !options.authenticate, actor: null } satisfies WsState });
      if (upgraded) return new Response(null, { status: 101 });
      return syncJsonResponse({ error: "WebSocket upgrade failed" }, 400);
    }

    const auth = await checkAuth(request);
    if (!auth.ok) return syncJsonResponse({ error: "Unauthorized" }, 401);

    if (request.method === "POST" && path === `${basePath}/push`) {
      let body: PushRequest;
      try {
        body = (await request.json()) as PushRequest;
      } catch {
        return syncJsonResponse({ error: "Invalid JSON body" }, 400);
      }
      if (!body || !Array.isArray(body.mutations)) {
        return syncJsonResponse({ error: "Invalid push request" }, 400);
      }
      if (body.mutations.length > maxMutationsPerPush) {
        return syncJsonResponse({ error: `Batch exceeds maximum of ${maxMutationsPerPush} mutations` }, 413);
      }
      try {
        const rl = consumeRateLimit("push", scopedGroupId(body.clientGroupId, auth.actor));
        if (!rl.allowed) {
          return syncJsonResponse({ error: "Rate limit exceeded" }, 429, { "Retry-After": String(rl.retryAfterSec) });
        }
        return syncJsonResponse(push(body, { actor: auth.actor }));
      } catch (error) {
        return syncJsonResponse({ error: error instanceof Error ? error.message : String(error) }, 500);
      }
    }

    if (request.method === "POST" && path === `${basePath}/pull`) {
      let body: PullRequest;
      try {
        body = (await request.json()) as PullRequest;
      } catch {
        return syncJsonResponse({ error: "Invalid JSON body" }, 400);
      }
      let isBootstrap = false;
      try {
        const rl = consumeRateLimit("pull", scopedGroupId(body.clientGroupId, auth.actor));
        if (!rl.allowed) {
          return syncJsonResponse({ error: "Rate limit exceeded" }, 429, { "Retry-After": String(rl.retryAfterSec) });
        }
        isBootstrap = isBootstrapPull(body);
        if (isBootstrap) {
          if (activeBootstraps >= maxConcurrentBootstraps) {
            const retryAfter = Math.max(1, Math.ceil(bootstrapRetryAfterSec * (1 + Math.random())));
            return syncJsonResponse({ error: "Server busy bootstrapping clients" }, 503, { "Retry-After": String(retryAfter) });
          }
          activeBootstraps++;
          // One at a time, with a turn for other requests between them. A pull never waits itself, so without this
          // they would never be active together, and the limit would do nothing.
          lastBootstrap = lastBootstrap.then(() => new Promise((resolve) => setTimeout(resolve, 0)));
          await lastBootstrap;
        }
        return syncJsonResponse(pull(body, { actor: auth.actor }));
      } catch (error) {
        return syncJsonResponse({ error: error instanceof Error ? error.message : String(error) }, 500);
      } finally {
        // A turn later, so that requests that came in while this one ran are counted with it.
        if (isBootstrap) setTimeout(() => activeBootstraps--, 0);
      }
    }

    if (request.method === "GET" && path === `${basePath}/stream`) {
      const clientId = url.searchParams.get("clientId") ?? "";
      const scopesRaw = url.searchParams.get("scopes");
      let scopes: Record<string, unknown> | null = null;
      if (scopesRaw) {
        try {
          scopes = JSON.parse(scopesRaw);
        } catch {
          return syncJsonResponse({ error: "Invalid scopes JSON" }, 400);
        }
      }
      const scopeKey = syncScopeKeyOf(scopes);
      const isAllowed = await canJoin(scopes, auth.actor);
      if (isAllowed && clientId && !claimPresenceOwner(scopeKey, clientId, auth.actor)) {
        return syncJsonResponse({ error: "Forbidden" }, 403);
      }
      let cleanup: (() => void) | undefined;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          let cleaned = false;
          let streamEntry: { controller: ReadableStreamDefaultController<Uint8Array>; cleanup: () => void } | undefined;
          let unsub: (() => void) | undefined;
          cleanup = () => {
            if (cleaned) return;
            cleaned = true;
            unsub?.();
            if (!streamEntry) return;
            sseStreams.delete(streamEntry);
            if (clientId) leavePresence(scopeKey, clientId, streamEntry);
          };
          streamEntry = { controller, cleanup };
          sseStreams.add(streamEntry);
          if (isAllowed && clientId) presenceConnections.set(presenceOwnerKey(scopeKey, clientId), streamEntry);
          controller.enqueue(sseFrame("presence:snapshot", { peers: isAllowed ? getPresenceSnapshot(scopeKey, clientId) : [] }));
          unsub = subscribe(scopeKey, clientId, (frame) => {
            if (!isAllowed && isPresence(frame)) return;
            try {
              controller.enqueue(sseFrame(frame.type, frame));
            } catch {
              cleanup?.();
            }
          });
        },
        cancel() {
          cleanup?.();
        },
      });
      return new Response(body, {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-store",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no",
          ...SYNC_CORS_HEADERS,
        },
      });
    }

    if (request.method === "POST" && path === `${basePath}/presence`) {
      let body: {
        clientId: string;
        seq: number;
        scopes?: Record<string, unknown> | null;
        cursor?: CursorPoint | null;
        state?: Record<string, any>;
      };
      try {
        body = (await request.json()) as any;
      } catch {
        return syncJsonResponse({ error: "Invalid JSON body" }, 400);
      }
      if (!body || typeof body !== "object" || typeof body.clientId !== "string" || typeof body.seq !== "number") {
        return syncJsonResponse({ error: "Invalid presence payload" }, 400);
      }
      const scopeKey = syncScopeKeyOf(body.scopes);
      if (!(await canJoin(body.scopes, auth.actor)) || !claimPresenceOwner(scopeKey, body.clientId, auth.actor)) {
        return syncJsonResponse({ error: "Forbidden" }, 403);
      }
      updatePresence(scopeKey, body.clientId, body.seq, body.cursor, body.state);
      return syncJsonResponse({ ok: true });
    }

    if (request.method === "DELETE" && path === `${basePath}/presence`) {
      const clientId = url.searchParams.get("clientId") ?? "";
      const scopesRaw = url.searchParams.get("scopes");
      let scopes: Record<string, unknown> | null = null;
      if (scopesRaw) {
        try {
          scopes = JSON.parse(scopesRaw);
        } catch {
          return syncJsonResponse({ error: "Invalid scopes JSON" }, 400);
        }
      }
      const scopeKey = syncScopeKeyOf(scopes);
      if (clientId && !canModifyPresence(scopeKey, clientId, auth.actor)) {
        return syncJsonResponse({ error: "Forbidden" }, 403);
      }
      if (clientId) removePresence(scopeKey, clientId);
      return syncJsonResponse({ ok: true });
    }

    return syncJsonResponse({ error: `Not found: ${request.method} ${path}` }, 404);
  }

  return {
    schema,
    backend,
    hasScopeFilter: Boolean(options.scopeFilter),
    get data() {
      return backend.snapshotData();
    },
    set data(next: Record<string, Record<string, any>[]>) {
      backend.restoreData(next);
      broadcastPokeAll(backend.getVersion());
    },
    checkpoint(): SyncServerCheckpoint {
      const cvrEntries: SyncServerCheckpoint["cvrById"] = [];
      for (const rec of cvrById.values()) {
        const rows: [string, [string, number][]][] = [];
        for (const [col, m] of rec.rows) rows.push([col, [...m.entries()]]);
        cvrEntries.push({
          id: rec.id,
          clientKey: rec.clientKey,
          version: rec.version,
          scopesHash: rec.scopesHash,
          schemaHash: rec.schemaHash,
          rows,
        });
      }
      return {
        backend: backend.checkpoint ? backend.checkpoint() : { fallbackData: backend.snapshotData() },
        cvrSeq,
        cvrById: cvrEntries,
        clientCvrLru: [...clientCvrLru.entries()].map(([k, ids]) => [k, [...ids]]),
      };
    },
    restore(snap: SyncServerCheckpoint): void {
      if (backend.restore && !(snap.backend as any)?.fallbackData) {
        backend.restore(snap.backend);
      } else if ((snap.backend as any)?.fallbackData) {
        backend.restoreData((snap.backend as any).fallbackData);
      }
      cvrSeq = snap.cvrSeq;
      cvrById.clear();
      for (const rec of snap.cvrById) {
        const rows = new Map<string, Map<string, number>>();
        for (const [col, entries] of rec.rows) rows.set(col, new Map(entries));
        cvrById.set(rec.id, { ...rec, rows });
      }
      clientCvrLru.clear();
      for (const [k, ids] of snap.clientCvrLru) clientCvrLru.set(k, [...ids]);
    },
    push,
    pull,
    updatePresence,
    removePresence,
    getPresenceSnapshot,
    subscribe,
    stats() {
      return {
        activeBootstraps,
        cvrCount: clientCvrLru.size,
        droppedPresenceFrames,
        rateLimitedRequests,
        rbsrReconciliations,
        rbsrSkippedItems,
      };
    },
    fetch: fetchHandler,
    websocket,
    stop() {
      if (sweepTimer) clearInterval(sweepTimer);
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      for (const entry of [...sseStreams]) {
        try {
          entry.controller.close();
        } catch {}
        entry.cleanup();
      }
      sseStreams.clear();
      backend.close?.();
    },
  };
}
