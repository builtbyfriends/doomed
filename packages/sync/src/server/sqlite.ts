// Persistent SQLite WAL sync server backend powered by `bun:sqlite`.
import { Database } from "bun:sqlite";
import type { PatchOp } from "@doomed/protocol/sync";
import type { SyncBackend } from "./core";

/** Persistent SQLite WAL server backend powered by `bun:sqlite`. */
export function sqliteSyncBackend(path: string, options: { seed?: Record<string, Record<string, any>[]> } = {}): SyncBackend {
  const db = new Database(path, { create: true });
  db.run("PRAGMA journal_mode = WAL;");
  db.run("PRAGMA busy_timeout = 5000;");
  db.run("PRAGMA synchronous = NORMAL;");
  db.run(`
    CREATE TABLE IF NOT EXISTS _server_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS _server_records (
      collection TEXT NOT NULL,
      id TEXT NOT NULL,
      data TEXT,
      version INTEGER NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (collection, id)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS _idx_server_records_ver ON _server_records(version);
    CREATE TABLE IF NOT EXISTS _server_clients (
      client_group_id TEXT NOT NULL,
      client_id TEXT NOT NULL,
      last_mutation_id INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (client_group_id, client_id)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS _idx_server_clients_id ON _server_clients(client_id);
  `);

  const qMetaGet = db.query<{ value: string }, [string]>("SELECT value FROM _server_meta WHERE key = ?");
  const qMetaSet = db.query<void, [string, string]>("INSERT OR REPLACE INTO _server_meta (key, value) VALUES (?, ?)");
  const qRecGet = db.query<{ data: string }, [string, string]>(
    "SELECT data FROM _server_records WHERE collection = ? AND id = ? AND deleted = 0",
  );
  const qRecAllCol = db.query<{ data: string }, [string]>("SELECT data FROM _server_records WHERE collection = ? AND deleted = 0");
  const qRecAll = db.query<{ collection: string; data: string }, []>("SELECT collection, data FROM _server_records WHERE deleted = 0");
  const qRecAllVer = db.query<{ collection: string; id: string; data: string; version: number }, []>(
    "SELECT collection, id, data, version FROM _server_records WHERE deleted = 0",
  );
  const qRecSince = db.query<{ collection: string; id: string; data: string | null; deleted: number }, [number]>(
    "SELECT collection, id, data, deleted FROM _server_records WHERE version > ? ORDER BY version ASC",
  );
  const qRecPut = db.query<void, [string, string, string, number]>(
    "INSERT OR REPLACE INTO _server_records (collection, id, data, version, deleted) VALUES (?, ?, ?, ?, 0)",
  );
  const qRecDel = db.query<void, [string, string, number]>(
    "INSERT OR REPLACE INTO _server_records (collection, id, data, version, deleted) VALUES (?, ?, NULL, ?, 1)",
  );
  const qClientGet = db.query<{ last_mutation_id: number }, [string]>("SELECT MAX(last_mutation_id) AS last_mutation_id FROM _server_clients WHERE client_id = ?");
  const qGroupGet = db.query<{ client_id: string; last_mutation_id: number }, [string]>(
    "SELECT client_id, last_mutation_id FROM _server_clients WHERE client_group_id = ?",
  );
  const qClientSet = db.query<void, [string, string, number]>(
    "INSERT INTO _server_clients (client_group_id, client_id, last_mutation_id) VALUES (?, ?, ?) ON CONFLICT(client_group_id, client_id) DO UPDATE SET last_mutation_id = MAX(last_mutation_id, excluded.last_mutation_id)",
  );

  const readVersion = () => Number(qMetaGet.get("version")?.value ?? "0");
  const writeVersion = (v: number) => qMetaSet.run("version", String(v));

  if (options.seed && readVersion() === 0) {
    db.run("BEGIN IMMEDIATE");
    try {
      const v = 1;
      for (const [col, rows] of Object.entries(options.seed)) {
        for (const row of rows) {
          if (row && typeof row.id === "string") qRecPut.run(col, row.id, JSON.stringify(row), v);
        }
      }
      writeVersion(v);
      db.run("COMMIT");
    } catch (err) {
      db.run("ROLLBACK");
      throw err;
    }
  }

  let savepointDepth = 0;

  return {
    getVersion: readVersion,
    nextVersion() {
      const next = readVersion() + 1;
      writeVersion(next);
      return next;
    },
    getLastMutationId: (clientId) => qClientGet.get(clientId)?.last_mutation_id ?? 0,
    getLastMutationIds(clientGroupId) {
      const out: Record<string, number> = {};
      for (const row of qGroupGet.all(clientGroupId)) out[row.client_id] = row.last_mutation_id;
      return out;
    },
    recordClientMutation: (clientGroupId, clientId, mutationId) => qClientSet.run(clientGroupId, clientId, mutationId),
    getRecord(collection, id) {
      const row = qRecGet.get(collection, id);
      return row ? JSON.parse(row.data) : undefined;
    },
    getAllRecords: (collection) => qRecAllCol.all(collection).map((r) => JSON.parse(r.data)),
    getAllVersionedRecords: () =>
      qRecAllVer.all().map((r) => ({ collection: r.collection, id: r.id, row: JSON.parse(r.data), version: r.version })),
    putRecord: (collection, row, ver) => qRecPut.run(collection, row.id, JSON.stringify(row), ver),
    deleteRecord(collection, id, ver) {
      if (qRecGet.get(collection, id)) qRecDel.run(collection, id, ver);
    },
    getChangesSince(sinceVersion) {
      const current = readVersion();
      if (sinceVersion <= 0 || sinceVersion > current) return { full: true, ...this.getAllAsPatch() };
      const patch: PatchOp[] = [];
      for (const r of qRecSince.all(sinceVersion)) {
        if (r.deleted) patch.push({ op: "del", collection: r.collection, id: r.id });
        else if (r.data) patch.push({ op: "put", collection: r.collection, value: JSON.parse(r.data) });
      }
      return { full: false, version: current, patch };
    },
    getAllAsPatch() {
      const patch: PatchOp[] = [{ op: "clear" }];
      for (const r of qRecAll.all()) patch.push({ op: "put", collection: r.collection, value: JSON.parse(r.data) });
      return { version: readVersion(), patch };
    },
    transaction<T>(fn: () => T): T {
      const sp = `sp_${++savepointDepth}`;
      db.run(`SAVEPOINT ${sp}`);
      try {
        const result = fn();
        db.run(`RELEASE SAVEPOINT ${sp}`);
        return result;
      } catch (err) {
        db.run(`ROLLBACK TO SAVEPOINT ${sp}`);
        db.run(`RELEASE SAVEPOINT ${sp}`);
        throw err;
      } finally {
        savepointDepth--;
      }
    },
    snapshotData() {
      const out: Record<string, Record<string, any>[]> = {};
      for (const r of qRecAll.all()) {
        (out[r.collection] ??= []).push(JSON.parse(r.data));
      }
      return out;
    },
    restoreData(data) {
      db.run("BEGIN IMMEDIATE");
      try {
        const next = readVersion() + 1;
        db.run("DELETE FROM _server_records");
        for (const [col, rows] of Object.entries(data)) {
          for (const row of rows) {
            if (row && typeof row.id === "string") qRecPut.run(col, row.id, JSON.stringify(row), next);
          }
        }
        writeVersion(next);
        db.run("COMMIT");
      } catch (err) {
        db.run("ROLLBACK");
        throw err;
      }
    },
    close: () => db.close(),
  };
}
