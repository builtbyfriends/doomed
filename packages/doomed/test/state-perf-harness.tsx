/** @jsxImportSource doomed */
// Pure headless state-management, reactivity, layout, and sync performance scenarios.
// Zero native OS windows, zero FFI — shared by `test/state-perf.test.tsx` and `bench/headless.ts`.
import {
  app,
  choice,
  collection,
  defineInteraction,
  defineSync,
  feature,
  flag,
  Input,
  list,
  number,
  Press,
  record,
  Stack,
  Surface as Box,
  Text,
  text,
} from "../src";
import { estimatedMetrics } from "@doomed/window/text";
import { PROTOCOL_VERSION } from "@doomed/protocol/sync";
import { createSyncServer, memorySyncBackend } from "@doomed/sync/server";
import { SyncStore } from "@doomed/sync/store";
import { Engine } from "@doomed/ui/engine";
import { Surface as UiSurface } from "@doomed/ui/surface";
import { Viewport } from "@doomed/window/viewport";

export interface HeadlessPerfMetrics {
  /** 1. Toggling 1 widget in a 10-feature app (catches global widgetVersion invalidation storms). */
  widgetIsolation: {
    iterations: number;
    unrelatedFeatureRenders: number;
    p50Ms: number;
    p95Ms: number;
  };
  /** 2. Mutating 1 synced collection & flipping sync status in an 8-feature app (catches coarse sync versionStamp). */
  syncIsolation: {
    iterations: number;
    unrelatedFeatureRenders: number;
    statusFlipUnrelatedRenders: number;
    p50Ms: number;
    p95Ms: number;
  };
  /** 3. Running 120 FPS "frame" timer with 200 offline outbox mutations + 80 undo entries (catches eager beginTransaction clones). */
  frameTimerWithOutbox: {
    frames: number;
    outboxSize: number;
    undoSize: number;
    p50Ms: number;
    p95Ms: number;
    maxMs: number;
  };
  /** 4. Toggling 1 boolean in a feature holding a 5,000-item list (catches whole-feature shapeProblem re-validation). */
  dirtyFieldValidation: {
    listSize: number;
    iterations: number;
    p50Ms: number;
    p95Ms: number;
  };
  /** 5. Moving row #10 to #990 in a 1,000-row keyed list (catches prefix/suffix-only reuse.ts middle miss). */
  keyedListReorder: {
    rows: number;
    reusedRowElements: number;
    componentReruns: number;
    p50Ms: number;
    p95Ms: number;
  };
  /** 6. Mounting and unmounting 400 dynamic defineInteraction widgets (catches unbounded widget state leak). */
  widgetLifecycleGc: {
    created: number;
    retainedAfterUnmount: number;
    snapshotMs: number;
  };
  /** 7. SyncStore rebase (5,000 confirmed rows x 40 pending outbox ops), secondary index lookup, and hot-swap snapshot. */
  syncRebaseAndSnapshot: {
    confirmedRows: number;
    outboxOps: number;
    rebasePointPatchP50Ms: number;
    rebaseScanAllP50Ms: number;
    indexedLookupUs: number;
    snapshotMs: number;
  };
  /** 8. Headless 5,000-row typing, filtering, and 120 Hz scrolling pipeline (Engine + Surface + Viewport, zero OS window). */
  headless5kPipeline: {
    rows: number;
    typingP50Ms: number;
    typingP95Ms: number;
    filter5kP50Ms: number;
    filter5kP95Ms: number;
    scroll120HzP50Ms: number;
    scroll120HzP95Ms: number;
  };
  /** 9. Head-to-head: inline 5k-task view filter vs. Salsa `derived` + early-cutoff badges. */
  derivedVsInline: {
    rows: number;
    inlineFilterRuns: number;
    derivedFilterRuns: number;
    inlineTypingP50Ms: number;
    derivedTypingP50Ms: number;
    inlineBadgeRenders: number;
    derivedBadgeRenders: number;
  };
  /** 10. Field-level `uses` isolation: 120 Hz producer cursor ticks with 8 sibling readers on another field. */
  fieldUsesIsolation: {
    ticks: number;
    unrelatedSiblingRenders: number;
    p50Ms: number;
    p95Ms: number;
  };
  /** 11. Scoped feature lifecycle GC: mounting & unmounting 400 `scoped: true` instances with derived + timers. */
  scopedLifecycleGc: {
    created: number;
    retainedAfterUnmount: number;
    batchMs: number;
    snapshotMs: number;
  };
}

export interface HeadlessPerfOptions {
  /** Compact mode for fast unit test execution (~1s); full mode for `bench/headless.ts`. */
  fast?: boolean;
}

