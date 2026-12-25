/** @jsxImportSource doomed */
import { describe, expect, test } from "bun:test";
import {
  app,
  auditFrame,
  Avatar,
  Canvas,
  Checkbox,
  feature,
  Kbd,
  Meter,
  Press,
  Progress,
  RadioGroup,
  RangeSlider,
  Rating,
  Slider,
  Stack,
  Surface,
  Switch,
  Tabs,
  Text,
  Toggle,
} from "../src";
import { checkPattern } from "@doomed/ui/test";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { flag, number, text } from "@doomed/protocol/fields";
import { Layout } from "@doomed/ui/layout";
import { Surface as UiSurface } from "@doomed/ui/surface";
import { lookOf, spaceNames, unreadable } from "@doomed/protocol/tokens";
import { designCss, mountWebApp } from "@doomed/web";
import { isBox, type Box, type Shape, type TextLine } from "@doomed/window";
import { changedAreas } from "@doomed/window/changes";

function createHarness(definition: ReturnType<typeof app>, opts: { width?: number; height?: number; isDark?: boolean } = {}) {
  const engine = new Engine(definition);
  let shapes: Shape[] = [];
  let now = 1_000;
  let surface!: UiSurface;

  const act = (name: string, input: any) => {
    engine.apply({ type: "action", name, input, by: "person", at: now, seed: 1 });
    surface.changed();
  };
  const widgetAct = (id: string, transition: string, input: any) => {
    engine.apply({ type: "widget", id, transition, input, at: now, seed: 1 });
    surface.changed();
  };

  surface = new UiSurface({
    metrics: estimatedMetrics,
    width: opts.width ?? 820,
    height: opts.height ?? 620,
    isDark: opts.isDark ?? false,
    animate: false,
    render: () => engine.render(act, widgetAct),
    draw: (s) => {
      shapes = s;
    },
    copy() {},
  });
  surface.draw();
  return {
    engine,
    surface,
    get shapes() {
      surface.draw();
      return shapes;
    },
  };
}

