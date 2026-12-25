import { describe, expect, test } from "bun:test";
import { choice, flag, number, optional, text } from "@doomed/protocol/fields";
import { PresenceStore } from "@doomed/sync/presence";
import { collection, defineSync, deterministicUid } from "@doomed/sync/schema";
import { SyncStore } from "@doomed/sync/store";

const Issue = collection(
  "issues",
  {
    title: text(),
    status: choice(["triage", "todo", "done"]),
    unread: flag(true),
    updatedAt: number(),
  },
  {
    indexes: {
      byStatus: ["status"],
    },
  },
);

const Comment = collection(
  "comments",
  {
    issueId: text(),
    body: text(),
    createdAt: number(),
  },
  {
    indexes: {
      byIssue: ["issueId"],
    },
  },
);

const sync = defineSync({
  collections: { issues: Issue, comments: Comment },
  presence: {
    cursors: true,
    state: {
      name: text("Anonymous"),
      color: choice(["accent", "info", "warning", "success", "danger"]),
      typingIn: optional(text()),
    },
  },
  mutators: {
    createIssue: {
      input: { id: text(), title: text(), status: choice(["triage", "todo", "done"]) },
      run: (tx, { id, title, status }, { now }) => {
        tx.issues.put({ id, title, status, unread: false, updatedAt: now });
      },
    },
    updateStatus: {
      input: { id: text(), status: choice(["triage", "todo", "done"]) },
      coalesceKey: ({ id }) => id,
      run: (tx, { id, status }, { now }) => {
        tx.issues.patch(id, { status, updatedAt: now });
      },
    },
    renameIssue: {
      input: { id: text(), title: text() },
      coalesceKey: ({ id }) => id,
      run: (tx, { id, title }, { now }) => {
        tx.issues.patch(id, { title, updatedAt: now });
      },
    },
    addComment: {
      input: { id: text(), issueId: text(), body: text() },
      run: (tx, { id, issueId, body }, { now }) => {
        if (!tx.issues.get(issueId)) throw new Error("Issue not found");
        tx.comments.put({ id, issueId, body, createdAt: now });
      },
    },
    deleteIssue: {
      input: { id: text() },
      run: (tx, { id }) => {
        tx.issues.delete(id);
        for (const c of tx.comments.by("byIssue", id)) tx.comments.delete(c.id);
      },
    },
  },
});

