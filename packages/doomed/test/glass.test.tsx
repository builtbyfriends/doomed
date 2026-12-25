/** @jsxImportSource doomed */
// Tests for surfaces that show what is behind them, and for what is docked over a list.
import { describe, expect, test } from "bun:test";
import { app, type Design, feature, flag, type Node, Press, Scroll, Stack, Surface as Card, Text } from "../src";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { Surface } from "@doomed/ui/surface";
import { lookOf, mix, unmix } from "@doomed/protocol/tokens";
import { designCss } from "@doomed/web";
import { type Box, isBox, type Shape } from "@doomed/window";
import { throughGlass } from "@doomed/window/glass";

const design: Design = {
  page: 0,
  color: { surfaceLow: { light: 0xeeeeee, dark: 0x333333 }, surfaceHigh: { light: 0xffffff, dark: 0x444444 } },
  glass: { surfaceLow: { opacity: { light: 0.5, dark: 0.6 }, blur: 60 }, surfaceHigh: { opacity: 0.85, blur: 48, saturate: 0.7 } },
};

function open(view: () => Node) {
  const Page = feature("page", { state: { isOn: flag(false) }, actions: {}, view });
  const engine = new Engine(app({ title: "Glass", features: [Page], view: () => <Page /> }));
  let shapes: Shape[] = [];
  const surface = new Surface({ metrics: estimatedMetrics, width: 400, height: 300, design, render: () => engine.render(() => {}), draw: (drawn) => void (shapes = drawn), copy() {} });
  surface.draw();
  return { surface, shapes: () => shapes, boxes: () => shapes.filter(isBox) };
}

describe("A see-through color", () => {
  test("looks like the solid one on what it was made for", () => {
    for (const [below, result] of [[0xeeeeee, 0xd8dade], [0x333333, 0x223a5a], [0x808080, 0xff2040]] as const) {
      const { color, alpha } = unmix(below, result);
      const seen = mix(below, color, alpha);
      for (const shift of [16, 8, 0]) expect(Math.abs(((seen >> shift) & 0xff) - ((result >> shift) & 0xff))).toBeLessThanOrEqual(2);
    }
  });

  test("is nothing when nothing changes", () => expect(unmix(0x123456, 0x123456).alpha).toBe(0));
});

describe("Glass in a window", () => {
  const box = (x: number, width: number, rest: Partial<Box> = {}): Box => ({ x, y: 0, width, height: 100, color: 0xeeeeee, ...rest });

  test("shows what is behind the window where nothing else is", () => {
    const [cut, low, card] = throughGlass([box(0, 100, { glass: 0.5, radius: 8 }), box(10, 50, { glass: 0.85, color: 0xffffff, border: 0 })]) as Box[];
    // Only there. Everywhere else, the window keeps its background.
    expect(cut).toEqual(box(0, 100, { cuts: true, radius: 8 }));
    expect(low!.alpha).toBe(0.5);
    // What the card covers can't be blurred, so the card stays solid.
    expect(card!.alpha).toBeUndefined();
  });

  test("goes on in plain boxes on it, but not in what is on those", () => {
    const shown = throughGlass([box(0, 100, { glass: 0.5 }), box(10, 50), box(10, 50, { color: 0xdddddd }), box(20, 10, { color: 0xffffff }), box(20, 5, { color: 0xeeeeee })]) as Box[];
    expect(shown.map(({ alpha }) => alpha && Math.round(alpha * 100))).toEqual([undefined, 50, 7, 100, undefined]);
  });

  test("goes on in a row that a list cuts off at its edge", () => {
    const clip = { x: 0, y: 0, width: 100, height: 100 };
    const row = (y: number) => throughGlass([box(0, 100, { glass: 0.5 }), { ...box(10, 50, { color: 0xdddddd, clip }), y }]).at(-1) as Box;
    expect(row(0).alpha).toBeLessThan(0.2);
    for (const y of [-10, 10]) expect(row(y).alpha).toBe(row(0).alpha);
  });

  test("leaves other windows alone", () => {
    const shapes = [box(0, 100), box(10, 50)];
    expect(throughGlass(shapes)).toBe(shapes);
  });

  test("comes from the design, by the color of the surface", () => {
    const { boxes } = open(() => (
      <Stack>
        <Card glass color="surfaceLow">
          <Text>Low</Text>
        </Card>
        <Card glass>
          <Text>The design has no glass for this color</Text>
        </Card>
        <Card color="surfaceHigh">
          <Text>Solid</Text>
        </Card>
      </Stack>
    ));
    expect(boxes().map(({ glass }) => glass)).toEqual([0.5, undefined, undefined]);
    expect(lookOf(design, true).glass.surfaceLow!.opacity).toBe(0.6);
  });
});

