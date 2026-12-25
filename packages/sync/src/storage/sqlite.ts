// Desktop durable sync storage backed by `bun:sqlite` in WAL mode.
// Provides sub-millisecond synchronous outbox durability, atomic delta pull commits,
// and versioned feature-state snapshots compatible with Doomed's 5-second live-update trial rollback.
import { Database } from "bun:sqlite";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { dataDirectory } from "@doomed/protocol/data-directory";
import {
  MacKeychainAuthStorage,
  type MacKeychainConfig,
  type MacKeychainDriver,
  type MacKeychainMode,
  type MacCodeSignatureInfo,
} from "../keychain-macos";
import type { AuthCredentials, MutationRejection, OutboxMutation, PersistedSyncData } from "@doomed/protocol/sync";
import { randomDeviceId } from "../schema";
import type { AuthStorage, PullPersistBatch, SyncStorage } from "../storage";

export class SqliteSyncStorage implements SyncStorage {
  private readonly db: Database;
  private closed = false;

  private readonly qMetaGet;
  private readonly qMetaSet;
  private readonly qRecAll;
  private readonly qRecPut;
  private readonly qRecDel;
  private readonly qRecClearCol;
  private readonly qOutboxAll;
  private readonly qOutboxUpsert;
  private readonly qOutboxMarkRejected;
  private readonly qOutboxDel;
  private readonly qRejAll;
  private readonly qRejUpsert;
  private readonly qRejDel;
  private readonly qFeatGet;
  private readonly qFeatLatest;
  private readonly qFeatUpsert;
  private readonly qFeatAllVersions;
  private readonly qFeatDelVersion;

  constructor(readonly path: string) {
    mkdirSync(dirname(path), { recursive: true });
    this.db = new Database(path, { create: true });
    this.db.run("PRAGMA journal_mode = WAL;");
    this.db.run("PRAGMA synchronous = NORMAL;");
    this.db.run("PRAGMA busy_timeout = 5000;");
    this.db.run(`
      CREATE TABLE IF NOT EXISTS _meta (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS _records (
        collection TEXT NOT NULL,
        id         TEXT NOT NULL,
        data       TEXT NOT NULL,
        PRIMARY KEY (collection, id)
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS _outbox (
        id          INTEGER PRIMARY KEY,
        client_id   TEXT NOT NULL,
        name        TEXT NOT NULL,
        input       TEXT NOT NULL,
        timestamp   INTEGER NOT NULL,
        status      TEXT NOT NULL,
        attempts    INTEGER NOT NULL DEFAULT 0,
        last_error  TEXT,
        error_code  TEXT
      );
      CREATE TABLE IF NOT EXISTS _rejections (
        mutation_id INTEGER PRIMARY KEY,
        name        TEXT NOT NULL,
        input       TEXT NOT NULL,
        code        TEXT NOT NULL,
        error       TEXT NOT NULL,
        at          INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS _feature_state (
        app_version INTEGER PRIMARY KEY,
        updated_at  INTEGER NOT NULL,
        data        TEXT NOT NULL
      );
    `);

    this.qMetaGet = this.db.query<{ value: string }, [string]>("SELECT value FROM _meta WHERE key = ?");
    this.qMetaSet = this.db.query<void, [string, string]>("INSERT OR REPLACE INTO _meta (key, value) VALUES (?, ?)");
    this.qRecAll = this.db.query<{ collection: string; data: string }, []>("SELECT collection, data FROM _records");
    this.qRecPut = this.db.query<void, [string, string, string]>("INSERT OR REPLACE INTO _records (collection, id, data) VALUES (?, ?, ?)");
    this.qRecDel = this.db.query<void, [string, string]>("DELETE FROM _records WHERE collection = ? AND id = ?");
    this.qRecClearCol = this.db.query<void, [string]>("DELETE FROM _records WHERE collection = ?");
    this.qOutboxAll = this.db.query<
      {
        id: number;
        client_id: string;
        name: string;
        input: string;
        timestamp: number;
        status: string;
        attempts: number;
        last_error: string | null;
        error_code: string | null;
      },
      []
    >("SELECT id, client_id, name, input, timestamp, status, attempts, last_error, error_code FROM _outbox ORDER BY id ASC");
    this.qOutboxUpsert = this.db.query<void, [number, string, string, string, number, string, number, string | null, string | null]>(
      "INSERT OR REPLACE INTO _outbox (id, client_id, name, input, timestamp, status, attempts, last_error, error_code) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    this.qOutboxMarkRejected = this.db.query<void, [string | null, string | null, number]>(
      "UPDATE _outbox SET status = 'rejected', error_code = ?, last_error = ? WHERE id = ?",
    );
    this.qOutboxDel = this.db.query<void, [number]>("DELETE FROM _outbox WHERE id = ?");
    this.qRejAll = this.db.query<{ mutation_id: number; name: string; input: string; code: string; error: string; at: number }, []>(
      "SELECT mutation_id, name, input, code, error, at FROM _rejections ORDER BY mutation_id ASC",
    );
    this.qRejUpsert = this.db.query<void, [number, string, string, string, string, number]>(
      "INSERT OR REPLACE INTO _rejections (mutation_id, name, input, code, error, at) VALUES (?, ?, ?, ?, ?, ?)",
    );
    this.qRejDel = this.db.query<void, [number]>("DELETE FROM _rejections WHERE mutation_id = ?");
    this.qFeatGet = this.db.query<{ data: string }, [number]>("SELECT data FROM _feature_state WHERE app_version = ?");
    this.qFeatLatest = this.db.query<{ data: string }, []>("SELECT data FROM _feature_state ORDER BY updated_at DESC, app_version DESC LIMIT 1");
    this.qFeatUpsert = this.db.query<void, [number, number, string]>(
      "INSERT OR REPLACE INTO _feature_state (app_version, updated_at, data) VALUES (?, ?, ?)",
    );
    this.qFeatAllVersions = this.db.query<{ app_version: number }, []>("SELECT app_version FROM _feature_state ORDER BY updated_at DESC, app_version DESC");
    this.qFeatDelVersion = this.db.query<void, [number]>("DELETE FROM _feature_state WHERE app_version = ?");
  }

