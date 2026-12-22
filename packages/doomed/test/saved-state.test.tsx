// The state that the next launch and the next version continue with.
import { expect, test } from "bun:test";
import { lostState, savedShape } from "../cli/saved-shape";
import { app, choice, feature, flag, list, number, optional, Press, record, Stack, Text, text, was, type App } from "../src";
import { AppTest } from "../src/test";
import { Engine } from "../src/ui/engine";

const only = (features: App["features"], dropped?: string[]): App => app({ title: "Test", features, dropped, view: () => null });
const notes = (state: any, more: any = {}) => feature("notes", { state, actions: {}, view: () => null, ...more });
const set = (engine: Engine, value: any) => engine.apply({ type: "set", name: "notes", value, at: 0, seed: 1 });

test("a renamed or converted field keeps its value, also inside a list and several versions later", () => {
  const first = new Engine(only([notes({ rows: list(record({ id: number(), name: text() })), theme: choice(["dark", "light"]) })]));
  set(first, { rows: [{ id: 1, name: "a" }, { id: 2, name: "b" }], theme: "light" });
  const next = only([
    notes({
      items: was("rows", list(record({ id: was("id", text(), (id: number) => `n${id}`), title: was(["label", "name"], text()) }))),
      theme: was("theme", choice(["night", "day"]), (theme) => (theme === "dark" ? "night" : "day")),
    }),
  ]);
  const expected = { items: [{ id: "n1", title: "a" }, { id: "n2", title: "b" }], theme: "day" };
  const second = new Engine(next, first.snapshot());
  expect(second.state.notes).toEqual(expected);
  // It isn't converted twice.
  expect(new Engine(next, second.snapshot()).state.notes).toEqual(expected);
});

test("a renamed feature keeps its state", () => {
  const first = new Engine(only([notes({ query: text() })]));
  set(first, { query: "pen" });
  const Pages = feature("pages", { was: "notes", state: { query: text() }, actions: {}, view: () => null });
  expect(new Engine(only([Pages]), first.snapshot()).state.pages).toEqual({ query: "pen" });
});

test("a conversion that fails or gives a wrong value stops the version, instead of losing the value", () => {
  const first = new Engine(only([notes({ size: text() })]));
  set(first, { size: "big" });
  const wrong = (convert: (old: any) => any) => () => new Engine(only([notes({ size: was("size", number(), convert) })]), first.snapshot());
  expect(wrong((size) => Number(size))).toThrow("notes.size must be number");
  expect(wrong((size) => size.missing.length)).toThrow("notes.size can't be converted");
});

const old = savedShape(
  only([
    notes({ title: text(), count: number(), theme: choice(["dark", "light"]), chosen: optional(text()), rows: list(record({ id: number(), name: text() })) }),
    feature("other", { state: { on: flag() }, actions: {}, view: () => null }),
  ]),
);
const other = feature("other", { state: { on: flag() }, actions: {}, view: () => null });
const same = { title: text(), count: number(), theme: choice(["dark", "light"]), chosen: optional(text()), rows: list(record({ id: number(), name: text() })) };

test("changes that keep everything are fine", () => {
  const changed = {
    ...same,
    added: flag(),
    title: optional(text()),
    theme: choice(["auto", "light", "dark"]),
    rows: list(record({ id: number(), title: was("name", text()), done: flag() })),
  };
  expect(lostState(old, only([notes(changed), other]))).toEqual([]);
});

test("each change that would lose state is named, with how to keep it", () => {
  const { title, ...without } = same;
  const lost = (state: any, dropped?: string[]) => lostState(old, only([notes(state), other], dropped));
  expect(lost(without)).toEqual([expect.stringMatching(/^notes\.title is gone.*was\("title"/)]);
  expect(lost(without, ["notes.title"])).toEqual([]);
  expect(lost({ ...same, count: text() })).toEqual([expect.stringMatching(/^notes\.count was number and is now text.*was\("count"/)]);
  expect(lost({ ...same, count: was("count", text(), String) })).toEqual([]);
  expect(lost({ ...same, theme: choice(["light"]) })).toEqual([expect.stringContaining('notes.theme can be "dark"')]);
  expect(lost({ ...same, chosen: text() })).toEqual([expect.stringContaining("notes.chosen can be null")]);
  expect(lost({ ...same, rows: list(record({ id: number() })) })).toEqual([expect.stringContaining("notes.rows[].name is gone")]);
  expect(lost({ ...same, rows: list(record({ id: number() })) }, ["notes.rows[].name"])).toEqual([]);
  expect(lostState(old, only([notes(same)]))).toEqual([expect.stringContaining("The feature other is gone")]);
  expect(lostState(old, only([notes(same)], ["other"]))).toEqual([]);
});

test("a test can open the app again, with its state, and with writes that got no reply as failed", () => {
  const Form = feature("form", {
    state: { name: text(), saving: flag(), error: text() },
    writes: {
      save: {
        request: () => ({ post: "/save" }),
        done: (s) => { s.saving = false; },
        failed: (s, { error }) => { s.saving = false; s.error = error; },
      },
    },
    actions: { save: { run: (s, _, { writes }) => { s.name = "Ann"; s.saving = true; writes.save(); } } },
    view: (state, a) => (
      <Stack>
        <Text>{`${state.name || "Nobody"} ${state.saving} ${state.error}`}</Text>
        <Press label="Save" onPress={() => a.save()} />
      </Stack>
    ),
  });
  const t = new AppTest(app({ title: "Test", features: [Form], view: () => <Form /> }), () => ({
    data: {},
    handle: () => ({ status: 200, body: null }),
  }));
  t.hold("form.save");
  t.press("Save");
  t.sees("Ann true");
  t.relaunch();
  t.sees("Ann false The app closed before the server replied");
  // It isn't sent again, because the server may have done it.
  t.equal(t.sent, ["POST /save"]);
  t.open();
  t.sees("Nobody");
});
