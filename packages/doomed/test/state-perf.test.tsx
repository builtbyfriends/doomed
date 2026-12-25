/** @jsxImportSource doomed */
// Headless state-management, reactivity, sync-rebase, and 5k-row layout performance tests (zero OS windows).
// Enforces deterministic algorithmic work counters, latency guardrails, and correctness invariants.
import { describe, expect, test } from "bun:test";
import {
  app,
  collection,
  defineInteraction,
  defineSync,
  feature,
  flag,
  list,
  number,
  Press,
  record,
  Stack,
  Text,
  text,
} from "../src";
import { Engine } from "@doomed/ui/engine";
import {
  benchDerivedVsInline,
  benchDirtyFieldValidation,
  benchFieldUsesIsolation,
  benchFrameTimerWithOutbox,
  benchHeadless5kPipeline,
  benchKeyedListReorder,
  benchScopedLifecycleGc,
  benchSyncIsolation,
  benchSyncRebaseAndSnapshot,
  benchWidgetIsolation,
  benchWidgetLifecycleGc,
} from "./state-perf-harness";

const noop = () => {};

describe("Headless State Management & UI Performance Guardrails", () => {
  test("widget transitions isolate to the owning feature with zero unrelated feature rerenders", () => {
    const m = benchWidgetIsolation(60);
    expect(m.iterations).toBe(60);
    expect(m.unrelatedFeatureRenders).toBe(0);
    expect(m.p95Ms).toBeLessThan(15);
  });

  test("sync collection mutations and status flips isolate with zero unrelated feature rerenders", () => {
    const m = benchSyncIsolation(50);
    expect(m.iterations).toBe(50);
    expect(m.unrelatedFeatureRenders).toBe(0);
    expect(m.statusFlipUnrelatedRenders).toBe(0);
    expect(m.p95Ms).toBeLessThan(15);
  });

  test("120 FPS frame timer with 150 pending offline mutations avoids eager outbox clones", () => {
    const m = benchFrameTimerWithOutbox(90, 150, 60);
    expect(m.outboxSize).toBe(150);
    expect(m.frames).toBe(90);
    expect(m.p95Ms).toBeLessThan(15);
  });

  test("single-field boolean toggle in a 3,000-item list validates only the dirty field", () => {
    const m = benchDirtyFieldValidation(3_000, 25);
    expect(m.listSize).toBe(3_000);
    expect(m.p95Ms).toBeLessThan(10);
  });

  test("keyed list far reorder reuses all 500 row elements with zero component reruns", () => {
    const m = benchKeyedListReorder(500, 8);
    expect(m.rows).toBe(500);
    expect(m.reusedRowElements).toBe(500);
    expect(m.componentReruns).toBe(0);
    expect(m.p95Ms).toBeLessThan(20);
  });

  test("unmounted dynamic widgets are garbage-collected cleanly on render", () => {
    const m = benchWidgetLifecycleGc(200);
    expect(m.created).toBe(200);
    expect(m.retainedAfterUnmount).toBe(0);
    expect(m.snapshotMs).toBeLessThan(25);
  });

  test("SyncStore rebase (2,500 rows x 30 pending ops), secondary index lookup, and snapshot stay fast", () => {
    const m = benchSyncRebaseAndSnapshot(2_500, 30);
    expect(m.confirmedRows).toBe(2_500);
    expect(m.rebasePointPatchP50Ms).toBeLessThan(15);
    expect(m.rebaseScanAllP50Ms).toBeLessThan(20);
    expect(m.indexedLookupUs).toBeLessThan(500);
    expect(m.snapshotMs).toBeLessThan(40);
  });

  test("headless 5,000-row typing, filtering, and 120 Hz scrolling pipeline stays fast with zero window", () => {
    const m = benchHeadless5kPipeline(5_000, 12);
    expect(m.rows).toBe(5_000);
    expect(m.typingP95Ms).toBeLessThan(20);
    expect(m.filter5kP95Ms).toBeLessThan(35);
    expect(m.scroll120HzP95Ms).toBeLessThan(10);
  });

  test("Salsa `derived` eliminates redundant 5k-task filters and early-cuts off badge rerenders vs inline view", () => {
    const m = benchDerivedVsInline(2_500, 15);
    expect(m.inlineFilterRuns).toBe(15);
    expect(m.derivedFilterRuns).toBe(0);
    expect(m.inlineBadgeRenders).toBe(75);
    expect(m.derivedBadgeRenders).toBe(0);
    expect(m.derivedTypingP50Ms).toBeLessThan(m.inlineTypingP50Ms);
  });

  test("field-level `uses` tracking yields zero sibling rerenders under 120 Hz producer ticks", () => {
    const m = benchFieldUsesIsolation(60);
    expect(m.unrelatedSiblingRenders).toBe(0);
    expect(m.p95Ms).toBeLessThan(10);
  });

  test("unmounted `scoped: true` feature instances are garbage-collected cleanly on render", () => {
    const m = benchScopedLifecycleGc(200);
    expect(m.created).toBe(200);
    expect(m.retainedAfterUnmount).toBe(0);
    expect(m.snapshotMs).toBeLessThan(25);
  });
});

