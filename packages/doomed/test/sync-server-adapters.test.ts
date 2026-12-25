import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { choice, collection, defineSync, number, text } from "../src";
import { PROTOCOL_VERSION, type PullResponse } from "@doomed/protocol/sync";
import {
  createDurableObjectSyncAdapter,
  createSyncServer,
  memorySyncBackend,
  reject,
  type DurableObjectStateLike,
  type DurableObjectStorageLike,
  type DurableObjectWebSocketLike,
} from "@doomed/sync/server";
import { SyncStore } from "@doomed/sync/store";
import { SyncTransport } from "@doomed/sync/transport";

const itemSchema = defineSync({
  collections: {
    items: collection("items", {
      title: text(),
      team: choice(["alpha", "beta"]),
      count: number(0),
    }),
    notes: collection("notes", {
      body: text(),
    }),
  },
  presence: {
    cursors: true,
    state: { name: text("anon") },
  },
  mutators: {
    upsertItem: {
      input: { id: text(), title: text(), team: choice(["alpha", "beta"]), count: number(0) },
      run: (tx, input) => {
        tx.items.put(input);
      },
    },
    bump: {
      input: { id: text(), delta: number(1) },
      run: (tx, { id, delta }) => {
        const cur = tx.items.get(id);
        if (cur) tx.items.patch(id, { count: cur.count + delta });
      },
    },
    removeItem: {
      input: { id: text() },
      run: (tx, { id }) => {
        tx.items.delete(id);
      },
    },
    putNote: {
      input: { id: text(), body: text() },
      run: (tx, input) => {
        tx.notes.put(input);
      },
    },
  },
});

/**
 * Faithful Cloudflare Durable Object SQLite + Hibernatable WebSocket test harness.
 * Rejects raw `BEGIN`/`COMMIT`/`SAVEPOINT` inside `sql.exec` to verify strict compliance with Cloudflare DO SQLite rules.
 */
