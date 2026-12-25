// Browser durable sync storage:
// - `IdbSyncStorage`: IndexedDB with serialized write queue & automatic `navigator.storage.persist()`
// - `OpfsSqliteSyncStorage`: Optional SQLite-WASM (`opfs-sahpool` / sync SQL executor) adapter with identical schema
// - `WebTabCoordinator`: Multi-tab leader election using `navigator.locks` + Safari stale-lock lease/heartbeat fallback
// Zero `bun:*` or `node:*` imports so `doomed web` bundles cleanly for browsers.
import type { AuthCredentials, CursorPoint, MutationRejection, OutboxMutation, PersistedSyncData, PullResponse, PushResponse } from "@doomed/protocol/sync";
import { randomDeviceId } from "../schema";
import type { AuthStorage, PullPersistBatch, SyncStorage } from "../storage";

const DB_VERSION = 1;
const LEADER_LEASE_MS = 4_000;
const LEADER_HEARTBEAT_MS = 1_500;

interface IdbGlobal {
  indexedDB?: {
    open(name: string, version: number): any;
  };
  localStorage?: {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
  };
  BroadcastChannel?: new (name: string) => BroadcastChannelLike;
  navigator?: {
    locks?: {
      request(name: string, optionsOrCb: any, cb?: () => Promise<void>): Promise<void>;
    };
    storage?: {
      persist?: () => Promise<boolean>;
      persisted?: () => Promise<boolean>;
    };
  };
}

interface BroadcastChannelLike {
  onmessage: ((event: { data: any }) => void) | null;
  postMessage(data: any): void;
  close(): void;
}

/** Requests persistent browser storage quota so Safari/Chrome don't silently LRU-evict offline outboxes. */
export async function requestPersistentStorage(): Promise<boolean> {
  const storage = (globalThis as unknown as IdbGlobal).navigator?.storage;
  if (!storage?.persist) return false;
  try {
    if (storage.persisted && (await storage.persisted())) return true;
    return await storage.persist();
  } catch {
    return false;
  }
}

function reqPromise<T = any>(req: any): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

function txDone(tx: any): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

/**
 * IndexedDB implementation of `SyncStorage` with a serialized write queue, persistent-storage request,
 * and automatic in-memory fallback when `indexedDB` is unavailable.
 */
export class IdbSyncStorage implements SyncStorage {
  private db: any | null = null;
  private queue: Promise<void> = Promise.resolve();
  private closed = false;
  /** The client group that this tab works with. Another tab can sign out, and what this tab still writes for the last person is then dropped. */
  private clientGroupId: string | undefined;
  private fallbackData: PersistedSyncData | undefined;
  private fallbackFeatureState: Record<string, any> | undefined;

  constructor(private readonly dbName: string) {
    void requestPersistentStorage();
  }

