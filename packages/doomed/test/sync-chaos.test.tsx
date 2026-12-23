/** @jsxImportSource doomed */
import { describe, expect, test } from "bun:test";
import {
  app,
  choice,
  collection,
  defineSync,
  feature,
  Input,
  number,
  Press,
  richText,
  richTextDiff,
  richTextFrom,
  Stack,
  Text,
  text,
} from "../src";
import {
  CHAOS_PROFILES,
  createChaosProxy,
  createSyncServer,
  memorySyncBackend,
  reject,
  runChaos,
  simulateHttpTraffic,
} from "../src/sync/server";

const chaosSchema = defineSync({
  collections: {
    items: collection(
      "items",
      {
        title: text(),
        count: number(0),
        status: choice(["todo", "doing", "done"]),
        team: choice(["alpha", "beta"]),
        notes: richText(),
      },
      { indexes: { byTeam: ["team"] } },
    ),
  },
  presence: {
    cursors: true,
    state: { name: text("anon") },
  },
  mutators: {
    upsert: {
      input: { id: text(), title: text(), team: choice(["alpha", "beta"]) },
      inverse(tx, { id }) {
        const prev = tx.items.get(id);
        return prev ? { name: "upsert", input: { id, title: prev.title, team: prev.team } } : { name: "remove", input: { id } };
      },
      run(tx, { id, title, team }) {
        const prev = tx.items.get(id);
        if (prev) tx.items.patch(id, { title, team });
        else tx.items.put({ id, title, count: 0, status: "todo", team, notes: richTextFrom("") });
      },
    },
    increment: {
      input: { id: text() },
      inverse: (_tx, { id }) => ({ name: "decrement", input: { id } }),
      run(tx, { id }) {
        const prev = tx.items.get(id);
        if (!prev) return;
        tx.items.patch(id, { count: prev.count + 1 });
      },
    },
    decrement: {
      input: { id: text() },
      inverse: (_tx, { id }) => ({ name: "increment", input: { id } }),
      run(tx, { id }) {
        const prev = tx.items.get(id);
        if (!prev) return;
        tx.items.patch(id, { count: Math.max(0, prev.count - 1) });
      },
    },
    setStatus: {
      input: { id: text(), status: choice(["todo", "doing", "done"]) },
      inverse(tx, { id }) {
        const prev = tx.items.get(id);
        return prev ? { name: "setStatus", input: { id, status: prev.status } } : null;
      },
      run(tx, { id, status }) {
        tx.items.patch(id, { status });
      },
    },
    editNotes: {
      input: { id: text(), notes: richText() },
      run(tx, { id, notes }) {
        tx.items.patch(id, { notes });
      },
    },
    remove: {
      input: { id: text() },
      run(tx, { id }) {
        tx.items.delete(id);
      },
    },
  },
});

