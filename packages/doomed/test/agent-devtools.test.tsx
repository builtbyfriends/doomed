import { expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { analyzeApp, formatAnalysis } from "@doomed/cli/agent/analyze";
import { decodeReplayToken, encodeReplayToken, explore, replayExplore, stepsToTestSnippet } from "@doomed/cli/agent/explore";
import type { LoadedApp } from "@doomed/cli/agent/load";
import { checkSourceRules } from "@doomed/cli/agent/rules";
import { handleMcpRequest } from "@doomed/cli/mcp";
import { loadProject } from "@doomed/cli/project";
import {
  app,
  auditEngine,
  auditFrame,
  auditMotion,
  Canvas,
  collection,
  defineSync,
  feature,
  flag,
  formatAudit,
  formatPerf,
  Input,
  number,
  PerfTracker,
  Press,
  secret,
  Stack,
  Surface as Box,
  Text,
  text,
} from "../src";
import { createSyncServer } from "@doomed/sync/server";
import { AppTest } from "@doomed/ui/test";
import { estimatedMetrics } from "@doomed/window/text";
import { Drive } from "@doomed/ui/inspect/drive";
import { Engine, redactEntry } from "@doomed/ui/engine";
import { stateText, toMarkdown } from "@doomed/ui/inspect";
import { toText } from "@doomed/ui/screen";
import { Surface } from "@doomed/ui/surface";

const SHOP_DIR = resolve(import.meta.dir, "../../../examples/shop");

test("auditFrame detects missing labels, ambiguous labels, overflow, and low contrast, and passes clean apps", () => {
  const Clean = feature("clean", {
    state: { count: number() },
    actions: { inc: { run: (s) => { s.count++; } } },
    view: (s, a) => (
      <Stack gap="md">
        <Text role="heading" size="lg">Clean Screen</Text>
        <Press label={`Increment (${s.count})`} color="accent" onPress={() => a.inc()} />
      </Stack>
    ),
  });
  const cleanApp = app({ title: "Clean", features: [Clean], view: () => <Clean /> });
  const cleanEngine = new Engine(cleanApp);
  const cleanFindings = auditEngine(cleanEngine, { window: { width: 500, height: 400 } });
  expect(cleanFindings).toEqual([]);
  expect(formatAudit(cleanFindings)).toContain("ok (0 issues)");

  // Problematic screen: empty label, duplicate labels in same group, overflowing canvas, unreadable colors
  const Bad = feature("bad", {
    state: {},
    actions: { noop: { run: () => {} } },
    view: (_s, a) => (
      <Stack>
        <Press label="" onPress={() => a.noop()} />
        <Press label="Duplicate" onPress={() => a.noop()} />
        <Press label="Duplicate" onPress={() => a.noop()} />
        <Canvas label="Huge" width={900} height={50} shapes={[]} />
      </Stack>
    ),
  });
  const badApp = app({ title: "Bad", features: [Bad], view: () => <Bad /> });
  const badFindings = auditEngine(new Engine(badApp), {
    window: { width: 400, height: 300 },
    design: {
      theme: "light",
      color: {
        background: { light: 0xffffff, dark: 0x000000 },
        text: { light: 0xf4f4f4, dark: 0x111111 },
      },
    },
  });
  const rules = new Set(badFindings.map((f) => f.rule));
  expect(rules.has("missing-label")).toBe(true);
  expect(rules.has("ambiguous-label")).toBe(true);
  expect(rules.has("clip-overflow")).toBe(true);
  expect(rules.has("low-contrast")).toBe(true);
});

test("auditMotion verifies animated transitions settle cleanly without idle redraws and flags non-settling springs", () => {
  const Animated = feature("anim", {
    state: { expanded: flag() },
    actions: { toggle: { run: (s) => { s.expanded = !s.expanded; } } },
    view: (s, a) => (
      <Stack gap="sm">
        <Text role="heading">Header</Text>
        <Press label="Toggle" onPress={() => a.toggle()} />
        {s.expanded && (
          <Box key="panel" motion="spatial">
            <Text>Details</Text>
          </Box>
        )}
      </Stack>
    ),
  });
  const animatedApp = app({ title: "Anim", features: [Animated], view: () => <Animated /> });

  const t = new AppTest(animatedApp);
  const okFindings = t.auditMotion(() => t.press("Toggle"));
  expect(okFindings.filter((f) => f.severity === "error")).toEqual([]);

  // Tight maxMs budget catches an unsettled spring
  const engine = new Engine(animatedApp);
  const surface = new Surface({
    metrics: estimatedMetrics,
    width: 400,
    height: 300,
    animate: true,
    render: () => engine.render((name, input) => void engine.apply({ type: "action", name, input, by: "person", at: 0, seed: 1 })),
    draw() {},
    copy() {},
  });
  try {
    const shortFindings = auditMotion(
      surface,
      () => void engine.apply({ type: "action", name: "anim.toggle", input: {}, by: "person", at: 16, seed: 2 }),
      { maxMs: 16 },
    );
    expect(shortFindings.some((f) => f.rule === "motion-never-settles")).toBe(true);
  } finally {
    surface.close();
  }
});

test("Drive supports revision fencing, incremental diffs, condition-based wait, audit, and perf", async () => {
  const Counter = feature("counter", {
    state: { count: number(), label: text("Idle") },
    actions: {
      inc: { run: (s) => { s.count++; } },
      setLabel: { input: { label: text() }, run: (s, { label }) => { s.label = label; } },
    },
    view: (s, a) => (
      <Stack gap="sm">
        <Text role="heading">{`Status: ${s.label}`}</Text>
        <Text>{`Count: ${s.count}`}</Text>
        <Press label="Add" color="accent" onPress={() => a.inc()} />
      </Stack>
    ),
  });
  const counterApp = app({ title: "Counter", features: [Counter], view: () => <Counter /> });
  const engine = new Engine(counterApp);
  const apply = (name: string, input: any, by: string) => {
    drive.saw(engine.apply({ type: "action", name, input, by, at: 0, seed: 1 }));
    surface.changed();
  };
  const surface = new Surface({
    metrics: estimatedMetrics,
    width: 400,
    height: 300,
    render: () => engine.render((name, input) => apply(name, input, drive.isActing ? "agent" : "person")),
    draw() {},
    copy() {},
  });
  const drive = new Drive(engine, surface, (name, input) => apply(name, input, "agent"));
  surface.draw();

  try {
    const rev0 = await drive.run({ command: "rev", args: [] });
    expect(rev0.revision).toBe(0);

    // Seed diff baseline via `map`
    await drive.run({ command: "map", args: [] });

    // Matching revision succeeds
    const okPress = await drive.run({ command: "press", args: ["Add"], pace: 0, revision: 0 });
    expect(okPress.failed).toBe(false);
    expect(okPress.revision).toBe(1);
    expect(engine.state.counter.count).toBe(1);

    // Stale revision rejects WITHOUT mutating state
    const stalePress = await drive.run({ command: "press", args: ["Add"], pace: 0, revision: 0 });
    expect(stalePress.failed).toBe(true);
    expect(stalePress.stale).toBe(true);
    expect(stalePress.revision).toBe(1);
    expect(stalePress.text).toContain("Stale revision: expected #0, current is #1");
    expect(engine.state.counter.count).toBe(1);

    // Incremental diff reports only what changed from rev 0 -> rev 1
    const diff1 = await drive.run({ command: "diff", args: [], sinceRevision: 0 });
    expect(diff1.text).toContain("revision #0 → #1");
    expect(diff1.text).toContain("- - Count: 0");
    expect(diff1.text).toContain("+ - Count: 1");

    const diffSame = await drive.run({ command: "diff", args: [] });
    expect(diffSame.text).toBe("No changes (revision #1)");

    // Condition-based wait resolves when state updates asynchronously
    setTimeout(() => apply("counter.setLabel", { label: "Ready" }, "person"), 25);
    const waited = await drive.run({ command: "wait", args: [], text: "Status: Ready", timeout: 1_000 });
    expect(waited.failed).toBeUndefined();
    expect(waited.text).toContain("Condition met");

    // Condition-based wait times out cleanly when unmet
    const timedOut = await drive.run({ command: "wait", args: [], text: "NeverAppears", timeout: 40 });
    expect(timedOut.failed).toBe(true);
    expect(timedOut.text).toContain("Timed out");

    // Live audit & perf commands
    const audited = await drive.run({ command: "audit", args: [] });
    expect(audited.failed).toBe(false);
    expect(audited.text).toContain("audit: ok");

    const perf = await drive.run({ command: "perf", args: [] });
    expect(perf.failed).toBeUndefined();
    expect(perf.text).toContain("frame time:");
    expect((perf.data as any).frames).toBeGreaterThan(0);
  } finally {
    surface.close();
  }
});

test("AST/lexer rules ignore strings & comments while catching multiline, strict-AOT, console.log, and component layer bugs", () => {
  const cleanSource = `
    // Date.now() and Math.random() in comments are fine
    /* async await eval("x") */
    export const label = "Date.now() useState() fetch() async eval()";
    export const tpl = \`prefix \${1 + 2} new Function() setTimeout()\`;
    export const obj = { async: true, fetch: "ok" };
  `;
  expect(checkSourceRules("src/clean.tsx", cleanSource)).toEqual([]);

  const badSource = `
    import React from "react";
    const t = new
      Date();
    const x = eval("1+1");
    const fn = new Function("return 1");
    const src = Function.prototype.toString.call(fn);
    console.log("debug");
    export async function load() { return await fetch("/x"); }
  `;
  const violations = checkSourceRules("src/bad.tsx", badSource);
  const ids = new Set(violations.map((v) => v.rule));
  expect(ids.has("no-react")).toBe(true);
  expect(ids.has("no-clock")).toBe(true);
  expect(ids.has("no-aot-dynamic")).toBe(true);
  expect(ids.has("no-console-log")).toBe(true);
  expect(ids.has("no-async")).toBe(true);
  expect(ids.has("no-raw-network")).toBe(true);

  const badComponent = `
    import { feature } from "doomed";
    export const BadComp = feature("bad", { state: {}, actions: {}, view: () => null });
  `;
  const compViolations = checkSourceRules("components/Button.tsx", badComponent);
  expect(compViolations.some((v) => v.rule === "layer-pure-component")).toBe(true);
});

test("analyzeApp builds dependency graph and detects unused actions, state, mutators, collections, and unchecked features", () => {
  const Item = collection("items", { name: text() });
  const Orphan = collection("orphans", { name: text() });
  const sync = defineSync({
    collections: { items: Item, orphans: Orphan },
    mutators: {
      addItem: { input: { id: text(), name: text() }, run: (tx, { id, name }) => tx.items.put({ id, name }) },
      deadMutator: { input: {}, run: () => {} },
    },
  });
  const Main = feature("main", {
    sync,
    state: { used: text(), unusedField: number() },
    actions: {
      create: { run: (s, _, { mutate }) => { mutate.addItem({ id: "1", name: s.used }); } },
      neverCalled: { run: () => {} },
    },
    view: (s, a, db) => (
      <Stack>
        <Text>{`${s.used} (${db.items.count()})`}</Text>
        <Press label="Create" onPress={() => a.create()} />
      </Stack>
    ),
  });
  const testApp = app({ title: "Analyze", sync, features: [Main], view: () => <Main /> });
  const analysis = analyzeApp(testApp);
  expect(analysis.features[0]!.mutatorsCalled).toEqual(["addItem"]);
  expect(analysis.features[0]!.collectionsRead).toEqual(["items"]);
  const deadTargets = analysis.dead.map((d) => `${d.kind}:${d.target}`);
  expect(deadTargets).toContain("unused-action:main.neverCalled");
  expect(deadTargets).toContain("unused-state:main.unusedField");
  expect(deadTargets).toContain("unused-mutator:sync.deadMutator");
  expect(deadTargets).toContain("unused-collection:db.orphans");
  expect(deadTargets).toContain("unchecked-feature:main");
  const formatted = formatAnalysis(analysis, { deps: true, dead: true });
  expect(formatted).toContain("mutates=[addItem]");
  expect(formatted).toContain("unused-action");
});

test("explore fuzzes server rejections, emits copy-pasteable dm1_ replay tokens, and replays deterministically", async () => {
  const Item = collection("items", { name: text() });
  const sync = defineSync({
    collections: { items: Item },
    mutators: {
      add: { input: { id: text(), name: text() }, run: (tx, { id, name }) => tx.items.put({ id, name }) },
    },
  });
  const Buggy = feature("buggy", {
    sync,
    state: { poisoned: flag() },
    actions: {
      addOne: { run: (_s, _, { mutate, uid }) => { mutate.add({ id: uid(), name: "x" }); } },
    },
    onRejected: (s) => {
      // Intentional bug only reachable when a server rejection happens!
      s.poisoned = true;
    },
    checks: {
      "never poisoned": (s) => !s.poisoned,
    },
    view: (_s, a) => <Press label="Add" onPress={() => a.addOne()} />,
  });
  const buggyApp = app({ title: "Buggy", sync, features: [Buggy], view: () => <Buggy /> });
  const loaded: LoadedApp = { app: buggyApp, createServer: () => createSyncServer(sync), directory: "" };

  const found = await explore(loaded, 80, 10_000);
  expect(found).toBeDefined();
  expect(found!.found.problem).toBe("Check failed: buggy: never poisoned");
  expect(found!.token.startsWith("dm1_")).toBe(true);

  const decoded = decodeReplayToken(found!.token);
  expect(decoded.run).toBe(found!.run);
  expect(encodeReplayToken(decoded.run, decoded.steps)).toBe(found!.token);
  expect(() => decodeReplayToken("bad_token")).toThrow("Invalid replay token");

  const replayed = replayExplore(loaded, found!.token);
  expect(replayed.result.problem).toBe("Check failed: buggy: never poisoned");

  const snippet = stepsToTestSnippet(found!.found.steps);
  expect(snippet).toContain('t.rejectNext("add"');
  expect(snippet).toContain('t.press("Add")');
});

test("Input secure prop and secret() field redact passwords across rendering, a11y, screen, map, logs, and recordings", () => {
  const Login = feature("login", {
    state: { user: text("ada"), password: secret("") },
    actions: {
      setPassword: {
        input: { value: secret() },
        run: (s, { value }) => { s.password = value; },
      },
    },
    view: (s, a) => (
      <Stack>
        <Input label="User" value={s.user} onChange={() => {}} />
        <Input label="Password" value={s.password} secure onChange={(value) => a.setPassword({ value })} />
      </Stack>
    ),
  });
  const loginApp = app({ title: "Login", features: [Login], view: () => <Login /> });
  const engine = new Engine(loginApp);
  const entry = { type: "action" as const, name: "login.setPassword", input: { value: "s3cr3t!" }, by: "person", at: 1, seed: 1 };
  const outcome = engine.apply(entry);

  // Action label and change diff never leak the password
  expect(outcome.label).not.toContain("s3cr3t!");
  expect(outcome.label).toContain("[redacted]");
  expect(outcome.changes.join("\n")).not.toContain("s3cr3t!");
  expect(outcome.changes.join("\n")).toContain("login.password: [redacted]");

  // Recording redaction scrubs entry before hitting disk
  const safeEntry = redactEntry(loginApp, entry);
  expect(JSON.stringify(safeEntry)).not.toContain("s3cr3t!");
  expect(JSON.stringify(safeEntry)).toContain("[redacted]");

  // Screen text, Markdown map, and stateText redact secrets
  const elements = engine.render(() => {});
  expect(toText(elements)).not.toContain("s3cr3t!");
  expect(toText(elements)).toContain('Password: "[redacted]"');
  expect(toMarkdown(engine, elements)).not.toContain("s3cr3t!");
  expect(toMarkdown(engine, elements)).toContain("Input **Password**: `[redacted]`");
  expect(stateText(engine)).not.toContain("s3cr3t!");
  expect(stateText(engine)).toContain("[redacted]");

  // Rendered shapes draw bullet masks and a11y never exposes plaintext
  const surface = new Surface({
    metrics: estimatedMetrics,
    width: 400,
    height: 200,
    render: () => elements,
    draw() {},
    copy() {},
  });
  try {
    surface.draw();
    const textShapes = surface.shapes().filter((s) => "text" in s).map((s: any) => s.text);
    expect(textShapes).not.toContain("s3cr3t!");
    expect(textShapes).toContain("•••••••");
    const pwA11y = surface.a11y.find((n) => n.label === "Password");
    expect(pwA11y?.value).toBe("••••");
  } finally {
    surface.close();
  }
});

test("PerfTracker catches slow renders, large shape counts, idle redraws, and runaway frame timers; t.budget enforces limits", () => {
  const tracker = new PerfTracker({
    slowRenderMs: 2,
    largeShapeCount: 100,
    idleRedrawStreak: 3,
    runawayFrameTicks: 4,
    emitStderr: false,
  });
  tracker.recordFrame({ renderMs: 5, layoutMs: 1, drawMs: 1, totalMs: 7, shapes: 250, elements: 10, layoutRebuilt: true, skipped: false });
  for (let i = 0; i < 3; i++) {
    tracker.recordFrame({ renderMs: 0.1, layoutMs: 0, drawMs: 0.1, totalMs: 0.2, shapes: 10, elements: 10, layoutRebuilt: false, skipped: true });
  }
  for (let i = 0; i < 4; i++) tracker.noteFrameTimer("anim.tick", false);

  const report = tracker.report();
  const kinds = new Set(report.warnings.map((w) => w.kind));
  expect(kinds.has("slow-render")).toBe(true);
  expect(kinds.has("large-shape-count")).toBe(true);
  expect(kinds.has("idle-redraw")).toBe(true);
  expect(kinds.has("runaway-frame-timer")).toBe(true);
  expect(formatPerf(report)).toContain("warnings:");

  const Simple = feature("simple", {
    state: { n: number() },
    actions: { inc: { run: (s) => { s.n++; } } },
    view: (s, a) => <Press label={`Count ${s.n}`} onPress={() => a.inc()} />,
  });
  const t = new AppTest(app({ title: "Simple", features: [Simple], view: () => <Simple /> }));
  const measured = t.budget({ maxFrameMs: 100, maxShapes: 50, maxLayoutRebuilds: 2 }, () => t.press("Count 0"));
  expect(measured.shapes).toBeLessThanOrEqual(50);
  expect(() => t.budget({ maxShapes: 0 }, () => t.press("Count 1"))).toThrow("Budget exceeded");
});

test("MCP server exposes expanded tool catalog (audit, sync, explore, chaos, outline --deps --dead)", async () => {
  const project = await loadProject(SHOP_DIR);
  try {
    const listed = (await handleMcpRequest(project, { jsonrpc: "2.0", id: 1, method: "tools/list" }, { mode: "full" })) as any;
    const names = listed.result.tools.map((t: any) => t.name);
    for (const expected of [
      "doomed_audit",
      "doomed_sync",
      "doomed_offline",
      "doomed_online",
      "doomed_push",
      "doomed_pull",
      "doomed_reject",
      "doomed_data",
      "doomed_open",
      "doomed_explore",
      "doomed_chaos",
    ]) {
      expect(names).toContain(expected);
    }

    await handleMcpRequest(project, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "doomed_reset", arguments: {} } });

    const auditRes = (await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "doomed_audit", arguments: { json: true } },
    })) as any;
    const auditJson = JSON.parse(auditRes.result.content[0].text);
    expect(auditJson.ok).toBe(true);

    const outlineRes = (await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "doomed_outline", arguments: { deps: true, dead: true, json: true } },
    })) as any;
    const outlineJson = JSON.parse(outlineRes.result.content[0].text);
    expect(outlineJson.title).toBe("Shop");
    expect(Array.isArray(outlineJson.features)).toBe(true);

    const exploreRes = (await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "doomed_explore", arguments: { runs: 15, json: true } },
    })) as any;
    const exploreJson = JSON.parse(exploreRes.result.content[0].text);
    expect(exploreJson.ok).toBe(true);
    expect(exploreJson.runs).toBe(15);

    const chaosRes = (await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "doomed_chaos", arguments: { runs: 2, clients: 2, steps: 10, seed: 1, json: true } },
    })) as any;
    const chaosJson = JSON.parse(chaosRes.result.content[0].text);
    expect(chaosJson.ok).toBe(true);
  } finally {
    rmSync(join(SHOP_DIR, "dist"), { recursive: true, force: true });
  }
});

