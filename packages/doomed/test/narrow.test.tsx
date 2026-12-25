/** @jsxImportSource doomed */
// Tests for elements with less room than they ask for: a drawing gets smaller, and the parts of a row share the row.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { loadProject } from "@doomed/cli/project";
import { app, Canvas, feature, Pad, rects, Stack, Surface as Card, Text, type Element, type Point } from "../src";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { Surface } from "@doomed/ui/surface";
import type { Shape } from "@doomed/window";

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

describe("As in the browser", () => {
  const shapesOf = (view: () => any) => {
    const { surface } = open(600, view);
    return surface.picture.shapes.map((shape) => shape as any);
  };

  test("what fills a box stays inside of its border, and what is in the middle isn't cut", () => {
    const shapes = shapesOf(() => (
      <Card radius="lg" padding="none">
        <Stack gap="none">
          <Canvas label="Header" plain width={600} height={60} shapes={[{ box: true, x: 0, y: 0, width: 600, height: 60, color: 0xff0000 }, { box: true, x: 200, y: 20, width: 10, height: 10, color: 0x00ff00 }]} />
          <Text>Below</Text>
        </Stack>
      </Card>
    ));
    const frame = shapes.find((shape) => shape.border !== undefined);
    const header = shapes.find((shape) => shape.color === 0xff0000);
    expect(header.clip.x).toBe(frame.x + 1);
    expect(header.clip.round).toEqual({ x: frame.x + 1, y: frame.y + 1, width: frame.width - 2, height: frame.height - 2, radius: frame.radius - 1 });
    expect(shapes.find((shape) => shape.color === 0x00ff00).clip.round).toBeUndefined();
  });

  test("a Pad doesn't draw outside of its area", () => {
    const shapes = shapesOf(() => <Pad id="map" label="Map" width={100} height={80} shapes={[{ points: [-500, 40, 900, 40], stroke: 4, color: 0xff0000 }]} onStart={() => {}} />);
    expect(shapes.find((shape) => shape.color === 0xff0000).clip).toMatchObject({ width: 100, height: 80 });
  });

  test("in a row, what has a maxWidth leaves the rest to the others", () => {
    const shapes = shapesOf(() => (
      <Stack direction="row" gap="none">
        <Card width="fill" maxWidth={130} label="A" color="accent"><Text>A</Text></Card>
        <Card width="fill" maxWidth={50} label="B" color="accent"><Text>B</Text></Card>
        <Card width="fill" label="C" color="accent"><Text>C</Text></Card>
      </Stack>
    ));
    const [a, b, c] = shapes.filter((shape) => shape.border !== undefined);
    expect([a.width, b.width]).toEqual([130, 50]);
    expect([b.x, c.x]).toEqual([a.x + 130, a.x + 180]);
    expect(c.width).toBeGreaterThan(300);
  });

  test("in a row in the middle, what has a maxWidth is that wide with any text", () => {
    const leftOf = (text: string) => {
      const shapes = shapesOf(() => (
        <Stack align="center">
          <Stack direction="row" gap="none">
            <Canvas label="Map" plain width={100} height={30} shapes={[{ box: true, x: 0, y: 0, width: 100, height: 30, color: 0xff0000 }]} />
            <Stack width="fill" maxWidth={150}><Text>{text}</Text></Stack>
          </Stack>
        </Stack>
      ));
      return shapes.find((shape) => shape.color === 0xff0000).x;
    };
    expect(leftOf("17A")).toBe(leftOf("16C, with extra room"));
  });

  test("what is at the end of a row stays there, and what is before it breaks into lines", () => {
    const shapes = shapesOf(() => (
      <Card maxWidth={260} padding="none">
        <Stack direction="row" start={<Text>A long name that needs more than one line</Text>} end={<Canvas label="Heart" plain width={30} height={30} shapes={[{ box: true, x: 0, y: 0, width: 30, height: 30, color: 0xff0000 }]} />} />
      </Card>
    ));
    const frame = shapes.find((shape) => shape.border !== undefined);
    const heart = shapes.find((shape) => shape.color === 0xff0000);
    expect(heart.x + 30).toBe(frame.x + frame.width);
    expect(heart.y - frame.y).toBeLessThan(30);
  });

  test("panes of a row that take the full height are as high as the highest one", () => {
    const shapes = shapesOf(() => (
      <Stack direction="row">
        <Card width="fill" height="fill" label="A"><Stack><Text>One</Text><Text>Two</Text><Text>Three</Text></Stack></Card>
        <Card width="fill" height="fill" label="B"><Text>One</Text></Card>
      </Stack>
    ));
    const [a, b] = shapes.filter((shape) => shape.border !== undefined);
    expect([b.y, b.height]).toEqual([a.y, a.height]);
  });
});

test("the first page of the explainer has its start button next to the title of the chapters", async () => {
  const { directory, config } = await loadProject(join(import.meta.dir, "../../../examples/explainer"));
  const { default: explainer } = await import(join(directory, config.entry!));
  const engine = new Engine(explainer);
  let shapes: Shape[] = [];
  const surface = new Surface({ metrics: estimatedMetrics, width: 1280, height: 808, render: () => engine.render(() => {}), draw: (drawn) => void (shapes = drawn), copy() {} });
  surface.draw();
  const heightOf = (text: string) => (shapes as any[]).find((shape) => shape.text === text)?.y;
  expect(heightOf("C H A P T E R S")).toBeNumber();
  expect(heightOf("GET STARTED")).toBe(heightOf("C H A P T E R S")!);
});
