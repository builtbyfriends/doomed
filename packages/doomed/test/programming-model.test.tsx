/** @jsxImportSource doomed */
// Tests for Doomed's upgraded programming model (zero hooks, 100% deterministic replay):
// 1. Salsa-style incremental `derived` selectors (field-level tracking, early-cutoff, DAG chaining, mid-action freshness)
// 2. Scoped / keyed multi-instance features (`scoped: true`, unmount GC, `keepAlive`, timers/checks/sync/snapshots)
// 3. Typed synchronous events (`defineEvents`, `context.emit`, `on`, atomic rollback, loop protection)
// 4. Mutation-bound optimistic local UI rollback (`mutate` returning mutationId + `sync.revertOnReject`)
import { describe, expect, test } from "bun:test";
import { analyzeApp } from "@doomed/cli/agent/analyze";
import {
  app,
  choice,
  collection,
  createAgent,
  defineEvents,
  defineSync,
  feature,
  flag,
  Input,
  list,
  number,
  Press,
  record,
  secret,
  Stack,
  Text,
  text,
} from "../src";
import { createSyncServer, memorySyncBackend, reject } from "@doomed/sync/server";
import { AppTest } from "@doomed/ui/test";
import { PROTOCOL_VERSION } from "@doomed/protocol/sync";
import { Engine, redactEntry } from "@doomed/ui/engine";
import { outline, stateText, toMarkdown } from "@doomed/ui/inspect";

const noop = () => {};

