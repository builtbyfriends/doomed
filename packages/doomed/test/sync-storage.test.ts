import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lostState, savedShape } from "@doomed/cli/saved-shape";
import { app, collection, defineSync, feature, number, text, was } from "../src";
import { IdbSyncStorage } from "@doomed/sync/storage/idb";
import { FileAuthStorage, SqliteSyncStorage } from "@doomed/sync/storage/sqlite";

describe("Durable Sync Storage (SQLite WAL, IndexedDB, Auth, Schema Evolution)", () => {
  test("SqliteSyncStorage persists records, outbox, rejections, cookies, and versioned feature state across restarts", () => {
    const dir = mkdtempSync(join(tmpdir(), "doomed-sqlite-sync-"));
    const dbFile = join(dir, "sync.db");
    try {
      const s1 = new SqliteSyncStorage(dbFile);
      const init = s1.load();
      expect(init.clientGroupId).toMatch(/^cg_/);
      expect(init.clientId).toMatch(/^cl_/);
      expect(init.cookie).toBeNull();
      expect(init.outbox).toEqual([]);

      // Enqueue & coalesce mutations
      s1.enqueueMutation(
        { id: 1, clientId: init.clientId, name: "rename", input: { id: "i1", title: "V1" }, timestamp: 100, status: "pending", attempts: 0, lastError: null, errorCode: null },
        2,
      );
      s1.replaceMutation({
        id: 1,
        clientId: init.clientId,
        name: "rename",
        input: { id: "i1", title: "V2" },
        timestamp: 200,
        status: "pending",
        attempts: 0,
        lastError: null,
        errorCode: null,
      });
      s1.enqueueMutation(
        { id: 2, clientId: init.clientId, name: "rename", input: { id: "i2", title: "Offline" }, timestamp: 300, status: "pending", attempts: 0, lastError: null, errorCode: null },
        3,
      );

      // Commit pull confirming mutation #1 + writing confirmed records
      s1.commitPull({
        cookie: { version: 5 },
        scopesHash: null,
        schemaHash: "abcd",
        lastSyncedAt: 400,
        confirmedOps: [
          { op: "put", collection: "issues", value: { id: "i1", title: "V2" } },
          { op: "put", collection: "issues", value: { id: "i9", title: "Temp" } },
          { op: "del", collection: "issues", id: "i9" },
        ],
        prunedMutationIds: [1],
        newRejections: [{ mutationId: 99, name: "bad", input: {}, code: "forbidden", error: "Nope", at: 400 }],
      });

      // Versioned feature state keeps latest 2 versions for 5s trial rollback
      s1.saveFeatureState(1, { inbox: { selectedId: "v1" } });
      s1.saveFeatureState(2, { inbox: { selectedId: "v2" } });
      s1.saveFeatureState(3, { inbox: { selectedId: "v3" } });
      s1.close();

      // Reopen fresh instance from disk
      const s2 = new SqliteSyncStorage(dbFile);
      const loaded = s2.load();
      expect(loaded.clientGroupId).toBe(init.clientGroupId);
      expect(loaded.clientId).toBe(init.clientId);
      expect(loaded.nextMutationId).toBe(3);
      expect(loaded.cookie).toEqual({ version: 5 });
      expect(loaded.records.issues).toEqual([{ id: "i1", title: "V2" }]);
      expect(loaded.outbox.map((m) => m.id)).toEqual([2]);
      expect(loaded.rejections).toHaveLength(1);

      expect(s2.loadFeatureState(3)).toEqual({ inbox: { selectedId: "v3" } });
      expect(s2.loadFeatureState(2)).toEqual({ inbox: { selectedId: "v2" } });
      // Version 1 was pruned, so asking for version 999 falls back to newest (v3)
      expect(s2.loadFeatureState(999)).toEqual({ inbox: { selectedId: "v3" } });

      // Dismiss rejection & sign-out wipe
      s2.dismissRejection(99);
      expect(s2.load().rejections).toHaveLength(0);
      s2.clearSyncData();
      const wiped = s2.load();
      expect(wiped.records).toEqual({});
      expect(wiped.outbox).toEqual([]);
      expect(wiped.cookie).toBeNull();
      // Device ID stays stable even after sign-out wipe
      expect(wiped.clientId).toBe(init.clientId);
      s2.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("FileAuthStorage stores credentials with 0600 permissions and deletes on signOut", () => {
    const dir = mkdtempSync(join(tmpdir(), "doomed-auth-"));
    const authFile = join(dir, "auth.json");
    try {
      const auth = new FileAuthStorage("test.app", authFile);
      expect(auth.load()).toBeNull();
      auth.save({ token: "secret_tok", refreshToken: "ref_tok" });
      expect(auth.load()).toEqual({ token: "secret_tok", refreshToken: "ref_tok" });
      if (process.platform !== "win32") {
        expect(statSync(authFile).mode & 0o777).toBe(0o600);
      }
      auth.save(null);
      expect(auth.load()).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("IdbSyncStorage falls back cleanly without browser IndexedDB", async () => {
    const idb = new IdbSyncStorage("test.web");
    const init = await idb.load();
    expect(init.clientGroupId).toMatch(/^cg_/);
    idb.saveFeatureState(1, { ui: { open: true } });
    expect(await idb.loadFeatureState(1)).toEqual({ ui: { open: true } });
    await idb.flush();
    idb.close();
  });

  test("saved-shape detects breaking synced collection and mutator input migrations", () => {
    const syncV1 = defineSync({
      collections: {
        issues: collection("issues", { title: text(), priority: number() }),
      },
      mutators: {
        create: { input: { id: text(), title: text() }, run: () => {} },
      },
    });
    const F = feature("f", { sync: syncV1, state: { filter: text() }, actions: {}, view: () => null });
    const shapeV1 = savedShape(app({ title: "T", sync: syncV1, features: [F], view: () => null }));

    // Breaking v2: removes `priority`, renames `title` without `was`, changes mutator input
    const syncV2Bad = defineSync({
      collections: {
        issues: collection("issues", { subject: text() }),
      },
      mutators: {
        create: { input: { id: text(), subject: text() }, run: () => {} },
      },
    });
    const bad = lostState(shapeV1, app({ title: "T", sync: syncV2Bad, features: [F], view: () => null }));
    expect(bad.some((m) => m.includes("sync.issues.title"))).toBe(true);
    expect(bad.some((m) => m.includes("sync.issues.priority"))).toBe(true);
    expect(bad.some((m) => m.includes("mutator.create.title"))).toBe(true);

    // Safe v2 using `was(...)` and `dropped`
    const syncV2Good = defineSync({
      collections: {
        issues: collection("issues", { subject: was("title", text()) }),
      },
      mutators: {
        create: { input: { id: text(), subject: was("title", text()) }, run: () => {} },
      },
    });
    const good = lostState(shapeV1, app({ title: "T", sync: syncV2Good, dropped: ["sync.issues.priority"], features: [F], view: () => null }));
    expect(good).toEqual([]);
  });
});