const round = (v: number, places = 3) => {
  const f = 10 ** places;
  return Math.round(v * f) / f;
};

function quantile(samples: readonly number[], q: number): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((q / 100) * sorted.length) - 1));
  return sorted[idx]!;
}

const noopCall = () => {};

/** 1. Unrelated Widget Toggle Isolation */
export function benchWidgetIsolation(iterations = 120): HeadlessPerfMetrics["widgetIsolation"] {
  const PopoverToggle = defineInteraction("perf-popover", {
    state: { open: flag(false) },
    transitions: {
      toggle: (s) => {
        s.open = !s.open;
      },
    },
    view: (s, send) => <Press label={s.open ? "Close Popover" : "Open Popover"} onPress={() => send.toggle()} />,
  });

  let unrelatedRenders = 0;
  const siblings = Array.from({ length: 9 }, (_, i) =>
    feature(`sib_${i}`, {
      state: { label: text(`Panel ${i}`) },
      actions: {},
      view: (s) => {
        unrelatedRenders++;
        return (
          <Box label={s.label}>
            <Text>{s.label}</Text>
          </Box>
        );
      },
    }),
  );

  const Host = feature("host", {
    state: {},
    actions: {},
    view: () => <PopoverToggle id="hdr" />,
  });

  const engine = new Engine(
    app({
      title: "WidgetIso",
      features: [Host, ...siblings],
      view: () => (
        <Stack>
          <Host />
          {siblings.map((S, i) => (
            <S key={i} />
          ))}
        </Stack>
      ),
    }),
    undefined,
    false,
    false,
  );

  const widgetCall = (id: string, transition: string, input: any) => {
    engine.apply({ type: "widget", id, transition, input, at: 1, seed: 1 });
  };
  engine.render(noopCall, widgetCall);
  unrelatedRenders = 0;

  const samples: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    engine.apply({ type: "widget", id: "perf-popover:hdr", transition: "toggle", input: {}, at: 10 + i, seed: i + 1 });
    engine.render(noopCall, widgetCall);
    samples.push(performance.now() - t0);
  }

  return {
    iterations,
    unrelatedFeatureRenders: unrelatedRenders,
    p50Ms: round(quantile(samples, 50)),
    p95Ms: round(quantile(samples, 95)),
  };
}

/** 2. Unrelated Sync Collection & Status Flip Isolation */
export function benchSyncIsolation(iterations = 100): HeadlessPerfMetrics["syncIsolation"] {
  const sync = defineSync({
    collections: {
      tasks: collection("tasks", { title: text(), status: choice(["open", "done"]) }, { indexes: { byStatus: ["status"] } }),
      comments: collection("comments", { body: text() }),
      projects: collection("projects", { name: text() }),
    },
    mutators: {
      addComment: {
        input: { id: text(), body: text() },
        run: (tx, input) => {
          tx.comments.put(input);
        },
      },
    },
  });

  let commentMutationUnrelated = 0;
  let statusFlipUnrelated = 0;
  let phase: "comment" | "status" | "boot" = "boot";

  const CommentFeed = feature("comments_view", {
    sync,
    state: {},
    actions: {
      post: {
        input: { id: text(), body: text() },
        run: (_s, input, { mutate }) => mutate.addComment(input),
      },
    },
    view: (_s, _a, db) => <Text>{`Comments: ${db.comments.count()}`}</Text>,
  });

  const taskFeatures = Array.from({ length: 7 }, (_, i) =>
    feature(`tasks_panel_${i}`, {
      sync,
      state: {},
      actions: {},
      view: (_s, _a, db) => {
        if (phase === "comment") commentMutationUnrelated++;
        else if (phase === "status") statusFlipUnrelated++;
        return <Text>{`Panel ${i}: ${db.tasks.count()} tasks / ${db.projects.count()} projects`}</Text>;
      },
    }),
  );

  const engine = new Engine(
    app({
      title: "SyncIso",
      sync,
      features: [CommentFeed, ...taskFeatures],
      view: () => (
        <Stack>
          <CommentFeed />
          {taskFeatures.map((F, i) => (
            <F key={i} />
          ))}
        </Stack>
      ),
    }),
    undefined,
    false,
    false,
  );

  engine.render(noopCall);

  const samples: number[] = [];
  phase = "comment";
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    engine.apply({ type: "action", name: "comments_view.post", input: { id: `c_${i}`, body: `msg ${i}` }, by: "person", at: 100 + i, seed: i + 1 });
    engine.render(noopCall);
    samples.push(performance.now() - t0);
  }

  phase = "status";
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    engine.apply({ type: "sync:status", syncing: i % 2 === 0, at: 1000 + i, seed: i + 1 });
    engine.render(noopCall);
    samples.push(performance.now() - t0);
  }

  return {
    iterations,
    unrelatedFeatureRenders: commentMutationUnrelated,
    statusFlipUnrelatedRenders: statusFlipUnrelated,
    p50Ms: round(quantile(samples, 50)),
    p95Ms: round(quantile(samples, 95)),
  };
}