describe("Pillar 3: Salsa-Style Incremental `derived` & Field-Level State Tracking", () => {
  test("memoizes derived selectors per-field and hits early-cutoff to skip downstream selectors & views", () => {
    const sync = defineSync({
      collections: {
        tasks: collection("tasks", { title: text(), status: choice(["open", "done"]) }, { indexes: { byStatus: ["status"] } }),
      },
      mutators: {
        putTask: {
          input: { id: text(), title: text(), status: choice(["open", "done"]) },
          run: (tx, input) => tx.tasks.put(input),
        },
        renameTask: {
          input: { id: text(), title: text() },
          run: (tx, { id, title }) => tx.tasks.patch(id, { title }),
        },
      },
    });

    let filterRuns = 0;
    let openCountRuns = 0;
    let badgeTextRuns = 0;
    let badgeViewRenders = 0;
    let listViewRenders = 0;

    const Board = feature("board", {
      sync,
      state: {
        filter: text(),
        echo: text(),
        unusedCounter: number(0),
      },
      derived: {
        visible: (s, db) => {
          filterRuns++;
          const q = s.filter.toLowerCase();
          return db.tasks.all().filter((t) => !q || t.title.toLowerCase().includes(q));
        },
        openCount: (_s, db) => {
          openCountRuns++;
          return db.tasks.by("byStatus", "open").length;
        },
        badgeText: (_s, _db, _u, d) => {
          badgeTextRuns++;
          return `${d.openCount} open`;
        },
      },
      actions: {
        add: {
          input: { id: text(), title: text(), status: choice(["open", "done"]) },
          run: (_s, input, { mutate }) => {
            mutate.putTask(input);
          },
        },
        rename: {
          input: { id: text(), title: text() },
          run: (_s, input, { mutate }) => {
            mutate.renameTask(input);
          },
        },
        setEcho: {
          input: { v: text() },
          run: (s, { v }) => {
            s.echo = v;
          },
        },
        setFilter: {
          input: { v: text() },
          run: (s, { v }) => {
            s.filter = v;
          },
        },
        bumpUnused: {
          run: (s) => {
            s.unusedCounter++;
          },
        },
      },
      checks: {
        nonNegativeOpen: (_s, _db, _u, d) => d.openCount >= 0,
      },
      view: (s, _a, _db, _u, d) => {
        listViewRenders++;
        return (
          <Stack>
            <Text>{`Echo: ${s.echo}`}</Text>
            <Text>{`Visible: ${d.visible.length}`}</Text>
          </Stack>
        );
      },
    });

    const Badge = feature("badge", {
      uses: { board: Board },
      state: {},
      actions: {},
      view: (_s, _a, _db, { board }) => {
        badgeViewRenders++;
        return <Text>{board.derived.badgeText}</Text>;
      },
    });

    const t = new AppTest(
      app({
        title: "SalsaBoard",
        sync,
        features: [Board, Badge],
        view: () => (
          <Stack>
            <Board />
            <Badge />
          </Stack>
        ),
      }),
    );

    t.do("board.add", { id: "t1", title: "Ship derived", status: "open" });
    t.do("board.add", { id: "t2", title: "Write tests", status: "open" });
    t.screen();
    t.sees("2 open");
    t.sees("Visible: 2");

    filterRuns = openCountRuns = badgeTextRuns = badgeViewRenders = listViewRenders = 0;

    // 1. Mutating an unused field on Board skips BOTH views and ALL derived selectors!
    t.do("board.bumpUnused");
    t.screen();
    expect(listViewRenders).toBe(0);
    expect(badgeViewRenders).toBe(0);
    expect(filterRuns).toBe(0);

    // 2. Typing into `echo` re-renders Board (reads `s.echo`), but `d.visible` stays CACHED (0 filter runs) and Badge skips!
    const prevVisibleRef = t.derivedOf("board").visible;
    for (let i = 0; i < 10; i++) {
      t.do("board.setEcho", { v: `typing-${i}` });
      t.screen();
    }
    expect(listViewRenders).toBe(10);
    expect(filterRuns).toBe(0);
    expect(badgeViewRenders).toBe(0);
    expect(t.derivedOf("board").visible).toBe(prevVisibleRef);

    // 3. Renaming an open task changes `db.tasks` -> `openCount` recomputes to `2 === 2` (Salsa early-cutoff!),
    // so downstream `badgeText` does NOT recompute AND `Badge.view` does NOT re-render!
    t.do("board.rename", { id: "t1", title: "Ship Salsa derived" });
    t.screen();
    expect(openCountRuns).toBe(1);
    expect(badgeTextRuns).toBe(0);
    expect(badgeViewRenders).toBe(0);
    expect(filterRuns).toBe(1);
    t.sees("2 open");

    // 4. Changing `filter` invalidates `visible`, keeping `badgeText` & `Badge` untouched.
    t.do("board.setFilter", { v: "Salsa" });
    t.screen();
    expect(filterRuns).toBe(2);
    expect(badgeViewRenders).toBe(0);
    t.sees("Visible: 1");
  });

  test("field-level `uses` tracking isolates sibling features from high-frequency fields", () => {
    let readerRenders = 0;
    const Producer = feature("producer", {
      state: { userId: text("u1"), cursorX: number(0) },
      actions: {
        tickCursor: { run: (s) => { s.cursorX++; } },
        switchUser: { input: { id: text() }, run: (s, { id }) => { s.userId = id; } },
      },
      view: (s) => <Text>{`x=${s.cursorX}`}</Text>,
    });

    const Reader = feature("reader", {
      uses: { p: Producer },
      state: {},
      actions: {},
      view: (_s, _a, _db, { p }) => {
        readerRenders++;
        return <Text>{`user=${p.state.userId}`}</Text>;
      },
    });

    const engine = new Engine(
      app({
        title: "FieldIso",
        features: [Producer, Reader],
        view: () => (
          <Stack>
            <Producer />
            <Reader />
          </Stack>
        ),
      }),
    );

    engine.render(noop);
    readerRenders = 0;

    for (let i = 0; i < 40; i++) {
      engine.apply({ type: "action", name: "producer.tickCursor", input: {}, by: "person", at: i + 1, seed: i + 1 });
      engine.render(noop);
    }
    expect(readerRenders).toBe(0);

    engine.apply({ type: "action", name: "producer.switchUser", input: { id: "u2" }, by: "person", at: 99, seed: 99 });
    engine.render(noop);
    expect(readerRenders).toBe(1);
  });

  test("derived is always fresh mid-action, rolls back cleanly on throw, and detects cycles", () => {
    const Calc = feature("calc", {
      state: { n: number(2), recorded: number(0) },
      derived: {
        doubled: (s) => s.n * 2,
      },
      actions: {
        bumpAndRead: {
          run: (s, _, { derived }) => {
            s.n = 7;
            s.recorded = derived.doubled;
          },
        },
        bumpReadThenThrow: {
          run: (s, _, { derived }) => {
            s.n = 99;
            if (derived.doubled !== 198) throw new Error("stale derived");
            throw new Error("rollback after mid-action derived read");
          },
        },
      },
      shortcuts: {
        "mod+d": (_s, a, _db, _u, d) => {
          if (d.doubled === 14) a.bumpAndRead();
        },
      },
      view: (s, _a, _db, _u, d) => <Text>{`n=${s.n} doubled=${d.doubled} recorded=${s.recorded}`}</Text>,
    });

    const engine = new Engine(app({ title: "MidAction", features: [Calc], view: () => <Calc /> }));
    expect(engine.derivedOf("calc").doubled).toBe(4);

    engine.apply({ type: "action", name: "calc.bumpAndRead", input: {}, by: "person", at: 1, seed: 1 });
    expect(engine.state.calc.recorded).toBe(14);
    expect(engine.derivedOf("calc").doubled).toBe(14);

    const err = engine.apply({ type: "action", name: "calc.bumpReadThenThrow", input: {}, by: "person", at: 2, seed: 1 });
    expect(err.error).toContain("rollback after mid-action derived read");
    expect(engine.state.calc.n).toBe(7);
    expect(engine.derivedOf("calc").doubled).toBe(14);

    // Cycle detection
    const Loopy = feature("loopy", {
      state: { x: number(1) },
      derived: {
        a: (_s, _db, _u, d): number => d.b + 1,
        b: (_s, _db, _u, d): number => d.a + 1,
      },
      actions: {},
      view: (_s, _a, _db, _u, d) => <Text>{String(d.a)}</Text>,
    });
    const loopEngine = new Engine(app({ title: "Cycle", features: [Loopy], view: () => <Loopy /> }));
    expect(() => loopEngine.derivedOf("loopy")).toThrow(/Circular derived dependency: loopy\.a -> loopy\.b -> loopy\.a/);
  });
});

