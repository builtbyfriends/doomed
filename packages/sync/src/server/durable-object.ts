// Cloudflare Durable Objects SQLite backend + Hibernatable WebSocket adapter for Doomed Sync.
// Zero `bun:*` or `node:*` imports so it bundles cleanly into Cloudflare Workers (`workerd`).
import { carryShape, firstValues } from "@doomed/protocol/fields";
import type { CursorPoint, LiveClientFrame, LiveServerFrame, PatchOp, PeerPresence } from "@doomed/protocol/sync";
import type { SyncSchema } from "../schema";
import {
  createSyncServer,
  isPresence,
  syncJsonResponse,
  syncScopeKeyOf,
  type SyncBackend,
  type SyncServer,
  type SyncServerOptions,
} from "./core";

/** Minimal structural match for Cloudflare Durable Object `SqlStorageCursor`. */
export interface DurableObjectSqlCursor<T = Record<string, unknown>> {
  toArray(): T[];
}

/** Minimal structural match for Cloudflare Durable Object `ctx.storage.sql`. */
export interface DurableObjectSqlStorage {
  exec<T = Record<string, unknown>>(query: string, ...bindings: unknown[]): DurableObjectSqlCursor<T>;
}

/** Minimal structural match for Cloudflare Durable Object `ctx.storage` (SQLite-backed). */
export interface DurableObjectStorageLike {
  sql: DurableObjectSqlStorage;
  /** Cloudflare DO synchronous atomic transaction wrapper (raw `BEGIN`/`COMMIT` SQL is disallowed in DO SQLite). */
  transactionSync<T>(closure: () => T): T;
}

/** Minimal structural match for a Cloudflare Hibernatable WebSocket. */
export interface DurableObjectWebSocketLike {
  send(message: string | ArrayBuffer | ArrayBufferView): void;
  close(code?: number, reason?: string): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
  readonly bufferedAmount?: number;
  readonly readyState?: number;
}

/** Minimal structural match for Cloudflare `DurableObjectState` (`this.ctx`). */
export interface DurableObjectStateLike {
  storage: DurableObjectStorageLike;
  acceptWebSocket(ws: DurableObjectWebSocketLike, tags?: string[]): void;
  getWebSockets(tag?: string): DurableObjectWebSocketLike[];
  blockConcurrencyWhile?<T>(callback: () => Promise<T>): Promise<T>;
}

export interface DurableObjectBackendOptions {
  seed?: Record<string, Record<string, any>[]>;
  /** SQL table prefix (default `"_doomed_"`). Must match `/^[A-Za-z_][A-Za-z0-9_]*$/`. */
  tablePrefix?: string;
}

function validateSqlPrefix(prefix: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(prefix)) {
    throw new Error(`Invalid SQL table prefix "${prefix}": only ASCII letters, digits, and underscores are allowed`);
  }
  return prefix;
}

/**
 * Synchronous `SyncBackend` powered by Cloudflare Durable Objects embedded SQLite (`ctx.storage.sql`)
 * and `ctx.storage.transactionSync(...)`.
 */
