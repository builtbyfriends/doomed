// What app code can count on: state, synced collections, mutators, timers, exploration, and recordings without a window.
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { explore } from "@doomed/cli/agent/explore";
import { loadEntry } from "@doomed/cli/agent/load";
import { app, choice, collection, defineSync, feature, flag, Input, list, number, optional, Press, record, text, type App } from "../src";
import { createSyncServer, memorySyncBackend } from "@doomed/sync/server";
import { Engine, type Entry } from "@doomed/ui/engine";
import { readRecording, startRecording } from "@doomed/ui/inspect/recording";
import { Simulation } from "@doomed/ui/inspect/simulation";

const only = (...features: App<any>["features"]): App<any> => app({ title: "Test", features, view: () => null });

function run(definition: App<any>, server?: ReturnType<typeof createSyncServer>) {
  let seed = 0;
  return new Simulation(definition, server, { seed: () => ++seed });
}

test("features can use other features' state and actions alongside shared sync collections", () => {
  const Order = collection("orders", { total: number() });
  const sync = defineSync({
    collections: { orders: Order },
    mutators: {
      placeOrder: {
        input: { id: text(), total: number() },
        run: (tx, { id, total }) => {
          tx.orders.put({ id, total });
        },
      },
    },
  });

  const Orders = feature("orders", {
    sync,
    state: { filter: text() },
    actions: {
      clearFilter: {
        run: (s) => {
          s.filter = "";
        },
      },
    },
    view: () => null,
  });

  const Shop = feature("shop", {
    sync,
    uses: { Orders },
    state: {},
    actions: {
      buy: {
        run: (_s, _, { uid, mutate, uses }) => {
          mutate.placeOrder({ id: uid(), total: 1250 });
          uses.Orders.actions.clearFilter();
        },
      },
    },
    view: () => null,
  });

  const appDef = app({ title: "Shop", sync, features: [Orders, Shop], view: () => null });
  const sim = run(appDef, createSyncServer(sync, { backend: memorySyncBackend() }));
  sim.settle();
  sim.act("shop.buy", {});
  sim.settle();
  expect(sim.engine.db().orders.count()).toBe(1);
  expect(sim.engine.db().orders.all()[0]?.total).toBe(1250);
});

test("optional fields in synced pull payloads normalize missing properties to null", () => {
  const Product = collection("products", { name: text(), endsIn: optional(number()) });
  const sync = defineSync({ collections: { products: Product }, mutators: {} });
  const Products = feature("products", { sync, state: {}, actions: {}, view: () => null });
  const appDef = app({ title: "P", sync, features: [Products], view: () => null });

  const engine = new Engine(appDef);
  engine.apply({
    type: "sync:pulled",
    response: {
      cookie: 1,
      lastMutationIds: {},
      patch: [
        { op: "put", collection: "products", value: { id: "p1", name: "Mug", extra: 99 } },
        { op: "put", collection: "products", value: { id: "p2", name: "Pan", endsIn: 5 } },
      ],
    },
    at: 10,
    seed: 1,
  });
  expect(engine.db().products.get("p1")).toEqual({ id: "p1", name: "Mug", endsIn: null });
  expect(engine.db().products.get("p2")).toEqual({ id: "p2", name: "Pan", endsIn: 5 });
});

test("a timer keeps its time when nobody waits", () => {
  const Clock = feature("clock", {
    state: { ticks: number(), on: flag() },
    actions: { start: { run: (s) => { s.on = true; } } },
    timers: { tick: { every: (s) => (s.on ? 1_000 : null), run: (s) => { s.ticks++; } } },
    view: () => null,
  });
  const sim = run(only(Clock));
  sim.act("clock.start", {});
  sim.wait(600);
  sim.wait(600);
  expect(sim.engine.state.clock.ticks).toBe(1);
});

test("an action that throws, or leaves a value that doesn't fit, changes nothing", () => {
  const Item = collection("items", { name: text() });
  const sync = defineSync({
    collections: { items: Item },
    mutators: {
      add: { input: { id: text(), name: text() }, run: (tx, { id, name }) => tx.items.put({ id, name }) },
    },
  });
  const Shop = feature("shop", {
    sync,
    state: { count: number(), items: list(text()) },
    actions: {
      fail: {
        run: (s, _, { uid, mutate }) => {
          s.count++;
          s.items.push("a");
          mutate.add({ id: uid(), name: "Ghost" });
          throw new Error("No");
        },
      },
      wrong: { run: (s) => { s.count = NaN; } },
    },
    view: () => null,
  });
  const { engine, act } = run(app({ title: "S", sync, features: [Shop], view: () => null }));
  act("shop.fail", {});
  act("shop.wrong", {});
  expect(engine.state.shop).toEqual({ count: 0, items: [] });
  expect(engine.pendingCount).toBe(0);
  expect(engine.db().items.count()).toBe(0);
  expect(engine.log.map(({ error }) => error)).toEqual(["No (state unchanged)", expect.stringContaining("shop.count must be number")]);
});

