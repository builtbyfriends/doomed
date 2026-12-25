/** @jsxImportSource doomed */
import { expect, test } from "bun:test";
import { app, DataTable, feature, type DataTableProps } from "../src";
import { designCss } from "@doomed/web";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { Surface } from "@doomed/ui/surface";
import type { Shape, TextLine } from "@doomed/window";

const columns = [
  { key: "title", label: "Title", sortable: true },
  { key: "state", label: "State", width: 90 },
  { key: "points", label: "Points", sortable: true, width: 80 },
];
const rows = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: `r${i}`, title: `Row ${i} ${"long words ".repeat(i % 12)}`, state: i % 2 ? "open" : "in review", points: i * 7 }));

function table(props: Partial<DataTableProps> = {}) {
  const Demo = feature("demo", { state: {}, actions: {}, view: () => <DataTable id="t" label="Tasks" columns={columns} rows={rows(4)} {...props} /> });
  const engine = new Engine(app({ title: "T", features: [Demo], view: () => <Demo /> }));
  let shapes: Shape[] = [];
  let surface!: Surface;
  surface = new Surface({
    metrics: estimatedMetrics,
    width: 760,
    height: 560,
    animate: false,
    render: () =>
      engine.render(() => {}, (id, transition, input) => {
        engine.apply({ type: "widget", id, transition, input, at: 0, seed: 1 });
        surface.changed();
      }),
    draw: (drawn) => void (shapes = drawn),
    copy() {},
  });
  surface.draw();
  return { surface, lines: () => shapes.filter((s): s is TextLine => "text" in s) };
}
const lines = (h: ReturnType<typeof table>) => h.lines();
const starting = (h: ReturnType<typeof table>, start: string) => lines(h).filter((l) => l.text.startsWith(start));

for (const [name, props] of [
  ["a table", {}],
  ["a table that scrolls", { rows: rows(200), maxHeight: 280, itemHeight: 28 }],
] as const) {
  test(`${name} has each label above its values`, () => {
    const h = table(props);
    const title = starting(h, "Title")[0]!;
    const state = starting(h, "State")[0]!;
    // The label and the values can differ by the pixel of the row's border.
    for (const line of starting(h, "Row ")) expect(Math.abs(line.x - title.x)).toBeLessThanOrEqual(1);
    for (const line of [...starting(h, "open"), ...starting(h, "in review")]) expect(Math.abs(line.x - state.x)).toBeLessThanOrEqual(2);
    expect(starting(h, "Row ").length).toBeGreaterThan(3);
    expect(state.x).toBeGreaterThan(title.x + 100);
  });
}

test("numbers end at the same place, and a sorted label too", () => {
  const h = table();
  const end = (l: TextLine) => l.x + estimatedMetrics.width(l.text, l.size, Boolean(l.bold));
  const before = starting(h, "Points")[0]!;
  h.surface.handle({ type: "down", x: before.x + 4, y: before.y + 4, clicks: 1, shift: false });
  h.surface.handle({ type: "up", x: before.x + 4, y: before.y + 4 });
  h.surface.draw();
  const label = lines(h).find((l) => l.text.endsWith("Points"))!;
  expect(label.text).toBe("↑ Points");
  expect(Math.abs(end(label) - end(before))).toBeLessThanOrEqual(1);
  for (const text of ["0", "7", "14", "21"]) expect(Math.abs(end(lines(h).find((l) => l.text === text)!) - end(label))).toBeLessThanOrEqual(2);
});

test("on the web, what is in a row stands in its middle", () => {
  const css = designCss({});
  const rule = css.split("\n").find((line) => line.includes(".dm-stack.dm-row > .dm-choice"));
  expect(rule).toContain(".dm-stack.dm-row > .dm-surface.dm-pad-xs.dm-rad-full");
  expect(rule).toContain("align-self: auto");
});