test("the markdown map leaves out drawings that only make room", () => {
  const Roomy = feature("roomy", {
    state: {},
    actions: {},
    view: () => (
      <Stack>
        <Canvas plain label="" width={8} height={8} shapes={[]} />
        <Canvas label="Chart" width={8} height={8} shapes={[{ points: [0, 0, 8, 8] }]} />
        <Canvas label="Empty board" width={8} height={8} shapes={[]} />
      </Stack>
    ),
  });
  const engine = new Engine(app({ title: "Roomy", features: [Roomy], view: () => <Roomy /> }));
  const drawings = toMarkdown(engine).split("\n").filter((line) => line.includes("Canvas"));
  expect(drawings).toEqual(["- Canvas **Chart** *(8×8, 1 shapes)*", "- Canvas **Empty board** *(8×8, 0 shapes)*"]);
});

test("the markdown map gives a paragraph drawn word by word as one line, with its links below", () => {
  const Prose = feature("prose", {
    state: {},
    actions: {},
    view: () => (
      <Stack>
        <Stack direction="row" gap="none" label="Run bun test, then read the guide.">
          <Text>{"Run\u00a0"}</Text>
          <Box><Text mono>bun test</Text></Box>
          <Text>{",\u00a0"}</Text>
          <Text>{"then\u00a0"}</Text>
          <Text>{"read\u00a0"}</Text>
          <Text>{"the\u00a0"}</Text>
          <Stack direction="row" gap="none"><Press label="guide" onPress={() => {}}><Text>guide</Text></Press><Text>.</Text></Stack>
        </Stack>
        <Stack label="Totals"><Text>12</Text><Text>13</Text></Stack>
      </Stack>
    ),
  });
  const engine = new Engine(app({ title: "Prose", features: [Prose], view: () => <Prose /> }));
  expect(toMarkdown(engine)).toContain(["- Run bun test, then read the guide.", "  - Button **guide**", "- **Totals**", "  - 12", "  - 13"].join("\n"));
});

test("the markdown map keeps lines of code in a code block, and the texts of a button apart", () => {
  const Code = feature("code", {
    state: {},
    actions: {},
    view: () => (
      <Stack label="Page">
        <Text mono>{"if (ok) {\n  land();\n\n}"}</Text>
        <Canvas label={"a();\n```"} width={8} height={8} shapes={[{ points: [0, 0, 8, 8] }]} />
        <Press label="hub.ts" onPress={() => {}}><Stack direction="row"><Text>hub.ts</Text><Text>+247</Text><Text>new</Text></Stack></Press>
        <Stack direction="row"><Text>•</Text><Text>An item</Text></Stack>
      </Stack>
    ),
  });
  const engine = new Engine(app({ title: "Code", features: [Code], view: () => <Code /> }));
  expect(toMarkdown(engine)).toContain(
    [
      "- **Page**",
      "  - ```",
      "    if (ok) {",
      "      land();",
      "",
      "    }",
      "    ```",
      "  - Canvas *(8×8, 1 shapes)*",
      "    ````",
      "    a();",
      "    ```",
      "    ````",
      "  - Button **hub.ts** — +247 · new",
      "  - An item",
    ].join("\n"),
  );
});