  static forApp(appId: string): SqliteSyncStorage {
    return new SqliteSyncStorage(join(dataDirectory(appId), "sync.db"));
  }

  private getMeta<T>(key: string, fallback: T): T {
    const row = this.qMetaGet.get(key);
    if (!row) return fallback;
    try {
      return JSON.parse(row.value) as T;
    } catch {
      return fallback;
    }
  }

  private setMeta(key: string, value: unknown): void {
    this.qMetaSet.run(key, JSON.stringify(value));
  }

  load(): PersistedSyncData {
    let clientGroupId = this.getMeta<string | null>("clientGroupId", null);
    let clientId = this.getMeta<string | null>("clientId", null);
    if (!clientGroupId || !clientId) {
      clientGroupId ??= randomDeviceId("cg");
      clientId ??= randomDeviceId("cl");
      this.db.run("BEGIN IMMEDIATE");
      try {
        this.setMeta("clientGroupId", clientGroupId);
        this.setMeta("clientId", clientId);
        this.db.run("COMMIT");
      } catch (err) {
        this.db.run("ROLLBACK");
        throw err;
      }
    }

    const records: Record<string, Record<string, any>[]> = {};
    for (const row of this.qRecAll.all()) {
      try {
        (records[row.collection] ??= []).push(JSON.parse(row.data));
      } catch {}
    }

    const outbox: OutboxMutation[] = this.qOutboxAll.all().map((row) => ({
      id: row.id,
      clientId: row.client_id,
      name: row.name,
      input: JSON.parse(row.input),
      timestamp: row.timestamp,
      status: row.status === "rejected" ? "rejected" : "pending",
      attempts: row.attempts,
      lastError: row.last_error,
      errorCode: row.error_code,
    }));

    const rejections: MutationRejection[] = this.qRejAll.all().map((row) => ({
      mutationId: row.mutation_id,
      name: row.name,
      input: JSON.parse(row.input),
      code: row.code,
      error: row.error,
      at: row.at,
    }));

    const storedNext = this.getMeta<number>("nextMutationId", 1);
    const maxOutbox = outbox.at(-1)?.id ?? 0;

    return {
      clientGroupId,
      clientId,
      nextMutationId: Math.max(storedNext, maxOutbox + 1),
      cookie: this.getMeta("cookie", null),
      scopesHash: this.getMeta<string | null>("scopesHash", null),
      schemaHash: this.getMeta<string | null>("schemaHash", null),
      lastSyncedAt: this.getMeta<number | null>("lastSyncedAt", null),
      records,
      outbox,
      rejections,
    };
  }

