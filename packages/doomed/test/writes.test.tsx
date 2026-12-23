// The status of writes, and writes that wait: for others in their queue, or for the last call.
import { expect, test } from "bun:test";
import { app, feature, list, number, Press, record, text, type App } from "../src";
import { Engine } from "../src/ui/engine";
import { Simulation, type TestServer } from "../src/ui/simulation";

const only = (...features: App["features"]): App => app({ title: "Test", features, view: () => null });

function run(definition: App, handle: TestServer["handle"] = () => ({ status: 200, body: null }), from?: any) {
  let seed = 0;
  return new Simulation(definition, { data: {}, handle }, { seed: () => ++seed }, from);
}

const Shop = feature("shop", {
  state: { cart: list(number()), log: list(text()) },
  writes: {
    save: {
      input: { cart: list(number()) },
      request: ({ cart }) => ({ post: "/save", body: { cart } }),
      queue: "cart",
      wait: 1_000,
      done: (s, { input }) => void s.log.push(`saved ${input.cart}`),
      failed: (s, { error }) => void s.log.push(`not saved: ${error}`),
    },
    order: {
      input: { cart: list(number()) },
      result: record({ order: number() }),
      request: ({ cart }) => ({ post: "/order", body: { cart } }),
      queue: "cart",
      done: (s, { result }, { ignore }) => {
        s.cart = [];
        s.log.push(`order ${result.order}`);
        ignore("save");
      },
    },
    ping: { request: () => ({ post: "/ping" }) },
  },
  actions: {
    add: {
      input: { item: number() },
      run: (s, { item }, { writes }) => {
        s.cart.push(item);
        writes.save({ cart: [...s.cart] });
      },
    },
    saveNow: { run: (s, _, { writes }) => writes.save({ cart: [...s.cart] }, { wait: 0 }) },
    // Reads the status, which also tests its type.
    order: { run: (s, _, { writes, data }) => { if (!data.order.running) writes.order({ cart: [...s.cart] }); } },
    ping: { run: (_s, _, { writes }) => writes.ping() },
    fail: { run: (_s, _, { writes }) => { writes.save({ cart: [] }); throw new Error("No"); } },
  },
  view: (_s, a, { order }) => <Press label={order.result ? `Order ${order.result.order}` : "Order"} disabled={order.running} onPress={() => a.order()} />,
});

const server = () => {
  const sent: string[] = [];
  const handle: TestServer["handle"] = (_method, path, _query, body) => {
    sent.push(`${path} ${body.cart ?? ""}`.trim());
    return { status: 200, body: path === "/order" ? { order: 7 } : null };
  };
  return { sent, handle };
};
const statusOf = (engine: Engine, write: string) => engine.data(Shop)[write];
const IDLE = { running: false, sent: false, error: null, result: null };

test("a write has a status, and the view shows it", () => {
  const { handle } = server();
  const shop = run(only(Shop), handle);
  const view = () => { shop.engine.app.view = () => <Shop />; return shop.screen()[0]!.props; };
  expect(statusOf(shop.engine, "order")).toEqual(IDLE);
  expect(view()).toMatchObject({ label: "Order", disabled: false });
  shop.act("shop.order", {});
  expect(statusOf(shop.engine, "order")).toEqual({ ...IDLE, running: true, sent: true });
  expect(view()).toMatchObject({ disabled: true });
  // It's running, so this does nothing.
  shop.act("shop.order", {});
  expect(shop.engine.pending.length).toBe(1);
  shop.settle();
  expect(statusOf(shop.engine, "order")).toEqual({ ...IDLE, result: { order: 7 } });
  expect(view()).toMatchObject({ label: "Order 7", disabled: false });
});

test("the error stays until the write is tried again", () => {
  const shop = run(only(Shop), server().handle);
  shop.failing.set("shop.order", "Sold out");
  shop.act("shop.order", {});
  shop.settle();
  expect(statusOf(shop.engine, "order")).toEqual({ ...IDLE, error: "Sold out" });
  shop.act("shop.order", {});
  expect(statusOf(shop.engine, "order")).toEqual({ ...IDLE, running: true, sent: true });
});