test("the same entries always give the same state and deterministic UIDs", () => {
  const Dice = feature("dice", {
    state: { rolls: list(number()), ids: list(text()), at: number() },
    actions: {
      roll: {
        run: (s, _, { random, uid, now }) => {
          s.rolls.push(Math.floor(random() * 6) + 1);
          s.ids.push(uid());
          s.at = now;
        },
      },
    },
    view: () => null,
  });
  const sim = run(only(Dice));
  for (let roll = 0; roll < 20; roll++) sim.act("dice.roll", {});
  const again = new Engine(only(Dice));
  for (const { entry } of sim.engine.log) again.apply(entry);
  expect(again.state).toEqual(sim.engine.state);
  expect(new Set(again.state.dice.rolls).size).toBeGreaterThan(3);
  expect(new Set(again.state.dice.ids).size).toBe(20);
});

test("the next version keeps the state and synced records/outbox that fit it", () => {
  const ProductOld = collection("products", { name: text() });
  const syncOld = defineSync({
    collections: { products: ProductOld },
    mutators: { save: { input: { id: text(), name: text() }, run: (tx, { id, name }) => tx.products.put({ id, name }) } },
  });
  const old = feature("shop", {
    sync: syncOld,
    state: { query: text(), size: choice(["s", "m"]), cart: list(record({ id: text() })), gone: number(5) },
    actions: {
      change: {
        run: (s, _, { mutate }) => {
          s.query = "pen";
          s.size = "m";
          s.cart.push({ id: "p1" });
          mutate.save({ id: "p2", name: "Mug" });
        },
      },
    },
    view: () => null,
  });

  const ProductNext = collection("products", { name: text(), stock: number(1) });
  const syncNext = defineSync({
    collections: { products: ProductNext },
    mutators: { save: { input: { id: text(), name: text() }, run: (tx, { id, name }) => tx.products.put({ id, name, stock: 1 }) } },
  });
  const next = feature("shop", {
    sync: syncNext,
    state: { query: text(), size: choice(["l", "s"]), cart: list(record({ id: text(), quantity: number(1) })), saved: flag() },
    actions: {},
    view: () => null,
  });

  const srv = createSyncServer(syncOld, { backend: memorySyncBackend({ seed: { products: [{ id: "p1", name: "Pen" }] } }) });
  const sim = new Simulation(app({ title: "S", sync: syncOld, features: [old], view: () => null }), srv, { seed: () => 1 }, undefined, { paused: true });
  sim.pull();
  sim.act("shop.change", {});

  const engine = new Engine(app({ title: "S", sync: syncNext, features: [next], view: () => null }), sim.engine.snapshot());
  expect(engine.state.shop).toEqual({ query: "pen", size: "l", cart: [{ id: "p1", quantity: 1 }], saved: false });
  expect(engine.db().products.get("p1")).toEqual({ id: "p1", name: "Pen", stock: 1 });
  expect(engine.db().products.get("p2")).toEqual({ id: "p2", name: "Mug", stock: 1 });
  expect(engine.pendingCount).toBe(1);
});

test("random use types values that the server has, and finds the shortest way to a failed check", async () => {
  const Code = collection("codes", { percent: number() });
  const sync = defineSync({ collections: { codes: Code }, mutators: {} });
  const Codes = feature("codes", {
    sync,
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
  const definition = app({ title: "Codes", sync, features: [Codes], view: () => <Codes /> });
  const createServer = () => createSyncServer(sync, { backend: memorySyncBackend({ seed: { codes: [{ id: "SAVE10", percent: 10 }] } }) });
  const result = await explore({ app: definition, createServer, directory: "" }, 300);
  expect(result?.found.problem).toBe("Check failed: codes: The code isn't found");
  expect(result?.found.steps).toEqual([
    { kind: "use", type: "Input", label: "Code", value: "SAVE10" },
    { kind: "use", type: "Press", label: "Use" },
  ]);
});

test("random use in other threads finds the same as in one", async () => {
  const loaded = await loadEntry(join(import.meta.dir, "fixtures", "rare-problem.tsx"));
  // Opt out of BFS (`maxStates: 0`) so this test specifically exercises multi-threaded swarm worker parity.
  const alone = await explore(loaded, 300, Infinity, { maxStates: 0 });
  expect(alone!.run).toBeGreaterThan(10);
  expect(await explore(loaded, 300, 0, { maxStates: 0 })).toEqual(alone);
  expect(await explore(loaded, alone!.run - 1, 0, { maxStates: 0 })).toBeUndefined();
});

test("a thread of random use that can't load the app is an error", async () => {
  const loaded = await loadEntry(join(import.meta.dir, "fixtures", "rare-problem.tsx"));
  await expect(explore({ ...loaded, entry: join(import.meta.dir, "missing.tsx") }, 300, 0, { maxStates: 0 })).rejects.toThrow("missing.tsx");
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
