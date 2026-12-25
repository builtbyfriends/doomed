import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import {
  app,
  collection,
  compactRichText,
  defineSync,
  feature,
  Input,
  mergeRichText,
  OpfsSqliteSyncStorage,
  Press,
  requestPersistentStorage,
  richText,
  richTextDelete,
  richTextDiff,
  richTextFrom,
  richTextInsert,
  richTextSplice,
  Stack,
  Text,
  text,
  type WebSqlExecutor,
} from "../src";
import { lostState, savedShape } from "@doomed/cli/saved-shape";
import { createSyncServer, memorySyncBackend, reject, sqliteSyncBackend } from "@doomed/sync/server";
import { WebTabCoordinator } from "@doomed/sync/storage/idb";
import { SyncStore } from "@doomed/sync/store";
import { parseRetryAfterMs, SyncTransport } from "@doomed/sync/transport";
import { AppTest } from "@doomed/ui/test";
import { Engine } from "@doomed/ui/engine";
import { carryShape } from "@doomed/protocol/fields";

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

const taskSync = defineSync({
  collections: {
    tasks: collection(
      "tasks",
      {
        title: text(),
        status: text("todo"),
        team: text("alpha"),
      },
      { indexes: { byTeam: ["team"] } },
    ),
  },
  presence: { cursors: true, state: { name: text() } },
  mutators: {
    createTask: {
      input: { id: text(), title: text(), status: text("todo"), team: text("alpha") },
      inverse: (_tx, { id }) => ({ name: "deleteTask", input: { id } }),
      run(tx, row) {
        tx.tasks.put(row);
      },
    },
    deleteTask: {
      input: { id: text() },
      inverse(tx, { id }) {
        const prev = tx.tasks.get(id);
        return prev ? { name: "createTask", input: prev } : null;
      },
      run(tx, { id }) {
        tx.tasks.delete(id);
      },
    },
    moveTask: {
      input: { id: text(), status: text() },
      inverse(tx, { id }) {
        const prev = tx.tasks.get(id);
        return prev ? { name: "moveTask", input: { id, status: prev.status } } : null;
      },
      run(tx, { id, status }) {
        tx.tasks.patch(id, { status });
      },
    },
    renameTask: {
      input: { id: text(), title: text() },
      coalesceKey: ({ id }) => id,
      inverse(tx, { id }) {
        const prev = tx.tasks.get(id);
        return prev ? { name: "renameTask", input: { id, title: prev.title } } : null;
      },
      run(tx, { id, title }) {
        tx.tasks.patch(id, { title });
      },
    },
    reassignTeam: {
      input: { id: text(), team: text() },
      run(tx, { id, team }) {
        tx.tasks.patch(id, { team });
      },
    },
  },
});

