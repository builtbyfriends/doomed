/** @jsxImportSource doomed */
import { expect, test } from "bun:test";
import { app, auditFrame, Avatar, Button, feature, IconButton, ListRow, number, Stack } from "../src";
import { AppTest } from "@doomed/ui/test";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { Surface } from "@doomed/ui/surface";
import type { Shape, TextLine } from "@doomed/window";

const LONG = "A title that is much too long for a sidebar that is this narrow";
const Demo = feature("demo", {
  state: { presses: number() },
  actions: { press: { run: (s) => { s.presses++; } } },
  view: (s, a) => (
    <Stack>
      <IconButton icon="search" label="Search" onPress={() => a.press()} />
      <Button icon="plus" label="New task" onPress={() => a.press()} />
      <ListRow label={LONG} icon="inbox" count={s.presses} end="3m" onPress={() => a.press()} />
      <ListRow label="Maya" start={<Avatar name="Maya Okafor" size={20} dot="success" />} detail="Online" />
    </Stack>
  ),
});
const demo = app({ title: "Demo", features: [Demo], view: () => <Demo /> });

test("each of them can be pressed by its label, and a row counts from 1", () => {
  const t = new AppTest(demo);
  t.seesNo("1");
  t.press("Search");
  t.press("New task");
  t.press(LONG);
  t.sees("3");
});

test("a long title gets shorter, so the end of the row stays on its line", () => {
  let shapes: Shape[] = [];
  const engine = new Engine(demo);
  const surface = new Surface({ metrics: estimatedMetrics, width: 260, height: 400, render: () => engine.render(() => {}), draw: (drawn) => void (shapes = drawn), copy() {} });
  surface.draw();
  const lines = shapes.filter((shape): shape is TextLine => "text" in shape);
  const [title, end] = [lines.find((l) => l.text.startsWith("A title"))!, lines.find((l) => l.text === "3m")!];
  expect(title.text).toEndWith("…");
  expect(Math.abs(title.y - end.y)).toBeLessThan(6);
  expect(lines.some((l) => l.text === "M")).toBe(true);
  expect(auditFrame(surface).filter((f) => f.severity === "error")).toEqual([]);
});
