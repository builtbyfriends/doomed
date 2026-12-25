/** @jsxImportSource doomed */
// Two browser tabs of one app: they share the saved data and the login, and one of them has the connection.
import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { SyncStorage } from "@doomed/sync/storage";
import { createSyncServer, memorySyncBackend, reject } from "@doomed/sync/server";
import { OpfsSqliteSyncStorage } from "@doomed/sync/storage/idb";
import { mountWebApp } from "@doomed/web";
import { app, collection, defineSync, feature, list, Stack, text, Text } from "../src";
import { createBrowserEnv } from "./browser-env";

const schema = defineSync({
  collections: { items: collection("items", { title: text() }) },
  mutators: { add: { input: { id: text(), title: text() }, run: (tx, input) => tx.items.put(input) } },
});

const Items = feature("items", {
  sync: schema,
  state: { refused: list(text()) },
  actions: {
    add: { input: { id: text(), title: text() }, run: (_s, input, { mutate }) => void mutate.add(input) },
    signIn: { input: { token: text() }, run: (_s, { token }, { sync }) => sync.setAuth({ token }) },
    signOut: { run: (_s, _in, { sync }) => sync.signOut() },
    switchUser: {
      input: { token: text() },
      run: (_s, { token }, { sync }) => {
        sync.signOut();
        sync.setAuth({ token });
      },
    },
  },
  onRejected: (s, { error }) => void s.refused.push(error),
  view: (_s, _a, db) => <Stack>{db.items.all().map(({ id, title }) => <Text key={id}>{title}</Text>)}</Stack>,
});
const definition = app({ title: "Tabs", features: [Items], view: () => <Items /> });

async function until(isTrue: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (isTrue()) return;
    await Bun.sleep(10);
  }
  throw new Error(`Never happened: ${what}`);
}

/** What the page has in every browser and Bun doesn't, for as many tabs as a test opens. */
function createProfile() {
  const kept = { BroadcastChannel: globalThis.BroadcastChannel, localStorage: (globalThis as any).localStorage, navigator: globalThis.navigator };
  const channels = new Set<any>();
  const local = new Map<string, string>();
  Object.assign(globalThis, {
    BroadcastChannel: class {
      onmessage: ((event: { data: any }) => void) | null = null;
      constructor(readonly name: string) {
        channels.add(this);
      }
      postMessage(data: any) {
        const copy = structuredClone(data);
        for (const other of channels) if (other !== this && other.name === this.name) queueMicrotask(() => channels.has(other) && other.onmessage?.({ data: copy }));
      }
      close() {
        channels.delete(this);
      }
    },
    localStorage: {
      getItem: (key: string) => local.get(key) ?? null,
      setItem: (key: string, value: string) => void local.set(key, value),
      removeItem: (key: string) => void local.delete(key),
    },
    navigator: {},
  });
  const db = new Database(":memory:");
  /** The tab with an open transaction. The others wait for it, as with one file in a browser. */
  let writer: { isDone: Promise<void>; done(): void; tab: symbol } | undefined;
  const storage = (): SyncStorage => {
    const tab = Symbol("tab");
    return new OpfsSqliteSyncStorage({
      async exec(sql, params = []) {
        while (writer && writer.tab !== tab) await writer.isDone;
        if (sql.startsWith("BEGIN")) {
          const { promise, resolve } = Promise.withResolvers<void>();
          writer = { isDone: promise, done: resolve, tab };
        }
        if (params.length > 0) db.query(sql).run(...(params as any[]));
        else db.exec(sql);
        if (sql === "COMMIT" || sql === "ROLLBACK") {
          writer?.done();
          writer = undefined;
        }
      },
      async query(sql, params = []) {
        while (writer && writer.tab !== tab) await writer.isDone;
        return db.query(sql).all(...(params as any[])) as any[];
      },
    });
  };
  const envs: { restore(): void }[] = [];
  const closers: (() => void)[] = [];

  async function openTab(url: string) {
    const env = createBrowserEnv();
    envs.push(env);
    const unmount = mountWebApp(definition, { root: env.root, sync: { url }, storage: storage() });
    closers.push(unmount);
    const { engine: first } = (globalThis as any).__doomed;
    await until(() => (globalThis as any).__doomed.engine !== first, "the saved data is there");
    const { engine, agent } = (globalThis as any).__doomed;
    return {
      store: engine.syncStore,
      titles: (): string[] => engine.syncStore.collectionsView().items.all().map((row: any) => row.title).sort(),
      refused: (): string[] => engine.state.items.refused,
      act: (name: string, input: any = {}) => {
        const [{ ok, error }] = agent.act({ type: "action", name: `items.${name}`, input });
        if (!ok) throw new Error(error);
      },
      close: unmount,
    };
  }

  return {
    openTab,
    login: () => JSON.parse(local.get("doomed-auth:Tabs") ?? "null"),
    saved: () => ({
      titles: (db.query("SELECT data FROM _records").all() as any[]).map(({ data }) => JSON.parse(data).title),
      outbox: (db.query("SELECT id FROM _outbox").all() as any[]).length,
    }),
    close() {
      for (const close of closers) close();
      for (const env of envs.toReversed()) env.restore();
      Object.assign(globalThis, kept);
      db.close();
    },
  };
}