// =============================================================================
// 1. Proxy headers, OPFS SQLite adapter, persistent storage, Safari lock fallback
// =============================================================================
describe("Upgrade 1: Proxy headers, browser storage & Safari lock hardening", () => {
  test("SSE /sync/stream includes X-Accel-Buffering: no, Connection: keep-alive, and Retry-After CORS exposure", async () => {
    const server = createSyncServer(taskSync);
    try {
      const res = await server.fetch(new Request("http://localhost/sync/stream?clientId=c1"));
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("text/event-stream");
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("x-accel-buffering")).toBe("no");
      expect(res.headers.get("connection")).toBe("keep-alive");
      expect(res.headers.get("access-control-expose-headers")).toContain("Retry-After");
      await res.body?.cancel();
    } finally {
      server.stop();
    }
  });

  test("OpfsSqliteSyncStorage persists records, outbox, rejections, feature state, and clearSyncData", async () => {
    const db = new Database(":memory:");
    const executor: WebSqlExecutor = {
      exec(sql, params = []) {
        if (params.length === 0) db.run(sql);
        else db.query(sql).run(...(params as any[]));
      },
      query(sql, params = []) {
        return db.query(sql).all(...(params as any[])) as any[];
      },
      close() {
        db.close();
      },
    };

    const storage = new OpfsSqliteSyncStorage(executor);
    const boot = await storage.load();
    expect(boot.clientGroupId).toStartWith("cg_");
    expect(boot.clientId).toStartWith("cl_");
    expect(boot.outbox).toEqual([]);

    storage.enqueueMutation(
      {
        id: 1,
        clientId: boot.clientId,
        name: "createTask",
        input: { id: "t1", title: "Ship OPFS" },
        timestamp: 1000,
        status: "pending",
        attempts: 0,
        lastError: null,
        errorCode: null,
      },
      2,
    );
    storage.replaceMutation({
      id: 1,
      clientId: boot.clientId,
      name: "createTask",
      input: { id: "t1", title: "Ship OPFS v2" },
      timestamp: 1001,
      status: "pending",
      attempts: 0,
      lastError: null,
      errorCode: null,
    });
    storage.saveFeatureState(1, { ui: { filter: "all" } });
    await storage.flush();

    const mid = await storage.load();
    expect(mid.nextMutationId).toBe(2);
    expect(mid.outbox).toHaveLength(1);
    expect(mid.outbox[0]!.input.title).toBe("Ship OPFS v2");
    expect(await storage.loadFeatureState(1)).toEqual({ ui: { filter: "all" } });

    storage.commitPull({
      cookie: { version: 3 },
      scopesHash: null,
      schemaHash: taskSync.schemaHash,
      lastSyncedAt: 2000,
      confirmedOps: [{ op: "put", collection: "tasks", value: { id: "t1", title: "Ship OPFS v2", status: "todo", team: "alpha" } }],
      prunedMutationIds: [1],
      newRejections: [{ mutationId: 9, name: "moveTask", input: { id: "t9" }, code: "forbidden", error: "Nope", at: 2000 }],
    });
    await storage.flush();

    const afterPull = await storage.load();
    expect(afterPull.cookie).toEqual({ version: 3 });
    expect(afterPull.outbox).toEqual([]);
    expect(afterPull.records.tasks).toHaveLength(1);
    expect(afterPull.rejections).toHaveLength(1);

    storage.dismissRejection(9);
    storage.clearSyncData();
    await storage.flush();

    const cleared = await storage.load();
    expect(cleared.records).toEqual({});
    expect(cleared.cookie).toBeNull();
    expect(cleared.rejections).toEqual([]);
    storage.close();
  });

  test("requestPersistentStorage calls navigator.storage.persist() cleanly", async () => {
    const prevNav = (globalThis as any).navigator;
    let persistCalls = 0;
    try {
      (globalThis as any).navigator = {
        storage: {
          persisted: async () => false,
          persist: async () => {
            persistCalls++;
            return true;
          },
        },
      };
      expect(await requestPersistentStorage()).toBe(true);
      expect(persistCalls).toBe(1);

      // Already persisted -> no extra persist() prompt
      (globalThis as any).navigator = {
        storage: {
          persisted: async () => true,
          persist: async () => {
            persistCalls++;
            return true;
          },
        },
      };
      expect(await requestPersistentStorage()).toBe(true);
      expect(persistCalls).toBe(1);
    } finally {
      (globalThis as any).navigator = prevNav;
    }
  });

  test("WebTabCoordinator recovers from hung Safari Web Locks via lease watchdog and resolves split-brain deterministically", async () => {
    const prevNav = (globalThis as any).navigator;
    const prevLs = (globalThis as any).localStorage;
    const prevBc = (globalThis as any).BroadcastChannel;

    const lsStore = new Map<string, string>();
    const channels = new Set<any>();

    class FakeBroadcastChannel {
      onmessage: ((e: { data: any }) => void) | null = null;
      constructor(public name: string) {
        channels.add(this);
      }
      postMessage(data: any) {
        for (const ch of channels) {
          if (ch !== this && ch.name === this.name) ch.onmessage?.({ data: structuredClone(data) });
        }
      }
      close() {
        channels.delete(this);
      }
    }

    try {
      (globalThis as any).localStorage = {
        getItem: (k: string) => lsStore.get(k) ?? null,
        setItem: (k: string, v: string) => void lsStore.set(k, v),
        removeItem: (k: string) => void lsStore.delete(k),
      };
      (globalThis as any).BroadcastChannel = FakeBroadcastChannel;
      // Simulate Safari where navigator.locks.request hangs indefinitely because a frozen tab holds the lock.
      (globalThis as any).navigator = {
        locks: {
          request: () => new Promise<void>(() => {}),
        },
      };

      // Seed an expired lease from a dead tab.
      lsStore.set("doomed-leader:safari-app", JSON.stringify({ tabId: "tab_DEAD", expiresAt: Date.now() - 100 }));

      const events: boolean[] = [];
      const tab = new WebTabCoordinator(
        "safari-app",
        (leader) => events.push(leader),
        () => {},
        { leaseMs: 60, heartbeatMs: 25 },
      );

      await delay(320);
      expect(tab.isLeader).toBe(true);
      expect(events).toEqual([true]);

      // Simulate split-brain: a peer with a lexicographically LOWER tabId announces heartbeat -> `tab` must demote.
      const peer = new FakeBroadcastChannel("doomed-sync:safari-app");
      peer.postMessage({ type: "__leader_hb", tabId: "000_winner", expiresAt: Date.now() + 5000 });
      expect(tab.isLeader).toBe(false);
      expect(events).toEqual([true, false]);

      peer.close();
      tab.close();
    } finally {
      (globalThis as any).navigator = prevNav;
      (globalThis as any).localStorage = prevLs;
      (globalThis as any).BroadcastChannel = prevBc;
    }
  });
});