  enqueueMutation(mutation: OutboxMutation, nextMutationId: number): void {
    if (this.closed) return;
    this.db.run("BEGIN IMMEDIATE");
    try {
      this.qOutboxUpsert.run(
        mutation.id,
        mutation.clientId,
        mutation.name,
        JSON.stringify(mutation.input),
        mutation.timestamp,
        mutation.status,
        mutation.attempts,
        mutation.lastError,
        mutation.errorCode,
      );
      this.setMeta("nextMutationId", nextMutationId);
      this.db.run("COMMIT");
    } catch (err) {
      this.db.run("ROLLBACK");
      throw err;
    }
  }

  replaceMutation(mutation: OutboxMutation): void {
    if (this.closed) return;
    this.qOutboxUpsert.run(
      mutation.id,
      mutation.clientId,
      mutation.name,
      JSON.stringify(mutation.input),
      mutation.timestamp,
      mutation.status,
      mutation.attempts,
      mutation.lastError,
      mutation.errorCode,
    );
  }

  commitPull(batch: PullPersistBatch): void {
    if (this.closed) return;
    this.db.run("BEGIN IMMEDIATE");
    try {
      for (const op of batch.confirmedOps) {
        if (op.op === "clear") this.db.run("DELETE FROM _records");
        else if (op.op === "clearCollection") this.qRecClearCol.run(op.collection);
        else if (op.op === "put") this.qRecPut.run(op.collection, op.value.id, JSON.stringify(op.value));
        else if (op.op === "del") this.qRecDel.run(op.collection, op.id);
      }
      for (const id of batch.prunedMutationIds) this.qOutboxDel.run(id);
      for (const r of batch.newRejections) {
        this.qRejUpsert.run(r.mutationId, r.name, JSON.stringify(r.input), r.code, r.error, r.at);
      }
      this.setMeta("cookie", batch.cookie);
      this.setMeta("scopesHash", batch.scopesHash);
      this.setMeta("schemaHash", batch.schemaHash);
      this.setMeta("lastSyncedAt", batch.lastSyncedAt);
      this.db.run("COMMIT");
    } catch (err) {
      this.db.run("ROLLBACK");
      throw err;
    }
  }

  recordRejections(rejections: readonly MutationRejection[], rejectedIds: readonly number[]): void {
    if (this.closed || rejections.length === 0) return;
    this.db.run("BEGIN IMMEDIATE");
    try {
      const byId = new Map(rejections.map((r) => [r.mutationId, r]));
      for (const id of rejectedIds) {
        const r = byId.get(id);
        this.qOutboxMarkRejected.run(r?.code ?? null, r?.error ?? null, id);
      }
      for (const r of rejections) {
        this.qRejUpsert.run(r.mutationId, r.name, JSON.stringify(r.input), r.code, r.error, r.at);
      }
      this.db.run("COMMIT");
    } catch (err) {
      this.db.run("ROLLBACK");
      throw err;
    }
  }

  dismissRejection(mutationId: number): void {
    if (this.closed) return;
    this.qRejDel.run(mutationId);
  }

