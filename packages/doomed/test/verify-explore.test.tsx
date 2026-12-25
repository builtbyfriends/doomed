import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { exploreDetailed, replayExplore } from "@doomed/cli/agent/explore";
import { loadApp, type LoadedApp } from "@doomed/cli/agent/load";
import { loadProject } from "@doomed/cli/project";
import { app, collection, defineSync, feature, flag, list, number, Press, Stack, text, Text } from "../src/index";
import { createSyncServer, memorySyncBackend } from "@doomed/sync/server";

function loadedOf(built: ReturnType<typeof app>, createServer?: () => ReturnType<typeof createSyncServer>): LoadedApp {
  return {
    app: built,
    createServer: createServer ?? (() => undefined),
    directory: process.cwd(),
  };
}

// ============================================================================
// Layer 1: Universal Un-Gameable Oracles (Zero User `checks` Required)
// ============================================================================

test("Layer 1a (GGPO forced-rebase): catches impure mutator diverging on optimistic rebase with zero user checks", async () => {
  let externalCounter = 0;
  const sync = defineSync({
    collections: {
      items: collection("items", { title: text(""), seq: number(0) }),
    },
    mutators: {
      add: {
        input: { id: text("") },
        run: (tx, { id }) => {
          externalCounter += 1;
          tx.items.put({ id, title: "item", seq: externalCounter });
        },
      },
    },
  });

  const Main = feature("main", {
    sync,
    state: {},
    actions: {
      create: {
        run: (_s, _i, ctx) => {
          ctx.mutate.add({ id: ctx.uid() });
        },
      },
    },
    view: (_s, a) => (
      <Stack>
        <Press label="Create" onPress={() => a.create()} />
      </Stack>
    ),
  });

  const built = app({ title: "Impure", sync, features: [Main], view: () => <Main /> });
  const loaded = loadedOf(built, () => createSyncServer(sync, { backend: memorySyncBackend() }));

  const report = await exploreDetailed(loaded, { maxStates: 60, runs: 0 });
  expect(report.ok).toBe(false);
  expect(report.found?.found.problem).toContain("Non-deterministic mutator");
  expect(report.found?.found.steps.length).toBe(1);

  const replayed = replayExplore(loaded, report.found!.token);
  expect(replayed.result.problem).toContain("Non-deterministic mutator");
});

test("Layer 1b (Thimbleby UI graph): catches silent-drop enabled button with zero user checks", async () => {
  const Main = feature("main", {
    state: { count: number(0) },
    actions: {
      inc: { run: (s) => { s.count += 1; } },
      noop: { run: () => {} },
    },
    view: (s, a) => (
      <Stack>
        <Text>{`Count: ${s.count}`}</Text>
        <Press label="Inc" onPress={() => a.inc()} />
        <Press label="Export" onPress={() => a.noop()} />
      </Stack>
    ),
  });

  const built = app({ title: "SilentDrop", features: [Main], view: () => <Main /> });
  const report = await exploreDetailed(loadedOf(built), { maxStates: 40, runs: 0 });
  expect(report.ok).toBe(false);
  expect(report.found?.found.problem).toContain("Silent-drop control");
  expect(report.found?.found.problem).toContain("Export");
});

test("Layer 1b (Thimbleby UI graph): the place that is open may do nothing, but a place that isn't may not", async () => {
  const places = (goes: boolean) => {
    const Main = feature("main", {
      state: { isAway: flag(false) },
      actions: { go: { input: { isAway: flag() }, run: (s, { isAway }) => { if (goes) s.isAway = isAway; } } },
      view: (s, a) => (
        <Stack>
          <Press label="Home" selected={!s.isAway} onPress={() => a.go({ isAway: false })} />
          <Press label="Away" selected={s.isAway} onPress={() => a.go({ isAway: true })} />
        </Stack>
      ),
    });
    return loadedOf(app({ title: "Places", features: [Main], view: () => <Main /> }));
  };
  // Only the first screen, where Home is open.
  expect((await exploreDetailed(places(true), { maxStates: 1, runs: 0 })).ok).toBe(true);
  const report = await exploreDetailed(places(false), { maxStates: 40, runs: 0 });
  expect(report.found?.found.problem).toContain('"Away"');
});

