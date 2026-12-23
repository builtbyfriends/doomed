// What app code can count on: state, reads, writes and timers, without a window.
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { app, choice, feature, flag, Input, list, number, optional, Press, record, text, type App } from "../src";
import { explore } from "../cli/agent/explore";
import { loadEntry } from "../cli/agent/load";
import { Engine, type Entry } from "../src/ui/engine";
import { readRecording, startRecording } from "../src/ui/recording";
import { Simulation, type TestServer } from "../src/ui/simulation";

const only = (...features: App["features"]): App => app({ title: "Test", features, view: () => null });

function run(definition: App, handle: TestServer["handle"] = () => ({ status: 200, body: null }), data: any = {}) {
  let seed = 0;
  return new Simulation(definition, { data, handle }, { seed: () => ++seed });
}

const Coupon = feature("coupon", {
  state: { percent: optional(number()), checked: number() },
  writes: {
    check: {
      input: { code: text() },
      result: record({ percent: number() }),
      latest: true,
      request: ({ code }) => ({ post: "/coupon", body: { code } }),
      done: (s, { result }) => {
        s.percent = result.percent;
        s.checked++;
      },
    },
  },
  actions: {
    apply: { input: { code: text() }, run: (s, { code }, { writes }) => writes.check({ code }) },
    clear: {
      run: (s, _, { ignore }) => {
        s.percent = null;
        ignore("check");
      },
    },
  },
  view: () => null,
});
const percentOf = (_method: string, _path: string, _query: unknown, body: any) => ({ status: 200, body: { percent: Number(body.code) } });

test("with `latest`, only the reply to the newest request counts", () => {
  const app = run(only(Coupon), percentOf);
  app.act("coupon.apply", { code: "10" });
  app.act("coupon.apply", { code: "50" });
  app.release("coupon.check", 1);
  app.settle();
  expect(app.engine.state.coupon).toEqual({ percent: 50, checked: 1 });
  expect(app.engine.log.at(-1)!.ignored ?? app.engine.log.at(-2)!.ignored).toBeDefined();
});

test("a reply that the app ignored doesn't come back", () => {
  const app = run(only(Coupon), percentOf);
  app.act("coupon.apply", { code: "10" });
  app.act("coupon.clear", {});
  app.settle();
  expect(app.engine.state.coupon).toEqual({ percent: null, checked: 0 });
  app.act("coupon.apply", { code: "20" });
  app.settle();
  expect(app.engine.state.coupon.percent).toBe(20);
});

const Orders = feature("orders", {
  state: {},
  reads: { orders: { value: list(number()), request: () => ({ get: "/orders" }) } },
  // Without any input, so that this also tests the types.
  actions: { reload: { run: (_s, _, { refresh }) => refresh("orders") } },
  view: () => null,
});

test("a feature can refresh the data of another, and run its actions", () => {
  const Shop = feature("shop", {
    uses: { Orders },
    state: {},
    writes: { buy: { request: () => ({ post: "/orders" }), done: (_s, _, { uses }) => uses.Orders.refresh("orders") } },
    actions: {
      buy: { run: (_s, _, { writes }) => writes.buy() },
      look: { run: (_s, _, { uses }) => uses.Orders.actions.reload() },
    },
    view: () => null,
  });
  const orders: number[] = [];
  const app = run(only(Orders, Shop), (method) => ({ status: 200, body: method === "POST" ? orders.push(orders.length + 1) : orders }));
  app.settle();
  app.act("shop.buy", {});
  app.settle();
  expect(app.engine.data(Orders).orders.value).toEqual([1]);
  orders.push(2);
  app.act("shop.look", {});
  app.settle();
  expect(app.engine.data(Orders).orders.value).toEqual([1, 2]);
});

const Products = feature("products", {
  state: {},
  reads: { products: { value: list(record({ name: text(), endsIn: optional(number()) })), request: () => ({ get: "/products" }) } },
  actions: {},
  view: () => null,
});

test("an optional field can be missing from a reply, and other fields can't", () => {
  const app = run(only(Products), () => ({ status: 200, body: [{ name: "Mug", other: 1 }, { name: "Pan", endsIn: 5 }] }));
  app.settle();
  expect(app.engine.data(Products).products.value).toEqual([{ name: "Mug", endsIn: null }, { name: "Pan", endsIn: 5 }]);

  const wrong = run(only(Products), () => ({ status: 200, body: [{ endsIn: 5 }] }));
  wrong.settle();
  expect(wrong.engine.data(Products).products).toMatchObject({ status: "failed", error: expect.stringContaining("products.products reply[0].name must be text") });
});

test("a timer keeps its time when nobody waits", () => {
  const Clock = feature("clock", {
    state: { ticks: number(), on: flag() },
    actions: { start: { run: (s) => { s.on = true; } } },
    timers: { tick: { every: (s) => (s.on ? 1_000 : null), run: (s) => { s.ticks++; } } },
    view: () => null,
  });
  const app = run(only(Clock));
  app.act("clock.start", {});
  app.wait(600);
  app.wait(600);
  expect(app.engine.state.clock.ticks).toBe(1);
});