describe("Fine-Grained Engine & Store Correctness Invariants", () => {
  test("GC'd widget at version 0 remounts cleanly inside a cached feature view and handles transitions", () => {
    const Toggle = defineInteraction("gc-toggle", {
      state: { on: flag(false) },
      transitions: {
        flip: (s) => {
          s.on = !s.on;
        },
      },
      view: (s, send) => <Press label={s.on ? "ON" : "OFF"} onPress={() => send.flip()} />,
    });

    const Drawer = feature("drawer", {
      state: { label: text("Drawer") },
      actions: {},
      view: (s) => (
        <Stack>
          <Text>{s.label}</Text>
          <Toggle id="never-clicked" />
        </Stack>
      ),
    });

    const Shell = feature("shell", {
      state: { open: flag(true) },
      actions: {
        setOpen: {
          input: { open: flag() },
          run: (s, { open }) => {
            s.open = open;
          },
        },
      },
      view: (s) => <Stack>{s.open && <Drawer />}</Stack>,
    });

    const engine = new Engine(app({ title: "RemountGC", features: [Shell, Drawer], view: () => <Shell /> }));
    const widgetCall = (id: string, transition: string, input: any) => {
      engine.apply({ type: "widget", id, transition, input, at: 1, seed: 1 });
    };

    // 1. Mount at version 0 (never transitioned)
    engine.render(noop, widgetCall);
    expect(engine.widgetState("gc-toggle:never-clicked")).toEqual({ on: false });
    expect(engine.interactions().map((i) => i.id)).toEqual(["gc-toggle:never-clicked"]);

    // 2. Unmount Drawer -> widget is GC'd
    engine.apply({ type: "action", name: "shell.setOpen", input: { open: false }, by: "person", at: 2, seed: 1 });
    engine.render(noop, widgetCall);
    expect(engine.widgetState("gc-toggle:never-clicked")).toBeUndefined();
    expect(engine.interactions()).toEqual([]);

    // 3. Remount Drawer (Drawer's own state never changed!) -> must cache-miss and re-prepare widget!
    engine.apply({ type: "action", name: "shell.setOpen", input: { open: true }, by: "person", at: 3, seed: 1 });
    engine.render(noop, widgetCall);
    expect(engine.widgetState("gc-toggle:never-clicked")).toEqual({ on: false });

    // 4. Transition works cleanly after remount
    const out = engine.apply({ type: "widget", id: "gc-toggle:never-clicked", transition: "flip", input: {}, at: 4, seed: 1 });
    expect(out.error).toBeUndefined();
    expect(out.ignored).toBeUndefined();
    expect(engine.widgetState("gc-toggle:never-clicked")).toEqual({ on: true });
  });

  test("per-collection, db.sync, and db.presence read tracking wakes only dependent features", () => {
    const sync = defineSync({
      collections: {
        tasks: collection("tasks", { title: text() }),
        comments: collection("comments", { body: text() }),
      },
      mutators: {
        addComment: {
          input: { id: text(), body: text() },
          run: (tx, input) => tx.comments.put(input),
        },
      },
      presence: { state: { room: text("lobby") } },
    });

    const renders = { tasks: 0, comments: 0, status: 0, presence: 0 };

    const TasksF = feature("tasks_f", {
      sync,
      state: {},
      actions: {},
      view: (_s, _a, db) => {
        renders.tasks++;
        return <Text>{`t=${db.tasks.count()}`}</Text>;
      },
    });
    const CommentsF = feature("comments_f", {
      sync,
      state: {},
      actions: {
        add: {
          input: { id: text(), body: text() },
          run: (_s, input, { mutate }) => mutate.addComment(input),
        },
      },
      view: (_s, _a, db) => {
        renders.comments++;
        return <Text>{`c=${db.comments.count()}`}</Text>;
      },
    });
    const StatusF = feature("status_f", {
      sync,
      state: {},
      actions: {},
      view: (_s, _a, db) => {
        renders.status++;
        return <Text>{`${db.sync.status}:${db.sync.pendingCount}`}</Text>;
      },
    });
    const PresenceF = feature("presence_f", {
      sync,
      state: {},
      actions: {},
      view: (_s, _a, db) => {
        renders.presence++;
        return <Text>{`peers=${db.presence.peers.length}`}</Text>;
      },
    });

    const engine = new Engine(
      app({
        title: "FineSync",
        sync,
        features: [TasksF, CommentsF, StatusF, PresenceF],
        view: () => (
          <Stack>
            <TasksF />
            <CommentsF />
            <StatusF />
            <PresenceF />
          </Stack>
        ),
      }),
    );

    engine.render(noop);
    renders.tasks = renders.comments = renders.status = renders.presence = 0;

    // 1. Mutate comments -> wakes CommentsF + StatusF (pendingCount changed), skips TasksF & PresenceF
    engine.apply({ type: "action", name: "comments_f.add", input: { id: "c1", body: "hi" }, by: "person", at: 10, seed: 1 });
    engine.render(noop);
    expect(renders).toEqual({ tasks: 0, comments: 1, status: 1, presence: 0 });

    // 2. Status flip -> wakes StatusF ONLY
    engine.apply({ type: "sync:status", syncing: true, at: 20, seed: 2 });
    engine.render(noop);
    expect(renders).toEqual({ tasks: 0, comments: 1, status: 2, presence: 0 });

    // 3. Remote presence state change -> wakes PresenceF ONLY
    engine.apply({
      type: "presence:update",
      clientId: "peer-1",
      seq: 1,
      state: { room: "design" },
      cursor: { x: 10, y: 20 },
      updatedAt: 30,
      at: 30,
      seed: 3,
    });
    engine.render(noop);
    expect(renders).toEqual({ tasks: 0, comments: 1, status: 2, presence: 1 });

    // 4. Remote cursor-only movement -> wakes ZERO features
    engine.apply({
      type: "presence:update",
      clientId: "peer-1",
      seq: 2,
      cursor: { x: 42, y: 84 },
      updatedAt: 40,
      at: 40,
      seed: 4,
    });
    engine.render(noop);
    expect(renders).toEqual({ tasks: 0, comments: 1, status: 2, presence: 1 });
  });

  test("dirty-path validation catches undeclared fields, deleted fields, bad list elements, and rolls back cleanly", () => {
    const F = feature("f", {
      state: {
        flagged: flag(false),
        rows: list(record({ id: number(), label: text(), score: number() })),
      },
      actions: {
        seed: {
          run: (s) => {
            s.rows.push({ id: 1, label: "a", score: 10 }, { id: 2, label: "b", score: 20 });
          },
        },
        undeclared: {
          run: (s) => {
            (s as any).bogus = 123;
          },
        },
        tempUndeclared: {
          run: (s) => {
            (s as any).tmp = 123;
            delete (s as any).tmp;
            s.flagged = true;
          },
        },
        deleteDeclared: {
          run: (s) => {
            delete (s as any).flagged;
          },
        },
        badElementProp: {
          run: (s) => {
            s.rows[1]!.score = Number.NaN;
          },
        },
        badPush: {
          run: (s) => {
            s.rows.push({ id: 3, label: 999 as any, score: 0 });
          },
        },
      },
      view: (s) => <Text>{`${s.flagged}:${s.rows.length}`}</Text>,
    });

    const engine = new Engine(app({ title: "DirtyVal", features: [F], view: () => <F /> }));
    engine.apply({ type: "action", name: "f.seed", input: {}, by: "person", at: 1, seed: 1 });

    const r1 = engine.apply({ type: "action", name: "f.undeclared", input: {}, by: "person", at: 2, seed: 1 });
    expect(r1.error).toContain("f.bogus isn't declared");
    expect("bogus" in engine.state.f).toBe(false);

    const r2 = engine.apply({ type: "action", name: "f.tempUndeclared", input: {}, by: "person", at: 3, seed: 1 });
    expect(r2.error).toBeUndefined();
    expect(engine.state.f.flagged).toBe(true);

    const r3 = engine.apply({ type: "action", name: "f.deleteDeclared", input: {}, by: "person", at: 4, seed: 1 });
    expect(r3.error).toContain("f.flagged must be flag");
    expect(engine.state.f.flagged).toBe(true);

    const r4 = engine.apply({ type: "action", name: "f.badElementProp", input: {}, by: "person", at: 5, seed: 1 });
    expect(r4.error).toContain("f.rows[1].score must be number");
    expect(engine.state.f.rows[1].score).toBe(20);

    const r5 = engine.apply({ type: "action", name: "f.badPush", input: {}, by: "person", at: 6, seed: 1 });
    expect(r5.error).toContain("f.rows[2].label must be text");
    expect(engine.state.f.rows.length).toBe(2);
  });

  test("lazy SyncStore transaction rolls back mutations and undo/redo atomically when an action throws", () => {
    const sync = defineSync({
      collections: {
        notes: collection("notes", { title: text() }),
      },
      mutators: {
        putNote: {
          input: { id: text(), title: text() },
          inverse: (tx, { id }) => {
            const prev = tx.notes.get(id);
            return prev ? { name: "putNote", input: prev } : { name: "delNote", input: { id } };
          },
          run: (tx, input) => tx.notes.put(input),
        },
        delNote: {
          input: { id: text() },
          run: (tx, { id }) => tx.notes.delete(id),
        },
      },
    });

    const Notes = feature("notes", {
      sync,
      state: { count: number(0) },
      actions: {
        addOk: {
          input: { id: text(), title: text() },
          run: (s, input, { mutate }) => {
            s.count++;
            mutate.putNote(input);
          },
        },
        addThenThrow: {
          input: { id: text(), title: text() },
          run: (s, input, { mutate }) => {
            s.count++;
            mutate.putNote(input);
            throw new Error("boom after mutate");
          },
        },
        undoThenThrow: {
          run: (_s, _i, { sync: ctrl }) => {
            ctrl.undo();
            throw new Error("boom after undo");
          },
        },
      },
      view: (s, _a, db) => <Text>{`${s.count}:${db.notes.count()}`}</Text>,
    });

    const engine = new Engine(app({ title: "LazyTx", sync, features: [Notes], view: () => <Notes /> }));
    engine.apply({ type: "action", name: "notes.addOk", input: { id: "n1", title: "One" }, by: "person", at: 1, seed: 1 });
    expect(engine.syncStore!.pendingMutations().length).toBe(1);
    expect(engine.db().notes.count()).toBe(1);
    expect(engine.db().sync.canUndo).toBe(true);

    const fail1 = engine.apply({ type: "action", name: "notes.addThenThrow", input: { id: "n2", title: "Two" }, by: "person", at: 2, seed: 1 });
    expect(fail1.error).toContain("boom after mutate");
    expect(engine.state.notes.count).toBe(1);
    expect(engine.syncStore!.pendingMutations().length).toBe(1);
    expect(engine.db().notes.count()).toBe(1);
    expect(engine.db().notes.has("n2")).toBe(false);

    const fail2 = engine.apply({ type: "action", name: "notes.undoThenThrow", input: {}, by: "person", at: 3, seed: 1 });
    expect(fail2.error).toContain("boom after undo");
    expect(engine.syncStore!.pendingMutations().length).toBe(1);
    expect(engine.db().notes.count()).toBe(1);
    expect(engine.db().sync.canUndo).toBe(true);
    expect(engine.db().sync.canRedo).toBe(false);
  });

  test("Recorder array mutators preserve untouched object identity, isolate cross-list moves, and undo cleanly", () => {
    const Lists = feature("lists", {
      state: {
        a: list(record({ id: number(), name: text() })),
        b: list(record({ id: number(), name: text() })),
      },
      actions: {
        seed: {
          run: (s) => {
            s.a.push({ id: 1, name: "one" }, { id: 2, name: "two" }, { id: 3, name: "three" });
          },
        },
        reorder: {
          run: (s) => {
            const [first] = s.a.splice(0, 1);
            if (first) s.a.splice(2, 0, first);
          },
        },
        reorderThenThrow: {
          run: (s) => {
            const [first] = s.a.splice(0, 1);
            if (first) s.a.splice(2, 0, first);
            throw new Error("abort reorder");
          },
        },
        copyAcross: {
          run: (s) => {
            s.b.push(s.a[0]!);
            s.b[0]!.name = "mutated-in-b";
          },
        },
      },
      view: (s) => <Text>{`${s.a.length}:${s.b.length}`}</Text>,
    });

    const engine = new Engine(app({ title: "RecArr", features: [Lists], view: () => <Lists /> }));
    engine.apply({ type: "action", name: "lists.seed", input: {}, by: "person", at: 1, seed: 1 });
    const orig0 = engine.state.lists.a[0];
    const orig1 = engine.state.lists.a[1];
    const orig2 = engine.state.lists.a[2];

    // Reorder preserves exact object identity on all items
    engine.apply({ type: "action", name: "lists.reorder", input: {}, by: "person", at: 2, seed: 1 });
    expect(engine.state.lists.a[0]).toBe(orig1);
    expect(engine.state.lists.a[1]).toBe(orig2);
    expect(engine.state.lists.a[2]).toBe(orig0);

    // Failed reorder restores exact pre-action order
    const fail = engine.apply({ type: "action", name: "lists.reorderThenThrow", input: {}, by: "person", at: 3, seed: 1 });
    expect(fail.error).toContain("abort reorder");
    expect(engine.state.lists.a.map((x: any) => x.id)).toEqual([2, 3, 1]);

    // Pushing an item from list a into list b must NOT alias the object
    engine.apply({ type: "action", name: "lists.copyAcross", input: {}, by: "person", at: 4, seed: 1 });
    expect(engine.state.lists.b[0]).not.toBe(engine.state.lists.a[0]);
    expect(engine.state.lists.a[0].name).toBe("two");
    expect(engine.state.lists.b[0].name).toBe("mutated-in-b");
  });
});