test("Layer 1b (Thimbleby UI graph): catches dead-end trap screen with zero user checks and reproduces via dm1_ token", async () => {
  const Main = feature("main", {
    state: { archived: flag(false) },
    actions: {
      archive: { run: (s) => { s.archived = true; } },
    },
    view: (s, a) =>
      s.archived ? (
        <Stack>
          <Text>Archived forever</Text>
        </Stack>
      ) : (
        <Stack>
          <Press label="Archive" onPress={() => a.archive()} />
        </Stack>
      ),
  });

  const built = app({ title: "Trap", features: [Main], view: () => <Main /> });
  const loaded = loadedOf(built);
  const report = await exploreDetailed(loaded, { maxStates: 40, runs: 0 });
  expect(report.ok).toBe(false);
  expect(report.found?.found.problem).toContain("Dead-end screen");
  expect(report.found?.found.steps).toEqual([{ kind: "use", type: "Press", label: "Archive" }]);

  const replayed = replayExplore(loaded, report.found!.token);
  expect(replayed.result.problem).toContain("Dead-end screen");
});

test("Layer 1 (strict onViewError): catches view render throw instead of swallowing it into error boundary", async () => {
  const Main = feature("main", {
    state: { boom: flag(false) },
    actions: {
      trigger: { run: (s) => { s.boom = true; } },
    },
    view: (s, a) => {
      if (s.boom) throw new Error("view crashed!");
      return (
        <Stack>
          <Press label="Crash" onPress={() => a.trigger()} />
        </Stack>
      );
    },
  });

  const built = app({ title: "ViewCrash", features: [Main], view: () => <Main /> });
  const loaded = loadedOf(built);
  const report = await exploreDetailed(loaded, { maxStates: 40, runs: 0 });
  expect(report.ok).toBe(false);
  expect(report.found?.found.problem).toContain("view crashed!");
  expect(report.found?.found.steps.length).toBe(1);

  const replayed = replayExplore(loaded, report.found!.token);
  expect(replayed.result.problem).toContain("view crashed!");
});

test("Layer 1c (cross-tenant scopeFilter): catches leaky scopeFilter and passes properly isolated scopeFilter", async () => {
  const sync = defineSync({
    collections: {
      notes: collection("notes", { owner: text(""), body: text("") }),
    },
    mutators: {
      add: {
        input: { id: text(""), owner: text(""), body: text("") },
        run: (tx, input) => tx.notes.put(input),
      },
    },
  });
  const Main = feature("main", {
    sync,
    state: { open: flag(false) },
    actions: { toggle: { run: (s) => { s.open = !s.open; } } },
    view: (s, a) => (
      <Stack>
        <Text>{s.open ? "Open" : "Closed"}</Text>
        <Press label="Toggle" onPress={() => a.toggle()} />
      </Stack>
    ),
  });
  const built = app({ title: "ScopeTest", sync, features: [Main], view: () => <Main /> });

  // Leaky filter: allows every actor to read every row
  const leaky = loadedOf(built, () =>
    createSyncServer(sync, {
      backend: memorySyncBackend(),
      scopeFilter: () => true,
    }),
  );
  const leakyReport = await exploreDetailed(leaky, { maxStates: 40, runs: 0 });
  expect(leakyReport.ok).toBe(false);
  expect(leakyReport.found?.found.problem).toContain("Cross-tenant scopeFilter leak");

  // Properly isolated filter: only returns rows owned by `ctx.actor`
  const isolated = loadedOf(built, () =>
    createSyncServer(sync, {
      backend: memorySyncBackend(),
      scopeFilter: (_col, row, ctx) => row.owner === ctx?.actor,
    }),
  );
  const isolatedReport = await exploreDetailed(isolated, { maxStates: 40, runs: 0 });
  expect(isolatedReport.ok).toBe(true);
});

// ============================================================================
// Layer 2: Bounded Visited-State FIFO BFS (Shortest Traces & Exhaustive Proof)
// ============================================================================

test("Layer 2 (BFS): finds 5-step gated combo across 10 controls (1e-5 uniform odds) with provably shortest trace", async () => {
  const Main = feature("main", {
    state: { stage: number(0) },
    actions: {
      press: {
        input: { n: number(0) },
        run: (s, { n }) => {
          if (n === s.stage) s.stage += 1;
          else s.stage = 0;
        },
      },
    },
    checks: {
      "never reaches stage 5": (s) => s.stage < 5,
    },
    view: (s, a) => (
      <Stack>
        <Text>{`Stage ${s.stage}`}</Text>
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
          <Press label={`B${n}`} onPress={() => a.press({ n })} />
        ))}
      </Stack>
    ),
  });

  const built = app({ title: "Combo5", features: [Main], view: () => <Main /> });
  const loaded = loadedOf(built);
  const report = await exploreDetailed(loaded, { maxStates: 500, runs: 0 });
  expect(report.ok).toBe(false);
  expect(report.found?.run).toBe(0);
  expect(report.found?.found.problem).toContain("never reaches stage 5");
  expect(report.found?.found.steps).toEqual([
    { kind: "use", type: "Press", label: "B0" },
    { kind: "use", type: "Press", label: "B1" },
    { kind: "use", type: "Press", label: "B2" },
    { kind: "use", type: "Press", label: "B3" },
    { kind: "use", type: "Press", label: "B4" },
  ]);
  expect(replayExplore(loaded, report.found!.token).result.problem).toContain("never reaches stage 5");
});

