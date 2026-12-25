// A `Text` with parts that look different: how it's laid out in the window, and what agents see. The web page is in web.test.tsx.
import { expect, test } from "bun:test";
import { app, feature, flag, Stack, Text, type Node } from "../src";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { toText } from "@doomed/ui/screen";
import { Surface } from "@doomed/ui/surface";
import { codeColorNames, contrast, lookOf } from "@doomed/protocol/tokens";
import { isBox, type Shape, type TextLine } from "@doomed/window";

/** Bold letters stand higher here, like in some real fonts. */
const metrics = { ...estimatedMetrics, ascent: (size: number, bold: boolean) => Math.round(size * (bold ? 1.1 : 0.97)) };

const elementsOf = (view: () => Node) => new Engine(app({ title: "Text", features: [], view: () => <Stack>{view()}</Stack> })).render(() => {});

function shapesOf(view: () => Node, width = 400): Shape[] {
  let shapes: Shape[] = [];
  const elements = elementsOf(view);
  const surface = new Surface({ metrics, width, height: 600, render: () => elements, draw: (drawn) => void (shapes = drawn), copy: () => {} });
  surface.draw();
  surface.close();
  return shapes;
}
const linesOf = (view: () => Node, width?: number) => shapesOf(view, width).filter((shape): shape is TextLine => "text" in shape);
const place = ({ text, x, y, width }: TextLine) => ({ text, x, y, width });
const look = lookOf();

test("each part has its own color, weight and font, and the rest comes from the text around it", () => {
  const [keyword, name, value, end] = linesOf(() => (
    <Text mono color="muted">
      <Text color="keyword">const</Text>
      {" rate = "}
      <Text color="number" weight="bold">0.2</Text>
      <Text mono={false}>;</Text>
    </Text>
  ));
  expect(keyword).toMatchObject({ text: "const", color: look.code.keyword, mono: true, bold: false });
  expect(name).toMatchObject({ text: " rate = ", color: look.color.muted, mono: true, bold: false });
  expect(value).toMatchObject({ text: "0.2", color: look.code.number, mono: true, bold: true });
  expect(end).toMatchObject({ text: ";", color: look.color.muted, bold: false });
  expect(end!.mono).toBeUndefined();
});

test("parts stand next to each other, on the same line", () => {
  const [plain, bold, last] = linesOf(() => <Text>one <Text weight="bold">two</Text> three</Text>);
  expect(bold!.x).toBeCloseTo(plain!.x + plain!.width!);
  expect(last!.x).toBeCloseTo(bold!.x + bold!.width!);
  expect(plain!.y + metrics.ascent(plain!.size, false)).toBe(bold!.y + metrics.ascent(bold!.size, true));
});

test("lines break in the same places as in plain text", () => {
  const content = "The quick brown fox jumps over the lazy dog.\n\nAn-extremely-long-word-that-does-not-fit-on-any-line-at-all and more\nanother text that is too long for one line";
  for (const width of [120, 160, 230, 400]) {
    const plain = linesOf(() => <Text>{content}</Text>, width);
    for (const at of [1, 9, 47, 60, content.length - 3]) {
      const styled = linesOf(() => <Text>{content.slice(0, at)}<Text color="danger">{content.slice(at)}</Text></Text>, width);
      const rows = new Map<number, string>();
      for (const { y, text } of styled) rows.set(y, (rows.get(y) ?? "") + text);
      expect([...rows].map(([y, text]) => ({ y, text }))).toEqual(plain.filter(({ text }) => text.trim()).map(({ y, text }) => ({ y, text })));
    }
  }
});

test("code keeps its indentation when its line breaks", () => {
  const lines = linesOf(() => <Text mono>{"  "}<Text color="keyword">return</Text>{" somethingLong + somethingElse"}</Text>, 200);
  const indent = metrics.width("  ", 15, false, true);
  expect(lines[0]).toMatchObject({ text: "return" });
  expect(lines[0]!.x).toBeCloseTo(lines[2]!.x + indent);
});

test("align, truncate and maxLines count all parts together", () => {
  const long = "word ".repeat(40);
  const end = linesOf(() => <Text align="end">ab<Text color="info">cd</Text></Text>);
  const plainEnd = linesOf(() => <Text align="end">abcd</Text>);
  expect(end[0]!.x).toBe(plainEnd[0]!.x);

  const cut = linesOf(() => <Text truncate>{long}<Text color="info">{long}</Text></Text>);
  expect(cut.map(({ text }) => text).join("")).toBe(linesOf(() => <Text truncate>{long + long}</Text>)[0]!.text);

  const two = linesOf(() => <Text maxLines={2}><Text color="info">word </Text>{long}</Text>);
  expect(new Set(two.map(({ y }) => y)).size).toBe(2);
  expect(two.at(-1)!.text).toEndWith("…");
});