test("with `wait`, only the last call is sent, that long after it", () => {
  const { sent, handle } = server();
  const shop = run(only(Shop), handle);
  shop.act("shop.add", { item: 1 });
  expect(statusOf(shop.engine, "save")).toEqual({ ...IDLE, running: true });
  shop.wait(800);
  shop.act("shop.add", { item: 2 });
  shop.wait(800);
  expect(sent).toEqual([]);
  shop.wait(200);
  expect(sent).toEqual(["/save 1,2"]);
  shop.wait(5_000);
  expect(sent.length).toBe(1);
});

test("a call can send at once, instead of the one that waits", () => {
  const { sent, handle } = server();
  const shop = run(only(Shop), handle);
  shop.act("shop.add", { item: 1 });
  shop.act("shop.saveNow", {});
  shop.settle();
  shop.wait(5_000);
  expect(sent).toEqual(["/save 1"]);
});

test("writes in a queue are sent one at a time, in order, also after a failure", () => {
  const { sent, handle } = server();
  const shop = run(only(Shop), handle);
  shop.held.add("shop.save");
  shop.failing.set("shop.save", "Down");
  shop.act("shop.add", { item: 1 });
  shop.wait(1_000);
  shop.act("shop.order", {});
  shop.act("shop.ping", {});
  // The order waits. Ping is in no queue.
  expect(shop.engine.pending.map(({ name }) => name)).toEqual(["shop.save", "shop.ping"]);
  expect(statusOf(shop.engine, "order")).toEqual({ ...IDLE, running: true });
  shop.release("shop.save");
  expect(sent).toEqual(["/ping", "/order 1"]);
  expect(shop.engine.state.shop.log).toEqual(["not saved: Down", "order 7"]);
});

test("`ignore` also stops a write that wasn't sent yet, and clears its status", () => {
  const { sent, handle } = server();
  const shop = run(only(Shop), handle);
  shop.act("shop.add", { item: 1 });
  shop.act("shop.order", {});
  shop.settle();
  shop.wait(5_000);
  expect(sent).toEqual(["/order 1"]);
  expect(statusOf(shop.engine, "save")).toEqual(IDLE);
});

test("an action that throws starts no wait", () => {
  const shop = run(only(Shop), server().handle);
  shop.act("shop.fail", {});
  expect(statusOf(shop.engine, "save")).toEqual(IDLE);
  expect(shop.engine.timers()).toEqual([]);
});

test("an update and a relaunch keep statuses and what wasn't sent, and nothing is sent twice", () => {
  for (const kind of ["snapshot", "saved"] as const) {
    const { sent, handle } = server();
    const before = run(only(Shop), handle);
    before.held.add("shop.save");
    before.act("shop.order", {});
    before.settle();
    before.act("shop.add", { item: 1 });
    before.act("shop.saveNow", {});
    before.act("shop.add", { item: 2 });
    before.act("shop.order", {});

    const from = JSON.parse(JSON.stringify(kind === "snapshot" ? before.engine.snapshot() : before.engine.saved()));
    const after = run(only(Shop), handle, from);
    expect(after.engine.pending.map(({ name }) => name)).toEqual(["shop.save"]);
    expect(statusOf(after.engine, "order")).toMatchObject({ running: true, sent: false });
    sent.length = 0;
    if (kind === "saved") after.engine.unanswered.forEach((reply) => after.apply(reply));
    after.settle();
    after.wait(5_000);
    expect(sent).toEqual(kind === "saved" ? ["/order 1,2"] : ["/save 1", "/order 1,2"]);
    expect(statusOf(after.engine, "order")).toEqual({ ...IDLE, result: { order: 7 } });
  }
});

test("a replay gives the same state, statuses and requests", () => {
  const shop = run(only(Shop), server().handle);
  shop.act("shop.add", { item: 1 });
  shop.wait(1_000);
  shop.act("shop.add", { item: 2 });
  shop.act("shop.order", {});
  shop.settle();
  const again = new Engine(only(Shop));
  for (const { entry } of shop.engine.log) again.apply(entry);
  expect(again.snapshot()).toEqual(shop.engine.snapshot());
  expect(again.log.map(({ started }) => started)).toEqual(shop.engine.log.map(({ started }) => started));
});

test("a read and a write can't have the same name, because both are in `data`", () => {
  const Twice = feature("twice", {
    state: {},
    reads: { cart: { value: text(), request: () => null } },
    writes: { cart: { request: () => ({ post: "/" }) } },
    actions: {},
    view: () => null,
  });
  expect(() => run(only(Twice))).toThrow('twice has a read and a write named "cart"');
});
