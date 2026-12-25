// What happens between the client and the server when something goes wrong: a full outbox, a mutator that throws, a
// connection that breaks, and presence that not everyone may see.
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { PROTOCOL_VERSION, type PullResponse, type PushResponse } from "@doomed/protocol/sync";
import {
  createDurableObjectSyncAdapter,
  createSyncServer,
  memorySyncBackend,
  type DurableObjectStateLike,
  type DurableObjectWebSocketLike,
  type SyncServer,
  type SyncServerOptions,
} from "@doomed/sync/server";
import { SyncStore } from "@doomed/sync/store";
import { SyncTransport } from "@doomed/sync/transport";
import type { SyncEvent } from "@doomed/window/messages";
import { Database } from "bun:sqlite";
import { collection, defineSync, number, text } from "../src";

const schema = defineSync({
  collections: { items: collection("items", { n: number(0) }) },
  presence: { cursors: true, state: { name: text("") } },
  mutators: {
    add: { input: { id: text(), n: number(0) }, run: (tx, input) => tx.items.put(input) },
  },
});
type Options = SyncServerOptions<typeof schema>;

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const clean of cleanups.splice(0).toReversed()) await clean();
});

async function until(isTrue: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (isTrue()) return;
    await Bun.sleep(10);
  }
  throw new Error(`Never happened: ${what}`);
}

function serve(options: Options = {}, answer = (server: SyncServer<any>, request: Request, srv: any): Response | Promise<Response> => server.fetch(request, srv)) {
  const server = createSyncServer(schema, { backend: memorySyncBackend(), ...options });
  const paths: string[] = [];
  const http = Bun.serve({
    port: 0,
    websocket: server.websocket,
    fetch(request, srv) {
      paths.push(new URL(request.url).pathname.replace("/sync/", ""));
      return answer(server, request, srv);
    },
  });
  cleanups.push(() => http.stop(true));
  return { server, paths, url: `http://localhost:${http.port}/sync`, count: (path: string) => paths.filter((p) => p === path).length };
}

/** A client as in the window's process: a store with a transport. */
function connect(url: string, { scopes = null, name, token, clientId, heartbeatMs }: { scopes?: Record<string, unknown> | null; name?: string; token?: string; clientId?: string; heartbeatMs?: number } = {}) {
  const store = new SyncStore(schema, { clientId });
  const events: SyncEvent[] = [];
  const auth = token ? { load: () => ({ token }), save() {} } : undefined;
  const transport = new SyncTransport(
    (event) => {
      events.push(event);
      if (event.type === "pulled") store.applyPullResponse(event.response, 1);
      if (event.type === "pushed") store.applyPushResponse(event.response, 1);
    },
    auth,
    { heartbeatMs },
  );
  cleanups.push(() => transport.close());
  const presence = name === undefined ? undefined : { cursor: null, state: { name } };
  transport.handle({ type: "configure", url, schemaHash: schema.schemaHash, clientGroupId: store.clientGroupId, clientId: store.clientId, cookie: null, scopes, hasPresence: true, presence });
  return {
    store,
    transport,
    events,
    add(from: number, to: number) {
      for (let n = from; n <= to; n++) store.enqueue("add", { id: `i${n}`, n }, 1);
    },
    push: () => transport.handle({ type: "push", mutations: store.pendingMutations(), cookie: store.cookie, scopes }),
    names: () => {
      const names = new Map<string, string>();
      for (const event of events) {
        if (event.type === "presence:snapshot") {
          names.clear();
          for (const peer of event.peers) names.set(peer.clientId, peer.state.name);
        } else if (event.type === "presence:update" && event.state) names.set(event.clientId, event.state.name);
        else if (event.type === "presence:leave") names.delete(event.clientId);
      }
      return [...names.values()].sort();
    },
  };
}

const request = (path: string, body: unknown, token?: string) =>
  new Request(`http://localhost/sync/${path}`, { method: "POST", body: JSON.stringify(body), headers: token ? { authorization: `Bearer ${token}` } : {} });
