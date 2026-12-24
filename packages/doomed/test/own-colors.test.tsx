/** @jsxImportSource doomed */
// Tests for colors that an app names in its design.
import { describe, expect, test } from "bun:test";
import { app, Canvas, type Design, feature, type Node, Surface as Card, Text } from "../src";
import { estimatedMetrics } from "../src/text";
import { Engine } from "../src/ui/engine";
import { Surface } from "../src/ui/surface";
import { contrast, unreadable } from "../src/ui/tokens";
import { designCss } from "../src/web";
import { isBox, type Shape } from "../src/window";

const same = (value: number) => ({ light: value, dark: value });
const design: Design = {
  theme: "light",
  page: 0,
  color: { surface: same(0xffffff), background: same(0xffffff), brand: { light: 0xffd400, dark: 0x5a4a00 } },
  palettes: { night: { brand: same(0x101040), star: same(0xf0e0a0) } },
};

function draw(view: () => Node, isDark = false): Shape[] {
  const Page = feature("page", { state: {}, actions: {}, view });
  const engine = new Engine(app({ title: "Colors", features: [Page], view: () => <Page /> }));
  let shapes: Shape[] = [];
  new Surface({ metrics: estimatedMetrics, width: 400, height: 300, design: { ...design, theme: isDark ? "dark" : "light" }, render: () => engine.render(() => {}), draw: (drawn) => void (shapes = drawn), copy() {} }).draw();
  return shapes;
}
const colorsOf = (shapes: Shape[]) => ({ boxes: shapes.filter(isBox).map(({ color }) => color), texts: shapes.flatMap((shape) => ("text" in shape ? [shape.color] : [])) });

describe("An app's own color", () => {
  test("fills a surface, and what is written on it can be read", () => {
    const view = () => (
      <Card color="brand">
        <Text>On it</Text>
      </Card>
    );
    for (const isDark of [false, true]) {
      const { boxes, texts } = colorsOf(draw(view, isDark));
      expect(boxes).toEqual([isDark ? 0x5a4a00 : 0xffd400]);
      expect(contrast(texts[0]!, boxes[0]!)).toBeGreaterThan(4.5);
    }
  });

  test("gets darker as text only as far as people need", () => {
    const [ink] = colorsOf(draw(() => <Text color="brand">Yellow</Text>)).texts;
    expect(ink).not.toBe(0xffd400);
    expect(contrast(ink!, 0xffffff)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(ink!, 0xffffff)).toBeLessThan(4.7);
  });

  test("is exact in a drawing, and a palette can change it", () => {
    const Dot = () => <Canvas label="Dot" width={10} height={10} plain shapes={[{ box: true, x: 0, y: 0, width: 10, height: 10, color: "brand" }]} />;
    expect(colorsOf(draw(() => <Dot />)).boxes).toContain(0xffd400);
    const inNight = colorsOf(
      draw(() => (
        <Card palette="night">
          <Dot />
          <Card color="star" />
        </Card>
      )),
    ).boxes;
    expect(inNight).toContain(0x101040);
    expect(inNight).toContain(0xf0e0a0);
  });

  test("that nobody named says which ones there are", () => {
    expect(() => draw(() => <Card color="brnad" />)).toThrow('There is no color "brnad". Add it to design.color in doomed.config.ts. Known: ');
  });

  test("is in the stylesheet, also with the values of a palette", () => {
    const css = designCss(design);
    expect(css).toContain("--own-brand: #ffd400;");
    expect(css).toContain("--own-brand: #101040;");
    expect(css).toContain(".dm-surface.dm-own-star { background: var(--own-star)");
    expect(css.slice(0, css.indexOf(".dm-palette-night"))).not.toContain("--own-star");
    expect(designCss({ page: 0 })).not.toContain("--own-");
    expect(unreadable({ color: { brand: design.color!.brand! } })).toEqual([]);
  });
});