test("Layer 2 (Exhaustive proof & false-positive controls): proves finite tab switcher + modal cleanly with zero false alarms", async () => {
  const Main = feature("main", {
    state: {
      tab: text("home"),
      modal: flag(false),
      dark: flag(false),
    },
    actions: {
      setTab: { input: { tab: text("home") }, run: (s, { tab }) => { s.tab = tab; } },
      openModal: { run: (s) => { s.modal = true; } },
      closeModal: { run: (s) => { s.modal = false; } },
      toggleDark: { run: (s) => { s.dark = !s.dark; } },
    },
    checks: {
      "valid tab": (s) => s.tab === "home" || s.tab === "settings",
    },
    view: (s, a) =>
      s.modal ? (
        <Stack>
          <Text>Modal open</Text>
          <Press label="Close" onPress={() => a.closeModal()} />
        </Stack>
      ) : (
        <Stack>
          <Text>{`Tab: ${s.tab} (${s.dark ? "dark" : "light"})`}</Text>
          <Press label="Home" onPress={() => a.setTab({ tab: "home" })} />
          <Press label="Settings" onPress={() => a.setTab({ tab: "settings" })} />
          <Press label="Theme" onPress={() => a.toggleDark()} />
          <Press label="Open Modal" onPress={() => a.openModal()} />
        </Stack>
      ),
  });

  const built = app({ title: "FiniteClean", features: [Main], view: () => <Main /> });
  const report = await exploreDetailed(loadedOf(built), { exhaustive: true, runs: 100 });
  expect(report.ok).toBe(true);
  expect(report.exhaustivelyVerified).toBe(true);
  expect(report.statesVisited).toBe(8); // 2 tabs * 2 modal * 2 dark
  expect(report.swarmRuns).toBe(0);
  expect(report.residualDiscoveryRate).toBe(0);
  expect(report.oracleFindings).toEqual([]);
});

test("Control (append-only history & real example apps): zero false positives on monotonic order log and examples/shop", async () => {
  const Orders = feature("orders", {
    state: { log: list(text("")) },
    actions: {
      place: { run: (s) => { s.log.push(`order-${s.log.length + 1}`); } },
    },
    checks: { "non-negative": (s) => s.log.length >= 0 },
    view: (s, a) => (
      <Stack>
        <Text>{`Orders: ${s.log.length}`}</Text>
        <Press label="Place Order" onPress={() => a.place()} />
      </Stack>
    ),
  });
  const appendReport = await exploreDetailed(loadedOf(app({ title: "Append", features: [Orders], view: () => <Orders /> })), {
    maxStates: 30,
    runs: 10,
  });
  expect(appendReport.ok).toBe(true);
  expect(appendReport.oracleFindings).toEqual([]);
  expect(appendReport.uniqueBuckets).toBeGreaterThan(0);
  expect(appendReport.residualDiscoveryRate).toBeGreaterThanOrEqual(0);
  expect(appendReport.residualDiscoveryRate).toBeLessThanOrEqual(1);

  // Real shipped example apps must pass cleanly with zero oracle false positives
  for (const rel of ["../../examples/shop", "../../examples/board"]) {
    const project = await loadProject(resolve(import.meta.dir, "../", rel));
    const loaded = await loadApp(project);
    const rep = await exploreDetailed(loaded, { maxStates: 80, runs: 25 });
    expect(rep.ok).toBe(true);
    expect(rep.oracleFindings.filter((f) => f.severity === "error")).toEqual([]);
  }
});

// ============================================================================
// Layer 3: Frontier-Launched Swarm DST Past BFS Horizon
// ============================================================================

