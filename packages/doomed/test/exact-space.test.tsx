/** @jsxImportSource doomed */
// Tests for gaps, padding and heights in pixels.
import { describe, expect, test } from "bun:test";
import { app, feature, type Node, Stack, Surface as Card } from "../src";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { Surface } from "@doomed/ui/surface";

function open(view: () => Node) {
  const Page = feature("page", { state: {}, actions: {}, view });
  const engine = new Engine(app({ title: "Space", features: [Page], view: () => <Page /> }));
  const surface = new Surface({ metrics: estimatedMetrics, width: 400, height: 300, design: { page: 0 }, render: () => engine.render(() => {}), draw() {}, copy() {} });
  surface.draw();
  return (name: string) => surface.placeOf(surface.named(name)!);
}
const Part = ({ name, height = 20 }: { name: string; height?: number }) => <Card label={name} padding="none" border="none" minHeight={height} />;

describe("Sizes in pixels", () => {
  test("a gap and padding can be a number", () => {
    const at = open(() => (
      <Card padding={{ x: 13, y: 7 }}>
        <Stack gap={3}>
          <Part name="A" />
          <Part name="B" />
          <Stack divided gap={5}>
            <Part name="C" />
            <Part name="D" />
          </Stack>
        </Stack>
      </Card>
    ));
    expect(at("A")).toMatchObject({ x: 13, y: 7, height: 20 });
    expect(at("B").y).toBe(30);
    // As much above the line as below it.
    expect(at("D").y - at("C").y).toBe(20 + 5 + 1 + 5);
  });

  test("the number 0 is no gap", () => {
    const at = open(() => (
      <Stack gap={0}>
        <Part name="A" />
        <Part name="B" />
      </Stack>
    ));
    expect(at("B").y).toBe(20);
  });
});

describe("minHeight", () => {
  const row = (align?: "start" | "center" | "end", isFilled = false) =>
    open(() => (
      <Stack gap="none">
        <Stack direction="row" minHeight={48} align={align} label="Row">
          <Part name="A" />
          {isFilled && (
            <Stack width="fill">
              <Part name="B" />
            </Stack>
          )}
        </Stack>
        <Part name="After" />
      </Stack>
    ));

  test("keeps the content of a row in the middle, or where `align` puts it", () => {
    expect(row()("A").y).toBe(14);
    expect(row("start")("A").y).toBe(0);
    expect(row("end")("A").y).toBe(28);
    // Also when a child shares the room that is left, though such a row has its children at the top without `minHeight`.
    for (const align of [undefined, "center"] as const) {
      expect(row(align, true)("A").y).toBe(14);
      expect(row(align, true)("B").y).toBe(14);
    }
    expect(row("start", true)("A").y).toBe(0);
    expect(row("end", true)("A").y).toBe(28);
    for (const isFilled of [false, true]) expect(row("center", isFilled)("After").y).toBe(48);
  });

  test("centers each part in the whole height, so that it isn't rounded twice", () => {
    for (const isFilled of [false, true]) {
      const at = open(() => (
        <Stack direction="row" minHeight={22} align="center">
          <Part name="A" height={16} />
          <Part name="B" height={19} />
          {isFilled && <Stack width="fill"><Part name="C" /></Stack>}
        </Stack>
      ));
      expect(at("A").y).toBe(3);
    }
  });

  test("doesn't make higher content smaller", () => {
    const at = open(() => (
      <Stack gap="none">
        <Stack direction="row" minHeight={48}>
          <Part name="A" height={60} />
        </Stack>
        <Part name="After" />
      </Stack>
    ));
    expect(at("A")).toMatchObject({ y: 0, height: 60 });
    expect(at("After").y).toBe(60);
  });

  test("gives a column room for `end` and `justify`", () => {
    const at = open(() => (
      <Stack gap="none">
        <Stack gap="none" minHeight={100} end={<Part name="End" />}>
          <Part name="Start" />
        </Stack>
        <Stack minHeight={100} justify="center">
          <Part name="Middle" />
        </Stack>
        <Card minHeight={50} label="Card" padding="none">
          <Part name="In card" />
        </Card>
      </Stack>
    ));
    expect([at("Start").y, at("End").y, at("Middle").y, at("Card").height, at("In card").height]).toEqual([0, 80, 140, 50, 20]);
  });
});
