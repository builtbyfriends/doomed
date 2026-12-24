/** @jsxImportSource doomed */
// Tests for surfaces that show what is behind them, and for what is docked over a list.
import { describe, expect, test } from "bun:test";
import { app, type Design, feature, flag, type Node, Press, Scroll, Stack, Surface as Card, Text } from "../src";
import { estimatedMetrics } from "../src/text";
import { Engine } from "../src/ui/engine";
import { Surface } from "../src/ui/surface";
import { lookOf, mix, unmix } from "../src/ui/tokens";
import { designCss } from "../src/web";
import { type Box, isBox, type Shape } from "../src/window";
import { throughGlass } from "../src/window/glass";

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
    const [low, card] = throughGlass([box(0, 100, { glass: 0.5 }), box(10, 50, { glass: 0.85, color: 0xffffff, border: 0 })]) as Box[];
    expect(low!.alpha).toBe(0.5);
    // What the card covers can't be blurred, so the card stays solid.
    expect(card!.alpha).toBeUndefined();
  });

  test("goes on in plain boxes on it, but not in what is on those", () => {
    const shown = throughGlass([box(0, 100, { glass: 0.5 }), box(10, 50), box(10, 50, { color: 0xdddddd }), box(20, 10, { color: 0xffffff }), box(20, 5, { color: 0xeeeeee })]) as Box[];
    expect(shown.map(({ alpha }) => alpha && Math.round(alpha * 100))).toEqual([50, 7, 100, undefined]);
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
    expect(css).toContain("--glass-blur: blur(48px) saturate(0.7)");
    expect(css).toContain("prefers-reduced-transparency: reduce");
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
});