const pullBody = (id: number) => ({ protocolVersion: PROTOCOL_VERSION, schemaHash: schema.schemaHash, clientGroupId: `cg${id}`, clientId: `cl${id}`, cookie: null, scopes: null });
const mutations = (...ids: number[]) => ids.map((id) => ({ id, name: "add", input: { id: `i${id}`, n: id }, timestamp: 1 }));
const pushBody = (...ids: number[]) => ({ ...pullBody(1), mutations: mutations(...ids) });

describe("many offline edits", () => {
  test("more than one request can hold all reach the server, in order", async () => {
    const { server, url, count } = serve();
    const client = connect(url);
    client.add(1, 1_201);
    client.push();
    await until(() => client.store.outbox.length === 0, "all are sent");
    expect(server.data.items!.map((row) => row.n)).toEqual(Array.from({ length: 1_201 }, (_, i) => i + 1));
    expect(count("push")).toBe(3);
  });

  test("a server with a lower limit gets smaller requests", async () => {
    const { server, url } = serve({ maxMutationsPerPush: 20 });
    const client = connect(url);
    client.add(1, 90);
    client.push();
    await until(() => client.store.outbox.length === 0, "all are sent");
    expect(server.data.items).toHaveLength(90);
  });
});

describe("a mutator that throws something else than reject()", () => {
  const silence = () => {
    const spy = spyOn(console, "error").mockImplementation(() => {});
    cleanups.push(() => spy.mockRestore());
    return spy;
  };
  const failsFor = (n: number): Options["mutators"] => ({
    add: (tx, input) => {
      if (input.n === n) throw new Error("Out of stock");
      tx.items.put(input);
    },
  });

  test("is tried again, then rejected, and the edits after it go through", async () => {
    const log = silence();
    const { server, url } = serve({ mutators: failsFor(2), maxMutationAttempts: 3 });
    const client = connect(url);
    client.add(1, 3);
    client.push();
    await until(() => client.store.pendingMutations().length === 0, "nothing waits anymore");
    expect(server.data.items!.map((row) => row.n)).toEqual([1, 3]);
    expect(client.store.rejections).toMatchObject([{ mutationId: 2, code: "failed", error: "Out of stock" }]);
    expect(log).toHaveBeenCalledTimes(1);
  });

  test("is rejected on the fifth try, unless someone sets another number", async () => {
    silence();
    const server = createSyncServer(schema, { backend: memorySyncBackend(), mutators: failsFor(1) });
    const statuses: number[] = [];
    for (let i = 0; i < 5; i++) statuses.push((await server.fetch(request("push", pushBody(1)))).status);
    expect(statuses).toEqual([500, 500, 500, 500, 200]);
  });

  test("the answer says which edits before it went through", async () => {
    const server = createSyncServer(schema, { backend: memorySyncBackend(), mutators: failsFor(2) });
    const answer = (await (await server.fetch(request("push", pushBody(1, 2, 3)))).json()) as PushResponse;
    expect(answer).toMatchObject({ lastMutationId: 1, results: [{ id: 1, status: "ok" }] });
  });

  test("an outage of the database rejects nothing", async () => {
    let isDown = true;
    const backend = memorySyncBackend();
    const { putRecord } = backend;
    backend.putRecord = (...args) => {
      if (isDown) throw new Error("disk I/O error");
      putRecord.apply(backend, args);
    };
    const server = createSyncServer(schema, { backend });
    for (let i = 0; i < 12; i++) expect((await server.fetch(request("push", pushBody(1)))).status).toBe(500);
    isDown = false;
    const answer = (await (await server.fetch(request("push", pushBody(1)))).json()) as PushResponse;
    expect(answer.results).toEqual([{ id: 1, status: "ok" }]);
  });
});