/** 3. 120 FPS Frame Timer With Heavy Offline Outbox & Undo History */
export function benchFrameTimerWithOutbox(frames = 180, outboxSize = 200, undoSize = 80): HeadlessPerfMetrics["frameTimerWithOutbox"] {
  const sync = defineSync({
    collections: {
      notes: collection("notes", { title: text(), rev: number(0) }),
    },
    mutators: {
      putNote: {
        input: { id: text(), title: text(), rev: number(0) },
        inverse: (tx, { id }) => {
          const prev = tx.notes.get(id);
          return prev ? { name: "putNote", input: prev } : null;
        },
        run: (tx, input) => {
          tx.notes.put(input);
        },
      },
    },
  });

  const Anim = feature("anim", {
    sync,
    state: { x: number(0), running: flag(true) },
    actions: {
      seedNote: {
        input: { id: text(), title: text(), rev: number(0) },
        run: (_s, input, { mutate }) => mutate.putNote(input),
      },
    },
    timers: {
      step: {
        every: (s) => (s.running ? "frame" : null),
        run: (s) => {
          s.x = (s.x + 1) % 1000;
        },
      },
    },
    view: (s) => <Text>{`x=${s.x}`}</Text>,
  });

  const engine = new Engine(app({ title: "AnimOutbox", sync, features: [Anim], view: () => <Anim /> }), undefined, false, false);

  // Seed initial note so inverse captures real undo entries, then queue offline outbox mutations.
  for (let i = 0; i < Math.min(undoSize, outboxSize); i++) {
    engine.apply({ type: "action", name: "anim.seedNote", input: { id: "n_shared", title: `rev_${i}`, rev: i }, by: "person", at: 10 + i, seed: i + 1 });
  }
  for (let i = Math.min(undoSize, outboxSize); i < outboxSize; i++) {
    engine.apply({ type: "action", name: "anim.seedNote", input: { id: `n_${i}`, title: `offline_${i}`, rev: i }, by: "person", at: 500 + i, seed: i + 1 });
  }
  engine.render(noopCall);

  const samples: number[] = [];
  for (let f = 0; f < frames; f++) {
    const t0 = performance.now();
    engine.apply({ type: "timer", name: "anim.step", at: 2000 + f * 8, seed: f + 1 });
    engine.render(noopCall);
    samples.push(performance.now() - t0);
  }

  return {
    frames,
    outboxSize: engine.syncStore!.pendingMutations().length,
    undoSize: Math.min(undoSize, outboxSize),
    p50Ms: round(quantile(samples, 50)),
    p95Ms: round(quantile(samples, 95)),
    maxMs: round(Math.max(...samples)),
  };
}

/** 4. Single-Field Mutation Inside a Feature Holding a 5,000-Item List */
export function benchDirtyFieldValidation(listSize = 5_000, iterations = 40): HeadlessPerfMetrics["dirtyFieldValidation"] {
  const BigFeature = feature("big", {
    state: {
      flagged: flag(false),
      rows: list(record({ id: number(), label: text(), score: number() })),
    },
    actions: {
      seed: {
        input: { n: number() },
        run: (s, { n }) => {
          for (let i = 0; i < n; i++) s.rows.push({ id: i, label: `Item ${i}`, score: i * 3 });
        },
      },
      toggle: {
        run: (s) => {
          s.flagged = !s.flagged;
        },
      },
    },
    view: (s) => <Text>{`flagged=${s.flagged} count=${s.rows.length}`}</Text>,
  });

  const engine = new Engine(app({ title: "BigList", features: [BigFeature], view: () => <BigFeature /> }), undefined, false, false);
  engine.apply({ type: "action", name: "big.seed", input: { n: listSize }, by: "person", at: 1, seed: 1 });
  engine.render(noopCall);

  const samples: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    engine.apply({ type: "action", name: "big.toggle", input: {}, by: "person", at: 100 + i, seed: i + 1 });
    samples.push(performance.now() - t0);
  }

  return {
    listSize,
    iterations,
    p50Ms: round(quantile(samples, 50)),
    p95Ms: round(quantile(samples, 95)),
  };
}

