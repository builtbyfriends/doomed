/** @jsxImportSource doomed */
// Tests for statically typed app-defined custom color & palette tokens (`defineColor`, `defineColors`, `overrideColor`, `definePalette`).
import { describe, expect, test } from "bun:test";
import {
  app,
  Badge,
  Banner,
  Button,
  Canvas,
  defineColor,
  defineColors,
  definePalette,
  definePalettes,
  type Design,
  feature,
  Icon,
  IconButton,
  ListRow,
  type Node,
  overrideColor,
  Press,
  Surface as Card,
  Text,
} from "../src";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { Surface } from "@doomed/ui/surface";
import { contrast, unreadable } from "@doomed/protocol/tokens";
import { designCss } from "@doomed/web";
import { isBox, type Shape } from "@doomed/window";

const same = (value: number) => ({ light: value, dark: value });

const appColors = defineColors({
  brand: { light: 0xffd400, dark: 0x5a4a00 },
  coral: { light: 0xe85d3f, dark: 0xff8f73 },
});
const star = defineColor("star", same(0xf0e0a0));
const standalone = defineColor("standalone", { light: 0x2b6cb0, dark: 0x90cdf4 });

const appPalettes = definePalettes({
  night: {
    custom: [overrideColor(appColors.brand, same(0x101040)), star],
  },
});

const design: Design = {
  theme: "light",
  page: 0,
  color: { surface: same(0xffffff), background: same(0xffffff) },
  customColors: appColors,
  palettes: appPalettes,
};

function draw(view: () => Node, isDark = false, customDesign = design): Shape[] {
  const Page = feature("page", { state: {}, actions: {}, view });
  const engine = new Engine(app({ title: "Colors", features: [Page], view: () => <Page /> }));
  let shapes: Shape[] = [];
  new Surface({
    metrics: estimatedMetrics,
    width: 400,
    height: 300,
    design: { ...customDesign, theme: isDark ? "dark" : "light" },
    render: () => engine.render(() => {}),
    draw: (drawn) => void (shapes = drawn),
    copy() {},
  }).draw();
  return shapes;
}
const colorsOf = (shapes: Shape[]) => ({
  boxes: shapes.filter(isBox).map(({ color }) => color),
  texts: shapes.flatMap((shape) => ("text" in shape ? [shape.color] : [])),
});

