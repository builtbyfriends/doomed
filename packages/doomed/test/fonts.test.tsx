// The app's own fonts, italic text and gradients, from the config to the window and the web page.
import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { app, Canvas, feature, Stack, Text, type DoomedConfig, type Drawing } from "../src";
import { AppTest } from "@doomed/ui/test";
import { estimatedMetrics, fontFile, loadTextMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { Surface } from "@doomed/ui/surface";
import { contrast, lookOf, unreadable } from "@doomed/protocol/tokens";
import { designCss, withoutFonts } from "@doomed/web";
import type { Shape } from "@doomed/window";
import { changedAreas } from "@doomed/window/changes";
import { loadProject } from "@doomed/cli/project";
import { openPictures } from "@doomed/cli/agent/picture";
import { withFontData } from "@doomed/cli/fonts";

const SINK = resolve(import.meta.dir, "../../../examples/sink");
const config = (fonts: any): DoomedConfig => ({ id: "dev.doomed.fonts", name: "Fonts", version: "1.0.0", entry: "app.tsx", window: { width: 400, height: 300 }, design: { fonts } });

function shapesOf(view: () => any): Shape[] {
  let shapes: Shape[] = [];
  const elements = new Engine(app({ title: "Fonts", features: [], view })).render(() => {});
  const surface = new Surface({ metrics: estimatedMetrics, width: 400, height: 300, render: () => elements, draw: (drawn) => void (shapes = drawn), copy: () => {} });
  surface.draw();
  surface.close();
  return shapes;
}

test("the files of design.fonts become a part of the app", async () => {
  const { design } = await withFontData(config({ mono: { regular: "fonts/GeistMono-Regular.ttf" } }), SINK);
  expect(design!.fonts!.mono!.regular).toStartWith("data:font/ttf;base64,AAEAAAA");
  expect(withFontData(config({ mono: { regular: "fonts/nope.ttf" } }), SINK)).rejects.toThrow("design.fonts.mono.regular: there is no");
  expect(withFontData(config({ sans: { regular: "fonts/Geist-Regular.ttf", bold: "fonts/a.woff2" } }), SINK)).rejects.toThrow("Use a .ttf or .otf file");
});

test("medium text has its own file, and uses the bold one without it", () => {
  const files = { regular: "R", bold: "B", italic: "I", boldItalic: "BI" };
  const uprights = ([false, "medium", true] as const).map((bold) => fontFile({ ...files, medium: "M" }, bold));
  expect(uprights).toEqual([{ file: "R", leans: false }, { file: "M", leans: false }, { file: "B", leans: false }]);
  expect(fontFile(files, "medium")).toEqual({ file: "B", leans: false });
  expect(fontFile(files, "medium", true)).toEqual({ file: "BI", leans: false });
  expect(fontFile({ regular: "R" }, true, true)).toEqual({ file: "R", leans: true });

  const css = designCss({ fonts: { sans: { regular: "data:R", medium: "data:M", bold: "data:B" } } });
  expect(css).toContain('font-weight: 1 500; font-style: normal; src: url("data:R")');
  expect(css).toContain('font-weight: 501 600; font-style: normal; src: url("data:M")');
  expect(css).toContain('font-weight: 601 1000; font-style: normal; src: url("data:B")');

  const lines = shapesOf(() => <Stack><Text>a</Text><Text weight="medium">b</Text><Text weight="bold">c</Text><Canvas plain label="" width={50} height={20} shapes={[{ x: 0, y: 0, text: "d", bold: "medium" }]} /></Stack>);
  expect(lines.flatMap((shape) => ("text" in shape ? [[shape.text, shape.bold]] : []))).toEqual([["a", false], ["b", "medium"], ["c", true], ["d", "medium"]]);
});

test("medium letters have their own width", async () => {
  const { config } = await loadProject(SINK);
  const metrics = await loadTextMetrics();
  metrics.useFonts?.(config.design!.fonts);
  try {
    const [regular, medium, bold] = ([false, "medium", true] as const).map((weight) => metrics.width("Hamburg", 30, weight));
    expect(medium).toBeGreaterThan(regular!);
    expect(bold).toBeGreaterThan(medium!);
  } finally {
    metrics.useFonts?.(undefined);
  }
});

test("a web page has the fonts once, in its stylesheet", () => {
  const design = { fonts: { sans: { regular: "data:font/ttf;base64,AAA", bold: "data:font/ttf;base64,BBB" }, serif: { regular: "data:font/ttf;base64,CCC" } }, page: 8 };
  const css = designCss(design);
  expect(css).toContain('@font-face { font-family: "doomed-sans"; font-weight: 1 500; font-style: normal; src: url("data:font/ttf;base64,AAA"); }');
  expect(css).toContain('font-family: "doomed-sans"; font-weight: 501 1000;');
  // Bold text without a bold file keeps the regular one.
  expect(css).toContain('font-family: "doomed-serif"; font-weight: 1 1000;');
  expect(designCss()).not.toContain("@font-face");
  expect(withoutFonts(design)).toEqual({ page: 8 });
});

test.if(process.platform === "darwin")("the window draws and measures with the app's own fonts", async () => {
  const { textWidth, useFonts, widthBefore } = await import("@doomed/window/macos/text");
  const { shapesToImage } = await import("@doomed/window/macos/draw");
  const { config } = await loadProject(SINK);
  const image = () => Buffer.from(shapesToImage([{ x: 10, y: 10, text: "Hamburg 123", size: 30, bold: false, color: 0 }], { width: 200, height: 60 }, 0xffffff)).toString("base64");
  const before = [textWidth("Hamburg", 30, false), textWidth("Hamburg", 30, false, false, true)];
  const systemImage = image();
  expect(useFonts(config.design!.fonts)).toBe(true);
  expect(useFonts(config.design!.fonts)).toBe(false);
  expect([textWidth("Hamburg", 30, false), textWidth("Hamburg", 30, false, false, true)]).not.toEqual(before);
  // Geist Mono: 600 of 1000 units for each letter.
  expect(textWidth("iiii", 10, false, true)).toBeCloseTo(24, 1);
  // The serif has no italic file, so its letters lean and keep their width. macOS puts some pairs of leaning letters a little closer.
  for (const letter of "Hamburg") expect(textWidth(letter, 30, false, false, true, true)).toBe(textWidth(letter, 30, false, false, true));
  expect(Math.abs(textWidth("Hamburg", 30, false, false, true, true) - textWidth("Hamburg", 30, false, false, true))).toBeLessThan(0.5);
  // Letters that the font doesn't have.
  expect(textWidth("日本", 30, false)).toBeGreaterThan(50);
  expect(widthBefore("Hamburg", 0, 30, false)).toBe(0);
  expect(image()).not.toBe(systemImage);
  useFonts();
  expect(image()).toBe(systemImage);
});

test.if(process.platform !== "darwin")("the layout has the real width of each letter", async () => {
  const metrics = await loadTextMetrics();
  expect(metrics.width("WWWW", 14, false)).toBeGreaterThan(1.5 * metrics.width("iiii", 14, false));
  expect(metrics.width("iiii", 14, false, true)).toBeCloseTo(metrics.width("WWWW", 14, false, true), 1);
  expect(metrics.widthBefore("Wi", 1, 14, false)).toBeCloseTo(metrics.width("W", 14, false), 1);
  expect(metrics.widthBefore("AVA", 3, 14, false)).toBeCloseTo(metrics.width("AVA", 14, false), 1);
  const [height, ascent] = [metrics.height(14, false), metrics.ascent(14, false)];
  expect(ascent).toBe(Math.round(ascent));
  expect(ascent).toBeGreaterThan(height / 2);
  expect(ascent).toBeLessThan(height);
});

test.if(process.platform !== "darwin")("the layout measures with the app's own fonts", async () => {
  const { config } = await loadProject(SINK);
  const metrics = await loadTextMetrics();
  const system = metrics.width("Hamburg", 30, false);
  metrics.useFonts!(config.design!.fonts);
  expect(metrics.width("Hamburg", 30, false)).not.toBe(system);
  // Geist Mono: 600 of 1000 units for each letter.
  expect(metrics.width("iiii", 10, false, true)).toBeCloseTo(24, 1);
  // The serif has no italic file, so its letters lean and keep their width.
  expect(metrics.width("Hamburg", 30, false, false, true, true)).toBeCloseTo(metrics.width("Hamburg", 30, false, false, true), 1);
  metrics.useFonts!(undefined);
  expect(metrics.width("Hamburg", 30, false)).toBe(system);
});

test.if(process.platform === "linux")("a picture has the app's own fonts", async () => {
  const { config } = await loadProject(SINK);
  const text = { x: 10, y: 10, text: "Hamburg 123", size: 30, bold: false, color: 0 };
  const image = async (design?: any) => Buffer.from(await (await openPictures(design)).shapesToImage([text], { width: 200, height: 60 }, 0xffffff)).toString("base64");
  const system = await image();
  expect(await image(config.design)).not.toBe(system);
  expect(await image()).toBe(system);
});

test("italic text is italic in a sentence, in a drawing and in the window's shapes", () => {
  const shapes = shapesOf(() => (
    <Stack>
      <Text>Read <Text italic>Emma</Text> now</Text>
      <Canvas label="Drawing" width={80} height={20} plain shapes={[{ text: "Leans", x: 0, y: 0, italic: true }]} />
    </Stack>
  ));
  const line = (text: string) => shapes.find((shape) => "text" in shape && shape.text === text) as any;
  expect(line("Emma").italic).toBe(true);
  expect(line("Read ").italic).toBeUndefined();
  expect(line("Leans").italic).toBe(true);
  expect(changedAreas([line("Emma")], [{ ...line("Emma"), italic: undefined }], { width: 400, height: 300 })).not.toEqual([]);
});

test("a gradient has the colors of the tokens, and a change to it is drawn", () => {
  const box: Drawing = { box: true, x: 0, y: 0, width: 80, height: 20, color: "accent", gradient: { to: "surface", angle: 90 } };
  const { color } = lookOf();
  const shape = shapesOf(() => <Canvas label="Drawing" width={80} height={20} plain shapes={[box]} />).find((shape) => "gradient" in shape) as any;
  expect(shape).toMatchObject({ color: color.accent, gradient: { to: color.surface, angle: 90 } });
  expect(changedAreas([shape], [{ ...shape, gradient: { ...shape.gradient, angle: 45 } }], { width: 400, height: 300 })).not.toEqual([]);
  expect(changedAreas([shape], [{ ...shape, gradient: { ...shape.gradient } }], { width: 400, height: 300 })).toEqual([]);
});

test("the audit reads text on the part of a gradient that is behind it", () => {
  const at = (y: number) => {
    const On = feature("on", {
      state: {},
      actions: {},
      view: () => <Canvas label="Drawing" width={200} height={200} plain shapes={[{ box: true, x: 0, y: 0, width: 200, height: 200, color: 0x000000, gradient: { to: 0xf0f0f0 } }, { text: "White", x: 10, y, color: 0xffffff }]} />,
    });
    return new AppTest(app({ title: "On", features: [On], view: () => <On /> }));
  };
  at(10).audit();
  expect(() => at(175).audit()).toThrow("contrast is 1.");
});

test("an app can choose a lower contrast for itself, and then gets white text on its accent", () => {
  const orange = { light: 0xe75623, dark: 0xe75623 };
  const strict = { theme: "light" as const, color: { accent: orange } };
  const { color } = lookOf(strict);
  expect(color.onAccent).toBe(0x1d1d1b);
  const loose = { ...strict, minContrast: 3.3 };
  expect(lookOf(loose).color.onAccent).toBe(0xffffff);
  expect(contrast(0xffffff, orange.light)).toBeLessThan(4.5);
  expect(unreadable(loose)).toEqual([]);
});

test("colored text stays as vivid as the app's own contrast lets it", () => {
  const color = { accent: { light: 0xe75623, dark: 0xe75623 }, keyword: { light: 0xe75623, dark: 0xe75623 } };
  const inks = (minContrast?: number) => {
    const look = lookOf({ theme: "light", color, minContrast });
    return { look, ink: look.tint.accent.ink, keyword: look.code.keyword };
  };
  const [usual, loose] = [inks(), inks(3)];
  expect(usual.ink).not.toBe(color.accent.light);
  expect(contrast(usual.ink, usual.look.tint.accent.fill)).toBeGreaterThanOrEqual(4.5);
  // Its own color is over 3:1 on its tint already, or gets as dark as 3:1 needs.
  expect(contrast(loose.ink, loose.look.tint.accent.fill)).toBeGreaterThanOrEqual(3);
  expect(contrast(loose.ink, loose.look.tint.accent.fill)).toBeLessThan(4);
  expect(contrast(loose.keyword, loose.look.color.surface)).toBeLessThan(contrast(usual.keyword, usual.look.color.surface));
});