describe("Live HTTP/WS Chaos Proxy (createChaosProxy)", () => {
  test("post-commit blackhole ACK drops response AFTER commit while server retry stays strictly idempotent", async () => {
    const server = createSyncServer(chaosSchema, {
      backend: memorySyncBackend({
        seed: {
          items: [{ id: "i1", title: "Counter", count: 0, status: "todo", team: "alpha", notes: richTextFrom("") }],
        },
      }),
    });
    const proxy = createChaosProxy(server, "clean");
    const bound = proxy.listen();
    try {
      const pushBody = JSON.stringify({
        protocolVersion: 1,
        schemaHash: chaosSchema.schemaHash,
        clientGroupId: "cg_1",
        clientId: "cl_1",
        mutations: [{ id: 1, name: "increment", input: { id: "i1" }, timestamp: 100 }],
      });

      // Enable post-commit blackhole: server commits count=1, client receives 502!
      proxy.setBlackholeResponses(true);
      const r1 = await fetch(`${bound.url}/sync/push`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: pushBody,
      });
      expect(r1.status).toBe(502);
      expect(r1.headers.get("x-chaos-fault")).toBe("dropped_after_commit");
      expect(server.data.items![0]!.count).toBe(1);
      expect(proxy.stats().droppedAfterCommit).toBe(1);

      // Heal blackhole and retry the EXACT same mutationId=1 -> count MUST stay 1 (strictly idempotent)!
      proxy.setBlackholeResponses(false);
      const r2 = await fetch(`${bound.url}/sync/push`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: pushBody,
      });
      expect(r2.status).toBe(200);
      expect(server.data.items![0]!.count).toBe(1);
    } finally {
      bound.stop();
      server.stop();
    }
  });

  test("duplicatePushRate, per-client partition/heal, fault injection, latency stats, and WS block work accurately", async () => {
    const server = createSyncServer(chaosSchema, {
      backend: memorySyncBackend({
        seed: {
          items: [{ id: "i1", title: "Item", count: 0, status: "todo", team: "alpha", notes: richTextFrom("") }],
        },
      }),
    });
    const events: string[] = [];
    const proxy = createChaosProxy(server, {
      seed: 7,
      latencyMs: { min: 5, max: 10 },
      duplicatePushRate: 1,
      blockWebSocket: true,
      onEvent: (ev) => events.push(`${ev.method}:${ev.status}:${ev.fault ?? "ok"}`),
    });
    const bound = proxy.listen();
    try {
      // Duplicate push executes twice on server, yet count increments ONLY once!
      const pushRes = await fetch(`${bound.url}/sync/push`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          protocolVersion: 1,
          schemaHash: chaosSchema.schemaHash,
          clientGroupId: "cg_a",
          clientId: "cl_a",
          mutations: [{ id: 1, name: "increment", input: { id: "i1" }, timestamp: 100 }],
        }),
      });
      expect(pushRes.status).toBe(200);
      expect(server.data.items![0]!.count).toBe(1);
      expect(proxy.stats().duplicatedPushes).toBe(1);

      // Partition cg_a -> cg_a gets 503, cg_b still succeeds with 200!
      proxy.partition("cg_a");
      const pullA = await fetch(`${bound.url}/sync/pull`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          protocolVersion: 1,
          schemaHash: chaosSchema.schemaHash,
          clientGroupId: "cg_a",
          clientId: "cl_a",
          cookie: null,
          scopes: null,
        }),
      });
      expect(pullA.status).toBe(503);
      expect(pullA.headers.get("x-chaos-fault")).toBe("partitioned");

      const pullB = await fetch(`${bound.url}/sync/pull`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          protocolVersion: 1,
          schemaHash: chaosSchema.schemaHash,
          clientGroupId: "cg_b",
          clientId: "cl_b",
          cookie: null,
          scopes: null,
        }),
      });
      expect(pullB.status).toBe(200);

      // Heal cg_a -> succeeds cleanly
      proxy.heal("cg_a");
      const pullAHealed = await fetch(`${bound.url}/sync/pull`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          protocolVersion: 1,
          schemaHash: chaosSchema.schemaHash,
          clientGroupId: "cg_a",
          clientId: "cl_a",
          cookie: null,
          scopes: null,
        }),
      });
      expect(pullAHealed.status).toBe(200);

      // Corrupt JSON + 429 injection
      proxy.setConfig({ rateLimit429Rate: 1, retryAfterSec: 2 });
      const rlRes = await fetch(`${bound.url}/sync/pull`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ protocolVersion: 1, schemaHash: chaosSchema.schemaHash, clientGroupId: "cg_b", clientId: "cl_b", cookie: null, scopes: null }),
      });
      expect(rlRes.status).toBe(429);
      expect(rlRes.headers.get("retry-after")).toBe("2");

      const st = proxy.stats();
      expect(st.requests).toBe(5);
      expect(st.partitioned).toBe(1);
      expect(st.injected429).toBe(1);
      expect(st.p50LatencyMs).toBeGreaterThanOrEqual(0);
      expect(proxy.log).toHaveLength(5);
      expect(events).toHaveLength(4); // setConfig replaced onEvent

      proxy.resetStats();
      expect(proxy.stats().requests).toBe(0);
      expect(proxy.log).toHaveLength(0);
      expect(Object.keys(CHAOS_PROFILES)).toContain("flaky-wifi");
    } finally {
      bound.stop();
      server.stop();
    }
  });
});