  saveFeatureState(version: number, state: Record<string, any>): void {
    if (this.closed) return;
    this.db.run("BEGIN IMMEDIATE");
    try {
      this.qFeatUpsert.run(version, Date.now(), JSON.stringify(state));
      // Keep the current version + 1 prior version for Doomed's 5-second update-trial rollback.
      const versions = this.qFeatAllVersions.all();
      for (const old of versions.slice(2)) {
        if (old.app_version !== version) this.qFeatDelVersion.run(old.app_version);
      }
      this.db.run("COMMIT");
    } catch (err) {
      this.db.run("ROLLBACK");
      throw err;
    }
  }

  loadFeatureState(version: number): Record<string, any> | undefined {
    const exact = this.qFeatGet.get(version);
    const row = exact ?? this.qFeatLatest.get();
    if (!row) return undefined;
    try {
      return JSON.parse(row.data);
    } catch {
      return undefined;
    }
  }

  clearSyncData(clientGroupId?: string): void {
    if (this.closed) return;
    this.db.run("BEGIN IMMEDIATE");
    try {
      this.db.run("DELETE FROM _records");
      this.db.run("DELETE FROM _outbox");
      this.db.run("DELETE FROM _rejections");
      this.setMeta("cookie", null);
      this.setMeta("scopesHash", null);
      this.setMeta("lastSyncedAt", null);
      if (clientGroupId) this.setMeta("clientGroupId", clientGroupId);
      this.db.run("COMMIT");
    } catch (err) {
      this.db.run("ROLLBACK");
      throw err;
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }
}

/** Restricted-permission (`0600`) desktop credential file stored outside `sync.db` and `recording.jsonl`. */
export class FileAuthStorage implements AuthStorage {
  private readonly file: string;

  constructor(appId: string, filePath?: string) {
    this.file = filePath ?? join(dataDirectory(appId), "auth.json");
  }

  load(): AuthCredentials | null {
    if (!existsSync(this.file)) return null;
    try {
      const parsed = JSON.parse(readFileSync(this.file, "utf8"));
      if (parsed && typeof parsed.token === "string") return parsed as AuthCredentials;
    } catch {}
    return null;
  }

  save(credentials: AuthCredentials | null): void {
    if (!credentials) {
      rmSync(this.file, { force: true });
      return;
    }
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.partial`;
    writeFileSync(tmp, JSON.stringify(credentials), { mode: 0o600 });
    try {
      if (process.platform !== "win32") chmodSync(tmp, 0o600);
    } catch {}
    renameSync(tmp, this.file);
  }
}

export interface DesktopAuthStorageOptions {
  /** Explicit macOS Keychain policy (defaults to `"auto"`, always prompt-free). */
  keychain?: MacKeychainMode | MacKeychainConfig;
  /** True when running under `doomed dev` (never touches macOS Keychain). */
  isDev?: boolean;
  /** Optional override path for the `0600` credential file fallback. */
  filePath?: string;
  /** Optional test hooks for macOS Keychain unit testing. */
  driver?: MacKeychainDriver;
  signature?: MacCodeSignatureInfo;
  env?: Record<string, string | undefined>;
}

/**
 * Creates the platform-appropriate desktop `AuthStorage`:
 * - On macOS: returns a prompt-free `MacKeychainAuthStorage` (Data Protection Keychain when properly
 *   signed & provisioned, restricted `0600` file storage for dev/ad-hoc/un-provisioned runs, and
 *   strictly per-call non-interactive guards on opt-in legacy calls without mutating global process state).
 * - On Windows / Linux: returns restricted-permission `FileAuthStorage`.
 */
export function createDesktopAuthStorage(appId: string, options: DesktopAuthStorageOptions = {}): AuthStorage {
  const fileFallback = new FileAuthStorage(appId, options.filePath);
  if (process.platform !== "darwin") return fileFallback;
  return new MacKeychainAuthStorage(appId, {
    config: options.keychain,
    fallback: fileFallback,
    isDev: options.isDev,
    driver: options.driver,
    signature: options.signature,
    env: options.env,
  });
}
