// The state that the next launch and the next version continue with.
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lostState, savedShape } from "@doomed/cli/saved-shape";
import { app, choice, collection, defineSync, feature, flag, list, map, number, optional, Press, record, richText, richTextFrom, richTextInsert, Stack, Text, text, was, type App } from "../src";
import { createSyncServer, memorySyncBackend, sqliteSyncBackend } from "@doomed/sync/server";
import { SyncStore } from "@doomed/sync/store";
import { AppTest } from "@doomed/ui/test";
import { Engine } from "@doomed/ui/engine";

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

test("a test can reopen the app with durable state and pending offline outbox mutations intact", () => {
  const Profile = collection("profiles", { name: text() });
  const sync = defineSync({
    collections: { profiles: Profile },
    mutators: {
      saveName: {
        input: { name: text() },
        run: (tx, { name }) => {
          tx.profiles.put({ id: "me", name });
        },
      },
    },
  });
  const Form = feature("form", {
    sync,
    state: { draft: text() },
    actions: {
      save: {
        run: (s, _, { mutate }) => {
          s.draft = "Ann";
          mutate.saveName({ name: "Ann" });
        },
      },
    },
    view: (state, a, db) => (
      <Stack>
        <Text>{`${db.profiles.get("me")?.name || "Nobody"} draft=${state.draft || "empty"} pending=${db.sync.pendingCount}`}</Text>
        <Press label="Save" onPress={() => a.save()} />
      </Stack>
    ),
  });
  const t = new AppTest(app({ title: "Test", sync, features: [Form], view: () => <Form /> }), () =>
    createSyncServer(sync, { backend: memorySyncBackend() }),
  );
  t.offline();
  t.press("Save");
  t.sees("Ann draft=Ann pending=1");
  t.relaunch();
  // Both feature state and durable pending outbox survive relaunch while offline!
  t.sees("Ann draft=Ann pending=1");
  t.online();
  t.sees("Ann draft=Ann pending=0");
  t.equal(t.pushed, ["saveName"]);
  t.open();
  // Fresh device boots from confirmed server state with fresh local UI state!
  t.sees("Ann draft=empty pending=0");
});

test("carry runs field converters nested directly inside list, map, and optional (matching saved-shape)", () => {
  const first = new Engine(
    only([
      notes({
        tags: list(number()),
        scores: map(number()),
        alias: optional(number()),
      }),
    ]),
  );
  set(first, { tags: [1, 2], scores: { a: 10 }, alias: 7 });

  const next = only([
    notes({
      tags: list(was("tags", text(), (n: number) => `t${n}`)),
      scores: map(was("scores", text(), (n: number) => `s${n}`)),
      alias: optional(was("alias", text(), (n: number) => `a${n}`)),
    }),
  ]);
  expect(lostState(savedShape(only([notes({ tags: list(number()), scores: map(number()), alias: optional(number()) })])), next)).toEqual([]);

  const migrated = new Engine(next, first.snapshot());
  expect(migrated.state.notes).toEqual({ tags: ["t1", "t2"], scores: { a: "s10" }, alias: "a7" });
});

test("savedShape and lostState inspect feature-level sync schemas and catch breaking required mutator inputs", () => {
  const v1Sync = defineSync({
    collections: { items: collection("items", { name: text() }) },
    mutators: {
      rename: { input: { id: text(), name: text() }, run: (tx, { id, name }) => tx.items.patch(id, { name }) },
    },
  });
  const v2Sync = defineSync({
    collections: { items: collection("items", { name: text() }) },
    mutators: {
      rename: {
        // Adding a new required non-optional field strands offline v1 mutations unless optional or converted
        input: { id: text(), name: text(), reason: choice(["typo", "rebrand"]) },
        run: (tx, { id, name }) => tx.items.patch(id, { name }),
      },
    },
  });

  // Note: sync is declared on the feature (not app.sync), which Engine supports!
  const F1 = feature("f", { sync: v1Sync, state: {}, actions: {}, view: () => null });
  const F2 = feature("f", { sync: v2Sync, state: {}, actions: {}, view: () => null });
  const v1Shape = savedShape(app({ title: "A", features: [F1], view: () => null }));
  const issues = lostState(v1Shape, app({ title: "A", features: [F2], view: () => null }));
  expect(issues.length).toBeGreaterThan(0);
  expect(issues.some((line) => line.includes("mutator.rename"))).toBe(true);
});

