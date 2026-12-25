import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { replayRecordingAgainst, verifyLiveUpgrade } from "@doomed/cli/agent/explore";
import type { LoadedApp } from "@doomed/cli/agent/load";
import { lostState, savedShape } from "@doomed/cli/saved-shape";
import { app, choice, collection, defineSync, feature, flag, number, optional, Press, Stack, text, Text, was } from "../src/index";
import { createSyncServer, memorySyncBackend } from "@doomed/sync/server";
import { Engine, type Entry } from "@doomed/ui/engine";
import { readRecording, startRecording } from "@doomed/ui/inspect/recording";

const PKG_DIR = resolve(import.meta.dir, "..");
const CLI_PATH = resolve(PKG_DIR, "bin/doomed.ts");

function loadedOf(built: ReturnType<typeof app>, createServer?: () => ReturnType<typeof createSyncServer>): LoadedApp {
  return {
    app: built,
    createServer: createServer ?? (() => undefined),
    directory: process.cwd(),
  };
}

// ============================================================================
// Treatment B1: Dirty-state `was`/`convert` breaks v2 invariant on hot-swap
// ============================================================================

test("Layer 4a (Treatment B1): catches buggy was/convert that passes structural lostState() but violates v2 invariant on dirty v1 state", () => {
  const PostV1 = feature("post", {
    state: { status: choice(["draft", "published"]), publishedAt: optional(text()) },
    actions: {
      publish: {
        run: (s) => {
          s.status = "published";
          s.publishedAt = "2026-01-01";
        },
      },
    },
    checks: { "only published has date": (s) => s.status === "published" || s.publishedAt === null },
    view: (s, a) => (
      <Stack>
        <Text>{s.status}</Text>
        <Press label="Publish" onPress={() => a.publish()} />
      </Stack>
    ),
  });

  // Buggy convert always maps "published" -> "open", leaving publishedAt non-null!
  const PostV2Buggy = feature("post", {
    state: {
      status: was("status", choice(["open", "live"]), () => "open" as const),
      publishedAt: optional(text()),
    },
    actions: {
      publish: {
        run: (s) => {
          s.status = "live";
          s.publishedAt = "2026-01-01";
        },
      },
    },
    checks: { "only live has date": (s) => s.status === "live" || s.publishedAt === null },
    view: (s, a) => (
      <Stack>
        <Text>{s.status}</Text>
        <Press label="Publish" onPress={() => a.publish()} />
      </Stack>
    ),
  });

  // Fixed convert maps "published" -> "live" properly
  const PostV2Fixed = feature("post", {
    state: {
      status: was("status", choice(["open", "live"]), (old) => (old === "published" ? "live" : "open")),
      publishedAt: optional(text()),
    },
    actions: {
      publish: {
        run: (s) => {
          s.status = "live";
          s.publishedAt = "2026-01-01";
        },
      },
    },
    checks: { "only live has date": (s) => s.status === "live" || s.publishedAt === null },
    view: (s, a) => (
      <Stack>
        <Text>{s.status}</Text>
        <Press label="Publish" onPress={() => a.publish()} />
      </Stack>
    ),
  });

  const v1 = app({ title: "Blog", features: [PostV1], view: () => <PostV1 /> });
  const v2Buggy = app({ title: "Blog", features: [PostV2Buggy], view: () => <PostV2Buggy /> });
  const v2Fixed = app({ title: "Blog", features: [PostV2Fixed], view: () => <PostV2Fixed /> });

  // Structural baseline misses B1 completely!
  expect(lostState(savedShape(v1), v2Buggy)).toEqual([]);

  // Behavioral live-upgrade verifier catches it in phase "invariants" with exact witness step!
  const buggyReport = verifyLiveUpgrade(loadedOf(v1), loadedOf(v2Buggy));
  expect(buggyReport.ok).toBe(false);
  expect(buggyReport.failure?.phase).toBe("invariants");
  expect(buggyReport.failure?.message).toContain("only live has date");
  expect(buggyReport.failure?.prevSteps).toEqual([{ kind: "use", type: "Press", label: "Publish" }]);

  // Control: fixed convert passes with 0 false positives!
  const fixedReport = verifyLiveUpgrade(loadedOf(v1), loadedOf(v2Fixed));
  expect(fixedReport.ok).toBe(true);
  expect(fixedReport.statesTested).toBeGreaterThanOrEqual(2);
});

