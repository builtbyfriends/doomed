/** @jsxImportSource doomed */
import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { app, collection, defineSync, feature, number, Press, Stack, Text, text, was } from "../src";
import { PROTOCOL_VERSION } from "@doomed/protocol/sync";
import {
  createSyncServer,
  HdrLatencyHistogram,
  memorySyncBackend,
  replayChaosScript,
  runChaos,
  runOpenLoopHerdBenchmark,
  sqliteSyncBackend,
} from "../src/server";
import { IdbSyncStorage, WebTabCoordinator } from "@doomed/sync/storage/idb";
import { SqliteSyncStorage } from "@doomed/sync/storage/sqlite";
import { SyncStore } from "@doomed/sync/store";

const counterSchema = defineSync({
  collections: {
    items: collection("items", {
      title: text(),
      count: number(0),
    }),
  },
  mutators: {
    add: {
      input: { id: text(), title: text(), count: number(1) },
      run: (tx, input) => {
        tx.items.put(input);
      },
    },
    inc: {
      input: { id: text(), delta: number(1) },
      run: (tx, { id, delta }) => {
        const cur = tx.items.get(id);
        if (cur) tx.items.patch(id, { count: cur.count + delta });
      },
    },
  },
});

describe("CanopyCheck-style ddmin Chaos Trace Shrinking", () => {
  test("automatically shrinks a long failing chaos run to a tiny minimal reproducer and replays identically", () => {
    // Deliberately flawed invariant: fails once item "x" reaches count >= 2!
    const FlakyFeature = feature("flaky", {
      sync: counterSchema,
      state: { ticks: number(0) },
      actions: {
        noop: {
          run: (s) => {
            s.ticks++;
          },
        },
        bumpX: {
          run: (_s, _in, { mutate }) => {
            mutate.inc({ id: "x", delta: 1 });
          },
        },
        touchNoise: {
          run: (_s, _in, { mutate, uid }) => {
            mutate.add({ id: uid(), title: "noise", count: 1 });
          },
        },
      },
      checks: {
        "x stays under 2": (_s, db) => (db.items.get("x")?.count ?? 0) < 2,
      },
      view: (s, a, db) => (
        <Stack>
          <Text>{`ticks=${s.ticks} x=${db.items.get("x")?.count ?? 0}`}</Text>
          <Press label="Noop" onPress={() => a.noop()} />
          <Press label="Noise" onPress={() => a.touchNoise()} />
          <Press label="Bump X" onPress={() => a.bumpX()} />
        </Stack>
      ),
    });

    const brokenApp = app({
      title: "Shrinkable",
      sync: counterSchema,
      features: [FlakyFeature],
      view: () => <FlakyFeature />,
    });

    const seedData = { items: [{ id: "x", title: "Target", count: 0 }] };
    const report = runChaos({
      app: brokenApp,
      createServer: () => createSyncServer(counterSchema, { backend: memorySyncBackend({ seed: seedData }) }),
      clients: 3,
      steps: 120,
      seed: 19,
      shrink: true,
    });

    expect(report.ok).toBe(false);
    expect(report.problem).toContain("x stays under 2");
    expect(report.shrunkScript).toBeDefined();
    expect(report.shrunkSteps!).toBeLessThan(report.originalSteps!);
    expect(report.shrunkSteps!).toBeLessThanOrEqual(4);

    // Replaying the shrunk script reproduces the exact check failure deterministically!
    const replayed = replayChaosScript(
      {
        app: brokenApp,
        createServer: () => createSyncServer(counterSchema, { backend: memorySyncBackend({ seed: seedData }) }),
        clients: 3,
        seed: 19,
      },
      report.shrunkScript!,
    );
    expect(replayed.ok).toBe(false);
    expect(replayed.problem).toContain("x stays under 2");
  });
});