describe("Live Multi-Client HTTP/WS Traffic & Load Simulator (simulateHttpTraffic)", () => {
  test("5 real SyncTransport clients converge bit-for-bit under flaky HTTP, dropped ACKs, 429/503, corrupt JSON, WS drops, and reconnect storm", async () => {
    const server = createSyncServer(chaosSchema, {
      backend: memorySyncBackend({
        seed: {
          items: [
            { id: "shared-1", title: "Spec", count: 0, status: "todo", team: "alpha", notes: richTextFrom("Base: ") },
            { id: "shared-2", title: "Roadmap", count: 0, status: "todo", team: "beta", notes: richTextFrom("") },
          ],
        },
      }),
    });

    const report = await simulateHttpTraffic({
      schema: chaosSchema,
      server,
      clients: 5,
      mutationsPerClient: 6,
      mutationIntervalMs: 15,
      cursors: true,
      cursorIntervalMs: 25,
      reconnectStormFraction: 0.4,
      seed: 13,
      chaos: {
        latencyMs: { min: 2, max: 12 },
        dropBeforeRate: 0.08,
        dropAfterCommitRate: 0.12,
        duplicatePushRate: 0.15,
        overload503Rate: 0.08,
        rateLimit429Rate: 0.06,
        corruptJsonRate: 0.06,
        wsDropRate: 0.12,
        retryAfterSec: 0.08,
      },
      generateMutation({ clientIndex, clientId, step, store, rng }) {
        if (step % 3 === 0) {
          const cur = store.collectionsView().items.get("shared-1");
          if (cur) {
            return {
              name: "editNotes",
              input: { id: "shared-1", notes: richTextDiff(cur.notes, clientId, `${cur.notes.text}[c${clientIndex}.${step}]`) },
            };
          }
        }
        if (step % 3 === 1) return { name: "increment", input: { id: "shared-1" } };
        return {
          name: "upsert",
          input: { id: `item_${clientIndex}_${step}`, title: `T${clientIndex}-${step}`, team: rng.bool() ? "alpha" : "beta" },
        };
      },
    });

    server.stop();
    expect(report.ok).toBe(true);
    expect(report.converged).toBe(true);
    expect(report.mutationsEnqueued).toBe(30);
    expect(report.cursorFramesSent).toBeGreaterThan(0);
    expect(report.proxyStats.requests).toBeGreaterThan(20);
    expect(report.proxyStats.failed).toBeGreaterThan(0); // Faults actually fired and clients recovered!
    expect(server.data.items!.find((r) => r.id === "shared-1")!.count).toBe(10); // Exact 5 clients x 2 increments, zero lost or doubled!
  });

  test("3 real SyncTransport clients seamlessly fail over to SSE under blockWebSocket + post-commit drops and converge", async () => {
    const report = await simulateHttpTraffic({
      schema: chaosSchema,
      clients: 3,
      mutationsPerClient: 5,
      mutationIntervalMs: 15,
      seed: 99,
      chaos: {
        ...CHAOS_PROFILES["sse-only"],
        latencyMs: { min: 1, max: 8 },
        dropAfterCommitRate: 0.2,
      },
    });
    expect(report.ok).toBe(true);
    expect(report.converged).toBe(true);
    expect(report.proxyStats.wsBlocked).toBeGreaterThanOrEqual(3);
  });
});