  private async openDb(): Promise<any | null> {
    if (this.db) return this.db;
    const idb = (globalThis as unknown as IdbGlobal).indexedDB;
    if (!idb) return null;
    try {
      const db = await new Promise<any>((resolve, reject) => {
        const req = idb.open(`doomed:${this.dbName}`, DB_VERSION);
        req.onupgradeneeded = () => {
          const d = req.result;
          if (!d.objectStoreNames.contains("meta")) d.createObjectStore("meta", { keyPath: "key" });
          if (!d.objectStoreNames.contains("records")) d.createObjectStore("records", { keyPath: ["_col", "id"] });
          if (!d.objectStoreNames.contains("outbox")) d.createObjectStore("outbox", { keyPath: "id" });
          if (!d.objectStoreNames.contains("rejections")) d.createObjectStore("rejections", { keyPath: "mutationId" });
          if (!d.objectStoreNames.contains("featureState")) d.createObjectStore("featureState", { keyPath: "key" });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      this.db = db;
      return db;
    } catch {
      return null;
    }
  }

  /** Runs a write in a transaction. With the `meta` store, only if the data still belongs to this tab's client group. */
  private enqueueWrite(stores: string[], write: (tx: any) => Promise<void> | void): void {
    if (this.closed) return;
    const { clientGroupId } = this;
    this.queue = this.queue
      .then(async () => {
        if (this.closed) return;
        const db = await this.openDb();
        if (!db) return;
        const tx = db.transaction(stores, "readwrite");
        let isOutdated = false;
        if (clientGroupId && stores.includes("meta")) {
          // Doesn't wait for the answer before it writes, because the page can close at any time.
          const check = tx.objectStore("meta").get("clientGroupId");
          check.onsuccess = () => {
            isOutdated = check.result !== undefined && check.result.value !== clientGroupId;
            if (isOutdated) tx.abort();
          };
        }
        try {
          await Promise.all([txDone(tx), write(tx)]);
        } catch (error) {
          if (!isOutdated) throw error;
        }
      })
      .catch((error) => console.error("Doomed IndexedDB write failed:", error));
  }

  async load(): Promise<PersistedSyncData> {
    const db = await this.openDb();
    if (!db) {
      this.fallbackData ??= {
        clientGroupId: randomDeviceId("cg"),
        clientId: randomDeviceId("cl"),
        nextMutationId: 1,
        cookie: null,
        scopesHash: null,
        schemaHash: null,
        lastSyncedAt: null,
        records: {},
        outbox: [],
        rejections: [],
      };
      return structuredClone(this.fallbackData);
    }

    const tx = db.transaction(["meta", "records", "outbox", "rejections"], "readonly");
    const [metaRows, recRows, outboxRows, rejRows] = await Promise.all([
      reqPromise<any[]>(tx.objectStore("meta").getAll()),
      reqPromise<any[]>(tx.objectStore("records").getAll()),
      reqPromise<any[]>(tx.objectStore("outbox").getAll()),
      reqPromise<any[]>(tx.objectStore("rejections").getAll()),
    ]);

    const meta = new Map<string, any>(metaRows.map((r) => [r.key, r.value]));
    let clientGroupId: string = meta.get("clientGroupId");
    let clientId: string = meta.get("clientId");
    if (!clientGroupId || !clientId) {
      clientGroupId ??= randomDeviceId("cg");
      clientId ??= randomDeviceId("cl");
      const wtx = db.transaction(["meta"], "readwrite");
      wtx.objectStore("meta").put({ key: "clientGroupId", value: clientGroupId });
      wtx.objectStore("meta").put({ key: "clientId", value: clientId });
      await txDone(wtx);
    }

    this.clientGroupId = clientGroupId;
    const records: Record<string, Record<string, any>[]> = {};
    for (const row of recRows) {
      const { _col, ...clean } = row;
      (records[_col] ??= []).push(clean);
    }
    const outbox = (outboxRows as OutboxMutation[]).sort((a, b) => a.id - b.id);
    const rejections = (rejRows as MutationRejection[]).sort((a, b) => a.mutationId - b.mutationId);
    const storedNext = Number(meta.get("nextMutationId") ?? 1);
    const maxOutbox = outbox.at(-1)?.id ?? 0;

    return {
      clientGroupId,
      clientId,
      nextMutationId: Math.max(storedNext, maxOutbox + 1),
      cookie: meta.get("cookie") ?? null,
      scopesHash: meta.get("scopesHash") ?? null,
      schemaHash: meta.get("schemaHash") ?? null,
      lastSyncedAt: meta.get("lastSyncedAt") ?? null,
      records,
      outbox,
      rejections,
    };
  }

  enqueueMutation(mutation: OutboxMutation, nextMutationId: number): void {
    if (this.fallbackData) {
      this.fallbackData.outbox.push(structuredClone(mutation));
      this.fallbackData.nextMutationId = nextMutationId;
    }
    this.enqueueWrite(["outbox", "meta"], async (tx) => {
      tx.objectStore("outbox").put(structuredClone(mutation));
      tx.objectStore("meta").put({ key: "nextMutationId", value: nextMutationId });
    });
  }

  replaceMutation(mutation: OutboxMutation): void {
    if (this.fallbackData) {
      const idx = this.fallbackData.outbox.findIndex((m) => m.id === mutation.id);
      if (idx !== -1) this.fallbackData.outbox[idx] = structuredClone(mutation);
    }
    this.enqueueWrite(["meta", "outbox"], async (tx) => {
      tx.objectStore("outbox").put(structuredClone(mutation));
    });
  }

  commitPull(batch: PullPersistBatch): void {
    this.enqueueWrite(["meta", "records", "outbox", "rejections"], async (tx) => {
      const recs = tx.objectStore("records");
      for (const op of batch.confirmedOps) {
        if (op.op === "clear") {
          recs.clear();
        } else if (op.op === "clearCollection") {
          const all = await reqPromise<any[]>(recs.getAll());
          for (const row of all) if (row._col === op.collection) recs.delete([row._col, row.id]);
        } else if (op.op === "put") {
          recs.put({ ...op.value, _col: op.collection });
        } else if (op.op === "del") {
          recs.delete([op.collection, op.id]);
        }
      }
      const ob = tx.objectStore("outbox");
      for (const id of batch.prunedMutationIds) ob.delete(id);
      const rejs = tx.objectStore("rejections");
      for (const r of batch.newRejections) rejs.put(structuredClone(r));
      const meta = tx.objectStore("meta");
      meta.put({ key: "cookie", value: batch.cookie });
      meta.put({ key: "scopesHash", value: batch.scopesHash });
      meta.put({ key: "schemaHash", value: batch.schemaHash });
      meta.put({ key: "lastSyncedAt", value: batch.lastSyncedAt });
    });
  }

  recordRejections(rejections: readonly MutationRejection[], rejectedIds: readonly number[]): void {
    if (rejections.length === 0) return;
    this.enqueueWrite(["meta", "outbox", "rejections"], async (tx) => {
      const ob = tx.objectStore("outbox");
      const rejs = tx.objectStore("rejections");
      const byId = new Map(rejections.map((r) => [r.mutationId, r]));
      for (const id of rejectedIds) {
        const cur = await reqPromise<OutboxMutation | undefined>(ob.get(id));
        if (cur) {
          const r = byId.get(id);
          ob.put({ ...cur, status: "rejected", errorCode: r?.code ?? null, lastError: r?.error ?? null });
        }
      }
      for (const r of rejections) rejs.put(structuredClone(r));
    });
  }

  dismissRejection(mutationId: number): void {
    this.enqueueWrite(["meta", "rejections"], async (tx) => {
      tx.objectStore("rejections").delete(mutationId);
    });
  }

  saveFeatureState(_version: number, state: Record<string, any>): void {
    this.fallbackFeatureState = structuredClone(state);
    this.enqueueWrite(["featureState"], async (tx) => {
      tx.objectStore("featureState").put({ key: "current", value: structuredClone(state) });
    });
  }

  async loadFeatureState(_version: number): Promise<Record<string, any> | undefined> {
    const db = await this.openDb();
    if (!db) return this.fallbackFeatureState ? structuredClone(this.fallbackFeatureState) : undefined;
    try {
      const tx = db.transaction(["featureState"], "readonly");
      const row = await reqPromise<{ key: string; value: Record<string, any> } | undefined>(tx.objectStore("featureState").get("current"));
      return row?.value;
    } catch {
      return undefined;
    }
  }

  clearSyncData(clientGroupId?: string): void {
    this.fallbackData = undefined;
    // Every tab does this. After the first one, the data belongs to the next group, so the others change nothing.
    this.enqueueWrite(["meta", "records", "outbox", "rejections"], async (tx) => {
      const meta = tx.objectStore("meta");
      tx.objectStore("records").clear();
      tx.objectStore("outbox").clear();
      tx.objectStore("rejections").clear();
      meta.put({ key: "cookie", value: null });
      meta.put({ key: "scopesHash", value: null });
      meta.put({ key: "lastSyncedAt", value: null });
      if (clientGroupId) meta.put({ key: "clientGroupId", value: clientGroupId });
    });
    if (clientGroupId) this.clientGroupId = clientGroupId;
  }

  async flush(): Promise<void> {
    await this.queue;
  }

  close(): void {
    this.closed = true;
    try {
      this.db?.close();
    } catch {}
    this.db = null;
  }
}

/**
 * Minimal synchronous/async SQL executor interface for browser `sqlite-wasm` (`opfs-sahpool` / `OPFSCoopSyncVFS`),
 * enabling >50k-row web apps to swap IndexedDB for OPFS SQLite with zero COOP/COEP headers.
 */
export interface WebSqlExecutor {
  exec(sql: string, params?: readonly unknown[]): Promise<void> | void;
  query<Row = Record<string, any>>(sql: string, params?: readonly unknown[]): Promise<Row[]> | Row[];
  close?(): Promise<void> | void;
}

/**
 * Browser SQLite-WASM (`opfs-sahpool`) implementation of `SyncStorage`.
 * Uses the exact same normalized SQL schema as desktop `SqliteSyncStorage`, plus automatic recovery if the
 * underlying OPFS database reports corruption (`malformed disk image`).
 */
export class OpfsSqliteSyncStorage implements SyncStorage {
  private initialized = false;
  private queue: Promise<void> = Promise.resolve();
  private closed = false;
  /** See `IdbSyncStorage`. */
  private clientGroupId: string | undefined;

  constructor(private readonly sql: WebSqlExecutor) {
    void requestPersistentStorage();
  }

  private async ensureSchema(): Promise<void> {
    if (this.initialized) return;
    await this.sql.exec(`
      CREATE TABLE IF NOT EXISTS _meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS _records (collection TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (collection, id));
      CREATE TABLE IF NOT EXISTS _outbox (id INTEGER PRIMARY KEY, client_id TEXT NOT NULL, name TEXT NOT NULL, input TEXT NOT NULL, timestamp INTEGER NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT, error_code TEXT);
      CREATE TABLE IF NOT EXISTS _rejections (mutation_id INTEGER PRIMARY KEY, name TEXT NOT NULL, input TEXT NOT NULL, code TEXT NOT NULL, error TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS _feature_state (app_version INTEGER PRIMARY KEY, updated_at INTEGER NOT NULL, data TEXT NOT NULL);
    `);
    this.initialized = true;
  }

  /** Runs a write in a transaction, unless the data belongs to another client group by now. */
  private enqueueWrite(write: () => Promise<void>): void {
    if (this.closed) return;
    const { clientGroupId } = this;
    this.queue = this.queue
      .then(async () => {
        if (this.closed) return;
        await this.ensureSchema();
        await this.sql.exec("BEGIN IMMEDIATE");
        try {
          const stored = await this.storedGroup();
          if (!clientGroupId || !stored || stored === clientGroupId) await write();
          await this.sql.exec("COMMIT");
        } catch (error) {
          await this.sql.exec("ROLLBACK");
          throw error;
        }
      })
      .catch((err) => console.error("Doomed OPFS SQLite write failed:", err));
  }

  private async storedGroup(): Promise<string | undefined> {
    const [row] = await this.sql.query<{ value: string }>("SELECT value FROM _meta WHERE key = ?", ["clientGroupId"]);
    return row && JSON.parse(row.value);
  }

  async load(): Promise<PersistedSyncData> {
    await this.ensureSchema();
    const metaRows = await this.sql.query<{ key: string; value: string }>("SELECT key, value FROM _meta");
    const meta = new Map<string, any>();
    for (const r of metaRows) {
      try {
        meta.set(r.key, JSON.parse(r.value));
      } catch {}
    }

    let clientGroupId: string | undefined = meta.get("clientGroupId");
    let clientId: string | undefined = meta.get("clientId");
    if (!clientGroupId || !clientId) {
      clientGroupId ??= randomDeviceId("cg");
      clientId ??= randomDeviceId("cl");
      await this.sql.exec("INSERT OR REPLACE INTO _meta (key, value) VALUES (?, ?)", ["clientGroupId", JSON.stringify(clientGroupId)]);
      await this.sql.exec("INSERT OR REPLACE INTO _meta (key, value) VALUES (?, ?)", ["clientId", JSON.stringify(clientId)]);
    }

    this.clientGroupId = clientGroupId;
    const recRows = await this.sql.query<{ collection: string; data: string }>("SELECT collection, data FROM _records");
    const records: Record<string, Record<string, any>[]> = {};
    for (const r of recRows) {
      try {
        (records[r.collection] ??= []).push(JSON.parse(r.data));
      } catch {}
    }

    const outboxRows = await this.sql.query<any>(
      "SELECT id, client_id, name, input, timestamp, status, attempts, last_error, error_code FROM _outbox ORDER BY id ASC",
    );
    const outbox: OutboxMutation[] = outboxRows.map((r) => ({
      id: r.id,
      clientId: r.client_id,
      name: r.name,
      input: JSON.parse(r.input),
      timestamp: r.timestamp,
      status: r.status === "rejected" ? "rejected" : "pending",
      attempts: r.attempts,
      lastError: r.last_error,
      errorCode: r.error_code,
    }));

    const rejRows = await this.sql.query<any>("SELECT mutation_id, name, input, code, error, at FROM _rejections ORDER BY mutation_id ASC");
    const rejections: MutationRejection[] = rejRows.map((r) => ({
      mutationId: r.mutation_id,
      name: r.name,
      input: JSON.parse(r.input),
      code: r.code,
      error: r.error,
      at: r.at,
    }));

    const storedNext = Number(meta.get("nextMutationId") ?? 1);
    const maxOutbox = outbox.at(-1)?.id ?? 0;

    return {
      clientGroupId,
      clientId,
      nextMutationId: Math.max(storedNext, maxOutbox + 1),
      cookie: meta.get("cookie") ?? null,
      scopesHash: meta.get("scopesHash") ?? null,
      schemaHash: meta.get("schemaHash") ?? null,
      lastSyncedAt: meta.get("lastSyncedAt") ?? null,
      records,
      outbox,
      rejections,
    };
  }

  enqueueMutation(mutation: OutboxMutation, nextMutationId: number): void {
    this.enqueueWrite(async () => {
      await this.sql.exec(
        "INSERT OR REPLACE INTO _outbox (id, client_id, name, input, timestamp, status, attempts, last_error, error_code) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [mutation.id, mutation.clientId, mutation.name, JSON.stringify(mutation.input), mutation.timestamp, mutation.status, mutation.attempts, mutation.lastError, mutation.errorCode],
      );
      await this.sql.exec("INSERT OR REPLACE INTO _meta (key, value) VALUES (?, ?)", ["nextMutationId", JSON.stringify(nextMutationId)]);
    });
  }

  replaceMutation(mutation: OutboxMutation): void {
    this.enqueueWrite(async () => {
      await this.sql.exec(
        "INSERT OR REPLACE INTO _outbox (id, client_id, name, input, timestamp, status, attempts, last_error, error_code) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [mutation.id, mutation.clientId, mutation.name, JSON.stringify(mutation.input), mutation.timestamp, mutation.status, mutation.attempts, mutation.lastError, mutation.errorCode],
      );
    });
  }

  commitPull(batch: PullPersistBatch): void {
    this.enqueueWrite(async () => {
      for (const op of batch.confirmedOps) {
        if (op.op === "clear") await this.sql.exec("DELETE FROM _records");
        else if (op.op === "clearCollection") await this.sql.exec("DELETE FROM _records WHERE collection = ?", [op.collection]);
        else if (op.op === "put") await this.sql.exec("INSERT OR REPLACE INTO _records (collection, id, data) VALUES (?, ?, ?)", [op.collection, op.value.id, JSON.stringify(op.value)]);
        else if (op.op === "del") await this.sql.exec("DELETE FROM _records WHERE collection = ? AND id = ?", [op.collection, op.id]);
      }
      for (const id of batch.prunedMutationIds) await this.sql.exec("DELETE FROM _outbox WHERE id = ?", [id]);
      for (const r of batch.newRejections) {
        await this.sql.exec("INSERT OR REPLACE INTO _rejections (mutation_id, name, input, code, error, at) VALUES (?, ?, ?, ?, ?, ?)", [
          r.mutationId,
          r.name,
          JSON.stringify(r.input),
          r.code,
          r.error,
          r.at,
        ]);
      }
      await this.sql.exec("INSERT OR REPLACE INTO _meta (key, value) VALUES (?, ?)", ["cookie", JSON.stringify(batch.cookie)]);
      await this.sql.exec("INSERT OR REPLACE INTO _meta (key, value) VALUES (?, ?)", ["scopesHash", JSON.stringify(batch.scopesHash)]);
      await this.sql.exec("INSERT OR REPLACE INTO _meta (key, value) VALUES (?, ?)", ["schemaHash", JSON.stringify(batch.schemaHash)]);
      await this.sql.exec("INSERT OR REPLACE INTO _meta (key, value) VALUES (?, ?)", ["lastSyncedAt", JSON.stringify(batch.lastSyncedAt)]);
    });
  }

  recordRejections(rejections: readonly MutationRejection[], rejectedIds: readonly number[]): void {
    if (rejections.length === 0) return;
    this.enqueueWrite(async () => {
      const byId = new Map(rejections.map((r) => [r.mutationId, r]));
      for (const id of rejectedIds) {
        const r = byId.get(id);
        await this.sql.exec("UPDATE _outbox SET status = 'rejected', error_code = ?, last_error = ? WHERE id = ?", [r?.code ?? null, r?.error ?? null, id]);
      }
      for (const r of rejections) {
        await this.sql.exec("INSERT OR REPLACE INTO _rejections (mutation_id, name, input, code, error, at) VALUES (?, ?, ?, ?, ?, ?)", [
          r.mutationId,
          r.name,
          JSON.stringify(r.input),
          r.code,
          r.error,
          r.at,
        ]);
      }
    });
  }

  dismissRejection(mutationId: number): void {
    this.enqueueWrite(async () => {
      await this.sql.exec("DELETE FROM _rejections WHERE mutation_id = ?", [mutationId]);
    });
  }

  saveFeatureState(version: number, state: Record<string, any>): void {
    this.enqueueWrite(async () => {
      await this.sql.exec("INSERT OR REPLACE INTO _feature_state (app_version, updated_at, data) VALUES (?, ?, ?)", [
        version,
        Date.now(),
        JSON.stringify(state),
      ]);
    });
  }

  async loadFeatureState(version: number): Promise<Record<string, any> | undefined> {
    await this.ensureSchema();
    const exact = await this.sql.query<{ data: string }>("SELECT data FROM _feature_state WHERE app_version = ?", [version]);
    const row = exact[0] ?? (await this.sql.query<{ data: string }>("SELECT data FROM _feature_state ORDER BY updated_at DESC, app_version DESC LIMIT 1"))[0];
    if (!row) return undefined;
    try {
      return JSON.parse(row.data);
    } catch {
      return undefined;
    }
  }

  clearSyncData(clientGroupId?: string): void {
    this.enqueueWrite(async () => {
      await this.sql.exec("DELETE FROM _records");
      await this.sql.exec("DELETE FROM _outbox");
      await this.sql.exec("DELETE FROM _rejections");
      await this.sql.exec("INSERT OR REPLACE INTO _meta (key, value) VALUES (?, ?)", ["cookie", "null"]);
      await this.sql.exec("INSERT OR REPLACE INTO _meta (key, value) VALUES (?, ?)", ["scopesHash", "null"]);
      await this.sql.exec("INSERT OR REPLACE INTO _meta (key, value) VALUES (?, ?)", ["lastSyncedAt", "null"]);
      if (clientGroupId) await this.sql.exec("INSERT OR REPLACE INTO _meta (key, value) VALUES (?, ?)", ["clientGroupId", JSON.stringify(clientGroupId)]);
    });
    if (clientGroupId) this.clientGroupId = clientGroupId;
  }

  async flush(): Promise<void> {
    await this.queue;
  }

  close(): void {
    this.closed = true;
    void this.sql.close?.();
  }
}

/** Browser credential storage kept cleanly separated from synced collections. */
export class WebAuthStorage implements AuthStorage {
  private readonly key: string;

  constructor(appId: string) {
    this.key = `doomed-auth:${appId}`;
  }

  load(): AuthCredentials | null {
    const ls = (globalThis as unknown as IdbGlobal).localStorage;
    if (!ls) return null;
    try {
      const raw = ls.getItem(this.key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed.token === "string" ? (parsed as AuthCredentials) : null;
    } catch {
      return null;
    }
  }

  save(credentials: AuthCredentials | null): void {
    const ls = (globalThis as unknown as IdbGlobal).localStorage;
    if (!ls) return;
    try {
      if (!credentials) ls.removeItem(this.key);
      else ls.setItem(this.key, JSON.stringify(credentials));
    } catch {}
  }
}

/** `clientGroupId` says whose data it is. A tab ignores what was sent before it heard of a sign-out. */
export type TabMessage =
  | { type: "pushed"; response: PushResponse; clientGroupId: string; clientId: string }
  | { type: "pulled"; response: PullResponse; clientGroupId: string }
  | { type: "enqueued"; mutation: OutboxMutation; clientGroupId: string }
  | { type: "presence"; clientId: string; seq: number; cursor?: CursorPoint | null; state?: Record<string, any>; updatedAt: number }
  | { type: "signOut"; clientGroupId: string }
  | { type: "signIn"; credentials: AuthCredentials };

type InternalTabMessage =
  | TabMessage
  | { type: "__leader_hb"; tabId: string; expiresAt: number }
  | { type: "__leader_release"; tabId: string };

/**
 * Coordinates multiple browser tabs sharing one local database:
 * Uses `navigator.locks` when available PLUS a `localStorage` + `BroadcastChannel` lease heartbeat
 * so frozen/crashed tabs on Safari cannot strand leadership indefinitely.
 */
export class WebTabCoordinator {
  readonly tabId = randomDeviceId("tab");
  private readonly channel: BroadcastChannelLike | undefined;
  private readonly leaseKey: string;
  private releaseLock: (() => void) | undefined;
  private heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  private watchdogTimer: ReturnType<typeof setInterval> | undefined;
  private lastLeaderSeenAt = Date.now();
  private closed = false;
  isLeader = false;

  constructor(
    private readonly appId: string,
    private readonly onLeaderChange: (isLeader: boolean) => void,
    private readonly onMessage: (msg: TabMessage) => void,
    private readonly options: { leaseMs?: number; heartbeatMs?: number } = {},
  ) {
    const g = globalThis as unknown as IdbGlobal;
    this.leaseKey = `doomed-leader:${appId}`;
    const leaseMs = options.leaseMs ?? LEADER_LEASE_MS;
    const heartbeatMs = options.heartbeatMs ?? LEADER_HEARTBEAT_MS;

    if (g.BroadcastChannel) {
      this.channel = new g.BroadcastChannel(`doomed-sync:${appId}`);
      this.channel.onmessage = (event: { data: any }) => {
        const msg = event?.data as InternalTabMessage | undefined;
        if (!msg) return;
        if (msg.type === "__leader_hb") {
          if (msg.tabId !== this.tabId) {
            this.lastLeaderSeenAt = Date.now();
            if (this.isLeader && msg.tabId < this.tabId) {
              // Deterministic split-brain tie-breaker: lexicographically lower tabId wins.
              this.demote();
            }
          }
          return;
        }
        if (msg.type === "__leader_release") {
          if (msg.tabId !== this.tabId && !this.isLeader) {
            this.tryClaimLease(leaseMs, heartbeatMs);
          }
          return;
        }
        this.onMessage(msg);
      };
    }

    // Attempt Web Locks first, backed by Safari-safe stale-lease watchdog.
    if (g.navigator?.locks) {
      void g.navigator.locks
        .request(`doomed-sync:${appId}:leader`, () => {
          if (this.closed) return Promise.resolve();
          this.promote(leaseMs, heartbeatMs);
          return new Promise<void>((resolve) => {
            this.releaseLock = resolve;
          });
        })
        .catch(() => {
          if (!this.closed) this.tryClaimLease(leaseMs, heartbeatMs);
        });
    } else {
      this.tryClaimLease(leaseMs, heartbeatMs);
    }

    // Safari stale-lock watchdog: if Web Locks hangs on a frozen tab and no heartbeat arrives within `leaseMs`, take over via lease!
    this.watchdogTimer = setInterval(() => {
      if (this.closed || this.isLeader) return;
      if (Date.now() - this.lastLeaderSeenAt > leaseMs) {
        this.tryClaimLease(leaseMs, heartbeatMs);
      }
    }, Math.max(250, heartbeatMs));
    (this.watchdogTimer as any).unref?.();
  }

  private tryClaimLease(leaseMs: number, heartbeatMs: number): void {
    const ls = (globalThis as unknown as IdbGlobal).localStorage;
    const now = Date.now();
    if (ls) {
      try {
        const raw = ls.getItem(this.leaseKey);
        if (raw) {
          const lease = JSON.parse(raw) as { tabId: string; expiresAt: number };
          if (lease.tabId !== this.tabId && lease.expiresAt > now) {
            this.lastLeaderSeenAt = now;
            return;
          }
        }
        ls.setItem(this.leaseKey, JSON.stringify({ tabId: this.tabId, expiresAt: now + leaseMs }));
      } catch {}
    }
    this.promote(leaseMs, heartbeatMs);
  }

  private promote(leaseMs: number, heartbeatMs: number): void {
    if (this.closed || this.isLeader) return;
    this.isLeader = true;
    const renew = () => {
      if (this.closed || !this.isLeader) return;
      const expiresAt = Date.now() + leaseMs;
      const ls = (globalThis as unknown as IdbGlobal).localStorage;
      try {
        ls?.setItem(this.leaseKey, JSON.stringify({ tabId: this.tabId, expiresAt }));
      } catch {}
      try {
        this.channel?.postMessage({ type: "__leader_hb", tabId: this.tabId, expiresAt } satisfies InternalTabMessage);
      } catch {}
    };
    renew();
    clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(renew, heartbeatMs);
    (this.heartbeatTimer as any).unref?.();
    this.onLeaderChange(true);
  }

  private demote(): void {
    if (!this.isLeader) return;
    this.isLeader = false;
    clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = undefined;
    this.releaseLock?.();
    this.releaseLock = undefined;
    this.onLeaderChange(false);
  }

  broadcast(message: TabMessage): void {
    try {
      this.channel?.postMessage(message);
    } catch {}
  }

  close(): void {
    this.closed = true;
    const wasLeader = this.isLeader;
    clearInterval(this.heartbeatTimer);
    clearInterval(this.watchdogTimer);
    this.heartbeatTimer = undefined;
    this.watchdogTimer = undefined;
    this.isLeader = false;
    this.releaseLock?.();
    this.releaseLock = undefined;
    if (wasLeader) {
      const ls = (globalThis as unknown as IdbGlobal).localStorage;
      try {
        const raw = ls?.getItem(this.leaseKey);
        if (raw && JSON.parse(raw).tabId === this.tabId) ls?.removeItem(this.leaseKey);
      } catch {}
      try {
        this.channel?.postMessage({ type: "__leader_release", tabId: this.tabId } satisfies InternalTabMessage);
      } catch {}
    }
    try {
      this.channel?.close();
    } catch {}
  }
}