test("an action that throws, or leaves a value that doesn't fit, changes nothing", () => {
  const Shop = feature("shop", {
    state: { count: number(), items: list(text()) },
    writes: { save: { request: () => ({ post: "/" }) } },
    actions: {
      fail: {
        run: (s, _, { writes }) => {
          s.count++;
          s.items.push("a");
          writes.save();
          throw new Error("No");
        },
      },
      wrong: { run: (s) => { s.count = NaN; } },
    },
    view: () => null,
  });
  const { engine, act } = run(only(Shop));
  act("shop.fail", {});
  act("shop.wrong", {});
  expect(engine.state.shop).toEqual({ count: 0, items: [] });
  expect(engine.pending).toEqual([]);
  expect(engine.log.map(({ error }) => error)).toEqual(["No (state unchanged)", expect.stringContaining("shop.count must be number")]);
});

test("the same entries always give the same state", () => {
  const Dice = feature("dice", {
    state: { rolls: list(number()), at: number() },
    actions: {
      roll: {
        run: (s, _, { random, now }) => {
          s.rolls.push(Math.floor(random() * 6) + 1);
          s.at = now;
        },
      },
    },
    view: () => null,
  });
  const app = run(only(Dice));
  for (let roll = 0; roll < 20; roll++) app.act("dice.roll", {});
  const again = new Engine(only(Dice));
  for (const { entry } of app.engine.log) again.apply(entry);
  expect(again.state).toEqual(app.engine.state);
  expect(new Set(again.state.dice.rolls).size).toBeGreaterThan(3);
});

test("the next version keeps the state that fits it, and the data and requests", () => {
  const old = feature("shop", {
    state: { query: text(), size: choice(["s", "m"]), cart: list(record({ id: text() })), gone: number(5) },
    reads: { products: { value: list(text()), request: () => ({ get: "/products" }) } },
    writes: { save: { request: () => ({ post: "/save" }), done: () => {} } },
    actions: {
      change: {
        run: (s, _, { writes }) => {
          s.query = "pen";
          s.size = "m";
          s.cart.push({ id: "p1" });
          writes.save();
        },
      },
    },
    view: () => null,
  });
  const next = feature("shop", {
    state: { query: text(), size: choice(["l", "s"]), cart: list(record({ id: text(), quantity: number(1) })), saved: flag() },
    reads: { products: { value: list(text()), request: () => ({ get: "/products" }) } },
    writes: { save: { request: () => ({ post: "/save" }), done: (s) => { s.saved = true; } } },
    actions: {},
    view: () => null,
  });
  const app = run(only(old), () => ({ status: 200, body: ["Pen"] }));
  app.settle();
  app.act("shop.change", {});

  const engine = new Engine(only(next), app.engine.snapshot());
  expect(engine.state.shop).toEqual({ query: "pen", size: "l", cart: [{ id: "p1", quantity: 1 }], saved: false });
  expect(engine.data(next).products.value).toEqual(["Pen"]);
  // Only the write, because the products are still there.
  expect(engine.pending.map(({ name }) => name)).toEqual(["shop.save"]);
  engine.apply({ type: "reply", id: engine.pending[0]!.id, ok: true, value: null, at: 0, seed: 1 });
  expect(engine.state.shop.saved).toBe(true);
});

test("random use types values that the server has, and finds the shortest way to a failed check", async () => {
  const Codes = feature("codes", {
    state: { typed: text(), found: flag() },
    actions: {
      type: { input: { code: text() }, run: (s, { code }) => { s.typed = code; } },
      use: { run: (s) => { s.found ||= s.typed === "SAVE10"; } },
      other: { run: () => {} },
    },
    checks: { "The code isn't found": (s) => !s.found },
    view: (s, a) => [
      <Input label="Code" value={s.typed} onChange={(code) => a.type({ code })} />,
      <Press label="Use" onPress={() => a.use()} />,
      <Press label="Other" onPress={() => a.other()} />,
    ],
  });
  const definition = app({ title: "Codes", features: [Codes], view: () => <Codes /> });
  const createServer = () => ({ data: { codes: { SAVE10: 10 } }, handle: () => ({ status: 200, body: null }) });
  const result = await explore({ app: definition, createServer, directory: "" }, 300);
  expect(result?.found.problem).toBe("Check failed: codes: The code isn't found");
  expect(result?.found.steps).toEqual([
    { kind: "use", type: "Input", label: "Code", value: "SAVE10" },
    { kind: "use", type: "Press", label: "Use" },
  ]);
});

test("random use in other threads finds the same as in one", async () => {
  const loaded = await loadEntry(join(import.meta.dir, "fixtures", "rare-problem.tsx"));
  const alone = await explore(loaded, 300, Infinity);
  expect(alone!.run).toBeGreaterThan(10);
  expect(await explore(loaded, 300, 0)).toEqual(alone);
  expect(await explore(loaded, alone!.run - 1, 0)).toBeUndefined();
});