/** 5. Keyed List Middle-Move Reuse (Row #10 <-> Row #990 in a 1,000-Row List) */
export function benchKeyedListReorder(rows = 1_000, swaps = 12): HeadlessPerfMetrics["keyedListReorder"] {
  let componentReruns = 0;
  const RowItem = ({ item }: { item: { id: number; name: string } }) => {
    componentReruns++;
    return (
      <Box key={item.id} label={item.name}>
        <Text>{item.name}</Text>
      </Box>
    );
  };

  const ListFeat = feature("reorder", {
    state: {
      items: list(record({ id: number(), name: text() })),
    },
    actions: {
      seed: {
        input: { n: number() },
        run: (s, { n }) => {
          for (let i = 0; i < n; i++) s.items.push({ id: i, name: `Row ${i}` });
        },
      },
      moveFar: {
        run: (s) => {
          const from = 10;
          const to = s.items.length - 10;
          const [moved] = s.items.splice(from, 1);
          if (moved) s.items.splice(to, 0, moved);
        },
      },
    },
    view: (s) => (
      <Stack>
        {s.items.map((item) => (
          <RowItem key={item.id} item={item} />
        ))}
      </Stack>
    ),
  });

  const engine = new Engine(app({ title: "Reorder", features: [ListFeat], view: () => <ListFeat /> }), undefined, false, false);
  engine.apply({ type: "action", name: "reorder.seed", input: { n: rows }, by: "person", at: 1, seed: 1 });
  let prevScreen = engine.render(noopCall);
  const prevRowSet = new Set(prevScreen[0]!.props.children as object[]);
  componentReruns = 0;

  let lastReused = 0;
  const samples: number[] = [];
  for (let i = 0; i < swaps; i++) {
    const t0 = performance.now();
    engine.apply({ type: "action", name: "reorder.moveFar", input: {}, by: "person", at: 100 + i, seed: i + 1 });
    const nextScreen = engine.render(noopCall);
    samples.push(performance.now() - t0);
    const nextChildren = nextScreen[0]!.props.children as object[];
    if (i === 0) {
      let reused = 0;
      for (const el of nextChildren) if (prevRowSet.has(el)) reused++;
      lastReused = reused;
    }
    prevScreen = nextScreen;
  }

  return {
    rows,
    reusedRowElements: lastReused,
    componentReruns,
    p50Ms: round(quantile(samples, 50)),
    p95Ms: round(quantile(samples, 95)),
  };
}

/** 6. Dynamic Widget Mount/Unmount Memory Bound */
export function benchWidgetLifecycleGc(count = 400): HeadlessPerfMetrics["widgetLifecycleGc"] {
  const RowMenu = defineInteraction("row-menu", {
    state: { open: flag(false), highlighted: number(0) },
    transitions: {
      open: (s) => {
        s.open = true;
      },
    },
    view: (s, send) => <Press label={s.open ? "Open" : "Menu"} onPress={() => send.open()} />,
  });

  const Screen = feature("menus", {
    state: { batch: number(0), visible: flag(true) },
    actions: {
      nextBatch: {
        run: (s) => {
          s.batch++;
          s.visible = true;
        },
      },
      hideAll: {
        run: (s) => {
          s.visible = false;
        },
      },
    },
    view: (s) => (
      <Stack>
        {s.visible &&
          Array.from({ length: 40 }, (_, i) => <RowMenu key={`${s.batch}_${i}`} id={`m_${s.batch}_${i}`} />)}
      </Stack>
    ),
  });

  const engine = new Engine(app({ title: "WidgetGC", features: [Screen], view: () => <Screen /> }), undefined, false, false);
  const batches = Math.max(1, Math.floor(count / 40));
  for (let b = 0; b < batches; b++) {
    engine.apply({ type: "action", name: "menus.nextBatch", input: {}, by: "person", at: b + 1, seed: b + 1 });
    engine.render(noopCall);
  }
  engine.apply({ type: "action", name: "menus.hideAll", input: {}, by: "person", at: 999, seed: 999 });
  engine.render(noopCall);

  const t0 = performance.now();
  const snap = engine.snapshot();
  const snapshotMs = performance.now() - t0;

  return {
    created: batches * 40,
    retainedAfterUnmount: Object.keys(snap.widgets ?? {}).length,
    snapshotMs: round(snapshotMs),
  };
}