function createMockDurableObjectEnv() {
  const db = new Database(":memory:");
  const storage: DurableObjectStorageLike = {
    sql: {
      exec<T = Record<string, unknown>>(query: string, ...bindings: unknown[]) {
        if (/^\s*(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b/i.test(query)) {
          throw new Error(`Cloudflare DO sql.exec forbids raw transaction SQL: ${query}`);
        }
        const stmt = db.query<T, any[]>(query);
        const isReader = /^\s*(SELECT|PRAGMA|WITH)\b/i.test(query);
        if (isReader) {
          const rows = stmt.all(...bindings);
          return { toArray: () => rows };
        }
        stmt.run(...bindings);
        return { toArray: () => [] };
      },
    },
    transactionSync<T>(closure: () => T): T {
      db.run("BEGIN IMMEDIATE");
      try {
        const result = closure();
        db.run("COMMIT");
        return result;
      } catch (err) {
        db.run("ROLLBACK");
        throw err;
      }
    },
  };

  interface MockDoSocket extends DurableObjectWebSocketLike {
    sent: any[];
    closed?: { code?: number; reason?: string };
    tags: string[];
  }

  const sockets = new Set<MockDoSocket>();

  const makePair = (): [MockDoSocket, MockDoSocket] => {
    let attachment: unknown = null;
    const serverWs: MockDoSocket = {
      sent: [],
      tags: [],
      bufferedAmount: 0,
      send(msg) {
        this.sent.push(JSON.parse(typeof msg === "string" ? msg : new TextDecoder().decode(msg as Uint8Array)));
      },
      close(code, reason) {
        this.closed = { code, reason };
        sockets.delete(this);
      },
      serializeAttachment(val) {
        attachment = structuredClone(val);
      },
      deserializeAttachment() {
        return structuredClone(attachment);
      },
    };
    return [serverWs, serverWs];
  };

  const ctx: DurableObjectStateLike = {
    storage,
    acceptWebSocket(ws, tags = []) {
      const m = ws as MockDoSocket;
      m.tags = tags;
      sockets.add(m);
    },
    getWebSockets(tag?: string) {
      return [...sockets].filter((ws) => !tag || ws.tags.includes(tag));
    },
  };

  return { db, storage, ctx, makePair, sockets };
}

describe("Cloudflare Durable Objects SQLite + Hibernatable WS Adapter", () => {
  test("persists mutations via transactionSync, rolls back rejections, and delivers pokes & presence after DO hibernation", async () => {
    const env = createMockDurableObjectEnv();
    try {
      const seed = { items: [{ id: "i1", title: "Seed", team: "alpha", count: 1 }] };

      // Instance 1 (before hibernation)
      let adapter = createDurableObjectSyncAdapter(itemSchema, env.ctx, {
        seed,
        createWebSocketPair: env.makePair,
        mutators: {
          bump: (tx, input, ctx) => {
            if (input.delta < 0) throw reject("validation", "delta must be >= 0");
            itemSchema.mutators.bump.run(tx, input, ctx);
          },
        },
      });

      // Connect Client A over Hibernatable WebSocket and join room.
      const upgradeRes = await adapter.fetch(
        new Request("https://do.local/sync/live", { headers: { upgrade: "websocket" } }),
      );
      expect(upgradeRes.status).toBe(101);
      const wsA = env.ctx.getWebSockets()[0]! as DurableObjectWebSocketLike & { sent: any[] };
      await adapter.webSocketMessage(
        wsA,
        JSON.stringify({
          type: "join",
          clientGroupId: "cgA",
          clientId: "clA",
          scopes: null,
          presence: { cursor: { x: 10, y: 20 }, state: { name: "Alice" } },
        }),
      );
      expect(wsA.sent[0]).toEqual({ type: "presence:snapshot", peers: [] });

      // Client A pulls initial seed and commits a mutation.
      const pushOk = adapter.server.push({
        protocolVersion: PROTOCOL_VERSION,
        schemaHash: itemSchema.schemaHash,
        clientGroupId: "cgA",
        clientId: "clA",
        cookie: null,
        mutations: [
          { id: 1, name: "bump", input: { id: "i1", delta: 4 }, timestamp: 100 },
          { id: 2, name: "bump", input: { id: "i1", delta: -1 }, timestamp: 101 },
        ],
      });
      expect(pushOk.results).toEqual([
        { id: 1, status: "ok" },
        { id: 2, status: "rejected", code: "validation", error: "delta must be >= 0" },
      ]);
      expect(adapter.server.backend.getRecord("items", "i1")?.count).toBe(5);

      // ---- SIMULATE CLOUDFLARE DURABLE OBJECT HIBERNATION ----
      // Drop JS adapter completely (all in-memory subscribers/CVRs/presenceRooms wiped!),
      // keeping ONLY ctx.storage.sql + hibernatable ctx.getWebSockets() attachments!
      wsA.sent.length = 0;
      adapter = createDurableObjectSyncAdapter(itemSchema, env.ctx, {
        createWebSocketPair: env.makePair,
      });

      // Client B wakes the DO with an HTTP POST /sync/push!
      const pushRes = await adapter.fetch(
        new Request("https://do.local/sync/push", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            protocolVersion: PROTOCOL_VERSION,
            schemaHash: itemSchema.schemaHash,
            clientGroupId: "cgB",
            clientId: "clB",
            cookie: null,
            mutations: [{ id: 1, name: "upsertItem", input: { id: "i2", title: "Post-Wake", team: "beta", count: 9 }, timestamp: 200 }],
          }),
        }),
      );
      expect(pushRes.status).toBe(200);

      // Hibernated Client A socket MUST receive the poke immediately after DO wake!
      expect(wsA.sent.some((f: any) => f.type === "poke")).toBe(true);

      // Client B joins WS and sees Alice reconstructed from her hibernated attachment!
      await adapter.fetch(new Request("https://do.local/sync/live", { headers: { upgrade: "websocket" } }));
      const wsB = env.ctx.getWebSockets().find((s) => s !== wsA)! as DurableObjectWebSocketLike & { sent: any[] };
      await adapter.webSocketMessage(
        wsB,
        JSON.stringify({
          type: "join",
          clientGroupId: "cgB",
          clientId: "clB",
          scopes: null,
          presence: { cursor: { x: 50, y: 60 }, state: { name: "Bob" } },
        }),
      );
      const snap = wsB.sent.find((f: any) => f.type === "presence:snapshot");
      expect(snap?.peers.some((p: any) => p.clientId === "clA" && p.state.name === "Alice")).toBe(true);
      expect(adapter.server.backend.getRecord("items", "i1")?.count).toBe(5);
      expect(adapter.server.backend.getRecord("items", "i2")?.title).toBe("Post-Wake");
    } finally {
      env.db.close();
    }
  });

  test("DO hibernation wipes in-memory CVRs while warm clients recover in 1-2 RTTs via zero-clear RBSR", async () => {
    const env = createMockDurableObjectEnv();
    try {
      const seedItems = Array.from({ length: 120 }, (_, i) => ({
        id: `do_${String(i).padStart(3, "0")}`,
        title: `Row ${i}`,
        team: (i % 2 === 0 ? "alpha" : "beta") as "alpha" | "beta",
        count: i,
      }));

      let adapter = createDurableObjectSyncAdapter(itemSchema, env.ctx, {
        seed: { items: seedItems },
        cvr: true,
        createWebSocketPair: env.makePair,
      });

      const storeA = new SyncStore(itemSchema, { clientGroupId: "cgA", clientId: "clA" });
      const boot = adapter.server.pull({
        protocolVersion: PROTOCOL_VERSION,
        schemaHash: itemSchema.schemaHash,
        clientGroupId: storeA.clientGroupId,
        clientId: storeA.clientId,
        cookie: storeA.cookie,
        scopes: null,
      });
      storeA.applyPullResponse(boot, 100);
      expect(storeA.confirmedCount()).toBe(120);

      // DO hibernates -> all in-memory CVRs are wiped, SQLite persists all 120 rows.
      adapter = createDurableObjectSyncAdapter(itemSchema, env.ctx, {
        cvr: true,
        createWebSocketPair: env.makePair,
      });

      // Another client mutates just 1 row after DO wakes.
      adapter.server.push({
        protocolVersion: PROTOCOL_VERSION,
        schemaHash: itemSchema.schemaHash,
        clientGroupId: "cgB",
        clientId: "clB",
        cookie: null,
        mutations: [{ id: 1, name: "upsertItem", input: { id: "do_077", title: "Woke Up", team: "beta", count: 777 }, timestamp: 200 }],
      });

      // Client A wakes up with stale pre-hibernation cvrId -> RBSR sends ONLY 1 row and ZERO `{ op: "clear" }`!
      let sawClear = false;
      let totalOps = 0;
      let reqReconcile = storeA.buildRbsrMessage();
      for (let round = 0; round < 8; round++) {
        const res = adapter.server.pull({
          protocolVersion: PROTOCOL_VERSION,
          schemaHash: itemSchema.schemaHash,
          clientGroupId: storeA.clientGroupId,
          clientId: storeA.clientId,
          cookie: storeA.cookie,
          scopes: null,
          reconcile: reqReconcile,
        });
        if (res.patch.some((op) => op.op === "clear")) sawClear = true;
        totalOps += res.patch.length;
        const commit = storeA.applyPullResponse(res, 300 + round);
        if (!commit.nextReconcile) break;
        reqReconcile = commit.nextReconcile;
      }

      expect(sawClear).toBe(false);
      expect(totalOps).toBe(1);
      expect(storeA.collectionsView().items.get("do_077")?.title).toBe("Woke Up");
      expect(storeA.confirmedCount()).toBe(120);
    } finally {
      env.db.close();
    }
  });
});