describe("Typed custom color & palette tokens", () => {
  test("fills a surface, and what is written on it can be read", () => {
    const view = () => (
      <Card color={appColors.brand}>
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
    const [ink] = colorsOf(draw(() => <Text color={appColors.brand}>Yellow</Text>)).texts;
    expect(ink).not.toBe(0xffd400);
    expect(contrast(ink!, 0xffffff)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(ink!, 0xffffff)).toBeLessThan(4.8);
  });

  test("works on Press, Button, IconButton, Badge, Banner, ListRow, Icon, and Text mark/bar", () => {
    const noop = () => {};
    for (const isDark of [false, true]) {
      const solid = colorsOf(draw(() => <Press label="Save" variant="solid" color={appColors.brand} onPress={noop} />, isDark));
      expect(solid.boxes[0]).toBe(isDark ? 0x5a4a00 : 0xffd400);
      expect(contrast(solid.texts[0]!, solid.boxes[0]!)).toBeGreaterThanOrEqual(4.5);

      const tinted = colorsOf(draw(() => <Button label="Upgrade" color={appColors.coral} onPress={noop} />, isDark));
      expect(tinted.boxes.length).toBeGreaterThan(0);
      expect(contrast(tinted.texts[0]!, tinted.boxes[0]!)).toBeGreaterThanOrEqual(4.5);

      const badge = colorsOf(draw(() => <Badge label="Pro" color={appColors.brand} />, isDark));
      expect(badge.boxes[0]).toBe(isDark ? 0x5a4a00 : 0xffd400);
      expect(contrast(badge.texts[0]!, badge.boxes[0]!)).toBeGreaterThanOrEqual(4.5);

      const extras = draw(
        () => (
          <Card>
            <IconButton icon="star" label="Favorite" color={appColors.coral} onPress={noop} />
            <Banner title="Heads up" message="Custom banner" color={appColors.coral} action={{ label: "OK", onPress: noop }} />
            <ListRow label="Row" selected color={appColors.coral} icon="star" onPress={noop} />
            <Icon name="star" color={appColors.coral} />
            <Text>
              Keep <Text mark={appColors.coral} bar={appColors.coral} color={appColors.coral}>highlighted</Text>
            </Text>
          </Card>
        ),
        isDark,
      );
      expect(extras.length).toBeGreaterThan(4);
    }
  });

  test("is exact in a Canvas drawing, and a typed palette overrides it", () => {
    const Dot = () => <Canvas label="Dot" width={10} height={10} plain shapes={[{ box: true, x: 0, y: 0, width: 10, height: 10, color: appColors.brand }]} />;
    expect(colorsOf(draw(() => <Dot />)).boxes).toContain(0xffd400);
    const inNight = colorsOf(
      draw(() => (
        <Card palette={appPalettes.night}>
          <Dot />
          <Card color={star} />
        </Card>
      )),
    ).boxes;
    expect(inNight).toContain(0x101040);
    expect(inNight).toContain(0xf0e0a0);
  });

  test("standalone ColorToken and PaletteToken work via their own defaults without config registration (Rune KitExt style)", () => {
    const localPal = definePalette("localPal", { accent: same(0x114488) });
    const shapes = draw(
      () => (
        <Card palette={localPal}>
          <Card color={standalone}>
            <Text>Standalone</Text>
          </Card>
        </Card>
      ),
      false,
      { page: 0 },
    );
    expect(colorsOf(shapes).boxes).toContain(0x2b6cb0);
  });

  test("validates token names and prevents shadowing built-in semantic colors", () => {
    expect(() => defineColor("bad name" as never, same(0x000000))).toThrow("Invalid color token name");
    expect(() => defineColor("123bad" as never, same(0x000000))).toThrow("Invalid color token name");
    expect(() => defineColor("accent" as never, same(0x000000))).toThrow("built-in semantic color");
    expect(() => definePalette("bad palette", {})).toThrow("Invalid palette token name");
  });

  test("catches misspelled color names at compile time via tsc (no string & {} hole)", () => {
    const noop = () => {};
    // These expressions are type-checked by tsc to prove typos fail compilation cleanly:
    const _typeChecks = () => [
      // @ts-expect-error misspelled built-in color on Surface
      <Card color="brnad" />,
      // @ts-expect-error misspelled built-in color on Text
      <Text color="acent">Bad</Text>,
      // @ts-expect-error misspelled built-in color on Press
      <Press label="Bad" color="dange" onPress={noop} />,
      // @ts-expect-error misspelled built-in color on Button
      <Button label="Bad" color="warnng" onPress={noop} />,
      // @ts-expect-error misspelled built-in color on Badge
      <Badge label="Bad" color="brand" />,
      // @ts-expect-error misspelled built-in key inside design.color
      { color: { acent: same(0x000000) } } satisfies Design,
    ];
    expect(typeof _typeChecks).toBe("function");
  });

  test("emits lean custom CSS variables and rules in the web stylesheet, and passes unreadable()", () => {
    const css = designCss(design);
    expect(css).toContain("--own-brand: #ffd400;");
    expect(css).toContain("--own-brand-tint:");
    expect(css).toContain("--own-brand: #101040;");
    expect(css).toContain(".dm-btn.dm-solid.dm-own");
    expect(css).toContain(".dm-own-star { --own: var(--own-star);");
    expect(css.slice(0, css.indexOf(".dm-palette-night"))).not.toContain("--own-star");
    expect(designCss({ page: 0 })).not.toContain("--own-brand");
    expect(unreadable(design)).toEqual([]);
  });
});