/** 7. SyncStore Rebase (Point Patch vs. Collection Scan), Secondary Index Lookup, and Hot-Swap Snapshot */
export function benchSyncRebaseAndSnapshot(
  confirmedRows = 5_000,
  outboxOps = 40,
): HeadlessPerfMetrics["syncRebaseAndSnapshot"] {
  const schema = defineSync({
    collections: {
      items: collection(
        "items",
        { title: text(), bucket: number(0), count: number(0) },
        { indexes: { byBucket: ["bucket"] } },
      ),
    },
    mutators: {
      pointPatch: {
        input: { id: text(), delta: number(1) },
        run: (tx, { id, delta }) => {
          const row = tx.items.get(id);
          if (row) tx.items.patch(id, { count: row.count + delta });
        },
      },
      scanAndPatch: {
        input: { id: text() },
        run: (tx, { id }) => {
          const total = tx.items.all().length;
          tx.items.patch(id, { count: total });
        },
      },
    },
  });

  const seedRows = Array.from({ length: confirmedRows }, (_, i) => ({
    id: `it_${i}`,
    title: `Row ${i}`,
    bucket: i % 50,
    count: i,
  }));

  const server = createSyncServer(schema, { backend: memorySyncBackend({ seed: { items: seedRows } }) });
  const boot = server.pull({
    protocolVersion: PROTOCOL_VERSION,
    schemaHash: schema.schemaHash,
    clientGroupId: "cg_perf",
    clientId: "cl_perf",
    cookie: null,
    scopes: null,
  });

  // 7a. Point-patch rebase throughput
  const storePoint = new SyncStore(schema, { clientGroupId: "cg_perf", clientId: "cl_perf" });
  storePoint.applyPullResponse(boot, 100);
  for (let i = 0; i < outboxOps; i++) {
    storePoint.enqueue("pointPatch", { id: `it_${i}`, delta: 1 }, 200 + i);
  }
  const pointSamples: number[] = [];
  for (let r = 0; r < 15; r++) {
    const t0 = performance.now();
    storePoint.applyPullResponse(
      {
        cookie: { version: 2 + r },
        lastMutationIds: {},
        patch: [{ op: "put", collection: "items", value: { id: `it_${confirmedRows - 1}`, title: `Remote ${r}`, bucket: 1, count: r } }],
      },
      300 + r,
    );
    pointSamples.push(performance.now() - t0);
  }

  // 7b. Scan-all rebase throughput (exercises tx.items.all() inside rebase)
  const scanOps = Math.min(12, outboxOps);
  const storeScan = new SyncStore(schema, { clientGroupId: "cg_scan", clientId: "cl_scan" });
  storeScan.applyPullResponse(boot, 100);
  for (let i = 0; i < scanOps; i++) {
    storeScan.enqueue("scanAndPatch", { id: `it_${i}` }, 200 + i);
  }
  const scanSamples: number[] = [];
  for (let r = 0; r < 5; r++) {
    const t0 = performance.now();
    storeScan.applyPullResponse(
      {
        cookie: { version: 2 + r },
        lastMutationIds: {},
        patch: [{ op: "put", collection: "items", value: { id: `it_${confirmedRows - 2}`, title: `Scan ${r}`, bucket: 2, count: r } }],
      },
      400 + r,
    );
    scanSamples.push(performance.now() - t0);
  }

  // 7c. Secondary index lookup latency (O(matches + k))
  const views = storePoint.collectionsView();
  const idxIterations = 200;
  const idxStart = performance.now();
  let matched = 0;
  for (let i = 0; i < idxIterations; i++) {
    matched += views.items.by("byBucket", i % 50).length;
  }
  const indexedLookupUs = ((performance.now() - idxStart) * 1000) / idxIterations;
  if (matched === 0) throw new Error("Unexpected empty index lookup");

  // 7d. Hot-swap full snapshot time
  const snapStart = performance.now();
  storePoint.snapshot();
  const snapshotMs = performance.now() - snapStart;

  server.stop();
  return {
    confirmedRows,
    outboxOps,
    rebasePointPatchP50Ms: round(quantile(pointSamples, 50)),
    rebaseScanAllP50Ms: round(quantile(scanSamples, 50)),
    indexedLookupUs: round(indexedLookupUs, 2),
    snapshotMs: round(snapshotMs),
  };
}