describe("Visual foundations: serif typography, elevation shadows, plain Canvas + vector shapes", () => {
  test("default palette passes WCAG AA readability in both light and dark modes", () => {
    expect(unreadable()).toEqual([]);
  });

  test("Each space token is a gap on Web", () => {
    for (const name of spaceNames) expect(designCss()).toContain(`.dm-gap-${name} { gap: var(--space-${name}); }`);
  });

  test("Text serif prop emits TextLine.serif, updates dirty-rect diffs, and maps to .dm-serif on Web", () => {
    const Demo = feature("serif", {
      state: {},
      actions: {},
      view: () => (
        <Stack gap="sm">
          <Text size="xl" serif>Saltwater Hymns</Text>
          <Text size="md">Regular sans body</Text>
        </Stack>
      ),
    });
    const h = createHarness(app({ title: "Serif", features: [Demo], view: () => <Demo /> }));
    const serifLine = h.shapes.find((s): s is TextLine => "text" in s && s.text === "Saltwater Hymns")!;
    const sansLine = h.shapes.find((s): s is TextLine => "text" in s && s.text === "Regular sans body")!;
    expect(serifLine).toBeDefined();
    expect(serifLine.serif).toBe(true);
    expect(sansLine.serif).toBeUndefined();

    // Toggling serif must trigger dirty-rect repaint
    const flipped: TextLine = { ...serifLine, serif: false };
    expect(changedAreas([serifLine], [flipped], { width: 820, height: 620 }).length).toBeGreaterThan(0);

    // Web stylesheet defines .dm-serif
    expect(designCss()).toContain(".dm-serif");
  });

  test("a popover gets as wide as `maxWidth`, but not wider than the window", () => {
    const layout = new Layout(estimatedMetrics, { anchor: 0, caret: 0 }, lookOf());
    const children = [{ type: "Text", props: { mono: true, children: [{ type: "text", props: { value: "x".repeat(200) } }] } }];
    const widthOf = (maxWidth: number | undefined, window: number) => layout.layoutOverlay({ type: "Overlay", props: { kind: "popover", label: "Code", maxWidth, children } }, window, 600, 0).cardArea.width;
    const { page } = lookOf();
    expect([widthOf(undefined, 1000), widthOf(600, 1000), widthOf(600, 500)]).toEqual([320, 600, 500 - 2 * Math.max(16, page)]);
  });

  test("Surface shadow emits Box.shadow, expands dirty-rect room, and defines shadow tokens on Web", () => {
    const Demo = feature("shadow", {
      state: {},
      actions: {},
      view: () => (
        <Surface color="surface" shadow="md" padding="md">
          <Text>Elevated card</Text>
        </Surface>
      ),
    });
    const h = createHarness(app({ title: "Shadow", features: [Demo], view: () => <Demo /> }));
    const box = h.shapes.find((s): s is Box => isBox(s) && s.shadow === "md");
    expect(box).toBeDefined();

    // Removing shadow must repaint a region larger than the box itself (so shadow pixels are cleared)
    const noShadow: Box = { ...box!, shadow: undefined };
    const dirty = changedAreas([box!], [noShadow], { width: 820, height: 620 });
    expect(dirty.length).toBe(1);
    expect(dirty[0]!.height).toBeGreaterThan(box!.height + 8);

    // Web CSS defines shadow tokens
    expect(designCss()).toContain(".dm-shadow-sm");
    expect(designCss()).toContain(".dm-shadow-md");
    expect(designCss()).toContain(".dm-shadow-lg");
  });

  test("plain Canvas skips border box & target hit-testing inside Press, while supporting rounded box & circle drawings", () => {
    const Demo = feature("plain-canvas", {
      state: { count: number(0) },
      actions: { inc: { run: (s) => { s.count++; } } },
      view: (s, a) => (
        <Stack gap="sm">
          <Press label="Pill Button" onPress={() => a.inc()}>
            <Stack direction="row" gap="sm" align="center">
              <Canvas
                plain
                label="Decorative Pill"
                width={38}
                height={22}
                shapes={[
                  { box: true, x: 0, y: 0, width: 38, height: 22, radius: 11, color: "accent" },
                  { circle: true, x: 27, y: 11, radius: 8, color: 0xffffff, shadow: "sm" },
                ]}
              />
              <Text>Count: {s.count}</Text>
            </Stack>
          </Press>
          <Canvas label="Interactive Pad" width={120} height={60} shapes={[]} />
        </Stack>
      ),
    });

    const h = createHarness(app({ title: "CanvasDemo", features: [Demo], view: () => <Demo /> }));
    const targets = h.surface.targets();
    // Plain Canvas inside Press is NOT a separate interactive target; non-plain Canvas STILL is!
    expect(targets.some((t) => t.element.props?.label === "Decorative Pill")).toBe(false);
    expect(targets.some((t) => t.element.props?.label === "Interactive Pad")).toBe(true);

    // Emitted shapes include the custom rounded pill Box and white circular thumb Box
    const pill = h.shapes.find((s): s is Box => isBox(s) && s.width === 38 && s.height === 22 && s.radius === 11);
    const thumb = h.shapes.find((s): s is Box => isBox(s) && s.width === 16 && s.height === 16 && s.radius === 8 && s.color === 0xffffff);
    expect(pill).toBeDefined();
    expect(thumb).toBeDefined();

    // Zero audit issues (no target-overlap, no tiny-target!)
    const findings = auditFrame(h.surface);
    expect(findings).toEqual([]);
  });
});