describe("Live connections of the Durable Object adapter", () => {
  test("accept the cookie that also signs in HTTP requests, and close without one", async () => {
    const env = createMockDurableObjectEnv();
    try {
      const adapter = createDurableObjectSyncAdapter(itemSchema, env.ctx, {
        createWebSocketPair: env.makePair,
        authenticate: (request, token) => {
          if (token === "ann-token" || request.headers.get("cookie") === "session=ann") return { actor: "ann" };
          return null;
        },
      });
      const connect = async (headers: Record<string, string>) => {
        const before = new Set(env.ctx.getWebSockets());
        await adapter.fetch(new Request("https://do.local/sync/live", { headers: { upgrade: "websocket", ...headers } }));
        return env.ctx.getWebSockets().find((ws) => !before.has(ws))! as DurableObjectWebSocketLike & { sent: any[]; closed?: { code?: number } };
      };
      const join = JSON.stringify({ type: "join", clientGroupId: "cg", clientId: "cl", scopes: null });

      const withCookie = await connect({ cookie: "session=ann" });
      await adapter.webSocketMessage(withCookie, join);
      expect(withCookie.closed).toBeUndefined();
      expect(withCookie.sent[0]?.type).toBe("presence:snapshot");

      const withFrame = await connect({});
      await adapter.webSocketMessage(withFrame, JSON.stringify({ type: "auth", token: "ann-token" }));
      await adapter.webSocketMessage(withFrame, join);
      expect(withFrame.closed).toBeUndefined();

      const withNothing = await connect({});
      await adapter.webSocketMessage(withNothing, join);
      expect(withNothing.closed?.code).toBe(4401);
    } finally {
      env.db.close();
    }
  });

  test("keep the name of a person who only moves the pointer after hibernation", async () => {
    const env = createMockDurableObjectEnv();
    try {
      const wake = () => createDurableObjectSyncAdapter(itemSchema, env.ctx, { createWebSocketPair: env.makePair });
      const upgrade = () => new Request("https://do.local/sync/live", { headers: { upgrade: "websocket" } });
      let adapter = wake();
      await adapter.fetch(upgrade());
      const alice = env.ctx.getWebSockets()[0]!;
      await adapter.webSocketMessage(
        alice,
        JSON.stringify({ type: "join", clientGroupId: "cgA", clientId: "clA", scopes: null, presence: { cursor: null, state: { name: "Alice" } } }),
      );

      adapter = wake();
      await adapter.webSocketMessage(alice, JSON.stringify({ type: "presence", seq: 2, cursor: { x: 30, y: 40 } }));
      await adapter.fetch(upgrade());
      const bob = env.ctx.getWebSockets().find((ws) => ws !== alice)! as DurableObjectWebSocketLike & { sent: any[] };
      await adapter.webSocketMessage(bob, JSON.stringify({ type: "join", clientGroupId: "cgB", clientId: "clB", scopes: null }));

      const [peer] = bob.sent.find((frame) => frame.type === "presence:snapshot").peers;
      expect(peer).toMatchObject({ clientId: "clA", cursor: { x: 30, y: 40 }, state: { name: "Alice" } });
    } finally {
      env.db.close();
    }
  });
});

