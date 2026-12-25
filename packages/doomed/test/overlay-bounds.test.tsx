/** @jsxImportSource doomed */
// Regression tests for viewport-bounded scrollable Overlays, z-layer/paint-order auditFrame fixes,
// HoldPress contrast, AppTest opt-out autoAudit, and exploreBfs multi-viewport frame auditing.
import { describe, expect, test } from "bun:test";
import {
  app,
  auditFrame,
  Autocomplete,
  Canvas,
  Combobox,
  CommandPalette,
  Dialog,
  Drawer,
  feature,
  flag,
  HoldPress,
  Menu,
  Popover,
  Press,
  Select,
  Stack,
  Text,
  type Node,
} from "../src";
import { exploreBfs } from "@doomed/cli/agent/explore/bfs";
import { withFlags } from "@doomed/protocol/flags";
import { AppTest } from "@doomed/ui/test";
import { estimatedMetrics } from "@doomed/window/text";
import { Surface } from "@doomed/ui/surface";

const opts = (n: number) => Array.from({ length: n }, (_, i) => ({ value: `v${i}`, label: `Option ${i}` }));
const menuItems = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `m${i}`, label: `Action ${i}`, onSelect: () => {} }));
const cmdGroups = (n: number) => [
  { heading: "Actions", items: Array.from({ length: n }, (_, i) => ({ id: `c${i}`, label: `Command ${i}`, onSelect: () => {} })) },
];

function show(view: () => Node) {
  const Demo = feature("demo", { state: {}, actions: {}, view });
  return new AppTest(app({ title: "OverlayBounds", features: [Demo], view: () => <Demo /> }));
}

function mountSurface(t: AppTest, width = 640, height = 400) {
  const s = new Surface({
    metrics: estimatedMetrics,
    width,
    height,
    render: () => t.engine.render(() => {}, () => {}),
    draw() {},
    copy() {},
  });
  s.draw();
  return s;
}

describe("Viewport-bounded scrollable Overlay foundation", () => {
  const cases: { name: string; lastItem: string; setup: () => AppTest }[] = [
    {
      name: "Combobox(200)",
      lastItem: "Option 199",
      setup: () => {
        const t = show(() => <Combobox id="cb" label="Country" options={opts(200)} />);
        t.type("Country", "Option");
        return t;
      },
    },
    {
      name: "Autocomplete(200)",
      lastItem: "Option 199",
      setup: () => {
        const t = show(() => <Autocomplete id="ac" label="Search" suggestions={opts(200).map((o) => o.label)} />);
        t.type("Search", "Option");
        return t;
      },
    },
    {
      name: "Menu(50)",
      lastItem: "Action 49",
      setup: () => {
        const t = show(() => <Menu id="mn" label="Actions" trigger="Open" items={menuItems(50)} />);
        t.press("Actions");
        return t;
      },
    },
    {
      name: "CommandPalette(200) shrinks internal Scroll instead of double-wrapping",
      lastItem: "Command 199",
      setup: () => show(() => <CommandPalette id="cp" open label="Commands" groups={cmdGroups(200)} />),
    },
    {
      name: "Dialog(30 lines)",
      lastItem: "Line 29",
      setup: () =>
        show(() => (
          <Dialog id="dlg" open title="Terms">
            <Stack gap="xs">{Array.from({ length: 30 }, (_, i) => <Text key={i}>{`Line ${i}`}</Text>)}</Stack>
          </Dialog>
        )),
    },
    {
      name: "Drawer(right, 30 lines)",
      lastItem: "Detail 29",
      setup: () =>
        show(() => (
          <Drawer id="dr" open side="right" title="Details">
            <Stack gap="xs">{Array.from({ length: 30 }, (_, i) => <Text key={i}>{`Detail ${i}`}</Text>)}</Stack>
          </Drawer>
        )),
    },
    {
      name: "Select(200) preserves existing internal Scroll",
      lastItem: "Option 199",
      setup: () => {
        const t = show(() => <Select id="sel" label="Country" options={opts(200)} />);
        t.press("Country");
        return t;
      },
    },
  ];

  for (const c of cases) {
    test(`${c.name} fits in 640×400 and wheel-scrolls to "${c.lastItem}"`, () => {
      const t = c.setup();
      const s = mountSurface(t, 640, 400);
      try {
        const errs = auditFrame(s, { checkLayoutShift: false }).filter((f) => f.severity === "error");
        expect(errs).toEqual([]);
        const ov = s.overlays()[0];
        expect(ov).toBeDefined();
        expect(ov!.area.y + ov!.area.height).toBeLessThanOrEqual(401.5);

        const cx = ov!.area.x + ov!.area.width / 2;
        const cy = ov!.area.y + ov!.area.height / 2;
        for (let i = 0; i < 30; i++) s.handle({ type: "scroll", x: cx, y: cy, by: 400 });
        s.draw();
        const last = s.shapes().find((sh): sh is any => "text" in sh && typeof sh.text === "string" && sh.text.includes(c.lastItem));
        expect(last).toBeDefined();
        expect(last.y).toBeGreaterThanOrEqual(-1);
        expect(last.y + (last.height ?? last.size)).toBeLessThanOrEqual(401);
      } finally {
        s.close();
      }
    });
  }

  test("auditFrame flags overlay-viewport-overflow when viewport bounding is disabled", () => {
    withFlags({ overrides: "-viewport_bounded_overlays" }, () => {
      const t = show(() => (
        <Dialog id="dlg" open title="Terms">
          <Stack gap="xs">{Array.from({ length: 30 }, (_, i) => <Text key={i}>{`Clause ${i}`}</Text>)}</Stack>
        </Dialog>
      ));
      const s = mountSurface(t, 640, 400);
      try {
        const rules = auditFrame(s, { checkLayoutShift: false }).map((f) => f.rule);
        expect(rules).toContain("overlay-viewport-overflow");
      } finally {
        s.close();
      }
    });
  });
});