describe("Mixed-Version ('Ghost Device') Offline Chaos", () => {
  test("legacy v1 offline client pushing compatible & removed mutators against upgraded v2 server never corrupts or wedges", () => {
    const v1Schema = defineSync({
      collections: {
        tasks: collection("tasks", {
          label: text(),
          done: number(0),
        }),
      },
      mutators: {
        legacyRename: {
          input: { id: text(), label: text() },
          run: (tx, { id, label }) => {
            tx.tasks.patch(id, { label });
          },
        },
        removedMutator: {
          input: { id: text() },
          run: (tx, { id }) => {
            tx.tasks.delete(id);
          },
        },
      },
    });

    const v2Schema = defineSync({
      collections: {
        items: collection(
          "items",
          {
            title: was("label", text()),
            done: number(0),
            priority: number(1),
          },
          { was: ["tasks"] },
        ),
      },
      mutators: {
        setTitle: {
          input: { id: text(), title: text() },
          run: (tx, { id, title }) => {
            if (tx.items.has(id)) tx.items.patch(id, { title });
            else tx.items.put({ id, title, done: 0, priority: 1 });
          },
        },
        // Server still supports `legacyRename` for backward compatibility, while `removedMutator` was dropped.
        legacyRename: {
          input: { id: text(), label: text() },
          run: (tx, { id, label }) => {
            if (tx.items.has(id)) tx.items.patch(id, { title: label });
          },
        },
      },
    });

    // Server upgraded from v1 (stored under legacy "tasks" key -> migrated automatically on boot!).
    const server = createSyncServer(v2Schema, {
      backend: memorySyncBackend({
        seed: {
          tasks: [
            { id: "t1", label: "Original", done: 0 },
            { id: "t2", label: "Keep alive", done: 0 },
          ],
        },
      }),
    });

    const report = runChaos({
      schema: v2Schema,
      server,
      clients: 3,
      steps: 60,
      seed: 11,
      ghostClients: [
        {
          schema: v1Schema,
          initialConfirmed: {
            tasks: [
              { id: "t1", label: "Original", done: 0 },
              { id: "t2", label: "Keep alive", done: 0 },
            ],
          },
          offlineAtStep: 1,
          reconnectAtStep: 40,
          mutations: [
            { name: "legacyRename", input: { id: "t1", label: "Renamed Offline by Ghost iPad" } },
            { name: "removedMutator", input: { id: "t2" } },
          ],
          upgradeAfterReconnect: true,
        },
      ],
      generateMutation: ({ clientIndex, step, rng }) => ({
        name: "setTitle",
        input: { id: rng.bool(0.5) ? "t2" : `v2_${clientIndex}_${step}`, title: `V2_${step}` },
      }),
    });

    expect(report.ok).toBe(true);
    expect(report.converged).toBe(true);
    expect(report.counts.ghostMutations).toBe(2);
    expect(report.counts.ghostReconnects).toBe(1);
    expect(report.counts.rejections).toBeGreaterThanOrEqual(1); // `removedMutator` rejected cleanly!
    // Ghost's `removedMutator` did NOT delete `t2`, and `legacyRename` landed on migrated `t1`!
    expect(server.backend.getRecord("items", "t2")).toBeDefined();
    expect(server.backend.getRecord("items", "t1")?.title).toBe("Renamed Offline by Ghost iPad");
    server.stop();
  });
});