describe("Range-Based Set Reconciliation (RBSR) Cold Recovery", () => {
  test("recovers from CVR LRU eviction / server restart with ZERO clears and minimal diffs (even with concurrent writes)", () => {
    const seedItems = Array.from({ length: 180 }, (_, i) => ({
      id: `item_${String(i).padStart(4, "0")}`,
      title: `Title ${i}`,
      team: (i % 2 === 0 ? "alpha" : "beta") as "alpha" | "beta",
      count: i,
    }));
    const seedNotes = Array.from({ length: 20 }, (_, i) => ({
      id: `note_${String(i).padStart(3, "0")}`,
      body: `Note body ${i}`,
    }));

    const server = createSyncServer(itemSchema, {
      backend: memorySyncBackend({ seed: { items: seedItems, notes: seedNotes } }),
      cvr: true,
      maxCvrClients: 1, // Force immediate CVR eviction when another client pulls!
    });

    const storeA = new SyncStore(itemSchema, { clientGroupId: "cgA", clientId: "clA" });
    const bootA = server.pull({
      protocolVersion: PROTOCOL_VERSION,
      schemaHash: itemSchema.schemaHash,
      clientGroupId: storeA.clientGroupId,
      clientId: storeA.clientId,
      cookie: storeA.cookie,
      scopes: null,
      reconcile: storeA.buildRbsrMessage(),
    });
    expect(bootA.patch[0]).toEqual({ op: "clear" });
    storeA.applyPullResponse(bootA, 100);
    expect(storeA.confirmedCount()).toBe(200);

    // Client B pulls -> evicts Client A's CVR from LRU (`maxCvrClients: 1`)!
    server.pull({
      protocolVersion: PROTOCOL_VERSION,
      schemaHash: itemSchema.schemaHash,
      clientGroupId: "cgB",
      clientId: "clB",
      cookie: null,
      scopes: null,
    });

    // Case 1: Identical state after CVR eviction -> 1 RTT, ZERO clears, ZERO rows sent, 200 skipped!
    const exactRecover = server.pull({
      protocolVersion: PROTOCOL_VERSION,
      schemaHash: itemSchema.schemaHash,
      clientGroupId: storeA.clientGroupId,
      clientId: storeA.clientId,
      cookie: storeA.cookie,
      scopes: null,
      reconcile: storeA.buildRbsrMessage(),
    });
    expect(exactRecover.reconcile?.done).toBe(true);
    expect(exactRecover.reconcile?.skippedItems).toBe(200);
    expect(exactRecover.patch).toEqual([]);
    storeA.applyPullResponse(exactRecover, 200);

    // Evict Client A's CVR again AND mutate only 5 of 200 rows (2 updates, 2 deletes, 1 insert)!
    server.push({
      protocolVersion: PROTOCOL_VERSION,
      schemaHash: itemSchema.schemaHash,
      clientGroupId: "cgB",
      clientId: "clB",
      cookie: null,
      mutations: [
        { id: 1, name: "upsertItem", input: { id: "item_0010", title: "Changed 10", team: "alpha", count: 99 }, timestamp: 210 },
        { id: 2, name: "upsertItem", input: { id: "item_0150", title: "Changed 150", team: "alpha", count: 199 }, timestamp: 211 },
        { id: 3, name: "removeItem", input: { id: "item_0055" }, timestamp: 212 },
        { id: 4, name: "removeItem", input: { id: "item_0120" }, timestamp: 213 },
        { id: 5, name: "putNote", input: { id: "note_999", body: "Brand new" }, timestamp: 214 },
      ],
    });
    server.pull({
      protocolVersion: PROTOCOL_VERSION,
      schemaHash: itemSchema.schemaHash,
      clientGroupId: "cgB",
      clientId: "clB",
      cookie: null,
      scopes: null,
    });

    // Case 2: Multi-round RBSR bisection + concurrent mid-RBSR write!
    let rounds = 0;
    let totalPatchOps = 0;
    let sawClear = false;
    let reqReconcile = storeA.buildRbsrMessage();
    let concurrentInjected = false;

    while (rounds < 10) {
      rounds++;
      const res: PullResponse = server.pull({
        protocolVersion: PROTOCOL_VERSION,
        schemaHash: itemSchema.schemaHash,
        clientGroupId: storeA.clientGroupId,
        clientId: storeA.clientId,
        cookie: storeA.cookie,
        scopes: null,
        reconcile: reqReconcile,
      });
      if (res.patch.some((op) => op.op === "clear")) sawClear = true;
      totalPatchOps += res.patch.length;
      const commit = storeA.applyPullResponse(res, 300 + rounds);

      if (!concurrentInjected && commit.nextReconcile) {
        concurrentInjected = true;
        server.push({
          protocolVersion: PROTOCOL_VERSION,
          schemaHash: itemSchema.schemaHash,
          clientGroupId: "cgB",
          clientId: "clB",
          cookie: null,
          mutations: [
            { id: 6, name: "upsertItem", input: { id: "item_0001", title: "Mid-RBSR Write", team: "beta", count: 777 }, timestamp: 305 },
          ],
        });
      }

      if (!commit.nextReconcile) break;
      reqReconcile = commit.nextReconcile;
    }

    expect(sawClear).toBe(false);
    expect(rounds).toBeLessThanOrEqual(6);
    expect(totalPatchOps).toBe(6);
    expect(storeA.collectionsView().items.get("item_0010")?.title).toBe("Changed 10");
    expect(storeA.collectionsView().items.get("item_0001")?.title).toBe("Mid-RBSR Write");
    expect(storeA.collectionsView().items.has("item_0055")).toBe(false);
    expect(storeA.collectionsView().items.has("item_0120")).toBe(false);
    expect(storeA.collectionsView().notes.get("note_999")?.body).toBe("Brand new");
    expect(storeA.confirmedCount()).toBe(199);
    expect(server.stats().rbsrReconciliations).toBeGreaterThan(0);
    expect(server.stats().rbsrSkippedItems).toBeGreaterThan(300);
    server.stop();
  });

  test("SyncTransport automatically performs zero-clear RBSR recovery against a freshly restarted HTTP server", async () => {
    const seedItems = Array.from({ length: 60 }, (_, i) => ({
      id: `k_${String(i).padStart(3, "0")}`,
      title: `Item ${i}`,
      team: "alpha" as const,
      count: i,
    }));

    const modifiedSeed = seedItems.map((r) => (r.id === "k_042" ? { ...r, title: "Updated After Restart", count: 420 } : r));
    const restartedServer = createSyncServer(itemSchema, {
      backend: memorySyncBackend({ seed: { items: modifiedSeed } }),
      cvr: true,
    });
    const httpServer = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: (req, srv) => restartedServer.fetch(req, srv),
      websocket: restartedServer.websocket,
    });

    const store = new SyncStore(itemSchema, {
      clientGroupId: "cg_live",
      clientId: "cl_live",
      confirmed: { items: seedItems },
      cookie: { version: 1, cvrId: "cvr_dead_before_restart", schemaHash: itemSchema.schemaHash },
      bootstrapped: true,
    });

    let sawClear = false;
    let completed = false;
    let resolveDone!: () => void;
    const done = new Promise<void>((r) => (resolveDone = r));

    const transport = new SyncTransport((ev) => {
      if (ev.type === "pulled") {
        if (ev.response.patch.some((op) => op.op === "clear")) sawClear = true;
        const commit = store.applyPullResponse(ev.response, Date.now());
        if (commit.nextReconcile) {
          transport.handle({ type: "pull", cookie: store.cookie, scopes: store.scopes, reconcile: commit.nextReconcile });
        } else if (!completed) {
          completed = true;
          resolveDone();
        }
      }
    });

    try {
      transport.handle({
        type: "configure",
        url: `http://127.0.0.1:${httpServer.port}/sync`,
        schemaHash: itemSchema.schemaHash,
        clientGroupId: store.clientGroupId,
        clientId: store.clientId,
        cookie: store.cookie,
        scopes: null,
        hasPresence: false,
        reconcile: store.buildRbsrMessage(),
      });
      await Promise.race([done, new Promise((_, rej) => setTimeout(() => rej(new Error("RBSR timeout")), 4_000))]);
      expect(sawClear).toBe(false);
      expect(store.collectionsView().items.get("k_042")?.title).toBe("Updated After Restart");
      expect(store.confirmedCount()).toBe(60);
      expect(restartedServer.stats().rbsrReconciliations).toBeGreaterThan(0);
    } finally {
      transport.close();
      httpServer.stop(true);
      restartedServer.stop();
    }
  });
});

describe("Edge entrypoint (`doomed/server/edge`) portability", () => {
  test("bundles cleanly for browser/workerd targets with zero `bun:*` or `node:*` imports", async () => {
    const entry = Bun.resolveSync("@doomed/sync/server/edge", import.meta.dir);
    const result = await Bun.build({
      entrypoints: [entry],
      target: "browser",
      minify: false,
      throw: false,
    });
    expect(result.success).toBe(true);
    expect(result.outputs.length).toBe(1);
    const code = await result.outputs[0]!.text();
    expect(code).not.toMatch(/["']bun:/);
    expect(code).not.toMatch(/["']node:/);
  });
});