describe("Vector-crafted primitives (zero ASCII controls, full a11y + auditFrame compliance)", () => {
  test("Switch, Toggle, Checkbox, RadioGroup (default & cards), Slider, RangeSlider, Progress, Meter, Avatar, Rating, Tabs, Kbd render vector graphics with 0 audit issues", () => {
    const Demo = feature("vector-kit", {
      state: {
        sw: flag(true),
        tog: flag(false),
        chk: flag(true),
        cabin: text("premium"),
        vol: number(64),
        lo: number(20),
        hi: number(75),
        stars: number(4),
      },
      actions: {
        setSw: { input: { v: flag() }, run: (s, { v }) => { s.sw = v; } },
        setTog: { input: { v: flag() }, run: (s, { v }) => { s.tog = v; } },
        setChk: { input: { v: flag() }, run: (s, { v }) => { s.chk = v; } },
        setCabin: { input: { v: text() }, run: (s, { v }) => { s.cabin = v; } },
        setVol: { input: { v: number() }, run: (s, { v }) => { s.vol = v; } },
        setRange: { input: { lo: number(), hi: number() }, run: (s, { lo, hi }) => { s.lo = lo; s.hi = hi; } },
        setStars: { input: { v: number() }, run: (s, { v }) => { s.stars = v; } },
      },
      view: (s, a) => (
        <Stack gap="md">
          <Stack direction="row" gap="md" align="center">
            <Switch id="sw" label="Airplane Mode" checked={s.sw} onChange={(v) => a.setSw({ v })} />
            <Toggle id="tog" label="Dark Mode" checked={s.tog} onChange={(v) => a.setTog({ v })} />
            <Checkbox id="chk" label="Auto-save" checked={s.chk} onChange={(v) => a.setChk({ v })} />
            <Kbd>⌘K</Kbd>
          </Stack>

          <RadioGroup
            id="cabin"
            label="Choose your cabin"
            variant="cards"
            orientation="horizontal"
            value={s.cabin}
            options={[
              { value: "economy", label: "Economy", meta: "$412" },
              { value: "premium", label: "Premium", meta: "$689" },
              { value: "business", label: "Business", meta: "$1,940" },
            ]}
            onChange={(v) => a.setCabin({ v })}
          />

          <Stack direction="row" gap="md" align="center">
            <Slider id="vol" label="Volume" value={s.vol} onChange={(v) => a.setVol({ v })} />
            <RangeSlider id="price" label="Budget" value={[s.lo, s.hi]} onChange={([lo, hi]) => a.setRange({ lo, hi })} />
          </Stack>

          <Stack direction="row" gap="md" align="center">
            <Progress label="Syncing" value={68} width={180} />
            <Meter id="cpu" label="CPU" value={52} min={0} max={100} low={30} high={80} optimum={20} width={180} />
            <Avatar name="Jane Brooks" size={36} />
            <Rating id="rate" label="Score" value={s.stars} onChange={(v) => a.setStars({ v })} />
          </Stack>

          <Tabs
            id="music"
            label="Library"
            defaultValue="album"
            items={[
              { id: "album", label: "Album", content: <Text>Harbour Bell</Text> },
              { id: "next", label: "Up next", content: <Text>Kelp Forest</Text> },
              { id: "played", label: "Played", content: <Text>Undertow</Text> },
            ]}
          />
        </Stack>
      ),
    });

    const h = createHarness(app({ title: "VectorKit", features: [Demo], view: () => <Demo /> }), { width: 920, height: 760 });
    const texts = h.shapes.filter((s): s is TextLine => "text" in s).map((s) => s.text);

    // ZERO ASCII art glyphs anywhere!
    expect(texts.some((t) => t.includes("[✓]") || t.includes("[ ]"))).toBe(false);
    expect(texts.some((t) => t.includes("━━") || t.includes("──"))).toBe(false);
    expect(texts.some((t) => t === "●" || t === "○")).toBe(false);
    expect(texts.some((t) => t === "★" || t === "☆")).toBe(false);

    // Cabin card metadata and Kbd keycap rendered
    expect(texts).toContain("$412");
    expect(texts).toContain("$689");
    expect(texts).toContain("$1,940");
    expect(texts).toContain("⌘K");
    expect(texts).toContain("JB");

    // Full WAI-ARIA pattern conformance + zero layout/contrast/overlap audit issues!
    expect(() => checkPattern(h.surface, "radio-group")).not.toThrow();
    expect(() => checkPattern(h.surface, "tabs")).not.toThrow();
    expect(() => checkPattern(h.surface, "meter")).not.toThrow();
    expect(() => checkPattern(h.surface, "slider")).not.toThrow();
    expect(() => checkPattern(h.surface, "range-slider")).not.toThrow();
    expect(auditFrame(h.surface)).toEqual([]);
  });
});