test("Layer 3 (Frontier-launched swarm DST): catches deep fault past BFS depth/state cap and shrinks repro", async () => {
  const sync = defineSync({
    collections: {
      tasks: collection("tasks", { title: text(""), done: flag(false) }),
    },
    mutators: {
      add: {
        input: { id: text(""), title: text("") },
        run: (tx, input) => tx.tasks.put({ id: input.id, title: input.title, done: false }),
      },
    },
  });

  // Bug only triggers when user creates >= 5 tasks AND then triggers a sync rejection while count >= 5.
  // With `maxDepth: 2` and `maxStates: 12`, BFS cannot reach depth 6+ — frontier-launched swarm DST must find it!
  const Tasks = feature("tasks", {
    sync,
    state: { created: number(0) },
    actions: {
      addTask: {
        run: (s, _i, ctx) => {
          s.created += 1;
          ctx.mutate.add({ id: ctx.uid(), title: `T${s.created}` });
        },
      },
    },
    checks: {
      "no bad rejection at high count": (s, db) => {
        if (s.created >= 5 && db.tasks.count() < s.created) return false;
        return true;
      },
    },
    view: (s, a) => (
      <Stack>
        <Text>{`Created: ${s.created}`}</Text>
        <Press label="Add Task" onPress={() => a.addTask()} />
      </Stack>
    ),
  });

  const built = app({ title: "DeepFault", sync, features: [Tasks], view: () => <Tasks /> });
  const loaded = loadedOf(built, () => createSyncServer(sync, { backend: memorySyncBackend() }));

  // Cap BFS tightly so it cannot reach depth 6+ on its own
  const report = await exploreDetailed(loaded, { maxStates: 12, maxDepth: 2, runs: 80 });
  expect(report.ok).toBe(false);
  expect(report.found?.run).toBeGreaterThan(0); // found by frontier swarm, not BFS
  expect(report.found?.found.problem).toContain("no bad rejection at high count");

  const replayed = replayExplore(loaded, report.found!.token);
  expect(replayed.result.problem).toContain("no bad rejection at high count");
});

test("Layer 1b (Thimbleby UI graph): opening a link, copying and changing the theme are effects", async () => {
  const Main = feature("main", {
    state: {},
    actions: {
      source: { run: (_s, _i, { ui }) => ui.openUrl("https://example.com") },
      copy: { run: (_s, _i, { ui }) => ui.copy("text") },
      theme: { run: (_s, _i, { ui }) => ui.setTheme(ui.theme === "dark" ? "light" : "dark") },
    },
    view: (_s, a) => (
      <Stack>
        <Press label="Source" onPress={() => a.source()} />
        <Press label="Copy" onPress={() => a.copy()} />
        <Press label="Theme" onPress={() => a.theme()} />
      </Stack>
    ),
  });
  const report = await exploreDetailed(loadedOf(app({ title: "Outside", features: [Main], view: () => <Main /> })), { maxStates: 40, runs: 0 });
  expect(report.ok).toBe(true);
});

test("Layer 1b (Thimbleby UI graph): a look that the state decides isn't an effect of a button", async () => {
  const Main = feature("main", {
    state: { count: number(0) },
    actions: { inc: { run: (s) => { s.count += 1; } }, noop: { run: () => {} } },
    view: (_s, a) => (
      <Stack>
        <Press label="Inc" onPress={() => a.inc()} />
        <Press label="Dead" onPress={() => a.noop()} />
      </Stack>
    ),
  });
  const report = await exploreDetailed(loadedOf(app({ title: "Look", features: [Main], look: () => ({ theme: "dark" }), view: () => <Main /> })), { maxStates: 40, runs: 0 });
  expect(report.found?.found.problem).toContain('"Dead"');
});

test("Layer 1b (Thimbleby UI graph): Reset may do nothing at first, also when the limit is reached on the first screen", async () => {
  const views = (works: boolean) => {
    const Main = feature("main", {
      state: { count: number(0) },
      actions: { set: { input: { count: number() }, run: (s, { count }) => { s.count = count; } }, reset: { run: (s) => { if (works) s.count = 0; } } },
      view: (_s, a) => (
        <Stack>
          <Press label="Reset" onPress={() => a.reset()} />
          {[1, 2, 3, 4, 5, 6].map((count) => <Press key={count} label={`Set ${count}`} onPress={() => a.set({ count })} />)}
        </Stack>
      ),
    });
    return loadedOf(app({ title: "Reset", features: [Main], view: () => <Main /> }));
  };
  expect((await exploreDetailed(views(true), { maxStates: 5, runs: 0 })).ok).toBe(true);
  expect((await exploreDetailed(views(false), { maxStates: 5, runs: 0 })).found?.found.problem).toContain('"Reset"');
});

test("Layer 1b (Thimbleby UI graph): a press may do nothing on what people use with keys", async () => {
  const Main = feature("main", {
    state: { value: number(0) },
    actions: { set: { input: { value: number() }, run: (s, { value }) => { s.value = value; } } },
    view: (s, a) => (
      <Press label="Volume" onPress={() => {}} onKey={() => { a.set({ value: s.value + 1 }); return true; }} />
    ),
  });
  expect((await exploreDetailed(loadedOf(app({ title: "Slider", features: [Main], view: () => <Main /> })), { maxStates: 5, runs: 0 })).ok).toBe(true);
});