test("lineHeight is how far the lines are apart, with the letters in the middle, also with parts and in a row", () => {
  const long = "word ".repeat(40);
  const tops = (view: () => Node) => [...new Set(linesOf(view).map(({ y }) => y))];
  for (const text of [long, [<Text color="info">word </Text>, long]] as Node[]) {
    const [first, second] = tops(() => <Text lineHeight={30}>{text}</Text>);
    expect(second! - first!).toBe(30);
    expect(first).toBeGreaterThan(tops(() => <Text>{text}</Text>)[0]!);
  }
  const below = (label: Node) => linesOf(() => <Stack gap="none"><Stack direction="row">{label}</Stack><Text>after</Text></Stack>).at(-1)!.y;
  expect(below(<Text lineHeight={40}>text</Text>) - below(<Text lineHeight={30}>text</Text>)).toBe(10);
});

test("in a row, it takes as much room as the same plain text", () => {
  const row = (label: Node) => linesOf(() => <Stack direction="row">{label}<Text>after</Text></Stack>).find(({ text }) => text === "after")!;
  expect(place(row(<Text>some <Text color="info">text</Text></Text>))).toEqual(place(row(<Text>some text</Text>)));
});

test("a mark is behind its words, a bar is before them, and neither moves the text", () => {
  const plain = linesOf(() => <Text mono>one <Text color="info">two</Text> three</Text>);
  const shapes = shapesOf(() => <Text mono>one <Text color="info" mark="success" bar="danger">two</Text> three</Text>);
  const [mark, bar] = shapes.filter(isBox);
  const words = shapes.filter((shape): shape is TextLine => "text" in shape);
  expect(words.map(place)).toEqual(plain.map(place));
  expect(mark).toMatchObject({ x: words[1]!.x, width: words[1]!.width, color: look.tint.success.fill });
  expect(bar).toMatchObject({ x: words[1]!.x - 1, width: 2, color: look.tint.danger.ink });
  expect(shapes.findLastIndex(isBox)).toBeLessThan(shapes.findIndex((shape) => "text" in shape));
});

test("a marked part that breaks has a mark on each line, and one bar", () => {
  const boxes = shapesOf(() => <Text mark="success" bar="danger">{"word ".repeat(30)}</Text>, 200).filter(isBox);
  const lines = linesOf(() => <Text>{"word ".repeat(30)}</Text>, 200);
  expect(boxes.filter(({ color }) => color === look.tint.success.fill)).toHaveLength(lines.length);
  expect(boxes.filter(({ color }) => color === look.tint.danger.ink)).toHaveLength(1);
});

test("a bar shows only before the first of the parts in it", () => {
  const boxes = shapesOf(() => <Text><Text bar="danger"><Text color="info">a</Text><Text color="muted">b</Text></Text></Text>).filter(isBox);
  expect(boxes).toHaveLength(1);
});

test("a bar without text doesn't move to the words after it", () => {
  const bars = (view: () => Node) => shapesOf(view).filter(isBox).map(({ x, color }) => ({ x, color }));
  expect(bars(() => <Text>a<Text bar="danger">{""}</Text> b</Text>)).toEqual([]);
  // The one around it still has its own.
  expect(bars(() => <Text>a<Text bar="info"><Text bar="danger">{""}</Text>b</Text></Text>)).toEqual(bars(() => <Text>a<Text bar="info">b</Text></Text>));
});

test("agents and tests see one text", () => {
  expect(toText(elementsOf(() => <Text role="heading">Total: <Text color="success">12</Text></Text>))).toBe("# Total: 12");
});

test("what belongs to the whole paragraph gives an error in a part", () => {
  expect(() => elementsOf(() => <Text>one <Text size="lg">two</Text></Text>)).toThrow("can't have size. Put it on the outer <Text>");
});

test("a part can change alone", () => {
  const Demo = feature("demo", {
    state: { on: flag(false) },
    actions: { turn: { run: (s) => { s.on = !s.on; } } },
    view: (s) => <Text>It's <Text color={s.on ? "success" : "danger"}>{s.on ? "on" : "off"}</Text></Text>,
  });
  const engine = new Engine(app({ title: "Demo", features: [Demo], view: () => <Demo /> }));
  let shapes: Shape[] = [];
  const surface = new Surface({ metrics, width: 400, height: 300, render: () => engine.render(() => {}), draw: (drawn) => void (shapes = drawn), copy: () => {} });
  surface.draw();
  engine.apply({ type: "action", name: "demo.turn", input: {}, by: "person", at: 0, seed: 1 });
  surface.draw();
  surface.close();
  expect(shapes.at(-1)).toMatchObject({ text: "on", color: look.tint.success.ink });
});

test("people can read code colors on every surface and on added and removed lines, also the ones an app picks", () => {
  for (const design of [{}, { color: { keyword: { light: 0xffff00, dark: 0x000080 } } }]) {
    for (const isDark of [false, true]) {
      const { code, color, tint } = lookOf(design, isDark);
      for (const name of codeColorNames) {
        for (const on of [color.background, color.surface, color.surfaceLow, color.surfaceHigh, tint.success.fill, tint.danger.fill]) {
          expect(contrast(code[name], on)).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  }
});