// =============================================================================
// 2. Per-client CVR diffing & explicit revocation deletes
// =============================================================================
describe("Upgrade 2: Per-client CVR diffing & explicit revocation deletes", () => {
  for (const [backendName, makeBackend] of [
    ["memory", () => memorySyncBackend({ seed: { tasks: [
      { id: "t1", title: "Alpha task", status: "todo", team: "alpha" },
      { id: "t2", title: "Beta task", status: "todo", team: "beta" },
      { id: "t3", title: "Gamma historical", status: "done", team: "gamma" },
    ] } })],
    ["sqlite", () => sqliteSyncBackend(":memory:", { seed: { tasks: [
      { id: "t1", title: "Alpha task", status: "todo", team: "alpha" },
      { id: "t2", title: "Beta task", status: "todo", team: "beta" },
      { id: "t3", title: "Gamma historical", status: "done", team: "gamma" },
    ] } })],
  ] as const) {
    test(`(${backendName}) revocations emit explicit del, grants emit historical put, no clear, and dropped pulls retry safely`, () => {
      const allowedTeams = new Set<string>(["alpha", "beta"]);
      const server = createSyncServer(taskSync, {
        backend: makeBackend(),
        scopeFilter: (_col, row) => allowedTeams.has(row.team),
      });

      const store = new SyncStore(taskSync, { clientGroupId: "cg_alice", clientId: "cl_alice" });

      // 1. Cold bootstrap: gets t1 & t2 (NOT t3)
      const p1 = server.pull({
        protocolVersion: 1,
        schemaHash: taskSync.schemaHash,
        clientGroupId: store.clientGroupId,
        clientId: store.clientId,
        cookie: store.cookie,
        scopes: null,
      });
      expect(p1.patch[0]).toEqual({ op: "clear" });
      store.applyPullResponse(p1, 100);
      expect(store.collectionsView().tasks.all().map((r) => r.id).sort()).toEqual(["t1", "t2"]);

      // 2. Revoke access to "beta" WITHOUT mutating any row!
      allowedTeams.delete("beta");
      const prevCookie = structuredClone(store.cookie);
      const p2 = server.pull({
        protocolVersion: 1,
        schemaHash: taskSync.schemaHash,
        clientGroupId: store.clientGroupId,
        clientId: store.clientId,
        cookie: prevCookie,
        scopes: null,
      });
      // Explicit revocation delete, NO clear!
      expect(p2.patch.some((op) => op.op === "clear")).toBe(false);
      expect(p2.patch).toEqual([{ op: "del", collection: "tasks", id: "t2" }]);

      // 3. Simulate dropped network response: retry pull with `prevCookie` -> MUST still return the exact revocation delete!
      const p2Retry = server.pull({
        protocolVersion: 1,
        schemaHash: taskSync.schemaHash,
        clientGroupId: store.clientGroupId,
        clientId: store.clientId,
        cookie: prevCookie,
        scopes: null,
      });
      expect(p2Retry.patch).toEqual([{ op: "del", collection: "tasks", id: "t2" }]);

      store.applyPullResponse(p2Retry, 200);
      expect(store.collectionsView().tasks.all().map((r) => r.id)).toEqual(["t1"]);

      // 4. Grant access to "gamma" (contains historical version-1 row t3) -> emits put WITHOUT clear!
      allowedTeams.add("gamma");
      const p3 = server.pull({
        protocolVersion: 1,
        schemaHash: taskSync.schemaHash,
        clientGroupId: store.clientGroupId,
        clientId: store.clientId,
        cookie: store.cookie,
        scopes: null,
      });
      expect(p3.patch.some((op) => op.op === "clear")).toBe(false);
      expect(p3.patch).toEqual([{ op: "put", collection: "tasks", value: { id: "t3", title: "Gamma historical", status: "done", team: "gamma" } }]);
      store.applyPullResponse(p3, 300);
      expect(store.collectionsView().tasks.all().map((r) => r.id).sort()).toEqual(["t1", "t3"]);

      // 5. Row-field move out of visible scope: reassign t1 from "alpha" to "beta" (inaccessible!)
      server.push({
        protocolVersion: 1,
        schemaHash: taskSync.schemaHash,
        clientGroupId: "cg_admin",
        clientId: "cl_admin",
        mutations: [{ id: 1, name: "reassignTeam", input: { id: "t1", team: "beta" }, timestamp: 400 }],
      });
      const p4 = server.pull({
        protocolVersion: 1,
        schemaHash: taskSync.schemaHash,
        clientGroupId: store.clientGroupId,
        clientId: store.clientId,
        cookie: store.cookie,
        scopes: null,
      });
      expect(p4.patch.some((op) => op.op === "clear")).toBe(false);
      expect(p4.patch).toEqual([{ op: "del", collection: "tasks", id: "t1" }]);
      store.applyPullResponse(p4, 400);
      expect(store.collectionsView().tasks.all().map((r) => r.id)).toEqual(["t3"]);

      server.stop();
    });
  }

  test("CVR LRU eviction caps memory at maxCvrClients and falls back cleanly to clear+resync for evicted cold clients", () => {
    const server = createSyncServer(taskSync, {
      backend: memorySyncBackend({ seed: { tasks: [{ id: "t1", title: "One", status: "todo", team: "alpha" }] } }),
      cvr: true,
      maxCvrClients: 2,
    });

    const pullFor = (cg: string, cookie: any) =>
      server.pull({ protocolVersion: 1, schemaHash: taskSync.schemaHash, clientGroupId: cg, clientId: cg, cookie, scopes: null });

    const a1 = pullFor("cg_a", null);
    const b1 = pullFor("cg_b", null);
    expect(server.stats().cvrCount).toBe(2);

    // Client C arrives -> evicts cold Client A (LRU)
    pullFor("cg_c", null);
    expect(server.stats().cvrCount).toBe(2);

    // Client B is still warm -> incremental empty delta (NO clear!)
    const b2 = pullFor("cg_b", b1.cookie);
    expect(b2.patch).toEqual([]);

    // Client A was evicted -> falls back gracefully to `{ op: "clear" }` + full snapshot!
    const a2 = pullFor("cg_a", a1.cookie);
    expect(a2.patch[0]).toEqual({ op: "clear" });
    expect(a2.patch).toHaveLength(2);
    server.stop();
  });
});