describe("the live connection", () => {
  test("without WebSocket, another scope means one new connection", async () => {
    const { url, count } = serve({}, (server, req, srv) => (req.url.endsWith("/live") ? new Response(null, { status: 404 }) : server.fetch(req, srv)));
    const client = connect(url, { scopes: { room: "a" } });
    await until(() => count("stream") === 1, "the first connection");
    client.transport.handle({ type: "scopes", scopes: { room: "b" }, cookie: null });
    await Bun.sleep(1_200);
    expect(count("stream")).toBe(2);
  });

  test("closes when the server fails to handle a message, and the client connects again", async () => {
    const spy = spyOn(console, "error").mockImplementation(() => {});
    cleanups.push(() => spy.mockRestore());
    let left = 1;
    const { server, url, count } = serve({
      authenticate: async (req, token) => {
        if (!req.headers.get("upgrade")) return { actor: "ann" };
        if (left-- > 0) throw new Error("The login service is down");
        return token ? { actor: "ann" } : null;
      },
    });
    const client = connect(url, { token: "t", name: "ann" });
    await until(() => count("live") === 2, "the second connection");
    await until(() => client.events.some((event) => event.type === "presence:snapshot"), "it joined");
    const before = count("pull");
    server.push(pushBody(1) as any, { actor: "ann" });
    await until(() => count("pull") > before && client.store.collectionsView().items.all().length === 1, "live changes");
  });

  test("is made again when the server says nothing anymore", async () => {
    let opened = 0;
    const http = Bun.serve({
      port: 0,
      websocket: { open: () => void opened++, message() {} },
      fetch: (req, srv) => (srv.upgrade(req) ? undefined : Response.json({ cookie: 1, lastMutationIds: {}, patch: [] })),
    });
    cleanups.push(() => http.stop(true));
    connect(`http://localhost:${http.port}/sync`, { heartbeatMs: 30 });
    await until(() => opened >= 2, "a second connection");
  });

  test("stays when the server answers", async () => {
    const { url, count } = serve();
    connect(url, { heartbeatMs: 30 });
    await Bun.sleep(300);
    expect(count("live")).toBe(1);
  });
});

test("a new token that comes after sign-out isn't kept", async () => {
  const refreshed = Promise.withResolvers<void>();
  let asked = false;
  const { url } = serve({ authenticate: () => null }, async (server, req, srv) => {
    if (!req.url.endsWith("/refresh")) return server.fetch(req, srv);
    asked = true;
    await refreshed.promise;
    return Response.json({ token: "new", refreshToken: "r2" });
  });
  let saved: unknown = { token: "old", refreshToken: "r" };
  const transport = new SyncTransport(() => {}, { load: () => saved as any, save: (credentials) => void (saved = credentials) });
  cleanups.push(() => transport.close());
  transport.handle({ type: "configure", url, schemaHash: schema.schemaHash, clientGroupId: "cg", clientId: "cl", cookie: null, scopes: null, hasPresence: false, authRefreshPath: "/refresh" });
  await until(() => asked, "it asks for a new token");
  transport.handle({ type: "auth", credentials: null });
  refreshed.resolve();
  await Bun.sleep(50);
  expect(saved).toBeNull();
});

describe("presence after a reconnect", () => {
  async function join(url: string, clientId: string, name: string) {
    const ws = new WebSocket(`${url.replace("http", "ws")}/live`);
    const frames: any[] = [];
    ws.onmessage = ({ data }) => void frames.push(JSON.parse(String(data)));
    await new Promise((resolve) => (ws.onopen = resolve));
    ws.send(JSON.stringify({ type: "join", clientGroupId: `cg_${clientId}`, clientId, scopes: null, presence: { cursor: null, state: { name } } }));
    await until(() => frames.length > 0, "the snapshot");
    return { ws, frames };
  }

  test("people stay when their old connection closes after the new one opened", async () => {
    const { server, url } = serve();
    const bob = connect(url, { name: "bob" });
    const old = await join(url, "cl_ann", "ann");
    const now = await join(url, "cl_ann", "ann");
    await until(() => bob.names().length === 1, "bob sees ann");
    old.ws.close();
    await Bun.sleep(60);
    expect(bob.names()).toEqual(["ann"]);
    const names = () => server.getPresenceSnapshot("default").map((peer) => peer.state.name);
    expect(names()).toContain("ann");
    now.ws.close();
    await until(() => bob.names().length === 0, "ann leaves");
  });

  test("also without WebSocket", async () => {
    const { server, url } = serve();
    const bob = connect(url, { name: "bob" });
    const open = async () => {
      const abort = new AbortController();
      cleanups.push(() => abort.abort());
      const res = await fetch(`${url}/stream?clientId=cl_ann`, { signal: abort.signal });
      await res.body!.getReader().read();
      return abort;
    };
    const old = await open();
    await fetch(`${url}/presence`, { method: "POST", body: JSON.stringify({ clientId: "cl_ann", seq: 1, scopes: null, state: { name: "ann" } }) });
    const now = await open();
    await until(() => bob.names().length === 1, "bob sees ann");
    old.abort();
    await Bun.sleep(60);
    expect(bob.names()).toEqual(["ann"]);
    expect(server.getPresenceSnapshot("default").map((peer) => peer.state.name)).toContain("ann");
    now.abort();
    await until(() => bob.names().length === 0, "ann leaves");
  });
});

