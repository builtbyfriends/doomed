/** @jsxImportSource doomed */
import { describe, expect, test } from "bun:test";
import type { SyncEvent } from "@doomed/window/messages";
import { app, choice, collection, defineSync, feature, number, text } from "../src";
import { createSyncServer, memorySyncBackend } from "@doomed/sync/server";
import { SyncTransport } from "@doomed/sync/transport";
import { loadTextMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { Canvas, Press, Stack } from "@doomed/ui/feature";
import { Surface } from "@doomed/ui/surface";

const Note = collection("notes", { body: text(), updatedAt: number() });
const sync = defineSync({
  collections: { notes: Note },
  presence: {
    cursors: true,
    state: {
      name: text("Anon"),
      color: choice(["accent", "info", "warning", "success", "danger"]),
    },
  },
  mutators: {
    saveNote: {
      input: { id: text(), body: text() },
      run: (tx, { id, body }, { now }) => {
        tx.notes.put({ id, body, updatedAt: now });
      },
    },
  },
});

async function waitUntil(pred: () => boolean, timeoutMs = 3_000): Promise<void> {
  const end = performance.now() + timeoutMs;
  while (!pred()) {
    if (performance.now() > end) throw new Error("Timed out waiting for sync condition");
    await Bun.sleep(10);
  }
}

describe("SyncTransport (WebSocket, SSE Fallback, Auth Refresh) & 120 FPS CursorOverlay", () => {
  test("two real SyncTransports sync durable mutations and live cursors over WebSocket", async () => {
    const srv = createSyncServer(sync, {
      backend: memorySyncBackend({ seed: { notes: [{ id: "n1", body: "Hello", updatedAt: 1 }] } }),
    });
    const http = Bun.serve({ port: 0, fetch: (req, s) => srv.fetch(req, s), websocket: srv.websocket });
    const eventsA: SyncEvent[] = [];
    const eventsB: SyncEvent[] = [];
    const tA = new SyncTransport((e) => eventsA.push(e));
    const tB = new SyncTransport((e) => eventsB.push(e));
    try {
      const url = `${http.url}sync`;
      tA.handle({
        type: "configure",
        url,
        schemaHash: sync.schemaHash,
        clientGroupId: "cgA",
        clientId: "clA",
        cookie: null,
        scopes: null,
        presence: { cursor: null, state: { name: "Alice", color: "accent" } },
        hasPresence: true,
      });
      tB.handle({
        type: "configure",
        url,
        schemaHash: sync.schemaHash,
        clientGroupId: "cgB",
        clientId: "clB",
        cookie: null,
        scopes: null,
        presence: { cursor: null, state: { name: "Bob", color: "info" } },
        hasPresence: true,
      });

      await waitUntil(() => eventsA.some((e) => e.type === "pulled") && eventsB.some((e) => e.type === "pulled"));

      // Bob sends a live 60 Hz cursor frame over WebSocket -> Alice receives it immediately!
      tB.handle({ type: "presence", seq: 2, cursor: { x: 256, y: 128, pressed: true } });
      await waitUntil(() => eventsA.some((e) => e.type === "presence:update" && e.clientId === "clB" && e.cursor?.x === 256));

      // Alice pushes a durable mutation -> Bob gets a WS poke and pulls the new note automatically!
      tA.handle({
        type: "push",
        mutations: [{ id: 1, name: "saveNote", input: { id: "n2", body: "Live sync!" }, timestamp: 200 }],
        cookie: { version: 1 },
        scopes: null,
      });
      await waitUntil(() =>
        eventsB.some(
          (e) => e.type === "pulled" && e.response.patch.some((op) => op.op === "put" && op.value.id === "n2" && op.value.body === "Live sync!"),
        ),
      );

      // Bob closes -> Alice receives instant `presence:leave`!
      tB.close();
      await waitUntil(() => eventsA.some((e) => e.type === "presence:leave" && e.clientId === "clB"));
    } finally {
      tA.close();
      tB.close();
      http.stop(true);
      srv.stop();
    }
  });

  test("automatically falls back to SSE + POST /sync/presence when server does not support WebSocket upgrade", async () => {
    const srv = createSyncServer(sync, {
      backend: memorySyncBackend({ seed: { notes: [{ id: "n1", body: "SSE", updatedAt: 1 }] } }),
    });
    // Intentionally pass NO `websocket` option so `/sync/live` cannot upgrade -> forces SSE + POST fallback!
    const http = Bun.serve({ port: 0, fetch: (req) => srv.fetch(req) });
    const eventsA: SyncEvent[] = [];
    const eventsB: SyncEvent[] = [];
    const tA = new SyncTransport((e) => eventsA.push(e));
    const tB = new SyncTransport((e) => eventsB.push(e));
    try {
      const url = `${http.url}sync`;
      tA.handle({
        type: "configure",
        url,
        schemaHash: sync.schemaHash,
        clientGroupId: "cgA",
        clientId: "clA",
        cookie: null,
        scopes: null,
        hasPresence: true,
      });
      tB.handle({
        type: "configure",
        url,
        schemaHash: sync.schemaHash,
        clientGroupId: "cgB",
        clientId: "clB",
        cookie: null,
        scopes: null,
        hasPresence: true,
      });

      await waitUntil(() => eventsA.some((e) => e.type === "presence:snapshot") && eventsB.some((e) => e.type === "presence:snapshot"));

      // Bob posts cursor over HTTP fallback -> Alice receives it over SSE!
      tB.handle({ type: "presence", seq: 2, cursor: { x: 88, y: 99 }, state: { name: "Bob", color: "success" } });
      await waitUntil(() => eventsA.some((e) => e.type === "presence:update" && e.clientId === "clB" && e.cursor?.x === 88));
    } finally {
      tA.close();
      tB.close();
      http.stop(true);
      srv.stop();
    }
  });

  test("handles 401 auth expiry with single-flight token refresh and retries transparently", async () => {
    let validToken = "fresh_token";
    let refreshCalls = 0;
    const srv = createSyncServer(sync, {
      backend: memorySyncBackend({ seed: { notes: [{ id: "n1", body: "Protected", updatedAt: 1 }] } }),
      authenticate: (_req, token) => (token === validToken ? { actor: "alice" } : null),
    });
    const http = Bun.serve({
      port: 0,
      async fetch(req, s) {
        if (new URL(req.url).pathname === "/auth/refresh") {
          refreshCalls++;
          return Response.json({ token: validToken, refreshToken: "r2" });
        }
        return srv.fetch(req, s);
      },
      websocket: srv.websocket,
    });

    const events: SyncEvent[] = [];
    let savedAuth: any = { token: "expired_token", refreshToken: "r1" };
    const transport = new SyncTransport((e) => events.push(e), {
      load: () => savedAuth,
      save: (c) => {
        savedAuth = c;
      },
    });
    try {
      transport.handle({
        type: "configure",
        url: `${http.url}sync`,
        schemaHash: sync.schemaHash,
        clientGroupId: "cg1",
        clientId: "cl1",
        cookie: null,
        scopes: null,
        authRefreshPath: "/auth/refresh",
        hasPresence: false,
      });
      await waitUntil(() => events.some((e) => e.type === "pulled" && e.response.patch.some((op) => op.op === "put" && op.value.body === "Protected")));
      expect(refreshCalls).toBe(1);
      expect(savedAuth.token).toBe("fresh_token");
    } finally {
      transport.close();
      http.stop(true);
      srv.stop();
    }
  });

  test("CursorOverlay interpolates smoothly at 120 FPS, auto-sleeps when settled, projects anchors/Canvas, and repaints with zero JSX re-renders", async () => {
    const metrics = await loadTextMetrics();
    let renderCalls = 0;
    let lastShapesCount = 0;
    const captured: any[] = [];

    const BoardF = feature("b", {
      state: {},
      actions: {},
      view: () => (
        <Stack label="Board">
          <Press label="Approve" onPress={() => {}} />
          <Canvas label="Whiteboard" width={200} height={150} shapes={[]} />
        </Stack>
      ),
    });
    const engine = new Engine(app({ title: "T", features: [BoardF], view: () => <BoardF /> }));

    const surface = new Surface({
      metrics,
      width: 600,
      height: 400,
      render: () => {
        renderCalls++;
        return engine.render(() => {});
      },
      draw: (shapes) => {
        lastShapesCount = shapes.length;
      },
      copy: () => {},
      onPointer: (c) => captured.push(c),
      cursorThrottleMs: 16,
    });

    surface.draw();
    expect(renderCalls).toBe(1);
    const baseCount = lastShapesCount;

    // Local hover over Canvas emits Canvas-local coordinates without re-rendering JSX!
    surface.handle({ type: "pointer", x: 60, y: 120 });
    expect(renderCalls).toBe(1);
    expect(captured.length).toBeGreaterThanOrEqual(1);
    expect(captured[0].x).toBe(60);

    // Remote peer cursor appears & moves -> Surface syncs overlay & steps 120 FPS spring with ZERO extra render() calls!
    surface.syncPeers([
      { clientId: "bob", seq: 1, cursor: { x: 50, y: 50 }, state: { name: "Bob", color: "info" }, updatedAt: 100 },
    ]);
    expect(renderCalls).toBe(1);
    expect(lastShapesCount).toBeGreaterThan(baseCount); // cursor arrow + name pill shapes added!

    surface.syncPeers([
      { clientId: "bob", seq: 2, cursor: { x: 250, y: 180, pressed: true }, state: { name: "Bob", color: "info" }, updatedAt: 120 },
    ]);
    expect(surface.cursorsMoving).toBe(true);
    let now = 1000;
    for (let i = 0; i < 60 && surface.cursorsMoving; i++) {
      now += 8.33; // 120 Hz frames
      surface.stepCursors(now);
    }
    expect(surface.cursorsMoving).toBe(false); // auto-sleeps at 0% idle CPU!
    expect(renderCalls).toBe(1); // STILL zero JSX re-renders!
    surface.close();
  });
});