// ============================================================================
// Treatment B2: Pending offline v1 outbox crashes v2 mutator on hot-swap
// ============================================================================

test("Layer 4a (Treatment B2): catches pending offline v1 outbox crashing v2 mutator (and passes safe optional handling)", () => {
  const syncV1 = defineSync({
    collections: { tasks: collection("tasks", { title: text(""), tag: text("") }) },
    mutators: {
      add: {
        input: { id: text(""), title: text("") },
        run: (tx, i) => tx.tasks.put({ id: i.id, title: i.title, tag: "NORMAL" }),
      },
    },
  });

  // Structurally valid (`optional`), yet crashes when replaying v1 outbox entry where `priority` is undefined!
  const syncV2Crash = defineSync({
    collections: { tasks: collection("tasks", { title: text(""), tag: text("") }) },
    mutators: {
      add: {
        input: { id: text(""), title: text(""), priority: optional(text()) },
        run: (tx, i) => tx.tasks.put({ id: i.id, title: i.title, tag: (i.priority as any).toUpperCase() }),
      },
    },
  });

  // Safe v2 handles missing `priority` cleanly when replaying v1 outbox!
  const syncV2Safe = defineSync({
    collections: { tasks: collection("tasks", { title: text(""), tag: text("") }) },
    mutators: {
      add: {
        input: { id: text(""), title: text(""), priority: optional(text()) },
        run: (tx, i) => tx.tasks.put({ id: i.id, title: i.title, tag: (i.priority ?? "normal").toUpperCase() }),
      },
    },
  });

  const mkFeature = (sync: any, withPriority: boolean) =>
    feature("tasks", {
      sync,
      state: { added: number(0) },
      actions: {
        add: {
          run: (s, _i, ctx) => {
            s.added += 1;
            if (withPriority) (ctx.mutate as any).add({ id: ctx.uid(), title: `Task ${s.added}`, priority: "high" });
            else (ctx.mutate as any).add({ id: ctx.uid(), title: `Task ${s.added}` });
          },
        },
      },
      view: (s, a) => (
        <Stack>
          <Text>{`Added: ${s.added}`}</Text>
          <Press label="Add" onPress={() => a.add()} />
        </Stack>
      ),
    });

  // Note: F2Crash passes `priority: "high"` for all NEW v2 actions (so v2 passes normal tests & explore!),
  // and ONLY crashes when replaying a queued v1 offline outbox mutation that lacks `priority`!
  const F1 = mkFeature(syncV1, false);
  const F2Crash = mkFeature(syncV2Crash, true);
  const F2Safe = mkFeature(syncV2Safe, true);

  const v1 = app({ title: "Tasks", sync: syncV1, features: [F1], view: () => <F1 /> });
  const v2Crash = app({ title: "Tasks", sync: syncV2Crash, features: [F2Crash], view: () => <F2Crash /> });
  const v2Safe = app({ title: "Tasks", sync: syncV2Safe, features: [F2Safe], view: () => <F2Safe /> });

  // Structural check misses B2 completely!
  expect(lostState(savedShape(v1), v2Crash)).toEqual([]);

  const crashReport = verifyLiveUpgrade(
    loadedOf(v1, () => createSyncServer(syncV1, { backend: memorySyncBackend() })),
    loadedOf(v2Crash, () => createSyncServer(syncV2Crash, { backend: memorySyncBackend() })),
    { maxPrevStates: 25, maxPrevDepth: 3 },
  );
  expect(crashReport.ok).toBe(false);
  expect(["rehydrate", "outbox-flush"]).toContain(crashReport.failure!.phase);
  expect(crashReport.dirtyOutboxStatesTested).toBeGreaterThanOrEqual(1);

  const safeReport = verifyLiveUpgrade(
    loadedOf(v1, () => createSyncServer(syncV1, { backend: memorySyncBackend() })),
    loadedOf(v2Safe, () => createSyncServer(syncV2Safe, { backend: memorySyncBackend() })),
    { maxPrevStates: 25, maxPrevDepth: 3 },
  );
  expect(safeReport.ok).toBe(true);
  expect(safeReport.dirtyOutboxStatesTested).toBeGreaterThanOrEqual(1);
});

