/** @jsxImportSource doomed */
// Tests for elements with less room than they ask for: a drawing gets smaller, and the parts of a row share the row.
import { describe, expect, test } from "bun:test";
import { app, Canvas, feature, rects, Stack, Surface as Card, Text, type Element, type Point } from "../src";
import { estimatedMetrics } from "../src/text";
import { Engine } from "../src/ui/engine";
import { Surface } from "../src/ui/surface";
import type { Shape } from "../src/window";

function open(width: number, view: () => Element) {
  const Screen = feature("screen", { state: {}, actions: {}, view });
  const engine = new Engine(app({ title: "Narrow", features: [Screen], view: () => <Screen /> }));
  let shapes: Shape[] = [];
  const surface = new Surface({
    metrics: estimatedMetrics,
    width,
    height: 800,
    render: () => engine.render(() => {}),
    draw: (drawn) => void (shapes = drawn),
    copy() {},
  });
  surface.draw();
  return { surface, shapes };
}

describe("A canvas with less room than its width", () => {
  const points: Point[] = [];
  const at = (width: number) =>
    open(width, () => (
      <Stack>
        <Canvas
          label="Sketch"
          width={400}
          height={200}
          plain
          shapes={[{ x: 300, y: 150, text: "Corner", size: "lg" }, { points: [0, 0, 400, 200], stroke: 4 }, rects(1).add(200, 100, 200, 100, "accent")]}
          onStart={(point) => void points.push(point)}
          onMove={(point) => void points.push(point)}
        />
        <Text>Below</Text>
      </Stack>
    ));
  const parts = ({ shapes }: ReturnType<typeof at>) => {
    const batch = shapes.find((shape) => "batch" in shape)! as Shape & { x: number; y: number; width: number; height: number; data?: Uint8Array };
    const corner = shapes.find((shape) => "text" in shape && shape.text === "Corner")! as Shape & { x: number; y: number; size: number };
    const line = shapes.find((shape) => "points" in shape && shape.points.length === 4)! as Shape & { points: number[]; stroke: number };
    const below = shapes.find((shape) => "text" in shape && shape.text === "Below")! as Shape & { y: number };
    return { batch, corner, line, below };
  };

  test("is drawn smaller, with all its shapes, and takes less height", () => {
    const wide = parts(at(800));
    expect(wide.batch.width).toBeGreaterThanOrEqual(400);
    expect(wide.batch.height).toBe(200);

    const { batch, corner, line, below } = parts(at(300));
    const scale = batch.width / 400;
    expect(scale).toBeLessThan(0.75);
    expect(batch.x + batch.width).toBeLessThanOrEqual(300);
    expect(batch.height).toBe(Math.round(200 * scale));
    expect(corner.size).toBeCloseTo(wide.corner.size * scale);
    expect(corner.x - batch.x).toBeCloseTo(300 * scale);
    expect(line.stroke).toBeCloseTo(4 * scale);
    expect(line.points[2]! - line.points[0]!).toBeCloseTo(400 * scale);
    expect(wide.below.y - below.y).toBe(200 - batch.height);

    const bytes = batch.data!.slice();
    const floats = new Float32Array(bytes.buffer);
    [200, 100, 200, 100].forEach((size, index) => expect(floats[index]!).toBeCloseTo(size * scale, 3));
    // The last number is the color, so it stays the same.
    expect(new Uint32Array(bytes.buffer)[4]).toBe(rects(1).add(0, 0, 1, 1, "accent").view().uints[4]!);
  });

  for (const width of [800, 300]) {
    test(`gets the mouse in its own numbers in a window of ${width} px`, () => {
      const opened = at(width);
      const { batch } = parts(opened);
      const scale = Math.min(1, batch.width / 400);
      points.length = 0;
      opened.surface.handle({ type: "down", x: batch.x + 100 * scale, y: batch.y + 50 * scale, clicks: 1, shift: false });
      opened.surface.handle({ type: "move", x: batch.x + 300 * scale, y: batch.y + 150 * scale });
      expect(points.map(({ x, y }) => [Math.round(x), Math.round(y)])).toEqual([[100, 50], [300, 150]]);
    });
  }
});

describe("A row with less room than its parts want", () => {
  for (const width of [900, 360, 240]) {
    test(`stays in a window of ${width} px`, () => {
      const { shapes } = open(width, () => (
        <Stack direction="row" gap="sm">
          {["First", "Second", "Third"].map((name) => (
            <Card key={name} label={name} width="fill">
              <Text>{name}</Text>
            </Card>
          ))}
        </Stack>
      ));
      const cards = shapes.filter((shape) => "border" in shape && shape.border !== undefined) as (Shape & { x: number; width: number })[];
      expect(cards.length).toBe(3);
      expect(cards[2]!.x + cards[2]!.width).toBeLessThanOrEqual(width);
      expect(Math.max(...cards.map((card) => card.width)) - Math.min(...cards.map((card) => card.width))).toBeLessThanOrEqual(1);
    });
  }
});