test("sqliteSyncBackend and SyncStore survive collection renames (was) and newly added defaulted fields", () => {
  const dir = mkdtempSync(join(tmpdir(), "doomed-sync-migrate-"));
  const dbPath = join(dir, "server.db");
  try {
    const v1Sync = defineSync({
      collections: { tasks: collection("tasks", { title: text() }) },
      mutators: {
        add: { input: { id: text(), title: text() }, run: (tx, row) => tx.tasks.put(row) },
      },
    });
    const s1 = createSyncServer(v1Sync, { backend: sqliteSyncBackend(dbPath) });
    s1.push({
      protocolVersion: 1,
      schemaHash: v1Sync.schemaHash,
      clientGroupId: "cg1",
      clientId: "c1",
      mutations: [{ id: 1, name: "add", input: { id: "t1", title: "Ship it" }, timestamp: 1 }],
    });
    s1.stop();

    const v2Sync = defineSync({
      collections: {
        cards: collection("cards", { title: text(), priority: number(1) }, { was: "tasks" }),
      },
      mutators: {
        rename: { input: { id: text(), title: text() }, run: (tx, { id, title }) => tx.cards.patch(id, { title }) },
      },
    });
    const s2 = createSyncServer(v2Sync, { backend: sqliteSyncBackend(dbPath) });
    try {
      // Pull on upgraded client should receive migrated row with default priority = 1 without throwing
      const pulled = s2.pull({ protocolVersion: 1, schemaHash: v2Sync.schemaHash, clientGroupId: "cg2", clientId: "c2", cookie: null, scopes: null });
      const client = new SyncStore(v2Sync);
      client.applyPullResponse(pulled, 100);
      expect(client.collectionsView().cards.get("t1")).toEqual({ id: "t1", title: "Ship it", priority: 1 });

      // Patching the pre-upgrade row must succeed rather than failing validation on missing `priority`
      const pushed = s2.push({
        protocolVersion: 1,
        schemaHash: v2Sync.schemaHash,
        clientGroupId: "cg2",
        clientId: "c2",
        mutations: [{ id: 1, name: "rename", input: { id: "t1", title: "Shipped" }, timestamp: 2 }],
      });
      expect(pushed.results[0]).toEqual({ id: 1, status: "ok" });
    } finally {
      s2.stop();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("richText nested inside list() merges concurrent edits via CRDT instead of LWW overwrite", () => {
  const sync = defineSync({
    collections: {
      docs: collection("docs", { paragraphs: list(richText()) }),
    },
    mutators: {
      seed: { input: { id: text(), paragraphs: list(richText()) }, run: (tx, row) => tx.docs.put(row) },
      update: { input: { id: text(), paragraphs: list(richText()) }, run: (tx, { id, paragraphs }) => tx.docs.patch(id, { paragraphs }) },
    },
  });
  const server = createSyncServer(sync, { backend: memorySyncBackend() });
  try {
    const base = richTextFrom("Hello");
    server.push({
      protocolVersion: 1,
      schemaHash: sync.schemaHash,
      clientGroupId: "cg1",
      clientId: "c1",
      mutations: [{ id: 1, name: "seed", input: { id: "d1", paragraphs: [base] }, timestamp: 1 }],
    });
    const editA = richTextInsert(base, "alice", 5, " world");
    const editB = richTextInsert(base, "bob", 0, "Say: ");
    server.push({
      protocolVersion: 1,
      schemaHash: sync.schemaHash,
      clientGroupId: "cg1",
      clientId: "c1",
      mutations: [{ id: 2, name: "update", input: { id: "d1", paragraphs: [editA] }, timestamp: 2 }],
    });
    server.push({
      protocolVersion: 1,
      schemaHash: sync.schemaHash,
      clientGroupId: "cg2",
      clientId: "c2",
      mutations: [{ id: 1, name: "update", input: { id: "d1", paragraphs: [editB] }, timestamp: 3 }],
    });
    const pulled = server.pull({ protocolVersion: 1, schemaHash: sync.schemaHash, clientGroupId: "cg3", clientId: "c3", cookie: null, scopes: null });
    const store = new SyncStore(sync);
    store.applyPullResponse(pulled, 10);
    expect(store.collectionsView().docs.get("d1")?.paragraphs[0]?.text).toBe("Say: Hello world");
  } finally {
    server.stop();
  }
});