// =============================================================================
// 3. Backpressure, multi-tenant rate limits & bootstrap shedding
// =============================================================================
describe("Upgrade 3: Backpressure, rate limits, bootstrap shedding & Retry-After", () => {
  test("maxConcurrentBootstraps sheds cold pulls with HTTP 503 + Retry-After while allowing warm pulls", async () => {
    const server = createSyncServer(taskSync, {
      maxConcurrentBootstraps: 0,
      bootstrapRetryAfterSec: 2,
    });
    try {
      const coldRes = await server.fetch(
        new Request("http://localhost/sync/pull", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            protocolVersion: 1,
            schemaHash: taskSync.schemaHash,
            clientGroupId: "cg_cold",
            clientId: "cl_cold",
            cookie: null,
            scopes: null,
          }),
        }),
      );
      expect(coldRes.status).toBe(503);
      const retryAfter = Number(coldRes.headers.get("retry-after"));
      expect(retryAfter).toBeGreaterThanOrEqual(2);

      // Warm pull with existing cookie succeeds (not a bootstrap!).
      const warmRes = await server.fetch(
        new Request("http://localhost/sync/pull", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            protocolVersion: 1,
            schemaHash: taskSync.schemaHash,
            clientGroupId: "cg_warm",
            clientId: "cl_warm",
            cookie: { version: 0, scopesHash: "default", schemaHash: taskSync.schemaHash },
            scopes: null,
          }),
        }),
      );
      expect(warmRes.status).toBe(200);
    } finally {
      server.stop();
    }
  });

  test("per-clientGroup token-bucket rate limiter returns 429 + Retry-After without starving other tenants", async () => {
    let clock = 10_000;
    const server = createSyncServer(taskSync, {
      now: () => clock,
      rateLimit: { pushPerSec: 1, pullPerSec: 1, burst: 2 },
    });
    try {
      const doPull = (cg: string) =>
        server.fetch(
          new Request("http://localhost/sync/pull", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              protocolVersion: 1,
              schemaHash: taskSync.schemaHash,
              clientGroupId: cg,
              clientId: cg,
              cookie: null,
              scopes: null,
            }),
          }),
        );

      expect((await doPull("tenant_A")).status).toBe(200);
      expect((await doPull("tenant_A")).status).toBe(200);
      const throttled = await doPull("tenant_A");
      expect(throttled.status).toBe(429);
      expect(Number(throttled.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
      expect(server.stats().rateLimitedRequests).toBe(1);

      // Tenant B is completely unaffected!
      expect((await doPull("tenant_B")).status).toBe(200);

      // After 1 second of token refill, Tenant A succeeds again.
      clock += 1_000;
      expect((await doPull("tenant_A")).status).toBe(200);
    } finally {
      server.stop();
    }
  });

  test("WebSocket sheds ephemeral presence:update under backpressure while NEVER dropping poke or presence:leave", async () => {
    const server = createSyncServer(taskSync, { maxPresenceBackpressureBytes: 1024 });
    try {
      let bufferedBytes = 0;
      const received: any[] = [];
      const slowWs = {
        data: { request: new Request("http://localhost/sync/live"), authenticated: true, actor: null },
        getBufferedAmount: () => bufferedBytes,
        send(raw: string) {
          received.push(JSON.parse(raw));
        },
        close() {},
      };
      server.websocket.open(slowWs);
      await server.websocket.message(
        slowWs,
        JSON.stringify({ type: "join", clientGroupId: "cg_1", clientId: "cl_1", scopes: null }),
      );
      received.length = 0; // clear initial snapshot

      // Back up the slow socket past 1024 bytes.
      bufferedBytes = 4096;
      server.updatePresence("default", "cl_2", 1, { x: 10, y: 20 }, { name: "Bob" });
      server.push({
        protocolVersion: 1,
        schemaHash: taskSync.schemaHash,
        clientGroupId: "cg_2",
        clientId: "cl_2",
        mutations: [{ id: 1, name: "createTask", input: { id: "t1", title: "Important", status: "todo", team: "alpha" }, timestamp: 100 }],
      });
      server.removePresence("default", "cl_2");

      // presence:update was shed, while durable poke and presence:leave delivered!
      expect(server.stats().droppedPresenceFrames).toBe(1);
      expect(received.map((f) => f.type)).toEqual(["poke", "presence:leave"]);

      // Once socket drains below threshold, presence:update delivers again.
      bufferedBytes = 0;
      server.updatePresence("default", "cl_3", 1, { x: 50, y: 60 }, { name: "Cara" });
      expect(received.at(-1)?.type).toBe("presence:update");
      server.websocket.close(slowWs);
    } finally {
      server.stop();
    }
  });

  test("parseRetryAfterMs and SyncTransport honor HTTP 503 Retry-After and recover automatically", async () => {
    expect(parseRetryAfterMs("2")).toBe(2000);
    expect(parseRetryAfterMs("0.1")).toBe(100);
    expect(parseRetryAfterMs("Wed, 21 Oct 2026 07:28:00 GMT", Date.UTC(2026, 9, 21, 7, 27, 55))).toBe(5000);
    expect(parseRetryAfterMs(null)).toBeNull();
    expect(parseRetryAfterMs("nonsense")).toBeNull();

    const syncServer = createSyncServer(taskSync, {
      backend: memorySyncBackend({ seed: { tasks: [{ id: "t1", title: "Recovered", status: "todo", team: "alpha" }] } }),
    });
    let pullAttempts = 0;
    const pullTimes: number[] = [];
    const http = Bun.serve({
      port: 0,
      async fetch(req, srv) {
        const url = new URL(req.url);
        if (url.pathname === "/sync/pull") {
          pullAttempts++;
          pullTimes.push(Date.now());
          if (pullAttempts === 1) {
            return new Response(JSON.stringify({ error: "Busy" }), {
              status: 503,
              headers: { "Content-Type": "application/json", "Retry-After": "0.15" },
            });
          }
        }
        return syncServer.fetch(req, srv);
      },
      websocket: syncServer.websocket,
    });

    const events: any[] = [];
    const transport = new SyncTransport((ev) => events.push(ev));
    try {
      transport.handle({
        type: "configure",
        url: `http://127.0.0.1:${http.port}/sync`,
        schemaHash: taskSync.schemaHash,
        clientGroupId: "cg_retry",
        clientId: "cl_retry",
        cookie: null,
        scopes: null,
        hasPresence: false,
      });

      const deadline = Date.now() + 2000;
      while (!events.some((e) => e.type === "pulled") && Date.now() < deadline) await delay(20);

      expect(pullAttempts).toBeGreaterThanOrEqual(2);
      expect(pullTimes[1]! - pullTimes[0]!).toBeGreaterThanOrEqual(130); // Honored Retry-After (~150ms)
      const pulled = events.find((e) => e.type === "pulled");
      expect(pulled).toBeDefined();
      expect(pulled.response.patch.some((op: any) => op.op === "put" && op.value.id === "t1")).toBe(true);
    } finally {
      transport.close();
      http.stop(true);
      syncServer.stop();
    }
  });
});