let profile: ReturnType<typeof createProfile>;
let http: ReturnType<typeof Bun.serve> | undefined;
beforeEach(() => void (profile = createProfile()));
afterEach(async () => {
  profile.close();
  await http?.stop(true);
  http = undefined;
});

/** Everyone sees only their own rows, whose titles start with their name. */
function serve(before: (request: Request) => Promise<void> | void = () => {}) {
  const seen: { path: string; token: string | undefined }[] = [];
  const server = createSyncServer(schema, {
    backend: memorySyncBackend({ seed: { items: [{ id: "a", title: "ann: hi" }, { id: "b", title: "bob: hi" }] } }),
    authenticate: (_request, token) => (token ? { actor: token } : null),
    scopeFilter: (_collection, row, _scopes, actor) => row.title.startsWith(`${actor}:`),
    mutators: {
      add: (tx, input) => {
        if (input.title.includes("refuse")) throw reject("no", input.title);
        tx.items.put(input);
      },
    },
  });
  http = Bun.serve({
    port: 0,
    websocket: server.websocket,
    async fetch(request, srv) {
      seen.push({ path: new URL(request.url).pathname, token: request.headers.get("authorization")?.slice(7) });
      const answer = await server.fetch(request, srv);
      await before(request);
      return answer;
    },
  });
  return { server, seen, url: `http://localhost:${http.port}/sync`, titles: () => (server.data.items ?? []).map((row) => row.title).sort() };
}