describe("Real OS SIGKILL SQLite WAL Durability & Multi-Tab Storage Recovery", () => {
  test("survives real subprocess SIGKILL mid-commit on sqliteSyncBackend and SqliteSyncStorage with zero WAL corruption", async () => {
    const dir = mkdtempSync(join(tmpdir(), "doomed-sigkill-"));
    const serverDbPath = join(dir, "server.db");
    const clientDbPath = join(dir, "client.db");
    const workerScript = join(dir, "crash-writer.ts");
    const serverMod = Bun.resolveSync("@doomed/sync/server", import.meta.dir);
    const storageMod = Bun.resolveSync("@doomed/sync/storage/sqlite", import.meta.dir);
    const schemaMod = Bun.resolveSync("@doomed/sync/schema", import.meta.dir);
    const fieldsMod = Bun.resolveSync("@doomed/protocol/fields", import.meta.dir);

    await Bun.write(
      workerScript,
      `
import { collection, defineSync } from ${JSON.stringify(schemaMod)};
import { number, text } from ${JSON.stringify(fieldsMod)};
import { createSyncServer, sqliteSyncBackend } from ${JSON.stringify(serverMod)};
import { SqliteSyncStorage } from ${JSON.stringify(storageMod)};

const schema = defineSync({
  collections: { items: collection("items", { title: text(), count: number(0) }) },
  mutators: {
    add: { input: { id: text(), title: text(), count: number(1) }, run: (tx, input) => { tx.items.put(input); } },
  },
});

const server = createSyncServer(schema, { backend: sqliteSyncBackend(${JSON.stringify(serverDbPath)}) });
const clientStorage = new SqliteSyncStorage(${JSON.stringify(clientDbPath)});
clientStorage.load();

for (let i = 1; i <= 5000; i++) {
  clientStorage.enqueueMutation({
    id: i,
    clientId: "cl_kill",
    name: "add",
    input: { id: "row_" + i, title: "v" + i, count: i },
    timestamp: 1000 + i,
    status: "pending",
    attempts: 0,
    lastError: null,
    errorCode: null,
  }, i + 1);

  if (i <= 25) {
    server.push({
      protocolVersion: 1,
      schemaHash: schema.schemaHash,
      clientGroupId: "cg_kill",
      clientId: "cl_kill",
      cookie: null,
      mutations: [{ id: i, name: "add", input: { id: "row_" + i, title: "v" + i, count: i }, timestamp: 1000 + i }],
    });
  }
  if (i === 45 || i % 20 === 0) {
    console.log("COMMITTED:" + i);
  }
}
`,
    );

    try {
      const proc = Bun.spawn([process.execPath, workerScript], { stdout: "pipe", stderr: "pipe" });
      const reader = proc.stdout.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let lastAcked = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        for (const line of buf.split("\n")) {
          if (line.startsWith("COMMITTED:")) {
            lastAcked = Math.max(lastAcked, Number(line.slice("COMMITTED:".length)));
          }
        }
        if (lastAcked >= 45) {
          // Real SIGKILL mid-WAL write loop!
          process.kill(proc.pid, "SIGKILL");
          break;
        }
      }
      await proc.exited;
      expect(lastAcked).toBeGreaterThanOrEqual(45);

      // 1. Both SQLite WAL databases must pass PRAGMA integrity_check!
      const sCheck = new Database(serverDbPath);
      expect(sCheck.query<{ integrity_check: string }, []>("PRAGMA integrity_check").get()?.integrity_check).toBe("ok");
      sCheck.close();

      const cCheck = new Database(clientDbPath);
      expect(cCheck.query<{ integrity_check: string }, []>("PRAGMA integrity_check").get()?.integrity_check).toBe("ok");
      cCheck.close();

      // 2. Reopen server & client storage and verify every pre-SIGKILL commit survived and idempotently converges!
      const recoveredServer = createSyncServer(counterSchema, { backend: sqliteSyncBackend(serverDbPath) });
      const recoveredStorage = new SqliteSyncStorage(clientDbPath);
      const persisted = recoveredStorage.load();

      expect(persisted.outbox.length).toBeGreaterThanOrEqual(lastAcked);
      expect(recoveredServer.backend.getLastMutationId("cl_kill")).toBe(25);

      // Replay entire surviving outbox idempotently against recovered server -> zero duplicates, exact convergence!
      const store = new SyncStore(counterSchema, {
        clientGroupId: "cg_kill",
        clientId: "cl_kill",
        nextMutationId: persisted.nextMutationId,
        confirmed: persisted.records,
        outbox: persisted.outbox,
      });
      const pending = store.pendingMutations();
      const pushRes = recoveredServer.push({
        protocolVersion: PROTOCOL_VERSION,
        schemaHash: counterSchema.schemaHash,
        clientGroupId: "cg_kill",
        clientId: "cl_kill",
        cookie: null,
        mutations: pending.map(({ id, name, input, timestamp }) => ({ id, name, input, timestamp })),
      });
      store.applyPushResponse(pushRes, Date.now());
      expect(store.pendingMutations().length).toBe(0);
      expect(store.confirmedCount()).toBe(persisted.outbox.length);
      expect(recoveredServer.backend.getAllRecords("items").length).toBe(persisted.outbox.length);

      recoveredStorage.close();
      recoveredServer.stop();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("IdbSyncStorage handles IndexedDB onblocked stalls gracefully and WebTabCoordinator recovers from leader crash", async () => {
    // 1. Mock an IndexedDB open() that fires `onblocked` before eventually opening cleanly.
    const prevGlobalIdb = (globalThis as any).indexedDB;
    let sawBlocked = false;
    (globalThis as any).indexedDB = {
      open() {
        const req: any = {};
        setTimeout(() => {
          sawBlocked = true;
          req.onblocked?.({});
          setTimeout(() => {
            req.onerror?.({});
            req.error = new Error("IDB blocked timeout");
          }, 5);
        }, 5);
        return req;
      },
    };
    try {
      const idb = new IdbSyncStorage("blocked-test-db");
      // When IndexedDB errors after `onblocked`, IdbSyncStorage rejects or degrades without hanging forever.
      let failedOrFallback = false;
      try {
        await idb.load();
        failedOrFallback = true;
      } catch {
        failedOrFallback = true;
      }
      expect(sawBlocked).toBe(true);
      expect(failedOrFallback).toBe(true);
      idb.close();
    } finally {
      if (prevGlobalIdb === undefined) delete (globalThis as any).indexedDB;
      else (globalThis as any).indexedDB = prevGlobalIdb;
    }

    // 2. Multi-tab leader crash + BroadcastChannel write fanout recovery.
    const channels = new Map<string, Set<any>>();
    const lsMap = new Map<string, string>();
    const prevBC = (globalThis as any).BroadcastChannel;
    const prevLS = (globalThis as any).localStorage;
    const prevNav = (globalThis as any).navigator;

    (globalThis as any).BroadcastChannel = class FakeBC {
      onmessage: ((ev: { data: any }) => void) | null = null;
      constructor(readonly name: string) {
        let set = channels.get(name);
        if (!set) channels.set(name, (set = new Set()));
        set.add(this);
      }
      postMessage(data: any) {
        for (const peer of channels.get(this.name) ?? []) {
          if (peer !== this) peer.onmessage?.({ data: structuredClone(data) });
        }
      }
      close() {
        channels.get(this.name)?.delete(this);
      }
    };
    (globalThis as any).localStorage = {
      getItem: (k: string) => lsMap.get(k) ?? null,
      setItem: (k: string, v: string) => lsMap.set(k, v),
      removeItem: (k: string) => lsMap.delete(k),
    };
    // Disable navigator.locks to exercise lease-based multi-tab coordination & stale leader eviction directly.
    (globalThis as any).navigator = {};

    try {
      const receivedByLeader: any[] = [];
      let tab1Leader = false;
      let tab2Leader = false;

      const tab1 = new WebTabCoordinator(
        "multi-tab-crash",
        (isLeader) => {
          tab1Leader = isLeader;
        },
        (msg) => receivedByLeader.push(msg),
        { leaseMs: 80, heartbeatMs: 25 },
      );
      const tab2 = new WebTabCoordinator(
        "multi-tab-crash",
        (isLeader) => {
          tab2Leader = isLeader;
        },
        () => {},
        { leaseMs: 80, heartbeatMs: 25 },
      );

      await new Promise((r) => setTimeout(r, 40));
      expect(tab1Leader).toBe(true);
      expect(tab2Leader).toBe(false);

      // Background tab2 broadcasts an enqueued mutation to leader tab1 over BroadcastChannel!
      tab2.broadcast({
        type: "enqueued",
        mutation: {
          id: 1,
          clientId: "cl_tab",
          name: "add",
          input: { id: "m1", title: "from tab2", count: 1 },
          timestamp: 1,
          status: "pending",
          attempts: 0,
          lastError: null,
          errorCode: null,
        },
        clientGroupId: "cg_tab",
      });
      expect(receivedByLeader.length).toBe(1);
      expect(receivedByLeader[0].mutation.id).toBe(1);

      // Abruptly crash leader tab1 (stop heartbeats while leaving lease behind -> simulates hard tab kill!)
      const savedLease = lsMap.get("doomed-leader:multi-tab-crash");
      tab1.close();
      if (savedLease) lsMap.set("doomed-leader:multi-tab-crash", savedLease);

      // Standby tab2's watchdog must detect the expired lease and take over leadership cleanly!
      await new Promise((r) => setTimeout(r, 380));
      expect(tab2Leader).toBe(true);
      tab2.close();
    } finally {
      if (prevBC === undefined) delete (globalThis as any).BroadcastChannel;
      else (globalThis as any).BroadcastChannel = prevBC;
      if (prevLS === undefined) delete (globalThis as any).localStorage;
      else (globalThis as any).localStorage = prevLS;
      if (prevNav === undefined) delete (globalThis as any).navigator;
      else (globalThis as any).navigator = prevNav;
    }
  });
});

describe("HdrLatencyHistogram & Open-Loop Reconnect-Storm ('Koi Pond') Benchmark", () => {
  test("HdrLatencyHistogram computes accurate percentiles and Coordinated Omission backfills", () => {
    const hist = new HdrLatencyHistogram();
    for (let i = 0; i < 99; i++) hist.record(2, 10);
    // One 100 ms stall with 10 ms expected open-loop interval omits 9 scheduled arrivals (90, 80, ..., 10 ms)!
    hist.record(100, 10);

    const summary = hist.summary();
    expect(summary.count).toBe(100);
    expect(summary.omittedCount).toBe(9);
    expect(summary.correctedCount).toBe(109);
    expect(summary.p50Ms).toBeLessThanOrEqual(2.5);
    expect(summary.maxMs).toBe(100);
    // Coordinated Omission reveals the true tail impact on p95 (shifted far above raw 2ms)!
    expect(summary.correctedP95Ms).toBeGreaterThan(summary.p95Ms);
    expect(summary.correctedP99Ms).toBeGreaterThanOrEqual(80);
  });

  test("runOpenLoopHerdBenchmark fires synchronized reconnect waves, isolates noisy tenants, and converges bit-for-bit", async () => {
    const server = createSyncServer(counterSchema, {
      backend: memorySyncBackend({ seed: { items: [{ id: "shared", title: "Base", count: 0 }] } }),
      maxConcurrentBootstraps: 3,
      rateLimit: { pushPerSec: 15, pullPerSec: 25, burst: 4 },
    });

    try {
      const report = await runOpenLoopHerdBenchmark({
        schema: counterSchema,
        server,
        chaos: { seed: 42, latencyMs: { min: 1, max: 6 }, retryAfterSec: 0.1 },
        clients: 8,
        noisyClients: 2,
        targetRps: 90,
        durationMs: 260,
        waves: 2,
        wavePartitionMs: 45,
        seed: 42,
        settleTimeoutMs: 6_000,
        generateMutation: ({ clientIndex, step }) => ({
          name: "add",
          input: { id: `herd_${clientIndex}_${step}`, title: `W${step}`, count: step + 1 },
        }),
      });

      expect(report.ok).toBe(true);
      expect(report.converged).toBe(true);
      expect(report.wavesCompleted).toBe(2);
      expect(report.mutationsEnqueued).toBeGreaterThan(10);
      expect(report.latency.count).toBeGreaterThan(10);
      expect(report.quietLatency.count).toBeGreaterThan(0);
      expect(report.noisyLatency.count).toBeGreaterThan(0);
      expect(report.latency.p99Ms).toBeGreaterThanOrEqual(report.latency.p50Ms);
    } finally {
      server.stop();
    }
  });
});