describe("Deterministic Zero-Sleep Multi-Client Chaos Fuzzer (runChaos)", () => {
  const ChaosBoard = feature("board", {
    sync: chaosSchema,
    state: { filter: choice(["all", "alpha", "beta"]) },
    actions: {
      add: {
        input: { title: text() },
        run(_s, { title }, { uid, mutate }) {
          mutate.upsert({ id: uid(), title: title || "Untitled", team: "alpha" });
        },
      },
      bump: {
        input: { id: text() },
        run(_s, { id }, { mutate }) {
          mutate.increment({ id });
        },
      },
      appendNote: {
        input: { id: text(), chunk: text() },
        run(_s, { id, chunk }, { db, mutate }) {
          const item = db.items.get(id);
          if (!item) return;
          mutate.editNotes({ id, notes: richTextDiff(item.notes, db.presence.self.clientId, `${item.notes.text}${chunk}`) });
        },
      },
      undo: {
        run(_s, _i, { sync }) {
          sync.undo();
        },
      },
      setFilter: {
        input: { filter: choice(["all", "alpha", "beta"]) },
        run(s, { filter }) {
          s.filter = filter;
        },
      },
    },
    checks: {
      "Every item count is non-negative": (_s, db) => db.items.all().every((r) => r.count >= 0),
    },
    view(s, actions, db) {
      const items = db.items.all();
      return (
        <Stack>
          <Press label="Add Item" onPress={() => actions.add({ title: "New" })} />
          <Press label="Bump First" disabled={items.length === 0} onPress={() => items[0] && actions.bump({ id: items[0].id })} />
          <Press label="Note First" disabled={items.length === 0} onPress={() => items[0] && actions.appendNote({ id: items[0].id, chunk: "x" })} />
          <Press label="Undo" disabled={!db.sync.canUndo} onPress={() => actions.undo()} />
          <Input label="Quick Add" value="" onChange={(v) => actions.add({ title: v })} />
          <Text>{`Filter:${s.filter} Count:${items.length}`}</Text>
        </Stack>
      );
    },
  });

  const chaosApp = app({ title: "Chaos Board", sync: chaosSchema, features: [ChaosBoard], view: () => <ChaosBoard /> });

  test("fuzzes 5 full App clients x 200 chaos steps (dropped ACKs, dropped pulls, crashes, partitions, undo, richText) and converges cleanly", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const server = createSyncServer(chaosSchema, {
        backend: memorySyncBackend({
          seed: {
            items: [{ id: "seed-1", title: "Seed", count: 1, status: "todo", team: "alpha", notes: richTextFrom("S:") }],
          },
        }),
      });
      const report = runChaos({
        app: chaosApp,
        server,
        clients: 5,
        steps: 200,
        seed,
      });
      server.stop();
      expect(report.ok).toBe(true);
      expect(report.converged).toBe(true);
      if (seed === 1) {
        expect(report.counts.droppedPushAcks).toBeGreaterThan(0);
        expect(report.counts.droppedPullResponses).toBeGreaterThan(0);
        expect(report.counts.partitions).toBeGreaterThan(0);
        expect(report.counts.crashRelaunches).toBeGreaterThan(0);
        expect(report.counts.presenceFrames).toBeGreaterThan(0);
      }
    }
  });

  test("dynamic ACL permission flips + CVR revocations + dropped pull responses converge every client to its exact visible slice", () => {
    // Each client has an actor ("u0".."u3") with dynamically changing team permissions!
    const perms = new Map<string, Set<string>>([
      ["u0", new Set(["alpha", "beta"])],
      ["u1", new Set(["alpha"])],
      ["u2", new Set(["beta"])],
      ["u3", new Set(["alpha", "beta"])],
    ]);

    const server = createSyncServer(chaosSchema, {
      backend: memorySyncBackend({
        seed: {
          items: [
            { id: "a1", title: "Alpha 1", count: 0, status: "todo", team: "alpha", notes: richTextFrom("") },
            { id: "b1", title: "Beta 1", count: 0, status: "todo", team: "beta", notes: richTextFrom("") },
          ],
        },
      }),
      scopeFilter: (_col, row, _scopes, actor) => {
        if (!actor) return true;
        return perms.get(actor)?.has(row.team) ?? false;
      },
      mutators: {
        remove(_tx, { id }) {
          if (id === "a1") throw reject("protected", "Cannot delete a1");
        },
      },
    });

    const report = runChaos({
      schema: chaosSchema,
      server,
      clients: 4,
      steps: 250,
      seed: 42,
      actorForClient: (idx) => `u${idx}`,
      mutatePermissions(rng) {
        const actor = `u${rng.int(0, 3)}`;
        const set = perms.get(actor)!;
        const team = rng.bool() ? "alpha" : "beta";
        if (set.has(team)) set.delete(team);
        else set.add(team);
      },
      expectedRowVisible: (_col, row, _idx, actor) => (actor ? (perms.get(actor)?.has(row.team) ?? false) : true),
    });

    server.stop();
    expect(report.ok).toBe(true);
    expect(report.converged).toBe(true);
    expect(report.counts.aclFlips).toBeGreaterThan(0);
    expect(report.counts.droppedPullResponses).toBeGreaterThan(0);
    expect(report.counts.droppedPushAcks).toBeGreaterThan(0);
  });

  test("catches broken app invariants and reproduces the exact failure deterministically from the same seed", () => {
    const Broken = feature("broken", {
      sync: chaosSchema,
      state: {},
      actions: {
        bump: {
          run(_s, _i, { mutate }) {
            mutate.increment({ id: "i1" });
          },
        },
      },
      checks: {
        // Intentionally fails once count reaches 3 across concurrent clients!
        "Count stays below 3": (_s, db) => (db.items.get("i1")?.count ?? 0) < 3,
      },
      view(_s, actions) {
        return <Press label="Bump" onPress={() => actions.bump()} />;
      },
    });
    const brokenApp = app({ title: "Broken", sync: chaosSchema, features: [Broken], view: () => <Broken /> });

    const runWithSeed = () =>
      runChaos({
        app: brokenApp,
        server: createSyncServer(chaosSchema, {
          backend: memorySyncBackend({
            seed: { items: [{ id: "i1", title: "X", count: 0, status: "todo", team: "alpha", notes: richTextFrom("") }] },
          }),
        }),
        clients: 3,
        steps: 80,
        seed: 77,
      });

    const r1 = runWithSeed();
    const r2 = runWithSeed();
    expect(r1.ok).toBe(false);
    expect(r1.problem).toContain("Count stays below 3");
    expect(r2.problem).toBe(r1.problem);
    expect(r2.failingStep).toBe(r1.failingStep);
  });
});