/** Ann may join room 1, and Bob may not. */
const guarded: Options = {
  authenticate: (_request, token) => (token ? { actor: token } : null),
  scopeFilter: () => true,
  canJoin: (scopes, actor) => scopes?.room !== 1 || actor === "ann",
};

describe("who may see and send presence", () => {
  test("someone who may not join sees no one, is seen by no one, and still gets rows live", async () => {
    const { url } = serve(guarded);
    const ann = connect(url, { token: "ann", name: "ann", scopes: { room: 1 } });
    await until(() => ann.events.some((event) => event.type === "presence:snapshot"), "ann is connected");
    const bob = connect(url, { token: "bob", name: "bob", scopes: { room: 1 } });
    await until(() => bob.events.some((event) => event.type === "presence:snapshot"), "bob is connected");
    ann.transport.handle({ type: "presence", seq: 5, cursor: { x: 1, y: 1 }, state: { name: "ann here" } });
    bob.transport.handle({ type: "presence", seq: 5, cursor: { x: 2, y: 2 }, state: { name: "bob here" } });
    await Bun.sleep(80);
    expect(bob.names()).toEqual([]);
    expect(ann.names()).toEqual([]);

    ann.add(1, 1);
    ann.push();
    await until(() => bob.store.collectionsView().items.all().length === 1, "bob gets the row");
  });

  test("the same without WebSocket", async () => {
    const { url } = serve(guarded);
    const scopes = { room: 1 };
    const post = (token: string) =>
      fetch(`${url}/presence`, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ clientId: `cl_${token}`, seq: 1, scopes, state: { name: token } }) });
    expect((await post("ann")).status).toBe(200);
    expect((await post("bob")).status).toBe(403);
    const first = async (token: string) => {
      const abort = new AbortController();
      cleanups.push(() => abort.abort());
      const res = await fetch(`${url}/stream?clientId=cl_${token}2&scopes=${encodeURIComponent(JSON.stringify(scopes))}`, { signal: abort.signal, headers: { authorization: `Bearer ${token}` } });
      return new TextDecoder().decode((await res.body!.getReader().read()).value);
    };
    expect(await first("ann")).toContain('"name":"ann"');
    expect(await first("bob")).toContain('"peers":[]');
  });

  test("a server that checks rows but not presence doesn't start", () => {
    const { canJoin: _, ...without } = guarded;
    expect(() => createSyncServer(schema, { ...without, backend: memorySyncBackend() })).toThrow("canJoin");
    const plain = defineSync({ collections: { items: collection("items", { n: number(0) }) }, mutators: {} });
    expect(() => createSyncServer(plain, { authenticate: without.authenticate, scopeFilter: () => true, backend: memorySyncBackend() })).not.toThrow();
  });
});

