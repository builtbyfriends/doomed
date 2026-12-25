/** @jsxImportSource doomed */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  app,
  choice,
  collection,
  defineSync,
  feature,
  flag,
  Input,
  number,
  optional,
  Press,
  Stack,
  Text,
  text,
} from "../src";
import { createSyncServer, memorySyncBackend, reject, sqliteSyncBackend } from "@doomed/sync/server";
import { AppTest } from "@doomed/ui/test";
import { Engine } from "@doomed/ui/engine";

const Issue = collection(
  "issues",
  {
    title: text(),
    status: choice(["triage", "todo", "done"]),
    unread: flag(true),
    updatedAt: number(),
  },
  { indexes: { byStatus: ["status"] } },
);

const Comment = collection(
  "comments",
  {
    issueId: text(),
    body: text(),
    createdAt: number(),
  },
  { indexes: { byIssue: ["issueId"] } },
);

const sync = defineSync({
  collections: { issues: Issue, comments: Comment },
  presence: {
    cursors: true,
    state: {
      name: text("User"),
      color: choice(["accent", "info", "warning", "success", "danger"]),
      typingIn: optional(text()),
    },
  },
  mutators: {
    createIssue: {
      input: { id: text(), title: text() },
      run: (tx, { id, title }, { now }) => {
        tx.issues.put({ id, title, status: "triage", unread: false, updatedAt: now });
      },
    },
    setStatus: {
      input: { id: text(), status: choice(["triage", "todo", "done"]) },
      coalesceKey: ({ id }) => id,
      run: (tx, { id, status }, { now }) => {
        tx.issues.patch(id, { status, updatedAt: now });
      },
    },
    addComment: {
      input: { id: text(), issueId: text(), body: text() },
      run: (tx, { id, issueId, body }, { now }) => {
        if (!tx.issues.get(issueId)) throw new Error("Issue missing");
        tx.comments.put({ id, issueId, body, createdAt: now });
      },
    },
  },
});

const Board = feature("board", {
  sync,
  state: {
    selectedId: text("i1"),
    draft: text(),
    lastRejectedDraft: text(),
  },
  actions: {
    select: {
      input: { id: text() },
      run: (s, { id }) => {
        s.selectedId = id;
      },
    },
    typeDraft: {
      input: { value: text() },
      run: (s, { value }, { presence }) => {
        s.draft = value;
        presence.set({ typingIn: value ? s.selectedId : null });
      },
    },
    sendComment: {
      run: (s, _, { uid, mutate, presence }) => {
        const body = s.draft.trim();
        if (!body) return;
        mutate.addComment({ id: uid(), issueId: s.selectedId, body });
        s.draft = "";
        presence.set({ typingIn: null });
      },
    },
    markDone: {
      input: { id: text() },
      run: (_s, { id }, { mutate }) => {
        mutate.setStatus({ id, status: "done" });
      },
    },
    addAndFail: {
      run: (s, _, { uid, mutate }) => {
        s.draft = "will rollback";
        mutate.createIssue({ id: uid(), title: "Should not exist" });
        throw new Error("Boom");
      },
    },
    dismissRejection: {
      input: { mutationId: number() },
      run: (_s, { mutationId }, { sync: syncCtrl }) => syncCtrl.dismissRejection(mutationId),
    },
  },
  onRejected: (s, rejection) => {
    if (rejection.name === "addComment") {
      s.draft = rejection.input.body;
      s.lastRejectedDraft = rejection.error;
    }
  },
  checks: {
    "Every comment references an existing issue": (_s, db) => db.comments.all().every((c) => db.issues.has(c.issueId)),
  },
  view: (s, a, db) => {
    const issues = db.issues.all();
    const comments = db.comments.by("byIssue", s.selectedId);
    const typers = db.presence.peers.filter((p) => p.state.typingIn === s.selectedId);
    return (
      <Stack>
        <Text>{`Status: ${db.sync.status} (${db.sync.pendingCount} pending)`}</Text>
        {issues.map((i) => (
          <Stack key={i.id} direction="row">
            <Press label={`Issue ${i.title}`} onPress={() => a.select({ id: i.id })} />
            <Text>{`${i.title} [${i.status}]${db.issues.hasPending(i.id) ? "*" : ""}`}</Text>
          </Stack>
        ))}
        <Press label="Mark Done" onPress={() => a.markDone({ id: s.selectedId })} />
        <Input label="Reply" value={s.draft} onChange={(value) => a.typeDraft({ value })} onSubmit={() => a.sendComment()} />
        <Press label="Send" onPress={() => a.sendComment()} />
        {comments.map((c) => (
          <Text key={c.id}>{c.body}</Text>
        ))}
        {typers.map((p) => (
          <Text key={p.clientId}>{`${p.state.name} is typing...`}</Text>
        ))}
        {s.lastRejectedDraft && <Text role="alert">{s.lastRejectedDraft}</Text>}
      </Stack>
    );
  },
});