// =============================================================================
// 4. Origin-scoped selective undo & redo
// =============================================================================
describe("Upgrade 4: Origin-scoped selective undo & redo", () => {
  const Board = feature("board", {
    sync: taskSync,
    state: {},
    actions: {
      add: {
        input: { id: text(), title: text() },
        run(_s, { id, title }, { mutate }) {
          mutate.createTask({ id, title, status: "todo", team: "alpha" });
        },
      },
      move: {
        input: { id: text(), status: text() },
        run(_s, { id, status }, { mutate }) {
          mutate.moveTask({ id, status });
        },
      },
      rename: {
        input: { id: text(), title: text() },
        run(_s, { id, title }, { mutate }) {
          mutate.renameTask({ id, title });
        },
      },
      undo: {
        run(_s, _i, { sync }) {
          sync.undo();
        },
      },
      redo: {
        run(_s, _i, { sync }) {
          sync.redo();
        },
      },
      clearHistory: {
        run(_s, _i, { sync }) {
          sync.clearHistory();
        },
      },
      failAfterMove: {
        input: { id: text() },
        run(_s, { id }, { mutate }) {
          mutate.moveTask({ id, status: "done" });
          throw new Error("Boom");
        },
      },
    },
    view(_s, actions, db) {
      return (
        <Stack>
          <Text>
            {`canUndo:${db.sync.canUndo} canRedo:${db.sync.canRedo} tasks:${db.tasks.count()}`}
          </Text>
          <Press label="Mark Done" onPress={() => actions.move({ id: "t1", status: "done" })} />
          <Press label="Mark Forbidden" onPress={() => actions.move({ id: "t1", status: "forbidden" })} />
          <Press label="Add Docs" onPress={() => actions.add({ id: "t2", title: "Write docs" })} />
          <Input label="Title" value={db.tasks.get("t1")?.title ?? ""} onChange={(v) => actions.rename({ id: "t1", title: v })} />
          <Press label="Undo" disabled={!db.sync.canUndo} onPress={() => actions.undo()} />
          <Press label="Redo" disabled={!db.sync.canRedo} onPress={() => actions.redo()} />
          <Press label="Clear History" onPress={() => actions.clearHistory()} />
        </Stack>
      );
    },
  });

  const boardApp = app({ title: "Board", sync: taskSync, features: [Board], view: () => <Board /> });

  test("Alice's undo/redo only reverts Alice's edits and preserves Bob's concurrent title & new task", () => {
    const server = createSyncServer(taskSync, {
      backend: memorySyncBackend({ seed: { tasks: [{ id: "t1", title: "Draft", status: "todo", team: "alpha" }] } }),
    });
    const alice = new AppTest(boardApp, server);
    const bob = alice.client();

    expect(alice.db.sync.canUndo).toBe(false);
    expect(alice.db.sync.canRedo).toBe(false);

    // Alice moves t1 -> "done"
    alice.press("Mark Done");
    bob.flushSync();
    expect(alice.db.sync.canUndo).toBe(true);
    expect(alice.db.tasks.get("t1")?.status).toBe("done");

    // Bob concurrently renames t1 -> "Ship v2" and creates t2
    bob.type("Title", "Ship v2");
    bob.press("Add Docs");
    alice.flushSync();

    expect(alice.db.tasks.get("t1")).toEqual({ id: "t1", title: "Ship v2", status: "done", team: "alpha" });
    expect(alice.db.tasks.get("t2")?.title).toBe("Write docs");

    // Alice clicks Undo -> ONLY t1.status reverts to "todo"; Bob's title & t2 remain intact!
    alice.press("Undo");
    bob.flushSync();

    expect(alice.db.tasks.get("t1")).toEqual({ id: "t1", title: "Ship v2", status: "todo", team: "alpha" });
    expect(alice.db.tasks.get("t2")?.title).toBe("Write docs");
    expect(bob.db.tasks.get("t1")).toEqual({ id: "t1", title: "Ship v2", status: "todo", team: "alpha" });
    expect(alice.db.sync.canUndo).toBe(false);
    expect(alice.db.sync.canRedo).toBe(true);

    // Alice clicks Redo -> t1.status returns to "done", still keeping Bob's edits!
    alice.press("Redo");
    bob.flushSync();

    expect(alice.db.tasks.get("t1")).toEqual({ id: "t1", title: "Ship v2", status: "done", team: "alpha" });
    expect(bob.db.tasks.get("t1")).toEqual({ id: "t1", title: "Ship v2", status: "done", team: "alpha" });
    expect(alice.db.sync.canUndo).toBe(true);
    expect(alice.db.sync.canRedo).toBe(false);
  });

  test("coalesced mutations undo back to the original pre-burst value in one step, and rejections/throws clean history", () => {
    const server = createSyncServer(taskSync, {
      backend: memorySyncBackend({ seed: { tasks: [{ id: "t1", title: "Initial", status: "todo", team: "alpha" }] } }),
      mutators: {
        moveTask(_tx, { status }) {
          if (status === "forbidden") throw reject("forbidden", "Not allowed");
        },
      },
    });
    const t = new AppTest(boardApp, server, { paused: true });
    t.pull();

    // Rapid unsent typing coalesces into 1 outbox mutation -> 1 undo reverts all the way to "Initial"!
    t.type("Title", "H");
    t.type("Title", "He");
    t.type("Title", "Hello");
    expect(t.db.sync.pendingCount).toBe(1);
    expect(t.db.tasks.get("t1")?.title).toBe("Hello");

    t.press("Undo");
    expect(t.db.tasks.get("t1")?.title).toBe("Initial");
    expect(t.db.sync.canUndo).toBe(false);
    expect(t.db.sync.canRedo).toBe(true);

    t.press("Clear History");
    expect(t.db.sync.canRedo).toBe(false);

    // Throwing action rolls back both optimistic state and undoStack atomically.
    const eng = new Engine(boardApp);
    eng.apply({
      type: "sync:pulled",
      response: {
        cookie: 1,
        lastMutationIds: {},
        patch: [{ op: "put", collection: "tasks", value: { id: "t1", title: "Initial", status: "todo", team: "alpha" } }],
      },
      at: 100,
      seed: 1,
    });
    const out = eng.apply({ type: "action", name: "board.failAfterMove", input: { id: "t1" }, by: "person", at: 200, seed: 2 });
    expect(out.error).toContain("Boom");
    expect(eng.db().tasks.get("t1")?.status).toBe("todo");
    expect(eng.db().sync.canUndo).toBe(false);

    // Permanent server rejection prunes the rejected mutation from undoStack!
    t.press("Mark Forbidden");
    expect(t.db.sync.canUndo).toBe(true);
    t.push();
    expect(t.db.sync.rejections).toHaveLength(1);
    expect(t.db.sync.canUndo).toBe(false);
  });
});