/** 8. Full Headless 5,000-Row Typing, Filtering, and 120 Hz Scrolling Pipeline (Zero OS Window) */
export function benchHeadless5kPipeline(rows = 5_000, samplesCount = 20): HeadlessPerfMetrics["headless5kPipeline"] {
  const staticRows = Array.from({ length: rows }, (_, i) => `Row ${i + 1} — item ${((i * 7919) % 9973).toString().padStart(4, "0")}`);

  const Bench = feature("bench", {
    state: { echo: text(), filter: text() },
    actions: {
      setEcho: { input: { v: text() }, run: (s, { v }) => { s.echo = v; } },
      setFilter: { input: { v: text() }, run: (s, { v }) => { s.filter = v; } },
    },
    view: (s, a) => {
      const q = s.filter;
      const shown = q ? staticRows.filter((r) => r.includes(q)) : staticRows;
      return (
        <Stack gap="sm">
          <Text size="lg" role="heading">{s.echo || "Bench"}</Text>
          <Input label="Echo" value={s.echo} onChange={(v) => a.setEcho({ v })} />
          <Input label="Filter" value={s.filter} onChange={(v) => a.setFilter({ v })} />
          <Stack label="Rows">
            {shown.map((row) => (
              <Text key={row}>{row}</Text>
            ))}
          </Stack>
        </Stack>
      );
    },
  });

  const engine = new Engine(app({ title: "Headless5k", features: [Bench], view: () => <Bench /> }), undefined, false, false);
  const viewport = new Viewport(() => {});
  let surface!: UiSurface;

  const act = (name: string, input: any) => {
    engine.apply({ type: "action", name, input, by: "person", at: 1, seed: 1 });
    surface.changed();
  };

  surface = new UiSurface({
    metrics: estimatedMetrics,
    width: 900,
    height: 700,
    animate: false,
    render: () => engine.render(act),
    draw: (shapes, page) => {
      viewport.draw(shapes, page, 700);
    },
    copy() {},
  });
  surface.draw();

  // Typing latency
  const typing: number[] = [];
  for (let i = 0; i < samplesCount; i++) {
    const t0 = performance.now();
    act("bench.setEcho", { v: i % 2 === 0 ? "a" : "" });
    surface.draw();
    typing.push(performance.now() - t0);
  }

  // Filtering 5,000 rows latency
  const filtering: number[] = [];
  for (let i = 0; i < samplesCount; i++) {
    const t0 = performance.now();
    act("bench.setFilter", { v: i % 2 === 0 ? "7" : "" });
    surface.draw();
    filtering.push(performance.now() - t0);
  }

  // Scrolling 5,000 rows
  const scrollSamples: number[] = [];
  for (let i = 0; i < samplesCount * 2; i++) {
    const t0 = performance.now();
    surface.handle({ type: "scroll", by: 20 });
    surface.draw();
    viewport.shapes(700);
    scrollSamples.push(performance.now() - t0);
  }

  return {
    rows,
    typingP50Ms: round(quantile(typing, 50)),
    typingP95Ms: round(quantile(typing, 95)),
    filter5kP50Ms: round(quantile(filtering, 50)),
    filter5kP95Ms: round(quantile(filtering, 95)),
    scroll120HzP50Ms: round(quantile(scrollSamples, 50)),
    scroll120HzP95Ms: round(quantile(scrollSamples, 95)),
  };
}