const AppDef = app({ title: "Board", sync, features: [Board], view: () => <Board /> });

const seed = {
  issues: [{ id: "i1", title: "Ship sync", status: "triage", unread: true, updatedAt: 100 }],
  comments: [],
};

describe("Doomed Sync Engine end-to-end", () => {
  test("offline edits survive relaunch, converge with concurrent peer, and sync live cursors", () => {
    const server = createSyncServer(sync, { backend: memorySyncBackend({ seed }) });
    const alice = new AppTest(AppDef, server, { initialPresence: { name: "Alice", color: "accent" } });
    const bob = alice.client({ name: "Bob", color: "info" });

    // Bob moves his cursor and starts typing -> Alice sees cursor & typing indicator live!
    bob.movePointer(320, 140);
    expect(alice.db.presence.peers).toHaveLength(1);
    expect(alice.db.presence.peers[0]?.cursor).toEqual({ x: 320, y: 140 });
    bob.type("Reply", "Working on it");
    alice.sees("Bob is typing...");

    // Alice goes offline -> Bob immediately sees Alice leave, Alice makes offline edits & relaunches!
    alice.offline();
    expect(bob.db.presence.peers).toHaveLength(0);
    alice.press("Mark Done");
    alice.type("Reply", "Ship it!");
    alice.press("Send");
    alice.sees("Ship sync [done]*");
    alice.sees("Ship it!");
    alice.sees("Status: offline (2 pending)");

    // Quit & reopen while still offline -> outbox & optimistic UI survive!
    alice.relaunch();
    alice.sees("Ship sync [done]*");
    alice.sees("Ship it!");
    alice.sees("Status: offline (2 pending)");

    // Meanwhile Bob submits his own comment online
    bob.press("Send");
    bob.sees("Working on it");

    // Alice comes back online -> pushes her 2 mutations, pulls Bob's comment, rebases cleanly!
    alice.online();
    alice.sees("Ship sync [done]");
    alice.sees("Ship it!");
    alice.sees("Working on it");
    expect(alice.db.sync.pendingCount).toBe(0);

    // Bob pulls -> exact convergence across both clients!
    bob.pull();
    bob.sees("Ship sync [done]");
    bob.sees("Ship it!");
    alice.equal(alice.db.issues.all(), bob.db.issues.all());
    alice.equal(alice.db.comments.all(), bob.db.comments.all());

    // Bob disconnects -> instant peer cursor cleanup
    bob.disconnect();
    expect(alice.db.presence.peers).toHaveLength(0);
    server.stop();
  });

  test("server permanent rejection rolls back optimistic comment and invokes onRejected to restore draft", () => {
    const server = createSyncServer(sync, {
      backend: memorySyncBackend({ seed }),
      mutators: {
        addComment: (tx, input, ctx) => {
          if (input.body.includes("spam")) throw reject("forbidden", "Spam is blocked");
          sync.mutators.addComment.run(tx, input, ctx);
        },
      },
    });
    const t = new AppTest(AppDef, server);
    t.pauseSync();
    t.type("Reply", "buy spam now");
    t.press("Send");
    // Optimistically shown immediately
    t.sees("buy spam now");
    expect(t.db.comments.count()).toBe(1);

    // Push hits server -> rejected -> comment disappears, draft restored, alert shown!
    t.flushSync();
    expect(t.db.comments.count()).toBe(0);
    t.sees("Spam is blocked");
    expect(t.db.sync.rejections).toHaveLength(1);
    server.stop();
  });

  test("throwing action rolls back both feature state and optimistic mutations atomically", () => {
    const engine = new Engine(AppDef);
    const out = engine.apply({ type: "action", name: "board.addAndFail", input: {}, by: "person", at: 1000, seed: 7 });
    expect(out.error).toContain("Boom (state unchanged)");
    expect(engine.state.board.draft).toBe("");
    expect(engine.db().issues.count()).toBe(0);
    expect(engine.pendingCount).toBe(0);
  });

  test("sqliteSyncBackend persists confirmed records & client watermarks across restarts and serves HTTP + WebSocket", async () => {
    const dir = mkdtempSync(join(tmpdir(), "doomed-sync-srv-"));
    const dbPath = join(dir, "server.db");
    try {
      const s1 = createSyncServer(sync, { backend: sqliteSyncBackend(dbPath, { seed }) });
      const httpServer = Bun.serve({
        port: 0,
        fetch: (req, srv) => s1.fetch(req, srv),
        websocket: s1.websocket,
      });
      try {
        // Test HTTP POST /sync/push with inline pull
        const pushRes = await fetch(`${httpServer.url}sync/push`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            protocolVersion: 1,
            schemaHash: sync.schemaHash,
            clientGroupId: "cg_http",
            clientId: "cl_http",
            cookie: null,
            scopes: null,
            mutations: [{ id: 1, name: "createIssue", input: { id: "i_new", title: "SQLite Issue" }, timestamp: 500 }],
          }),
        });
        expect(pushRes.status).toBe(200);
        const pushBody = (await pushRes.json()) as any;
        expect(pushBody.lastMutationId).toBe(1);
        expect(pushBody.pull.patch.some((op: any) => op.op === "put" && op.value.id === "i_new")).toBe(true);

        // Test idempotent retry of mutation #1
        const retryRes = await fetch(`${httpServer.url}sync/push`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            protocolVersion: 1,
            schemaHash: sync.schemaHash,
            clientGroupId: "cg_http",
            clientId: "cl_http",
            mutations: [{ id: 1, name: "createIssue", input: { id: "i_new", title: "SQLite Issue" }, timestamp: 500 }],
          }),
        });
        expect(((await retryRes.json()) as any).lastMutationId).toBe(1);

        // Test live WebSocket presence between two real sockets!
        const wsUrl = httpServer.url.toString().replace(/^http/, "ws") + "sync/live";
        const wsA = new WebSocket(wsUrl);
        const wsB = new WebSocket(wsUrl);
        const receivedByA: any[] = [];
        await Promise.all([
          new Promise<void>((r) => wsA.addEventListener("open", () => r(), { once: true })),
          new Promise<void>((r) => wsB.addEventListener("open", () => r(), { once: true })),
        ]);
        wsA.addEventListener("message", (e) => receivedByA.push(JSON.parse(String(e.data))));
        wsA.send(JSON.stringify({ type: "join", clientGroupId: "gA", clientId: "cA", scopes: null, presence: { state: { name: "A", color: "accent" } } }));
        wsB.send(JSON.stringify({ type: "join", clientGroupId: "gB", clientId: "cB", scopes: null, presence: { state: { name: "B", color: "info" } } }));
        await Bun.sleep(20);
        wsB.send(JSON.stringify({ type: "presence", seq: 2, cursor: { x: 420, y: 180 } }));
        await Bun.sleep(30);
        expect(receivedByA.some((f) => f.type === "presence:update" && f.clientId === "cB" && f.cursor?.x === 420)).toBe(true);
        wsB.close();
        await Bun.sleep(30);
        expect(receivedByA.some((f) => f.type === "presence:leave" && f.clientId === "cB")).toBe(true);
        wsA.close();
      } finally {
        httpServer.stop(true);
        s1.stop();
      }

      // Reopen SQLite backend from disk and verify durability!
      const s2 = createSyncServer(sync, { backend: sqliteSyncBackend(dbPath) });
      try {
        expect(s2.backend.getRecord("issues", "i_new")?.title).toBe("SQLite Issue");
        expect(s2.backend.getLastMutationId("cl_http")).toBe(1);
      } finally {
        s2.stop();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