test("a thread of random use that can't load the app is an error", async () => {
  const loaded = await loadEntry(join(import.meta.dir, "fixtures", "rare-problem.tsx"));
  await expect(explore({ ...loaded, entry: join(import.meta.dir, "missing.tsx") }, 300, 0)).rejects.toThrow("missing.tsx");
});

test("an object that moves to another list isn't shared, and one that stays in its list isn't copied", () => {
  const Item = record({ count: number() });
  const Lists = feature("lists", {
    state: { items: list(Item), others: list(Item) },
    actions: {
      fill: { run: (s) => { s.items = [{ count: 1 }, { count: 2 }, { count: 3 }]; } },
      drop: { run: (s) => { s.items = s.items.filter(({ count }) => count !== 1); s.items[0]!.count = 20; } },
      twice: { run: (s) => { s.items = [s.items[0]!, s.items[0]!]; s.items[1]!.count = 5; } },
      share: { run: (s) => { s.others = s.items.filter(({ count }) => count > 0); s.others[0]!.count = 7; } },
      fail: { run: (s) => { s.items = s.items.filter(({ count }) => count > 5); s.items[0]!.count = 9; throw new Error("No"); } },
    },
    view: () => null,
  });
  const { engine, act } = run(only(Lists));
  const counts = () => [engine.state.lists.items, engine.state.lists.others].map((items) => items.map(({ count }: any) => count));
  act("lists.fill", {});
  const last = engine.state.lists.items[2];
  act("lists.drop", {});
  expect(counts()).toEqual([[20, 3], []]);
  expect(engine.state.lists.items[1]).toBe(last);
  act("lists.fail", {});
  expect(counts()).toEqual([[20, 3], []]);
  act("lists.twice", {});
  expect(counts()).toEqual([[20, 5], []]);
  act("lists.share", {});
  expect(counts()).toEqual([[20, 5], [7, 5]]);
});

test("an app that runs for long keeps no steps in memory, and a recording of limited size that still replays", () => {
  const Clock = feature("clock", {
    state: { ticks: number(), rolls: list(number()) },
    actions: {},
    timers: { tick: { every: () => 100, run: (s, { random }) => { s.ticks++; s.rolls = [...s.rolls.slice(-4), random()]; } } },
    view: () => null,
  });
  const directory = mkdtempSync(join(tmpdir(), "doomed-recording-"));
  try {
    const path = join(directory, "recording.jsonl");
    const engine = new Engine(only(Clock), undefined, false);
    const record = startRecording(path, undefined, () => engine.snapshot(), 10_000);
    for (let seed = 1; seed <= 1_000; seed++) {
      const entry: Entry = { type: "timer", name: "clock.tick", at: seed * 100, seed };
      record(entry);
      expect(engine.apply(entry).number).toBe(seed);
    }
    expect(engine.log).toEqual([]);
    for (const file of [path, join(directory, "recording.previous.jsonl")]) expect(statSync(file).size).toBeLessThan(11_000);
    const { from, entries } = readRecording(path);
    const again = new Engine(only(Clock), from);
    for (const entry of entries) again.apply(entry);
    expect(again.state.clock).toEqual(engine.state.clock);
    expect(again.state.clock.ticks).toBe(1_000);
  } finally {
    rmSync(directory, { recursive: true });
  }
});

test("buffered timer recordings flush immediately on actions and on close, and replay identically", () => {
  const Clock = feature("clock", {
    state: { ticks: number(), note: text() },
    actions: { mark: { input: { note: text() }, run: (s, { note }) => { s.note = note; } } },
    timers: { tick: { every: () => "frame", run: (s) => { s.ticks++; } } },
    view: () => null,
  });
  const directory = mkdtempSync(join(tmpdir(), "doomed-recording-buf-"));
  try {
    const path = join(directory, "recording.jsonl");
    const engine = new Engine(only(Clock), undefined, false);
    const record = startRecording(path, undefined, () => engine.snapshot(), 100_000, 500);
    for (let i = 1; i <= 5; i++) {
      const entry: Entry = { type: "timer", name: "clock.tick", at: i * 8, seed: i };
      record(entry);
      engine.apply(entry);
    }
    const action: Entry = { type: "action", name: "clock.mark", input: { note: "hi" }, by: "person", at: 48, seed: 6 };
    record(action);
    engine.apply(action);
    // An action flushes all preceding buffered timers immediately.
    expect(readRecording(path).entries).toHaveLength(6);

    const trailing: Entry = { type: "timer", name: "clock.tick", at: 56, seed: 7 };
    record(trailing);
    engine.apply(trailing);
    record.close();

    const { from, entries } = readRecording(path);
    expect(entries).toHaveLength(7);
    const again = new Engine(only(Clock), from);
    for (const entry of entries) again.apply(entry);
    expect(again.state.clock).toEqual({ ticks: 6, note: "hi" });
  } finally {
    rmSync(directory, { recursive: true });
  }
});