describe("auditFrame z-layer overlap, paint-order contrast, HoldPress, and exploreBfs", () => {
  test("open Popover floating above a base-page button is not flagged as target-overlap", () => {
    const Demo = feature("pop", {
      state: { open: flag(true) },
      actions: { noop: { run: () => {} } },
      view: (s, a) => (
        <Stack gap="sm">
          <Press label="Trigger" onPress={() => a.noop()} />
          <Popover open={s.open} label="Menu" onDismiss={() => a.noop()}>
            <Press label="Duplicate" onPress={() => a.noop()} />
          </Popover>
        </Stack>
      ),
    });
    const t = new AppTest(app({ title: "Layers", features: [Demo], view: () => <Demo /> }));
    expect(t.audit({ checkLayoutShift: false })).toEqual([]);
  });

  test("modal painted over dark-card white Canvas text does not trigger false 1.00:1 contrast", () => {
    const t = show(() => (
      <Stack gap="sm">
        <Canvas
          plain
          label="Dark Art"
          width={120}
          height={80}
          shapes={[
            { box: true, x: 0, y: 0, width: 120, height: 80, color: 0x185875 },
            { x: 10, y: 30, text: "Saltwater", size: "xs", color: 0xffffff },
          ]}
        />
        <Dialog id="dlg" open title="Info">
          <Text>Modal on top</Text>
        </Dialog>
      </Stack>
    ));
    const contrastErrs = t.audit({ checkLayoutShift: false }).filter((f) => f.rule === "low-contrast");
    expect(contrastErrs).toEqual([]);
  });

  test("HoldPress maintains >= 4.5:1 text contrast across 0%..100% progress (including 50%..60%)", () => {
    const t = show(() => <HoldPress id="erase" label="Erase" time={1000} onHold={() => {}} />);
    t.click("Erase");
    for (let i = 0; i < 12; i++) {
      t.key("Enter");
      t.wait(0.1);
    }
    expect(t.audit({ checkLayoutShift: false }).filter((f) => f.rule === "low-contrast")).toEqual([]);
  });

  test("exploreBfs catches post-interaction contrast regressions using LoadedApp.design", () => {
    const Demo = feature("demo", {
      state: { revealed: flag(false) },
      actions: { reveal: { run: (s) => { s.revealed = true; } } },
      view: (s, a) => (
        <Stack gap="sm">
          <Press label="Reveal" onPress={() => a.reveal()} />
          {s.revealed && (
            <Canvas
              plain
              label="Low contrast"
              width={200}
              height={40}
              shapes={[
                { box: true, x: 0, y: 0, width: 200, height: 40, color: 0xffffff },
                { x: 10, y: 12, text: "Unreadable", size: "sm", color: 0xeeeeee },
              ]}
            />
          )}
        </Stack>
      ),
    });
    const appDef = app({ title: "ExploreAudit", features: [Demo], view: () => <Demo /> });
    const bfs = exploreBfs(
      { app: appDef, createServer: () => undefined, directory: "." },
      { maxStates: 10, maxDepth: 3, oracles: true, strictOracles: false },
    );
    const frameFindings = bfs.oracleFindings.filter((f) => f.kind === "frame-audit");
    expect(frameFindings.length).toBeGreaterThan(0);
    expect(frameFindings[0]!.message).toContain("low-contrast");
  });
});