describe("Pillar 4: Scoped / Keyed Multi-Instance Features", () => {
  test("isolates multiple instances (including dotted IDs), runs per-instance derived/timers/checks, and GCs on unmount", () => {
    const Auth = feature("auth", {
      state: { user: text("alice") },
      actions: {},
      view: () => null,
    });

    const Editor = feature("editor", {
      scoped: true,
      uses: { auth: Auth },
      state: {
        draft: text(),
        token: secret(),
        ticks: number(0),
        ticking: flag(false),
      },
      derived: {
        words: (s) => (s.draft.trim() ? s.draft.trim().split(/\s+/).length : 0),
      },
      actions: {
        edit: {
          input: { text: text() },
          run: (s, { text: v }) => {
            s.draft = v;
          },
        },
        setToken: {
          input: { token: secret() },
          run: (s, { token }) => {
            s.token = token;
          },
        },
        startTimer: {
          run: (s) => {
            s.ticking = true;
          },
        },
        stampScope: {
          run: (s, _, { scopeId, uses }) => {
            s.draft = `${uses.auth.state.user}@${scopeId}`;
          },
        },
      },
      timers: {
        autosave: {
          every: (s) => (s.ticking ? 1000 : null),
          run: (s) => {
            s.ticks++;
          },
        },
      },
      checks: {
        nonNegativeTicks: (s) => s.ticks >= 0,
      },
      view: (s, a, _db, _u, d, props) => (
        <Stack label={`Editor ${props.id}`}>
          <Text>{`${props.title ?? props.id}: ${s.draft} (${d.words}w, ticks=${s.ticks})`}</Text>
          <Input label={`Draft ${props.id}`} value={s.draft} onChange={(v) => a.edit({ text: v })} />
          <Press label={`Stamp ${props.id}`} onPress={() => a.stampScope()} />
        </Stack>
      ),
    });

    const Tabs = feature("tabs", {
      state: { openIds: list(text()) },
      actions: {
        setOpen: {
          input: { ids: list(text()) },
          run: (s, { ids }) => {
            s.openIds = ids;
          },
        },
      },
      view: (s) => (
        <Stack>
          {s.openIds.map((id) => (
            <Editor key={id} id={id} title={`Doc ${id}`} />
          ))}
        </Stack>
      ),
    });

    const myApp = app({
      title: "ScopedEditors",
      features: [Auth, Editor, Tabs],
      view: () => <Tabs />,
    });

    const t = new AppTest(myApp);
    t.do("tabs.setOpen", { ids: ["readme.md", "notes.txt"] });
    t.screen();

    // Edit each instance independently (including dotted ID `"readme.md"`!)
    t.type("Draft readme.md", "hello world");
    t.press("Stamp notes.txt");
    t.do("editor:readme.md.setToken", { token: "sk-super-secret" });
    t.do("editor:readme.md.startTimer");
    t.wait(2.5);

    expect(t.scopedState("editor:readme.md")?.draft).toBe("hello world");
    expect(t.scopedState("editor:readme.md")?.ticks).toBe(2);
    expect(t.derivedOf("editor:readme.md").words).toBe(2);
    expect(t.scopedState("editor:notes.txt")?.draft).toBe("alice@notes.txt");
    expect(t.scopedState("editor:notes.txt")?.ticks).toBe(0);
    t.sees("Doc readme.md: hello world (2w, ticks=2)");
    t.sees("Doc notes.txt: alice@notes.txt (1w, ticks=0)");

    // Inspection, secret redaction, outline, agent bridge, and analyzeApp all support scoped features
    expect(outline(myApp)).toContain("scoped feature editor");
    expect(outline(myApp)).toContain("derived words");
    expect(stateText(t.engine)).not.toContain("sk-super-secret");
    expect(stateText(t.engine)).toContain("[redacted]");
    expect(toMarkdown(t.engine)).toContain("editor:readme.md.edit");
    expect(toMarkdown(t.engine)).not.toContain("sk-super-secret");
    const redacted = redactEntry(myApp, {
      type: "action",
      name: "editor:readme.md.setToken",
      input: { token: "sk-super-secret" },
      by: "person",
      at: 1,
      seed: 1,
    });
    expect((redacted as any).input.token).toBe("[redacted]");
    const agentSnap = createAgent(t.engine).snapshot();
    expect(agentSnap.actions.some((a) => a.name === "editor:readme.md.edit")).toBe(true);
    expect(analyzeApp(myApp).features.some((f) => f.name === "editor")).toBe(true);

    // Snapshot & hot-swap preserves scoped instance states cleanly
    const snap = t.engine.snapshot();
    expect(Object.keys(snap.scoped ?? {}).sort()).toEqual(["editor:notes.txt", "editor:readme.md"]);
    const restored = new Engine(myApp, snap);
    expect(restored.scopedState("editor:readme.md")?.draft).toBe("hello world");

    // Unmounting `"readme.md"` GCs its state & stops its timer while `"notes.txt"` stays intact!
    t.do("tabs.setOpen", { ids: ["notes.txt"] });
    t.screen();
    expect(t.scopedState("editor:readme.md")).toBeUndefined();
    expect(t.engine.timers().some((tm) => tm.name.startsWith("editor:readme.md"))).toBe(false);
    expect(t.scopedState("editor:notes.txt")?.draft).toBe("alice@notes.txt");

    // Unmounting all leaves 0 scoped instances retained
    t.do("tabs.setOpen", { ids: [] });
    t.screen();
    expect(t.engine.scopedInstances()).toEqual([]);
    expect(t.engine.snapshot().scoped).toBeUndefined();
  });

  test("`keepAlive: true` preserves state across unmount while sleeping timers, and rejects invalid `uses`", () => {
    const Keep = feature("keep", {
      scoped: true,
      keepAlive: true,
      state: { draft: text(), ticks: number(0) },
      actions: {
        set: { input: { v: text() }, run: (s, { v }) => { s.draft = v; } },
      },
      timers: {
        t: { every: () => 500, run: (s) => { s.ticks++; } },
      },
      view: (s) => <Text>{`${s.draft}:${s.ticks}`}</Text>,
    });

    const Host = feature("host", {
      state: { show: flag(true) },
      actions: { toggle: { run: (s) => { s.show = !s.show; } } },
      view: (s) => <Stack>{s.show && <Keep id="k1" />}</Stack>,
    });

    const t = new AppTest(app({ title: "KeepAlive", features: [Keep, Host], view: () => <Host /> }));
    t.screen();
    t.do("keep:k1.set", { v: "saved-draft" });
    t.wait(1.1);
    expect(t.scopedState("keep:k1")?.ticks).toBe(2);

    // Unmount -> state kept, timer sleeps
    t.do("host.toggle");
    t.screen();
    expect(t.scopedState("keep:k1")?.draft).toBe("saved-draft");
    t.wait(2.0);
    expect(t.scopedState("keep:k1")?.ticks).toBe(2);

    // Remount -> state restored and timer resumes
    t.do("host.toggle");
    t.screen();
    t.sees("saved-draft:2");
    t.wait(0.6);
    expect(t.scopedState("keep:k1")?.ticks).toBe(3);

    // Declaring a scoped feature in `uses` throws clearly at boot
    const Bad = feature("bad", {
      uses: { k: Keep },
      state: {},
      actions: {},
      view: () => null,
    });
    expect(() => new Engine(app({ title: "Bad", features: [Keep, Bad], view: () => <Bad /> }))).toThrow(/can't declare scoped feature/);
  });
});

describe("Typed Synchronous Events (`defineEvents` + `emit` + `on`)", () => {
  test("delivers validated events to singletons and mounted scoped instances with atomic rollback & loop guard", () => {
    const sync = defineSync({
      collections: { orders: collection("orders", { total: number() }) },
      mutators: {
        recordOrder: {
          input: { id: text(), total: number() },
          run: (tx, input) => tx.orders.put(input),
        },
      },
    });

    const events = defineEvents({
      orderPlaced: { orderId: text(), total: number() },
      ping: { n: number() },
      pong: { n: number() },
    });

    const Cart = feature("cart", {
      sync,
      events,
      state: { lastOrder: text() },
      actions: {
        checkout: {
          input: { orderId: text(), total: number() },
          run: (s, { orderId, total }, { mutate, emit }) => {
            s.lastOrder = orderId;
            mutate.recordOrder({ id: orderId, total });
            emit.orderPlaced({ orderId, total });
          },
        },
        startLoop: {
          run: (_s, _i, { emit }) => emit.ping({ n: 1 }),
        },
      },
      on: {
        pong: (_s, { n }, { emit }) => emit.ping({ n: n + 1 }),
      },
      view: (s) => <Text>{`Last: ${s.lastOrder}`}</Text>,
    });

    const Toast = feature("toast", {
      events,
      state: { msg: text(), failNext: flag(false) },
      actions: {
        armFailure: { run: (s) => { s.failNext = true; } },
      },
      on: {
        orderPlaced: (s, { orderId, total }) => {
          if (s.failNext) throw new Error("toast exploded");
          s.msg = `Order ${orderId} ($${total})`;
        },
        ping: (_s, { n }, { emit }) => emit.pong({ n: n + 1 }),
      },
      view: (s) => <Text>{s.msg}</Text>,
    });

    const Pane = feature("pane", {
      scoped: true,
      events,
      state: { seen: list(text()) },
      actions: {},
      on: {
        orderPlaced: (s, { orderId }) => {
          s.seen.push(orderId);
        },
      },
      view: (s) => <Text>{`seen=${s.seen.join(",")}`}</Text>,
    });

    const Host = feature("host", {
      state: { showP2: flag(true) },
      actions: { hideP2: { run: (s) => { s.showP2 = false; } } },
      view: (s) => (
        <Stack>
          <Cart />
          <Toast />
          <Pane id="p1" />
          {s.showP2 && <Pane id="p2" />}
        </Stack>
      ),
    });

    const engine = new Engine(
      app({
        title: "EventApp",
        sync,
        events,
        features: [Cart, Toast, Pane, Host],
        view: () => <Host />,
      }),
    );

    engine.render(noop);

    // 1. Happy path: fan-out delivers to Toast + mounted scoped Panes p1 and p2
    const ok = engine.apply({ type: "action", name: "cart.checkout", input: { orderId: "ord-1", total: 42 }, by: "person", at: 1, seed: 1 });
    expect(ok.error).toBeUndefined();
    expect(engine.state.cart.lastOrder).toBe("ord-1");
    expect(engine.state.toast.msg).toBe("Order ord-1 ($42)");
    expect(engine.scopedState("pane:p1")?.seen).toEqual(["ord-1"]);
    expect(engine.scopedState("pane:p2")?.seen).toEqual(["ord-1"]);
    expect(engine.db().orders.count()).toBe(1);

    // 2. Unmount p2 -> p2 stops receiving events
    engine.apply({ type: "action", name: "host.hideP2", input: {}, by: "person", at: 2, seed: 1 });
    engine.render(noop);
    engine.apply({ type: "action", name: "cart.checkout", input: { orderId: "ord-2", total: 10 }, by: "person", at: 3, seed: 1 });
    expect(engine.scopedState("pane:p1")?.seen).toEqual(["ord-1", "ord-2"]);
    expect(engine.scopedState("pane:p2")).toBeUndefined();

    // 3. Atomic rollback when a listener throws: Cart state, Pane p1 state, AND SyncStore outbox all roll back!
    engine.apply({ type: "action", name: "toast.armFailure", input: {}, by: "person", at: 4, seed: 1 });
    const fail = engine.apply({ type: "action", name: "cart.checkout", input: { orderId: "ord-3", total: 99 }, by: "person", at: 5, seed: 1 });
    expect(fail.error).toContain("toast exploded");
    expect(engine.state.cart.lastOrder).toBe("ord-2");
    expect(engine.scopedState("pane:p1")?.seen).toEqual(["ord-1", "ord-2"]);
    expect(engine.db().orders.has("ord-3")).toBe(false);
    expect(engine.syncStore!.pendingMutations().length).toBe(2);

    // 4. Re-entrant event loop throws cleanly instead of overflowing stack
    const loop = engine.apply({ type: "action", name: "cart.startLoop", input: {}, by: "person", at: 6, seed: 1 });
    expect(loop.error).toContain("Event loop detected");
  });
});

describe("Pillar 2: Mutation-Bound Optimistic Local UI Rollback (`sync.revertOnReject`)", () => {
  test("auto-restores optimistic UI state on permanent server rejection (including across hot-swap) and prunes on confirmation", () => {
    const sync = defineSync({
      collections: {
        issues: collection("issues", { title: text() }),
      },
      mutators: {
        createIssue: {
          input: { id: text(), title: text() },
          run: (tx, input) => {
            if (input.title.includes("FORBIDDEN")) throw new Error("forbidden title");
            tx.issues.put(input);
          },
        },
      },
    });

    const orderOfHooks: string[] = [];

    const Composer = feature("composer", {
      sync,
      state: {
        draft: text(),
        open: flag(true),
        lastError: text(),
      },
      actions: {
        setDraft: {
          input: { v: text() },
          run: (s, { v }) => {
            s.draft = v;
          },
        },
        submit: {
          run: (s, _, { uid, mutate, sync: ctrl }) => {
            const prevDraft = s.draft;
            const mid = mutate.createIssue({ id: uid(), title: prevDraft });
            s.draft = "";
            s.open = false;
            ctrl.revertOnReject(mid, { draft: prevDraft, open: true });
          },
        },
        submitThenThrow: {
          run: (s, _, { uid, mutate, sync: ctrl }) => {
            const prevDraft = s.draft;
            const mid = mutate.createIssue({ id: uid(), title: prevDraft });
            ctrl.revertOnReject(mid, { draft: prevDraft, open: true });
            throw new Error("local abort");
          },
        },
      },
      onRejected: (s, rej) => {
        orderOfHooks.push(`onRejected:draft=${s.draft}:open=${s.open}`);
        s.lastError = rej.error;
      },
      view: (s) => <Text>{`${s.open ? "OPEN" : "CLOSED"}:${s.draft}:${s.lastError}`}</Text>,
    });

    const myApp = app({ title: "RevertApp", sync, features: [Composer], view: () => <Composer /> });
    const t = new AppTest(myApp, undefined, { paused: true });

    // 1. Confirmed mutation prunes pendingRevert cleanly and keeps UI closed/cleared
    t.do("composer.setDraft", { v: "Fix login bug" });
    t.do("composer.submit");
    expect(t.engine.state.composer.draft).toBe("");
    expect(t.engine.state.composer.open).toBe(false);
    expect(t.engine.snapshot().pendingReverts?.length).toBe(1);

    t.flushSync();
    expect(t.db.issues.count()).toBe(1);
    expect(t.engine.state.composer.draft).toBe("");
    expect(t.engine.state.composer.open).toBe(false);
    expect(t.engine.snapshot().pendingReverts).toBeUndefined();

    // 2. Rejected mutation automatically restores draft & open BEFORE onRejected runs!
    t.do("composer.setDraft", { v: "Waitlist item" });
    t.do("composer.submit");
    expect(t.engine.state.composer.draft).toBe("");
    expect(t.engine.state.composer.open).toBe(false);

    t.rejectNext("createIssue", "permission_denied", "No write access");
    t.flushSync();
    expect(t.engine.state.composer.draft).toBe("Waitlist item");
    expect(t.engine.state.composer.open).toBe(true);
    expect(t.engine.state.composer.lastError).toBe("No write access");
    expect(orderOfHooks).toEqual(["onRejected:draft=Waitlist item:open=true"]);
    expect(t.engine.snapshot().pendingReverts).toBeUndefined();

    // 3. Hot-swap survival: pendingRevert serializes into Snapshot and still unwinds after Engine restore
    t.do("composer.submit");
    const snap = t.engine.snapshot();
    expect(snap.pendingReverts?.length).toBe(1);
    const hotSwapped = new Engine(myApp, snap);
    const mid = hotSwapped.syncStore!.pendingMutations()[0]!.id;
    hotSwapped.apply({
      type: "sync:pushed",
      response: {
        lastMutationId: mid,
        results: [{ id: mid, status: "rejected", code: "denied", error: "Denied after hot-swap" }],
      },
      at: 999,
      seed: 1,
    });
    expect(hotSwapped.state.composer.draft).toBe("Waitlist item");
    expect(hotSwapped.state.composer.open).toBe(true);
    expect(hotSwapped.state.composer.lastError).toBe("Denied after hot-swap");
    expect(hotSwapped.snapshot().pendingReverts).toBeUndefined();

    // 4. Local action throw rolls back pendingReverts atomically too
    const abort = hotSwapped.apply({ type: "action", name: "composer.submitThenThrow", input: {}, by: "person", at: 1000, seed: 2 });
    expect(abort.error).toContain("local abort");
    expect(hotSwapped.snapshot().pendingReverts).toBeUndefined();
  });

  test("restores the draft when the push response also has a pull, as the server sends by default", () => {
    const sync = defineSync({
      collections: { issues: collection("issues", { title: text() }) },
      mutators: {
        createIssue: { input: { id: text(), title: text() }, run: (tx, input) => tx.issues.put(input) },
      },
    });
    const Composer = feature("composer", {
      sync,
      state: { draft: text() },
      actions: {
        submit: {
          input: { title: text() },
          run: (s, { title }, { uid, mutate, sync: ctrl }) => {
            const mid = mutate.createIssue({ id: uid(), title });
            s.draft = "";
            ctrl.revertOnReject(mid, { draft: title });
          },
        },
      },
      view: (s) => <Text>{s.draft}</Text>,
    });
    const engine = new Engine(app({ title: "Inline", sync, features: [Composer], view: () => <Composer /> }));
    const server = createSyncServer(sync, {
      backend: memorySyncBackend(),
      enableBackgroundTimers: false,
      mutators: {
        createIssue: (tx, input) => {
          if (input.title === "Not allowed") throw reject("forbidden", "No write access");
          tx.issues.put(input);
        },
      },
    });

    // One push with both, so that the response has a rejection, a confirmation and a pull.
    engine.apply({ type: "action", name: "composer.submit", input: { title: "Not allowed" }, by: "person", at: 1, seed: 1 });
    engine.apply({ type: "action", name: "composer.submit", input: { title: "Allowed" }, by: "person", at: 2, seed: 2 });
    const store = engine.syncStore!;
    const response = server.push({
      protocolVersion: PROTOCOL_VERSION,
      schemaHash: sync.schemaHash,
      clientGroupId: store.clientGroupId,
      clientId: store.clientId,
      cookie: store.cookie,
      scopes: null,
      mutations: store.pendingMutations().map(({ id, name, input, timestamp }) => ({ id, name, input, timestamp })),
    });
    expect(response.pull).toBeDefined();
    engine.apply({ type: "sync:pushed", response, at: 3, seed: 3 });

    expect(engine.state.composer.draft).toBe("Not allowed");
    expect(store.collectionsView().issues!.all().map((issue) => issue.title)).toEqual(["Allowed"]);
    expect(engine.snapshot().pendingReverts).toBeUndefined();
  });
});

describe("An action that fails after signOut()", () => {
  test("keeps the synced data, the unsent changes and the session", () => {
    const sync = defineSync({
      collections: { issues: collection("issues", { title: text() }, { indexes: { byTitle: ["title"] } }) },
      mutators: {
        createIssue: { input: { id: text(), title: text() }, run: (tx, input) => tx.issues.put(input) },
      },
    });
    const Account = feature("account", {
      sync,
      state: {},
      actions: {
        create: { input: { id: text(), title: text() }, run: (_s, input, { mutate }) => void mutate.createIssue(input) },
        leave: { run: (_s, _input, { sync: ctrl }) => ctrl.signOut() },
        leaveThenFail: {
          run: (_s, _input, { mutate, sync: ctrl }) => {
            mutate.createIssue({ id: "3", title: "During" });
            ctrl.signOut();
            throw new Error("Couldn't leave");
          },
        },
      },
      view: () => <Text>Account</Text>,
    });
    const t = new AppTest(app({ title: "Leave", sync, features: [Account], view: () => <Account /> }), undefined, { paused: true });
    const run = (name: string) => t.engine.apply({ type: "action", name, input: {}, by: "person", at: 10, seed: 1 });

    t.do("account.create", { id: "1", title: "Sent" });
    t.flushSync();
    t.do("account.create", { id: "2", title: "Unsent" });
    const before = t.engine.syncStore!.snapshot();

    const failed = run("account.leaveThenFail");
    expect(failed.error).toContain("Couldn't leave");
    // `null` makes the app wipe what it stored.
    expect(failed.syncEffect.authChanged).toBeUndefined();
    expect(t.engine.syncStore!.snapshot()).toEqual(before);
    expect(t.db.issues.all().map((issue: { title: string }) => issue.title)).toEqual(["Sent", "Unsent"]);
    expect(t.db.issues.by("byTitle", "Sent").length).toBe(1);

    expect(run("account.leave").syncEffect.authChanged).toBeNull();
    expect(t.db.issues.count()).toBe(0);
  });
});