describe("edits from two tabs", () => {
  test("all reach the server, and none takes the place of another", async () => {
    const { url, titles } = serve();
    const first = await profile.openTab(url);
    first.act("signIn", { token: "ann" });
    await until(() => first.titles().length === 1, "the first pull");
    const second = await profile.openTab(url);

    first.act("add", { id: "1", title: "ann: from the first" });
    second.act("add", { id: "2", title: "ann: from the second" });
    first.act("add", { id: "3", title: "ann: from the first again" });
    second.act("add", { id: "4", title: "ann: from the second again" });

    const all = ["ann: from the first", "ann: from the first again", "ann: from the second", "ann: from the second again", "ann: hi"];
    await until(() => titles().length === 6, "the server has all");
    expect(titles()).toEqual([...all, "bob: hi"]);
    await until(() => first.store.outbox.length === 0 && second.store.outbox.length === 0, "both tabs know");
    expect(first.titles()).toEqual(all);
    expect(second.titles()).toEqual(all);
    await until(() => profile.saved().outbox === 0, "nothing is left to send");
  });

  test("that weren't sent yet are kept after both tabs close", async () => {
    let isDown = false;
    const { server } = serve();
    const url = `http://localhost:${http!.port}/sync`;
    http!.reload({
      websocket: server.websocket,
      fetch: (request: Request, srv: any) => (isDown ? new Response("down", { status: 503 }) : server.fetch(request, srv)),
    } as any);
    const first = await profile.openTab(url);
    first.act("signIn", { token: "ann" });
    await until(() => first.titles().length === 1, "the first pull");
    const second = await profile.openTab(url);
    isDown = true;
    first.act("add", { id: "1", title: "ann: one" });
    second.act("add", { id: "2", title: "ann: two" });
    await until(() => profile.saved().outbox === 2, "both are saved");
    first.close();
    second.close();
    isDown = false;

    const next = await profile.openTab(url);
    expect(next.titles()).toEqual(["ann: hi", "ann: one", "ann: two"]);
    await until(() => next.store.outbox.length === 0, "both are sent");
    expect(server.data.items).toHaveLength(4);
  });

  test("the tab that made a refused edit handles it, and no other", async () => {
    const { url } = serve();
    const first = await profile.openTab(url);
    first.act("signIn", { token: "ann" });
    await until(() => first.titles().length === 1, "the first pull");
    const second = await profile.openTab(url);
    second.act("add", { id: "1", title: "ann: refuse this" });
    await until(() => second.refused().length > 0, "the second tab hears of it");
    expect(second.refused()).toEqual(["ann: refuse this"]);
    expect(first.refused()).toEqual([]);
    expect(first.titles()).toEqual(["ann: hi"]);
    expect(second.titles()).toEqual(["ann: hi"]);
  });
});

describe("sign-out", () => {
  test("in the tab without the connection signs out all tabs", async () => {
    const { url, seen } = serve();
    const first = await profile.openTab(url);
    first.act("signIn", { token: "ann" });
    await until(() => first.titles().length === 1, "the first pull");
    const second = await profile.openTab(url);
    expect(second.titles()).toEqual(["ann: hi"]);

    second.act("signOut");
    await until(() => first.titles().length === 0, "the first tab hears of it");
    expect(profile.login()).toBeNull();
    const before = seen.length;
    first.act("add", { id: "9", title: "ann: too late" });
    await Bun.sleep(80);
    expect(seen.slice(before).filter(({ token }) => token)).toEqual([]);
    expect(profile.saved().titles).toEqual([]);
  });

  test("then someone else can sign in from the tab without the connection", async () => {
    const { url } = serve();
    const first = await profile.openTab(url);
    first.act("signIn", { token: "ann" });
    await until(() => first.titles().length === 1, "the first pull");
    const second = await profile.openTab(url);
    second.act("switchUser", { token: "bob" });
    await until(() => second.titles().includes("bob: hi"), "the rows of the next person");
    expect(second.titles()).toEqual(["bob: hi"]);
    expect(first.titles()).toEqual(["bob: hi"]);
    expect(profile.login()).toEqual({ token: "bob" });
    await until(() => profile.saved().titles.length > 0, "the rows are saved");
    expect(profile.saved().titles).toEqual(["bob: hi"]);
  });

  test("ignores an answer that was still on its way", async () => {
    let held: PromiseWithResolvers<void> | undefined;
    const { url, server } = serve((request) => (request.url.endsWith("/pull") ? held?.promise : undefined));
    const tab = await profile.openTab(url);
    tab.act("signIn", { token: "ann" });
    await until(() => tab.titles().length === 1, "the first pull");

    held = Promise.withResolvers();
    server.data = { items: [{ id: "a", title: "ann: secret" }] };
    await Bun.sleep(40);
    tab.act("signOut");
    held.resolve();
    await Bun.sleep(60);
    expect(tab.titles()).toEqual([]);
    expect(profile.saved().titles).toEqual([]);
  });
});