/** 9. Head-to-Head: Inline 5k-Task Filter & Badge vs. Salsa `derived` + Early-Cutoff */
export function benchDerivedVsInline(rows = 5_000, iterations = 30): HeadlessPerfMetrics["derivedVsInline"] {
  const schema = defineSync({
    collections: {
      tasks: collection(
        "tasks",
        { title: text(), status: choice(["open", "done"]) },
        { indexes: { byStatus: ["status"] } },
      ),
    },
    mutators: {
      rename: {
        input: { id: text(), title: text() },
        run: (tx, { id, title }) => tx.tasks.patch(id, { title }),
      },
    },
  });

  const seedTasks = Array.from({ length: rows }, (_, i) => ({
    id: `t_${i}`,
    title: `Task ${i} item ${i % 97}`,
    status: (i % 3 === 0 ? "done" : "open") as "open" | "done",
  }));

  const pullBoot = {
    cookie: { version: 1 },
    lastMutationIds: {},
    patch: seedTasks.map((value) => ({ op: "put" as const, collection: "tasks", value })),
  };

  // --- A. Old pattern: inline filter inside view + 5 sibling badges reading db.tasks directly ---
  let inlineFilterRuns = 0;
  let inlineBadgeRenders = 0;

  const InlineBoard = feature("board", {
    sync: schema,
    state: { echo: text(), filter: text("item 7") },
    actions: {
      setEcho: { input: { v: text() }, run: (s, { v }) => { s.echo = v; } },
      rename: { input: { id: text(), title: text() }, run: (_s, i, { mutate }) => { mutate.rename(i); } },
    },
    view: (s, _a, db) => {
      inlineFilterRuns++;
      const q = s.filter.toLowerCase();
      const shown = db.tasks.all().filter((t) => !q || t.title.toLowerCase().includes(q));
      return <Text>{`${s.echo}:${shown.length}`}</Text>;
    },
  });
  const inlineBadges = Array.from({ length: 5 }, (_, i) =>
    feature(`ibadge_${i}`, {
      sync: schema,
      state: {},
      actions: {},
      view: (_s, _a, db) => {
        inlineBadgeRenders++;
        return <Text>{`open=${db.tasks.by("byStatus", "open").length}`}</Text>;
      },
    }),
  );

  const inlineEng = new Engine(
    app({
      title: "Inline5k",
      sync: schema,
      features: [InlineBoard, ...inlineBadges],
      view: () => (
        <Stack>
          <InlineBoard />
          {inlineBadges.map((B, i) => (
            <B key={i} />
          ))}
        </Stack>
      ),
    }),
    undefined,
    false,
    false,
  );
  inlineEng.apply({ type: "sync:pulled", response: pullBoot, at: 1, seed: 1 });
  inlineEng.render(noopCall);
  inlineFilterRuns = 0;
  inlineBadgeRenders = 0;

  const inlineTyping: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    inlineEng.apply({ type: "action", name: "board.setEcho", input: { v: `k${i}` }, by: "person", at: 10 + i, seed: i + 1 });
    inlineEng.render(noopCall);
    inlineTyping.push(performance.now() - t0);
  }
  const renames = Math.min(20, iterations);
  for (let i = 0; i < renames; i++) {
    inlineEng.apply({ type: "action", name: "board.rename", input: { id: `t_${i}`, title: `Renamed ${i}` }, by: "person", at: 500 + i, seed: i + 1 });
    inlineEng.render(noopCall);
  }

  // --- B. New pattern: Salsa `derived` + early-cutoff badges via `uses.board.derived` ---
  let derivedFilterRuns = 0;
  let derivedBadgeRenders = 0;

  const DerivedBoard = feature("board", {
    sync: schema,
    state: { echo: text(), filter: text("item 7") },
    derived: {
      visible: (s, db) => {
        derivedFilterRuns++;
        const q = s.filter.toLowerCase();
        return db.tasks.all().filter((t) => !q || t.title.toLowerCase().includes(q));
      },
      openCount: (_s, db) => db.tasks.by("byStatus", "open").length,
    },
    actions: {
      setEcho: { input: { v: text() }, run: (s, { v }) => { s.echo = v; } },
      rename: { input: { id: text(), title: text() }, run: (_s, i, { mutate }) => { mutate.rename(i); } },
    },
    view: (s, _a, _db, _u, d) => <Text>{`${s.echo}:${d.visible.length}`}</Text>,
  });
  const derivedBadges = Array.from({ length: 5 }, (_, i) =>
    feature(`dbadge_${i}`, {
      uses: { board: DerivedBoard },
      state: {},
      actions: {},
      view: (_s, _a, _db, { board }) => {
        derivedBadgeRenders++;
        return <Text>{`open=${board.derived.openCount}`}</Text>;
      },
    }),
  );

  const derivedEng = new Engine(
    app({
      title: "Derived5k",
      sync: schema,
      features: [DerivedBoard, ...derivedBadges],
      view: () => (
        <Stack>
          <DerivedBoard />
          {derivedBadges.map((B, i) => (
            <B key={i} />
          ))}
        </Stack>
      ),
    }),
    undefined,
    false,
    false,
  );
  derivedEng.apply({ type: "sync:pulled", response: pullBoot, at: 1, seed: 1 });
  derivedEng.render(noopCall);
  derivedFilterRuns = 0;
  derivedBadgeRenders = 0;

  const derivedTyping: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = performance.now();
    derivedEng.apply({ type: "action", name: "board.setEcho", input: { v: `k${i}` }, by: "person", at: 10 + i, seed: i + 1 });
    derivedEng.render(noopCall);
    derivedTyping.push(performance.now() - t0);
  }
  const typingDerivedFilterRuns = derivedFilterRuns;
  for (let i = 0; i < renames; i++) {
    derivedEng.apply({ type: "action", name: "board.rename", input: { id: `t_${i}`, title: `Renamed ${i}` }, by: "person", at: 500 + i, seed: i + 1 });
    derivedEng.render(noopCall);
  }

  return {
    rows,
    inlineFilterRuns: iterations,
    derivedFilterRuns: typingDerivedFilterRuns,
    inlineTypingP50Ms: round(quantile(inlineTyping, 50)),
    derivedTypingP50Ms: round(quantile(derivedTyping, 50)),
    inlineBadgeRenders,
    derivedBadgeRenders,
  };
}