describe("in a Durable Object", () => {
  function durable(options: Omit<Options, "backend" | "enableBackgroundTimers" | "onPoke"> = {}) {
    const db = new Database(":memory:");
    cleanups.push(() => db.close());
    const sockets = new Set<DurableObjectWebSocketLike>();
    const ctx: DurableObjectStateLike = {
      storage: {
        sql: {
          exec(query: string, ...bindings: any[]) {
            const rows = db.query(query).all(...bindings) as any[];
            return { toArray: () => rows };
          },
        },
        transactionSync: (run) => db.transaction(run)(),
      },
      acceptWebSocket: (ws) => void sockets.add(ws),
      getWebSockets: () => [...sockets],
    };
    let made: any;
    const adapter = createDurableObjectSyncAdapter(schema, ctx, {
      ...options,
      createWebSocketPair: () => {
        let attachment: unknown = null;
        const ws = {
          sent: [] as any[],
          closed: undefined as number | undefined,
          send: (message: any) => void ws.sent.push(JSON.parse(String(message))),
          close(code?: number) {
            ws.closed = code;
          },
          serializeAttachment: (value: unknown) => void (attachment = structuredClone(value)),
          deserializeAttachment: () => structuredClone(attachment),
          readyState: 1,
        };
        made = ws;
        return [ws, ws];
      },
    });
    return {
      async open(clientId: string, token = "", scopes: unknown = null) {
        await adapter.fetch(new Request("http://localhost/sync/live", { headers: { upgrade: "websocket" } })).catch(() => {});
        const ws = made;
        if (token) await adapter.webSocketMessage(ws, JSON.stringify({ type: "auth", token }));
        await adapter.webSocketMessage(ws, JSON.stringify({ type: "join", clientGroupId: `cg_${clientId}`, clientId, scopes, presence: { cursor: null, state: { name: clientId } } }));
        return ws;
      },
      close(ws: any) {
        ws.readyState = 3;
        sockets.delete(ws);
        adapter.webSocketClose(ws, 1000);
      },
    };
  }
  const frames = (ws: any, type: string) => ws.sent.filter((frame: any) => frame.type === type);

  test("people stay when their old connection closes after the new one opened", async () => {
    const { open, close } = durable();
    const bob = await open("bob");
    const old = await open("ann");
    const now = await open("ann");
    close(old);
    expect(frames(bob, "presence:leave")).toEqual([]);
    close(now);
    expect(frames(bob, "presence:leave")).toHaveLength(1);
  });

  test("canJoin decides who may see and send presence", async () => {
    const { open } = durable(guarded);
    const ann = await open("a", "ann", { room: 1 });
    const bob = await open("b", "bob", { room: 1 });
    const other = await open("c", "ann", { room: 1 });
    expect(frames(other, "presence:snapshot")[0].peers.map((peer: any) => peer.clientId)).toEqual(["a"]);
    expect(frames(bob, "presence:snapshot")).toEqual([{ type: "presence:snapshot", peers: [] }]);
    expect(frames(bob, "presence:update")).toEqual([]);
    expect(frames(ann, "presence:update").map((frame: any) => frame.clientId)).toEqual(["c"]);
  });

  test("closes a connection when it fails to handle a message", async () => {
    const spy = spyOn(console, "error").mockImplementation(() => {});
    cleanups.push(() => spy.mockRestore());
    const { open } = durable({
      authenticate: (_request, token) => {
        if (token) throw new Error("The login service is down");
        return { actor: "ann" };
      },
    });
    expect((await open("a", "ann")).closed).toBe(1011);
  });
});

test("the limit for first pulls counts those that arrive together", async () => {
  const server = createSyncServer(schema, { backend: memorySyncBackend(), maxConcurrentBootstraps: 1 });
  const answers = await Promise.all(Array.from({ length: 50 }, (_, i) => server.fetch(request("pull", pullBody(i)))));
  expect(answers.filter(({ status }) => status === 200)).toHaveLength(1);
  expect(answers.filter(({ status }) => status === 503)).toHaveLength(49);
  await Bun.sleep(5);
  const later = await server.fetch(request("pull", pullBody(99)));
  expect(later.status).toBe(200);
  expect(((await later.json()) as PullResponse).lastMutationIds).toBeDefined();
});