describe("Glass in a browser", () => {
  test("blurs as the design says, and is solid for people who want that", () => {
    const css = designCss(design);
    expect(css).toMatch(/--glass-surfaceHigh-blur: blur\(48px\) saturate\(0.7\);/);
    expect(css).toMatch(/\.dm-glass-surfaceHigh, [^{]+\{ --glass: var\(--glass-surfaceHigh\); --glass-blur: var\(--glass-surfaceHigh-blur\);/);
    expect(css).toContain("prefers-reduced-transparency: reduce");
  });

  test("goes on below the line between two panes, and has the line on it", () => {
    const pane = ".dm-stack.dm-row.dm-row-divided > * + .dm-glass:not(.dm-glass-clear, .dm-rad-full)";
    const css = designCss(design);
    expect(css).toContain(`${pane} { border-left-color: transparent; }`);
    expect(css).toContain(`${pane}::after { left: calc(-1 * var(--glass-side) - 1px); background-image: linear-gradient(var(--border) 0 0);`);
  });

  test("adds nothing to an app without it", () => expect(designCss({ page: 0 })).not.toContain("glass"));
});

describe("A dock", () => {
  const list = () =>
    open(() => (
      <Stack
        height="fill"
        gap="none"
        dock={
          <Card glass color="surfaceHigh" label="Dock">
            <Press label="Send" onPress={() => {}} />
          </Card>
        }
      >
        <Scroll height="fill" gap="none" label="List">
          {Array.from({ length: 30 }, (_, index) => (
            <Press key={index} label={`Row ${index}`} width="fill" onPress={() => {}} />
          ))}
        </Scroll>
      </Stack>
    ));

  test("is at the bottom, over the list, which goes on below it", () => {
    const { surface, boxes } = list();
    const dock = surface.placeOf(surface.named("Dock")!);
    expect(dock.y + dock.height).toBe(300);
    expect(surface.placeOf(surface.named("List")!).height).toBe(300);
    const at = boxes().findIndex(({ glass }) => glass === 0.85);
    expect(boxes().slice(0, at).some(({ y, height }) => y + height > dock.y + 5)).toBe(true);
  });

  test("doesn't cover the end of the list, or a row that is shown", () => {
    const { surface } = list();
    const dock = () => surface.placeOf(surface.named("Dock")!);
    for (const name of ["Row 29", "Row 12"]) {
      surface.reveal(surface.named(name)!, "nearest");
      surface.draw();
      const row = surface.placeOf(surface.named(name)!);
      expect(row.y).toBeGreaterThanOrEqual(0);
      expect(row.y + row.height).toBeLessThanOrEqual(dock().y + 0.5);
    }
  });

  test("doesn't cover the scroll bar of the list", () => {
    const { surface, boxes } = list();
    surface.reveal(surface.named("Row 29")!, "nearest");
    surface.draw();
    const dock = surface.placeOf(surface.named("Dock")!);
    const bar = boxes().find(({ width, height, x }) => width < 8 && height >= 20 && x > 380)!;
    expect(bar.y).toBeGreaterThan(20);
    expect(bar.y + bar.height).toBeLessThanOrEqual(dock.y);
    expect(bar.y + bar.height).toBeGreaterThan(dock.y - 5);
  });

  test("hides the list below its round corners", () => {
    const { shapes } = open(() => (
      <Stack height="fill" gap="none" dock={<Card label="Dock" radius="lg"><Text>Dock</Text></Card>}>
        <Scroll height="fill" gap="none" label="List">
          {Array.from({ length: 30 }, (_, index) => <Text key={index}>{`Row ${index}`}</Text>)}
        </Scroll>
      </Stack>
    ));
    const radius = lookOf(design).radius.lg;
    const rows = shapes().filter((shape) => "text" in shape && shape.text.startsWith("Row"));
    const ends = rows.map(({ clip }) => clip!.y + clip!.height);
    expect(new Set(ends)).toEqual(new Set([300 - radius]));
    // It still goes on behind the rest of the dock.
    const dock = shapes().filter(isBox).find((box) => box.radius === radius)!;
    expect(rows.some(({ y }) => y > dock.y)).toBe(true);
  });

  test("leaves the rest of its column as it is without a dock", () => {
    const place = (dock?: Node) => {
      const { surface } = open(() => (
        <Stack height="fill" divided indent="md" align="end" end={<Press label="End" onPress={() => {}} />} dock={dock}>
          <Press label="First" onPress={() => {}} />
          <Press label="Second" onPress={() => {}} />
        </Stack>
      ));
      return ["First", "Second", "End"].map((name) => surface.placeOf(surface.named(name)!));
    };
    expect(place(<Text>Dock</Text>)).toEqual(place());
  });

  test("gives the list its room back when it goes", () => {
    const rows = (
      <Scroll height="fill" gap="none" label="List">
        {Array.from({ length: 30 }, (_, index) => (
          <Press key={index} label={`Row ${index}`} width="fill" onPress={() => {}} />
        ))}
      </Scroll>
    );
    let isDocked = true;
    const { surface } = open(() => (
      <Stack height="fill" gap="none" dock={isDocked && <Card label="Dock" />}>
        {rows}
      </Stack>
    ));
    const end = () => {
      surface.reveal(surface.named("Row 29")!, "nearest");
      surface.handle({ type: "scroll", by: 100_000, x: 50, y: 50 });
      surface.draw();
      const { y, height } = surface.placeOf(surface.named("Row 29")!);
      return y + height;
    };
    expect(end()).toBeLessThan(290);
    isDocked = false;
    surface.draw();
    expect(end()).toBe(300);
  });
});