/** 10. Field-Level `uses` Isolation (120 Hz Cursor Ticks vs. 8 Sibling Features Reading `userId`) */
export function benchFieldUsesIsolation(ticks = 120): HeadlessPerfMetrics["fieldUsesIsolation"] {
  let unrelatedSiblingRenders = 0;
  const Cursor = feature("cursor", {
    state: { x: number(0), userId: text("u1") },
    actions: { tick: { run: (s) => { s.x = (s.x + 1) % 1000; } } },
    view: (s) => <Text>{`x=${s.x}`}</Text>,
  });
  const siblings = Array.from({ length: 8 }, (_, i) =>
    feature(`reader_${i}`, {
      uses: { c: Cursor },
      state: {},
      actions: {},
      view: (_s, _a, _db, { c }) => {
        unrelatedSiblingRenders++;
        return <Text>{`Panel ${i}: ${c.state.userId}`}</Text>;
      },
    }),
  );

  const engine = new Engine(
    app({
      title: "FieldUsesIso",
      features: [Cursor, ...siblings],
      view: () => (
        <Stack>
          <Cursor />
          {siblings.map((S, i) => (
            <S key={i} />
          ))}
        </Stack>
      ),
    }),
    undefined,
    false,
    false,
  );
  engine.render(noopCall);
  unrelatedSiblingRenders = 0;

  const samples: number[] = [];
  for (let i = 0; i < ticks; i++) {
    const t0 = performance.now();
    engine.apply({ type: "action", name: "cursor.tick", input: {}, by: "person", at: 10 + i, seed: i + 1 });
    engine.render(noopCall);
    samples.push(performance.now() - t0);
  }

  return {
    ticks,
    unrelatedSiblingRenders,
    p50Ms: round(quantile(samples, 50)),
    p95Ms: round(quantile(samples, 95)),
  };
}

/** 11. Scoped Feature Mount/Unmount GC (400 `scoped: true` Instances With `derived` + `timers`) */
export function benchScopedLifecycleGc(count = 400): HeadlessPerfMetrics["scopedLifecycleGc"] {
  const CardItem = feature("card", {
    scoped: true,
    state: { draft: text("hi"), active: flag(false) },
    derived: { len: (s) => s.draft.length },
    actions: {},
    timers: { ping: { every: (s) => (s.active ? 1000 : null), run: () => {} } },
    view: (s, _a, _db, _u, d, props) => <Text>{`${props.id}:${s.draft}:${d.len}`}</Text>,
  });

  const Host = feature("host", {
    state: { batch: number(0), visible: flag(true) },
    actions: {
      next: { run: (s) => { s.batch++; s.visible = true; } },
      hide: { run: (s) => { s.visible = false; } },
    },
    view: (s) => (
      <Stack>
        {s.visible && Array.from({ length: 40 }, (_, i) => <CardItem key={`${s.batch}_${i}`} id={`c_${s.batch}_${i}`} />)}
      </Stack>
    ),
  });

  const engine = new Engine(app({ title: "ScopedGC", features: [CardItem, Host], view: () => <Host /> }), undefined, false, false);
  const batches = Math.max(1, Math.floor(count / 40));
  const tBatch = performance.now();
  for (let b = 0; b < batches; b++) {
    engine.apply({ type: "action", name: "host.next", input: {}, by: "person", at: b + 1, seed: b + 1 });
    engine.render(noopCall);
  }
  const batchMs = (performance.now() - tBatch) / batches;
  engine.apply({ type: "action", name: "host.hide", input: {}, by: "person", at: 999, seed: 999 });
  engine.render(noopCall);

  const t0 = performance.now();
  const snap = engine.snapshot();
  const snapshotMs = performance.now() - t0;

  return {
    created: batches * 40,
    retainedAfterUnmount: Object.keys(snap.scoped ?? {}).length,
    batchMs: round(batchMs),
    snapshotMs: round(snapshotMs),
  };
}

/** Runs all 11 headless state, reactivity, sync, programming-model, and layout performance scenarios. */
export function runHeadlessPerfSuite(options: HeadlessPerfOptions = {}): HeadlessPerfMetrics {
  const fast = options.fast ?? false;
  return {
    widgetIsolation: benchWidgetIsolation(fast ? 60 : 200),
    syncIsolation: benchSyncIsolation(fast ? 50 : 150),
    frameTimerWithOutbox: benchFrameTimerWithOutbox(fast ? 90 : 240, fast ? 150 : 200, fast ? 60 : 80),
    dirtyFieldValidation: benchDirtyFieldValidation(fast ? 3_000 : 5_000, fast ? 25 : 60),
    keyedListReorder: benchKeyedListReorder(fast ? 500 : 1_000, fast ? 8 : 20),
    widgetLifecycleGc: benchWidgetLifecycleGc(fast ? 200 : 400),
    syncRebaseAndSnapshot: benchSyncRebaseAndSnapshot(fast ? 2_500 : 5_000, fast ? 30 : 40),
    headless5kPipeline: benchHeadless5kPipeline(5_000, fast ? 12 : 24),
    derivedVsInline: benchDerivedVsInline(fast ? 2_500 : 5_000, fast ? 15 : 30),
    fieldUsesIsolation: benchFieldUsesIsolation(fast ? 60 : 180),
    scopedLifecycleGc: benchScopedLifecycleGc(fast ? 200 : 400),
  };
}