// ============================================================================
// Treatment B3: Historical `recording.jsonl` replay catches behavioral regressions
// ============================================================================

test("Layer 4b (Treatment B3): replays captured v1 recording.jsonl against v2 and catches view/action/check regressions", () => {
  const dir = mkdtempSync(join(tmpdir(), "doomed-rec-replay-"));
  try {
    const CounterV1 = feature("counter", {
      state: { count: number(0) },
      actions: {
        inc: { run: (s) => { s.count += 1; } },
      },
      checks: { "non-negative": (s) => s.count >= 0 },
      view: (s, a) => (
        <Stack>
          <Text>{`Count: ${s.count}`}</Text>
          <Press label="Inc" onPress={() => a.inc()} />
        </Stack>
      ),
    });

    // v2 crashes in view once count reaches 2
    const CounterV2ViewCrash = feature("counter", {
      state: { count: number(0) },
      actions: {
        inc: { run: (s) => { s.count += 1; } },
      },
      checks: { "non-negative": (s) => s.count >= 0 },
      view: (s, a) => {
        if (s.count >= 2) throw new Error("v2 render regression at count 2");
        return (
          <Stack>
            <Text>{`Count: ${s.count}`}</Text>
            <Press label="Inc" onPress={() => a.inc()} />
          </Stack>
        );
      },
    });

    // v2 compatible upgrade adds a new feature without breaking recorded history
    const CounterV2Compatible = feature("counter", {
      state: { count: number(0), banner: flag(false) },
      actions: {
        inc: { run: (s) => { s.count += 1; } },
      },
      checks: { "non-negative": (s) => s.count >= 0 },
      view: (s, a) => (
        <Stack>
          <Text>{`Total: ${s.count}`}</Text>
          <Press label="Inc" onPress={() => a.inc()} />
        </Stack>
      ),
    });

    const v1 = app({ title: "Rec", features: [CounterV1], view: () => <CounterV1 /> });
    const v2Crash = app({ title: "Rec", features: [CounterV2ViewCrash], view: () => <CounterV2ViewCrash /> });
    const v2Ok = app({ title: "Rec", features: [CounterV2Compatible], view: () => <CounterV2Compatible /> });

    // Record a real v1 session to disk
    const recPath = join(dir, "recording.jsonl");
    const engineV1 = new Engine(v1);
    const writer = startRecording(recPath, undefined, () => engineV1.snapshot());
    const entries: Entry[] = [
      { type: "action", name: "counter.inc", input: {}, by: "user", at: 1000, seed: 1 },
      { type: "action", name: "counter.inc", input: {}, by: "user", at: 1700, seed: 2 },
    ];
    for (const e of entries) {
      writer(e);
      engineV1.apply(e);
    }
    writer.close();

    const recording = readRecording(recPath);

    // Regression caught at entry #2!
    const badReplay = replayRecordingAgainst(recording, loadedOf(v2Crash));
    expect(badReplay.ok).toBe(false);
    expect(badReplay.failure?.entryIndex).toBe(1);
    expect(badReplay.failure?.message).toContain("v2 render regression at count 2");

    // Control: compatible v2 replays all recorded entries cleanly!
    const goodReplay = replayRecordingAgainst(recording, loadedOf(v2Ok));
    expect(goodReplay.ok).toBe(true);
    expect(goodReplay.entriesReplayed).toBe(2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ============================================================================
// End-to-End CLI: `doomed check --against <v1> --recording <file.jsonl> --json`
// ============================================================================

test("Layer 4 CLI: `doomed check --against` fails on dirty hot-swap regression and passes on clean migration", () => {
  const dir = mkdtempSync(join(tmpdir(), "doomed-upgrade-cli-"));
  try {
    mkdirSync(join(dir, "src"), { recursive: true });
    mkdirSync(join(dir, "node_modules"), { recursive: true });
    symlinkSync(PKG_DIR, join(dir, "node_modules/doomed"), "dir");
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          target: "ESNext",
          module: "ESNext",
          moduleResolution: "bundler",
          jsx: "react-jsx",
          jsxImportSource: "doomed",
          strict: true,
          noEmit: true,
        },
      }),
    );
    writeFileSync(
      join(dir, "doomed.config.ts"),
      `import { defineConfig } from "doomed";
export default defineConfig({
  id: "com.test.upgrade",
  name: "UpgradeTest",
  version: "2.0.0",
  entry: "src/app.tsx",
  window: { width: 480, height: 360 },
});
`,
    );
    writeFileSync(
      join(dir, "src/prev.tsx"),
      `import { app, choice, feature, optional, Press, Stack, text, Text } from "doomed";
const Post = feature("post", {
  state: { status: choice(["draft", "published"]), publishedAt: optional(text()) },
  actions: { pub: { run: (s) => { s.status = "published"; s.publishedAt = "2026-01-01"; } } },
  checks: { "only published has date": (s) => s.status === "published" || s.publishedAt === null },
  view: (s, a) => <Stack><Text>{s.status}</Text><Press label="Publish" onPress={() => a.pub()} /></Stack>,
});
export default app({ title: "UpgradeTest", features: [Post], view: () => <Post /> });
`,
    );
    // Buggy v2 entry
    writeFileSync(
      join(dir, "src/app.tsx"),
      `import { app, choice, feature, optional, Press, Stack, text, Text, was } from "doomed";
const Post = feature("post", {
  state: { status: was("status", choice(["open", "live"]), () => "open"), publishedAt: optional(text()) },
  actions: { pub: { run: (s) => { s.status = "live"; s.publishedAt = "2026-01-01"; } } },
  checks: { "only live has date": (s) => s.status === "live" || s.publishedAt === null },
  view: (s, a) => <Stack gap="sm"><Text role="heading">Post</Text><Text>{s.status}</Text><Press label="Publish" color="accent" onPress={() => a.pub()} /></Stack>,
});
export default app({ title: "UpgradeTest", features: [Post], view: () => <Post /> });
`,
    );

    const bad = Bun.spawnSync([process.execPath, CLI_PATH, "check", "--against", "src/prev.tsx", "--runs", "10", "--no-cache", "--json"], {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(bad.exitCode).toBe(1);
    const badJson = JSON.parse(bad.stdout.toString("utf8"));
    expect(badJson.ok).toBe(false);
    expect(badJson.liveUpgrade.ok).toBe(false);
    expect(badJson.liveUpgrade.failure.phase).toBe("invariants");

    // Now fix the convert function in v2 and re-run!
    writeFileSync(
      join(dir, "src/app.tsx"),
      `import { app, choice, feature, optional, Press, Stack, text, Text, was } from "doomed";
const Post = feature("post", {
  state: { status: was("status", choice(["open", "live"]), (old) => (old === "published" ? "live" : "open")), publishedAt: optional(text()) },
  actions: { pub: { run: (s) => { s.status = "live"; s.publishedAt = "2026-01-01"; } } },
  checks: { "only live has date": (s) => s.status === "live" || s.publishedAt === null },
  view: (s, a) => <Stack gap="sm"><Text role="heading">Post</Text><Text>{s.status}</Text><Press label="Publish" color="accent" onPress={() => a.pub()} /></Stack>,
});
export default app({ title: "UpgradeTest", features: [Post], view: () => <Post /> });
`,
    );
    const good = Bun.spawnSync([process.execPath, CLI_PATH, "check", "--against", "src/prev.tsx", "--runs", "10", "--no-cache", "--json"], {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(good.exitCode).toBe(0);
    const goodJson = JSON.parse(good.stdout.toString("utf8"));
    expect(goodJson.ok).toBe(true);
    expect(goodJson.liveUpgrade.ok).toBe(true);
    expect(goodJson.liveUpgrade.statesTested).toBeGreaterThanOrEqual(2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