// =============================================================================
// 5. Opt-in `richText()` collaborative field backed by Eg-walker + FugueMax
// =============================================================================
describe("Upgrade 5: Eg-walker + FugueMax collaborative richText() field", () => {
  test("forward & backward concurrent character-by-character typing never interleaves and is strictly commutative", () => {
    // 1. Forward typing at exact same position 0
    const base = richTextFrom("");
    let alice = base;
    for (const ch of "Hello ") alice = richTextInsert(alice, "alice", alice.text.length, ch);
    let bob = base;
    for (const ch of "World!") bob = richTextInsert(bob, "bob", bob.text.length, ch);

    const ab = mergeRichText(alice, bob);
    const ba = mergeRichText(bob, alice);
    expect(ab).toEqual(ba);
    expect(ab.text).toBe("Hello World!");

    // 2. Backward typing (classic RGA interleaving bug, solved by Fugue's rightOrigin!)
    let aBack = base;
    aBack = richTextInsert(aBack, "alice", 0, "c");
    aBack = richTextInsert(aBack, "alice", 0, "b");
    aBack = richTextInsert(aBack, "alice", 0, "a");
    expect(aBack.text).toBe("abc");

    let bBack = base;
    bBack = richTextInsert(bBack, "bob", 0, "z");
    bBack = richTextInsert(bBack, "bob", 0, "y");
    bBack = richTextInsert(bBack, "bob", 0, "x");
    expect(bBack.text).toBe("xyz");

    const backAB = mergeRichText(aBack, bBack);
    const backBA = mergeRichText(bBack, aBack);
    expect(backAB).toEqual(backBA);
    expect(backAB.text === "abcxyz" || backAB.text === "xyzabc").toBe(true);
  });

  test("concurrent overlapping deletions and edits at shifting offsets converge cleanly without double-deleting", () => {
    const base = richTextFrom("abcdef");
    // Alice deletes "bcd" (indices 1..3) -> "aef"
    const alice = richTextDelete(base, "alice", 1, 3);
    // Bob concurrently deletes "cde" (indices 2..4) -> "abf"
    const bob = richTextDelete(base, "bob", 2, 3);

    const ab = mergeRichText(alice, bob);
    const ba = mergeRichText(bob, alice);
    expect(ab).toEqual(ba);
    expect(ab.text).toBe("af");

    // Concurrent insert after a concurrently deleted word
    const base2 = richTextFrom("hello world");
    const a2 = richTextDelete(base2, "alice", 6, 5); // "hello "
    const b2 = richTextInsert(base2, "bob", 11, "!"); // "hello world!"
    expect(mergeRichText(a2, b2).text).toBe("hello !");
    expect(mergeRichText(b2, a2).text).toBe("hello !");

    // richTextDiff + compactRichText
    const diffed = richTextDiff(base2, "alice", "hello doomed!");
    expect(diffed.text).toBe("hello doomed!");
    const compacted = compactRichText(diffed);
    expect(compacted.text).toBe("hello doomed!");
    expect(compacted.ops).toHaveLength(0);
  });

  test("3-agent 100-op concurrent stress test (spanning multiple 32-bit bitset words) satisfies SEC associativity & commutativity", () => {
    const base = richTextFrom("The quick brown fox jumps over the lazy dog.");
    let seed = 42;
    const rand = (max: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % max;
    };

    let dA = base;
    let dB = base;
    let dC = base;

    // 35 ops each = 106 total ops (tests bit 31, bit 63, bit 95 in Uint32Array bitsets!)
    for (let i = 0; i < 35; i++) {
      const applyRandom = (doc: typeof base, agent: string, ch: string) => {
        if (doc.text.length > 4 && rand(3) === 0) {
          const pos = rand(doc.text.length - 1);
          return richTextDelete(doc, agent, pos, 1 + rand(Math.min(3, doc.text.length - pos)));
        }
        const pos = rand(doc.text.length + 1);
        return richTextSplice(doc, agent, pos, 0, `${ch}${i % 10}`);
      };
      dA = applyRandom(dA, "alice", "A");
      dB = applyRandom(dB, "bob", "B");
      dC = applyRandom(dC, "cara", "C");
    }

    const ab_c = mergeRichText(mergeRichText(dA, dB), dC);
    const a_bc = mergeRichText(dA, mergeRichText(dB, dC));
    const ca_b = mergeRichText(mergeRichText(dC, dA), dB);
    const cb_a = mergeRichText(mergeRichText(dC, dB), dA);

    expect(ab_c.ops.length).toBe(106);
    expect(ab_c).toEqual(a_bc);
    expect(ab_c).toEqual(ca_b);
    expect(ab_c).toEqual(cb_a);
    // Idempotence
    expect(mergeRichText(ab_c, ab_c)).toEqual(ab_c);
  });

  test("richText() integrates end-to-end with SyncStore, SyncServer, two offline clients, and schema upgrades from text()", () => {
    const notesSync = defineSync({
      collections: {
        notes: collection("notes", {
          title: text(),
          body: richText(),
        }),
      },
      mutators: {
        setBody: {
          input: { id: text(), body: richText() },
          run(tx, { id, body }) {
            tx.notes.patch(id, { body });
          },
        },
      },
    });

    const NotesFeature = feature("notes", {
      sync: notesSync,
      state: {},
      actions: {
        edit: {
          input: { id: text(), text: text() },
          run(_s, { id, text: nextText }, { db, mutate }) {
            const note = db.notes.get(id);
            if (!note) return;
            mutate.setBody({ id, body: richTextDiff(note.body, db.presence.self.clientId, nextText) });
          },
        },
      },
      view(_s, actions, db) {
        return (
          <Stack>
            <Input label="Body" value={db.notes.get("n1")?.body.text ?? ""} onChange={(v) => actions.edit({ id: "n1", text: v })} />
          </Stack>
        );
      },
    });

    const notesApp = app({ title: "Notes", sync: notesSync, features: [NotesFeature], view: () => <NotesFeature /> });
    const server = createSyncServer(notesSync, {
      backend: memorySyncBackend({
        seed: {
          notes: [{ id: "n1", title: "Spec", body: richTextFrom("Intro: ") }],
        },
      }),
    });

    const alice = new AppTest(notesApp, server);
    const bob = alice.client();
    expect(alice.db.notes.get("n1")?.body.text).toBe("Intro: ");
    expect(bob.db.notes.get("n1")?.body.text).toBe("Intro: ");

    // Both clients go offline and edit the SAME note's richText field concurrently!
    alice.offline();
    bob.offline();

    alice.type("Body", "Intro: Alice ");
    alice.type("Body", "Intro: Alice wrote this. ");

    bob.type("Body", "Intro: Bob ");
    bob.type("Body", "Intro: Bob wrote that.");

    // Reconnect in arbitrary order and settle!
    bob.online();
    alice.online();
    bob.flushSync();
    alice.flushSync();

    const aliceText = alice.db.notes.get("n1")!.body.text;
    const bobText = bob.db.notes.get("n1")!.body.text;
    const serverText = server.data.notes![0]!.body.text;

    expect(
      aliceText === "Intro: Alice wrote this. Bob wrote that." ||
        aliceText === "Intro: Bob wrote that.Alice wrote this. ",
    ).toBe(true);
    expect(bobText).toBe(aliceText);
    expect(serverText).toBe(aliceText);

    // Verify seamless live-update upgrade from legacy plain `text()` -> `richText()`!
    const oldApp = app({
      title: "Notes",
      sync: defineSync({ collections: { notes: collection("notes", { title: text(), body: text() }) }, mutators: {} }),
      features: [feature("notes", { state: {}, actions: {}, view: () => <Text>v1</Text> })],
      view: () => <Text>v1</Text>,
    });
    expect(lostState(savedShape(oldApp), notesApp)).toEqual([]);
    const carried = carryShape(notesSync.collections.notes.fields, { id: "n1", title: "Legacy", body: "Plain string v1" });
    expect(carried.body.text).toBe("Plain string v1");
    expect(carried.body.ops).toHaveLength(1);
  });
});