describe("SyncSchema, SyncStore, and PresenceStore", () => {
  test("schema hash is deterministic and rejects invalid indexes or reserved keys", () => {
    expect(sync.schemaHash).toMatch(/^[0-9a-f]{16}$/);
    expect(deterministicUid(1766480000000, 42, 0)).toBe(deterministicUid(1766480000000, 42, 0));
    expect(deterministicUid(1766480000000, 42, 0)).not.toBe(deterministicUid(1766480000000, 42, 1));
    expect(() => collection("bad", { a: text() }, { indexes: { bad: ["missing" as any] } })).toThrow("unknown field");
    expect(() => defineSync({ collections: { sync: Issue } as any, mutators: {} })).toThrow("reserved");
  });

  test("optimistic overlay, secondary indexes, zero-flicker confirmation, and reference identity", () => {
    const store = new SyncStore(sync, { clientGroupId: "cg1", clientId: "c1" });
    const db = store.collectionsView();

    // Bootstrap pull with 2 issues
    store.applyPullResponse(
      {
        cookie: 1,
        lastMutationIds: {},
        patch: [
          { op: "put", collection: "issues", value: { id: "i1", title: "Alpha", status: "triage", unread: true, updatedAt: 100 } },
          { op: "put", collection: "issues", value: { id: "i2", title: "Beta", status: "todo", unread: false, updatedAt: 100 } },
        ],
      },
      100,
    );

    const betaBefore = db.issues.get("i2");
    expect(db.issues.count()).toBe(2);
    expect(db.issues.by("byStatus", "triage").map((r) => r.id)).toEqual(["i1"]);
    expect(db.issues.hasPending("i1")).toBe(false);

    // Optimistically move i1 from triage -> done
    const d1 = store.enqueue("updateStatus", { id: "i1", status: "done" }, 200);
    expect(d1.kind).toBe("enqueued");
    expect(d1.mutation.id).toBe(1);
    expect(db.issues.get("i1")?.status).toBe("done");
    expect(db.issues.hasPending("i1")).toBe(true);
    expect(db.issues.by("byStatus", "triage")).toEqual([]);
    expect(db.issues.by("byStatus", "done").map((r) => r.id)).toEqual(["i1"]);
    // Untouched row keeps exact reference identity (120 FPS row memoization)!
    expect(db.issues.get("i2")).toBe(betaBefore);

    // Push ack WITHOUT inline pull must NOT drop the optimistic overlay (zero flicker!).
    store.applyPushResponse({ lastMutationId: 1, results: [{ id: 1, status: "ok" }] }, 250);
    expect(db.issues.get("i1")?.status).toBe("done");
    expect(db.issues.hasPending("i1")).toBe(true);

    // Concurrent remote edit to i1's title arrives in pull BEFORE mutation 1 is confirmed -> rebase merges BOTH!
    store.applyPullResponse(
      {
        cookie: 2,
        lastMutationIds: { c1: 0 },
        patch: [{ op: "patch", collection: "issues", id: "i1", fields: { title: "Alpha Renamed Remotely" } }],
      },
      260,
    );
    expect(db.issues.get("i1")).toEqual({ id: "i1", title: "Alpha Renamed Remotely", status: "done", unread: true, updatedAt: 200 });
    expect(db.issues.hasPending("i1")).toBe(true);

    // Pull confirms mutation 1 -> outbox drains, pending flag clears, reference remains clean
    store.applyPullResponse(
      {
        cookie: 3,
        lastMutationIds: { c1: 1 },
        patch: [{ op: "put", collection: "issues", value: { id: "i1", title: "Alpha Renamed Remotely", status: "done", unread: true, updatedAt: 200 } }],
      },
      300,
    );
    expect(store.pendingMutations()).toHaveLength(0);
    expect(db.issues.hasPending("i1")).toBe(false);
    expect(db.issues.get("i1")?.status).toBe("done");
    expect(db.issues.get("i2")).toBe(betaBefore);
  });

  test("coalesces consecutive unsent mutations on coalesceKey, freezes in-flight ones", () => {
    const store = new SyncStore(sync, { clientGroupId: "cg1", clientId: "c1" });
    store.applyPullResponse(
      { cookie: 1, lastMutationIds: {}, patch: [{ op: "put", collection: "issues", value: { id: "i1", title: "V0", status: "triage", unread: true, updatedAt: 1 } }] },
      1,
    );

    const a = store.enqueue("renameIssue", { id: "i1", title: "V1" }, 10);
    const b = store.enqueue("renameIssue", { id: "i1", title: "V2" }, 20);
    expect(a.kind).toBe("enqueued");
    expect(b.kind).toBe("coalesced");
    expect(b.mutation.id).toBe(a.mutation.id);
    expect(store.outbox).toHaveLength(1);
    expect(store.collectionsView().issues.get("i1")?.title).toBe("V2");

    // Once in-flight, next mutation appends a fresh id instead of mutating the in-flight payload.
    store.markInFlight([a.mutation.id]);
    const c = store.enqueue("renameIssue", { id: "i1", title: "V3" }, 30);
    expect(c.kind).toBe("enqueued");
    expect(c.mutation.id).toBe(2);
    expect(store.outbox).toHaveLength(2);
    expect(store.collectionsView().issues.get("i1")?.title).toBe("V3");
  });

  test("permanent rejection rolls back only the rejected optimistic edit without blocking later mutations", () => {
    const store = new SyncStore(sync, { clientGroupId: "cg1", clientId: "c1" });
    const db = store.collectionsView();
    store.applyPullResponse(
      {
        cookie: 1,
        lastMutationIds: {},
        patch: [
          { op: "put", collection: "issues", value: { id: "i1", title: "One", status: "triage", unread: true, updatedAt: 1 } },
          { op: "put", collection: "issues", value: { id: "i2", title: "Two", status: "triage", unread: true, updatedAt: 1 } },
        ],
      },
      1,
    );

    store.enqueue("updateStatus", { id: "i1", status: "done" }, 10); // id 1 -> will be rejected
    store.enqueue("updateStatus", { id: "i2", status: "todo" }, 20); // id 2 -> will succeed
    expect(db.issues.get("i1")?.status).toBe("done");
    expect(db.issues.get("i2")?.status).toBe("todo");

    const { rejected } = store.applyPushResponse(
      {
        lastMutationId: 2,
        results: [
          { id: 1, status: "rejected", code: "forbidden", error: "Locked by admin" },
          { id: 2, status: "ok" },
        ],
      },
      50,
    );
    expect(rejected).toHaveLength(1);
    expect(rejected[0]).toMatchObject({ mutationId: 1, code: "forbidden", error: "Locked by admin" });
    // i1 rolled back immediately; i2 remains optimistically "todo"!
    expect(db.issues.get("i1")?.status).toBe("triage");
    expect(db.issues.get("i2")?.status).toBe("todo");
    expect(store.status().rejections).toHaveLength(1);
    expect(store.dismissRejection(1)).toBe(true);
    expect(store.status().rejections).toHaveLength(0);
  });

  test("atomic action transaction rolls back optimistic mutations on throw", () => {
    const store = new SyncStore(sync, { clientGroupId: "cg1", clientId: "c1" });
    store.beginTransaction();
    store.enqueue("createIssue", { id: "i99", title: "Temp", status: "triage" }, 10);
    expect(store.collectionsView().issues.has("i99")).toBe(true);
    store.rollbackTransaction();
    expect(store.collectionsView().issues.has("i99")).toBe(false);
    expect(store.outbox).toHaveLength(0);
  });

  test("PresenceStore filters out-of-order seqs and separates cursor vs state versions", () => {
    const p = new PresenceStore(sync.presence.state, "alice");
    const sv0 = p.stateVersion;
    const cv0 = p.cursorVersion;

    // Peer joins with name + cursor
    const r1 = p.applyRemoteUpdate("bob", 1, { x: 100, y: 200 }, { name: "Bob", color: "info" }, 1000);
    expect(r1).toEqual({ applied: true, stateChanged: true, cursorChanged: true });
    expect(p.stateVersion).toBeGreaterThan(sv0);

    // Cursor-only move must NOT bump stateVersion (avoids full view relayout at 120 FPS!)
    const sv1 = p.stateVersion;
    const cv1 = p.cursorVersion;
    const r2 = p.applyRemoteUpdate("bob", 2, { x: 150, y: 220 }, undefined, 1016);
    expect(r2).toEqual({ applied: true, stateChanged: false, cursorChanged: true });
    expect(p.stateVersion).toBe(sv1);
    expect(p.cursorVersion).toBeGreaterThan(cv1);

    // Stale seq=1 dropped
    const r3 = p.applyRemoteUpdate("bob", 1, { x: 0, y: 0 }, undefined, 1020);
    expect(r3.applied).toBe(false);
    expect(p.view().peers[0]?.cursor).toEqual({ x: 150, y: 220 });

    // Leave removes peer immediately
    expect(p.applyRemoteLeave("bob")).toBe(true);
    expect(p.view().peers).toHaveLength(0);
  });
});