export function durableObjectSyncBackend(
  storage: DurableObjectStorageLike,
  options: DurableObjectBackendOptions = {},
): SyncBackend {
  const prefix = validateSqlPrefix(options.tablePrefix ?? "_doomed_");
  const tMeta = `${prefix}meta`;
  const tRecords = `${prefix}records`;
  const tClients = `${prefix}clients`;
  const sql = storage.sql;

  sql.exec(`CREATE TABLE IF NOT EXISTS ${tMeta} (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  sql.exec(
    `CREATE TABLE IF NOT EXISTS ${tRecords} (collection TEXT NOT NULL, id TEXT NOT NULL, data TEXT, version INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (collection, id)) WITHOUT ROWID`,
  );
  sql.exec(`CREATE INDEX IF NOT EXISTS ${prefix}idx_records_ver ON ${tRecords}(version)`);
  sql.exec(
    `CREATE TABLE IF NOT EXISTS ${tClients} (client_group_id TEXT NOT NULL, client_id TEXT NOT NULL, last_mutation_id INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (client_group_id, client_id)) WITHOUT ROWID`,
  );
  sql.exec(`CREATE INDEX IF NOT EXISTS ${prefix}idx_clients_id ON ${tClients}(client_id)`);

  const readVersion = (): number => {
    const rows = sql.exec<{ value: string }>(`SELECT value FROM ${tMeta} WHERE key = ?`, "version").toArray();
    return Number(rows[0]?.value ?? "0");
  };
  const writeVersion = (v: number): void => {
    sql.exec(`INSERT OR REPLACE INTO ${tMeta} (key, value) VALUES (?, ?)`, "version", String(v));
  };

  let inTxDepth = 0;
  const runTx = <T>(fn: () => T): T => {
    if (inTxDepth > 0) return fn();
    inTxDepth++;
    try {
      return storage.transactionSync(fn);
    } finally {
      inTxDepth--;
    }
  };

  if (options.seed && readVersion() === 0) {
    runTx(() => {
      const v = 1;
      for (const [col, rows] of Object.entries(options.seed!)) {
        for (const row of rows) {
          if (row && typeof row.id === "string") {
            sql.exec(
              `INSERT OR REPLACE INTO ${tRecords} (collection, id, data, version, deleted) VALUES (?, ?, ?, ?, 0)`,
              col,
              row.id,
              JSON.stringify(row),
              v,
            );
          }
        }
      }
      writeVersion(v);
    });
  }

  return {
    getVersion: readVersion,
    nextVersion() {
      const next = readVersion() + 1;
      writeVersion(next);
      return next;
    },
    getLastMutationId(clientId) {
      const rows = sql
        .exec<{ last_mutation_id: number }>(`SELECT MAX(last_mutation_id) AS last_mutation_id FROM ${tClients} WHERE client_id = ?`, clientId)
        .toArray();
      return Number(rows[0]?.last_mutation_id ?? 0);
    },
    getLastMutationIds(clientGroupId) {
      const out: Record<string, number> = {};
      const rows = sql
        .exec<{ client_id: string; last_mutation_id: number }>(
          `SELECT client_id, last_mutation_id FROM ${tClients} WHERE client_group_id = ?`,
          clientGroupId,
        )
        .toArray();
      for (const row of rows) out[row.client_id] = Number(row.last_mutation_id);
      return out;
    },
    recordClientMutation(clientGroupId, clientId, mutationId) {
      sql.exec(
        `INSERT INTO ${tClients} (client_group_id, client_id, last_mutation_id) VALUES (?, ?, ?) ON CONFLICT(client_group_id, client_id) DO UPDATE SET last_mutation_id = MAX(last_mutation_id, excluded.last_mutation_id)`,
        clientGroupId,
        clientId,
        mutationId,
      );
    },
    getRecord(collection, id) {
      const rows = sql
        .exec<{ data: string }>(`SELECT data FROM ${tRecords} WHERE collection = ? AND id = ? AND deleted = 0`, collection, id)
        .toArray();
      return rows[0]?.data ? JSON.parse(rows[0].data) : undefined;
    },
    getAllRecords(collection) {
      return sql
        .exec<{ data: string }>(`SELECT data FROM ${tRecords} WHERE collection = ? AND deleted = 0`, collection)
        .toArray()
        .map((r) => JSON.parse(r.data));
    },
    getAllVersionedRecords() {
      return sql
        .exec<{ collection: string; id: string; data: string; version: number }>(
          `SELECT collection, id, data, version FROM ${tRecords} WHERE deleted = 0`,
        )
        .toArray()
        .map((r) => ({ collection: r.collection, id: r.id, row: JSON.parse(r.data), version: Number(r.version) }));
    },
    putRecord(collection, row, version) {
      sql.exec(
        `INSERT OR REPLACE INTO ${tRecords} (collection, id, data, version, deleted) VALUES (?, ?, ?, ?, 0)`,
        collection,
        row.id,
        JSON.stringify(row),
        version,
      );
    },
    deleteRecord(collection, id, version) {
      const exists = sql
        .exec<{ id: string }>(`SELECT id FROM ${tRecords} WHERE collection = ? AND id = ? AND deleted = 0`, collection, id)
        .toArray();
      if (exists.length > 0) {
        sql.exec(
          `INSERT OR REPLACE INTO ${tRecords} (collection, id, data, version, deleted) VALUES (?, ?, NULL, ?, 1)`,
          collection,
          id,
          version,
        );
      }
    },
    getChangesSince(sinceVersion) {
      const current = readVersion();
      if (sinceVersion <= 0 || sinceVersion > current) return { full: true, ...this.getAllAsPatch() };
      const patch: PatchOp[] = [];
      const rows = sql
        .exec<{ collection: string; id: string; data: string | null; deleted: number }>(
          `SELECT collection, id, data, deleted FROM ${tRecords} WHERE version > ? ORDER BY version ASC`,
          sinceVersion,
        )
        .toArray();
      for (const r of rows) {
        if (r.deleted) patch.push({ op: "del", collection: r.collection, id: r.id });
        else if (r.data) patch.push({ op: "put", collection: r.collection, value: JSON.parse(r.data) });
      }
      return { full: false, version: current, patch };
    },
    getAllAsPatch() {
      const patch: PatchOp[] = [{ op: "clear" }];
      const rows = sql.exec<{ collection: string; data: string }>(`SELECT collection, data FROM ${tRecords} WHERE deleted = 0`).toArray();
      for (const r of rows) patch.push({ op: "put", collection: r.collection, value: JSON.parse(r.data) });
      return { version: readVersion(), patch };
    },
    transaction: runTx,
    snapshotData() {
      const out: Record<string, Record<string, any>[]> = {};
      const rows = sql.exec<{ collection: string; data: string }>(`SELECT collection, data FROM ${tRecords} WHERE deleted = 0`).toArray();
      for (const r of rows) (out[r.collection] ??= []).push(JSON.parse(r.data));
      return out;
    },
    restoreData(data) {
      runTx(() => {
        const next = readVersion() + 1;
        sql.exec(`DELETE FROM ${tRecords}`);
        for (const [col, rows] of Object.entries(data)) {
          for (const row of rows) {
            if (row && typeof row.id === "string") {
              sql.exec(
                `INSERT OR REPLACE INTO ${tRecords} (collection, id, data, version, deleted) VALUES (?, ?, ?, ?, 0)`,
                col,
                row.id,
                JSON.stringify(row),
                next,
              );
            }
          }
        }
        writeVersion(next);
      });
    },
  };
}

/** `WebSocket.OPEN` */
const OPEN = 1;

interface DoWsAttachment {
  authenticated: boolean;
  actor: string | null;
  scopeKey?: string;
  clientId?: string;
  /** Whether `canJoin` allowed the scope. */
  canJoin?: boolean;
  seq?: number;
  state?: Record<string, any>;
}

export interface DurableObjectSyncAdapterOptions<S extends SyncSchema<any, any, any>>
  extends Omit<SyncServerOptions<S>, "backend" | "enableBackgroundTimers" | "onPoke">,
    DurableObjectBackendOptions {
  /** Optional `WebSocketPair` factory (defaults to global `WebSocketPair` inside Cloudflare Workers). */
  createWebSocketPair?: () => [unknown, DurableObjectWebSocketLike];
}

export interface DurableObjectSyncAdapter<S extends SyncSchema<any, any, any>> {
  readonly server: SyncServer<S>;
  fetch(request: Request): Promise<Response>;
  webSocketMessage(ws: DurableObjectWebSocketLike, message: string | ArrayBuffer | Uint8Array): Promise<void>;
  webSocketClose(ws: DurableObjectWebSocketLike, code?: number, reason?: string, wasClean?: boolean): void;
  webSocketError(ws: DurableObjectWebSocketLike, error?: unknown): void;
}

/**
 * Hibernation-safe Cloudflare Durable Object adapter wrapping `createSyncServer` + `durableObjectSyncBackend`.
 *
 * - Disables background `setInterval` timers so idle DO instances hibernate at zero duration cost.
 * - Persists WebSocket identity & scope via `ws.serializeAttachment(...)` and fans out `poke` / presence frames
 *   across `ctx.getWebSockets()` so connections keep receiving live pokes immediately after waking from hibernation.
 */
export function createDurableObjectSyncAdapter<S extends SyncSchema<any, any, any>>(
  schema: S,
  ctx: DurableObjectStateLike,
  options: DurableObjectSyncAdapterOptions<S> = {},
): DurableObjectSyncAdapter<S> {
  const basePath = (options.basePath ?? "/sync").replace(/\/$/, "");
  const maxPresenceBackpressureBytes = Math.max(0, options.maxPresenceBackpressureBytes ?? 65_536);
  const nowFn = options.now ?? (() => Date.now());
  const backend = durableObjectSyncBackend(ctx.storage, { seed: options.seed, tablePrefix: options.tablePrefix });

  function readAttachment(ws: DurableObjectWebSocketLike): DoWsAttachment {
    const raw = ws.deserializeAttachment() as Partial<DoWsAttachment> | null | undefined;
    return {
      authenticated: Boolean(raw?.authenticated ?? !options.authenticate),
      actor: raw?.actor ?? null,
      scopeKey: raw?.scopeKey,
      clientId: raw?.clientId,
      canJoin: raw?.canJoin,
      seq: raw?.seq,
      state: raw?.state,
    };
  }

  function safeSend(ws: DurableObjectWebSocketLike, frame: LiveServerFrame): void {
    if (frame.type === "presence:update" && (ws.bufferedAmount ?? 0) > maxPresenceBackpressureBytes) {
      return;
    }
    try {
      ws.send(JSON.stringify(frame));
    } catch {}
  }

  function broadcastHibernatable(scopeKey: string | null, frame: LiveServerFrame, excludeClientId?: string): void {
    const sockets = ctx.getWebSockets();
    for (const ws of sockets) {
      const att = readAttachment(ws);
      if (!att.authenticated || !att.scopeKey) continue;
      if (scopeKey !== null && att.scopeKey !== scopeKey) continue;
      if (excludeClientId && att.clientId === excludeClientId) continue;
      if (isPresence(frame) && !att.canJoin) continue;
      safeSend(ws, frame);
    }
  }

  function snapshotPeersFromSockets(scopeKey: string, excludeClientId?: string): PeerPresence[] {
    const byId = new Map<string, PeerPresence>();
    for (const peer of server.getPresenceSnapshot(scopeKey, excludeClientId)) {
      byId.set(peer.clientId, peer);
    }
    // Reconstruct peers whose WebSockets survived DO hibernation even if in-memory presenceRooms was wiped.
    for (const ws of ctx.getWebSockets()) {
      const att = readAttachment(ws);
      if (!att.authenticated || !att.canJoin || att.scopeKey !== scopeKey || !att.clientId || att.clientId === excludeClientId) continue;
      if (!byId.has(att.clientId)) {
        byId.set(att.clientId, {
          clientId: att.clientId,
          seq: att.seq ?? 1,
          cursor: null,
          state: att.state ?? firstValues(schema.presence.state),
          updatedAt: nowFn(),
        });
      }
    }
    return [...byId.values()];
  }

  const server = createSyncServer(schema, {
    ...options,
    backend,
    enableBackgroundTimers: false,
    onPoke(cookie) {
      broadcastHibernatable(null, { type: "poke", cookie });
    },
  });

  function createPair(): [unknown, DurableObjectWebSocketLike] {
    if (options.createWebSocketPair) return options.createWebSocketPair();
    const PairCtor = (globalThis as any).WebSocketPair;
    if (typeof PairCtor !== "function") {
      throw new Error("WebSocketPair is unavailable; run inside Cloudflare Workers or supply `createWebSocketPair`");
    }
    const pair = new PairCtor();
    return [pair[0], pair[1]];
  }

  async function fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === `${basePath}/live` && request.headers.get("upgrade")?.toLowerCase() === "websocket") {
      let authenticated = !options.authenticate;
      let actor: string | null = null;
      if (options.authenticate) {
        const authHeader = request.headers.get("authorization");
        const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
        // Also without a token, because the request can carry a cookie. If this fails, the client can still send an `auth` frame.
        const auth = await options.authenticate(request, token);
        if (auth) {
          authenticated = true;
          actor = auth.actor;
        }
      }
      const [clientWs, serverWs] = createPair();
      ctx.acceptWebSocket(serverWs, ["doomed-sync"]);
      serverWs.serializeAttachment({ authenticated, actor } satisfies DoWsAttachment);
      return new Response(null, { status: 101, webSocket: clientWs } as any);
    }
    return server.fetch(request);
  }

  async function webSocketMessage(ws: DurableObjectWebSocketLike, raw: string | ArrayBuffer | Uint8Array): Promise<void> {
    try {
      await handleMessage(ws, raw);
    } catch (error) {
      // The client connects again and starts over.
      console.error("Doomed sync connection failed:", error);
      ws.close(1011, "Internal error");
    }
  }

  async function handleMessage(ws: DurableObjectWebSocketLike, raw: string | ArrayBuffer | Uint8Array): Promise<void> {
    let text: string;
    if (typeof raw === "string") text = raw;
    else if (raw instanceof Uint8Array) text = new TextDecoder().decode(raw);
    else text = new TextDecoder().decode(new Uint8Array(raw));

    let frame: LiveClientFrame;
    try {
      frame = JSON.parse(text) as LiveClientFrame;
    } catch {
      return;
    }

    const att = readAttachment(ws);

    if (frame.type === "auth") {
      if (!options.authenticate) {
        att.authenticated = true;
        ws.serializeAttachment(att);
        return;
      }
      const dummyReq = new Request("https://doomed.local/sync/live", {
        headers: { authorization: `Bearer ${frame.token}` },
      });
      const res = await options.authenticate(dummyReq, frame.token);
      if (!res) {
        safeSend(ws, { type: "auth_required", error: "Unauthorized" });
        ws.close(4401, "Unauthorized");
        return;
      }
      att.authenticated = true;
      att.actor = res.actor;
      ws.serializeAttachment(att);
      return;
    }

    if (!att.authenticated) {
      safeSend(ws, { type: "auth_required", error: "Unauthorized" });
      ws.close(4401, "Unauthorized");
      return;
    }

    if (frame.type === "ping") {
      safeSend(ws, { type: "pong" });
      return;
    }

    if (frame.type === "join") {
      const scopeKey = syncScopeKeyOf(frame.scopes);
      const isAllowed = options.canJoin ? await options.canJoin(frame.scopes ?? null, att.actor) : true;
      // Enforce presence ownership across hibernated sockets when auth is active.
      if (isAllowed && att.actor && frame.clientId) {
        for (const other of ctx.getWebSockets()) {
          if (other === ws) continue;
          const oAtt = readAttachment(other);
          if (oAtt.scopeKey === scopeKey && oAtt.clientId === frame.clientId && oAtt.actor && oAtt.actor !== att.actor) {
            ws.close(4403, "Forbidden");
            return;
          }
        }
      }
      if (att.scopeKey && att.clientId && (att.scopeKey !== scopeKey || att.clientId !== frame.clientId)) {
        leave(ws, att);
      }

      const mergedState = frame.presence?.state
        ? carryShape(schema.presence.state, frame.presence.state, "presence")
        : firstValues(schema.presence.state);
      att.scopeKey = scopeKey;
      att.clientId = frame.clientId;
      att.canJoin = isAllowed;
      att.seq = 1;
      att.state = mergedState;
      ws.serializeAttachment(att);

      safeSend(ws, { type: "presence:snapshot", peers: isAllowed ? snapshotPeersFromSockets(scopeKey, frame.clientId) : [] });
      if (isAllowed && frame.presence) {
        const now = nowFn();
        server.updatePresence(scopeKey, frame.clientId, 1, frame.presence.cursor, mergedState, now);
        broadcastHibernatable(
          scopeKey,
          {
            type: "presence:update",
            clientId: frame.clientId,
            seq: 1,
            ...(frame.presence.cursor !== undefined && { cursor: frame.presence.cursor }),
            state: mergedState,
            updatedAt: now,
          },
          frame.clientId,
        );
      }
      return;
    }

    if (frame.type === "presence" && att.canJoin && att.scopeKey && att.clientId) {
      if (frame.seq <= (att.seq ?? 0)) return;
      const now = nowFn();
      const nextState =
        frame.state !== undefined
          ? carryShape(schema.presence.state, { ...(att.state ?? {}), ...frame.state }, "presence")
          : att.state;
      att.seq = frame.seq;
      if (frame.state !== undefined) att.state = nextState;
      ws.serializeAttachment(att);

      // All of the state, because the server forgot it if the Durable Object hibernated since the last frame.
      server.updatePresence(att.scopeKey, att.clientId, frame.seq, frame.cursor, nextState, now);
      broadcastHibernatable(
        att.scopeKey,
        {
          type: "presence:update",
          clientId: att.clientId,
          seq: frame.seq,
          ...(frame.cursor !== undefined && { cursor: frame.cursor }),
          ...(frame.state !== undefined && { state: nextState }),
          updatedAt: now,
        },
        att.clientId,
      );
    }
  }

  function leave(ws: DurableObjectWebSocketLike, { scopeKey, clientId, canJoin }: DoWsAttachment): void {
    if (!scopeKey || !clientId || !canJoin) return;
    // Someone who connected again before this socket closed is still there.
    const isStillThere = ctx.getWebSockets().some((other) => {
      if (other === ws || (other.readyState ?? OPEN) !== OPEN) return false;
      const att = readAttachment(other);
      return att.canJoin && att.scopeKey === scopeKey && att.clientId === clientId;
    });
    if (isStillThere) return;
    server.removePresence(scopeKey, clientId);
    broadcastHibernatable(scopeKey, { type: "presence:leave", clientId }, clientId);
  }

  return {
    server,
    fetch,
    webSocketMessage,
    webSocketClose: (ws) => leave(ws, readAttachment(ws)),
    webSocketError: (ws) => leave(ws, readAttachment(ws)),
  };
}
