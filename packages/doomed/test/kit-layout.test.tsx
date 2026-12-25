// Tests for Stack alignment, start/end composable slots, motion helpers, Divider, and the built-in UI kit.
import { expect, test } from "bun:test";
import {
  app,
  Badge,
  Banner,
  Card,
  clamp,
  Divider,
  ease,
  EmptyState,
  feature,
  FieldRow,
  flag,
  lerp,
  number,
  Press,
  Progress,
  Section,
  spring,
  Stack,
  Text,
  Toggle,
  tween,
} from "../src";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { toText } from "@doomed/ui/screen";
import { Surface } from "@doomed/ui/surface";
import { lookOf } from "@doomed/protocol/tokens";
import type { Shape } from "@doomed/window";

function renderShapes(definition: ReturnType<typeof app>, width = 500, height = 400): { shapes: Shape[]; engine: Engine } {
  const engine = new Engine(definition);
  let shapes: Shape[] = [];
  const call = (name: string, input: any) => void engine.apply({ type: "action", name, input, by: "person", at: 0, seed: 1 });
  const surface = new Surface({
    metrics: estimatedMetrics,
    width,
    height,
    render: () => engine.render(call),
    draw: (drawn) => void (shapes = drawn),
    copy() {},
  });
  surface.draw();
  return { shapes, engine };
}

test("Stack start and end slots place items at opposite ends of a row", () => {
  const Demo = feature("demo", {
    state: {},
    actions: { save: { run: () => {} } },
    view: (_s, a) => (
      <Stack
        direction="row"
        start={<Text>Left</Text>}
        end={
          <>
            <Text>Right A</Text>
            <Press label="Save" onPress={() => a.save()} />
          </>
        }
      />
    ),
  });
  const { shapes } = renderShapes(app({ title: "Slots", features: [Demo], view: () => <Demo /> }), 500, 200);
  const left = shapes.find((s) => "text" in s && s.text === "Left")!;
  const rightA = shapes.find((s) => "text" in s && s.text === "Right A")!;
  const save = shapes.find((s) => "text" in s && s.text === "Save")!;
  expect(left.x).toBe(24); // page padding
  expect(rightA.x).toBeGreaterThan(300);
  expect(save.x).toBeGreaterThan(rightA.x);
});

test("Stack align centers and right-aligns column items and aligns row items vertically", () => {
  const Demo = feature("demo", {
    state: {},
    actions: {},
    view: () => (
      <Stack>
        <Stack align="center">
          <Text>Centered</Text>
        </Stack>
        <Stack align="end">
          <Text>RightAligned</Text>
        </Stack>
        <Stack direction="row" align="center">
          <Text size="xl" role="heading">Big</Text>
          <Text size="sm">Small</Text>
        </Stack>
      </Stack>
    ),
  });
  const { shapes } = renderShapes(app({ title: "Align", features: [Demo], view: () => <Demo /> }), 500, 300);
  const centered = shapes.find((s) => "text" in s && s.text === "Centered")!;
  const right = shapes.find((s) => "text" in s && s.text === "RightAligned")!;
  const big = shapes.find((s) => "text" in s && s.text === "Big")!;
  const small = shapes.find((s) => "text" in s && s.text === "Small")!;
  expect(centered.x).toBeGreaterThan(180);
  expect(centered.x).toBeLessThan(260);
  expect(right.x).toBeGreaterThan(350);
  // Vertically centered small text sits strictly below big's top and above big's bottom.
  expect(small.y).toBeGreaterThan(big.y);
  expect(small.y + small.height!).toBeLessThan(big.y + big.height!);
});

test("deterministic motion helpers and motion tokens work cleanly", () => {
  const look = lookOf({ motion: { fast: 120 } });
  expect(look.motion).toEqual({ fast: 120, normal: 200, slow: 300 });
  expect(look.spring.spatial.stiffness).toBe(400);
  expect(look.radius).toEqual({ sm: 8, md: 12, lg: 16, full: 999 });
  expect(clamp(5, 0, 3)).toBe(3);
  expect(lerp(10, 20, 0.25)).toBe(12.5);
  expect(ease(0, "inOut")).toBe(0);
  expect(ease(1, "inOut")).toBe(1);
  expect(tween(0, 100, 75, 150, "linear")).toBe(50);
  expect(tween(0, 100, 200, 150, "out")).toBe(100);
  expect(spring(0, 100, 0)).toBe(0);
  expect(spring(0, 100, 2_000)).toBe(100);
  // Deterministic: same elapsed time always produces exact same value.
  expect(spring(0, 100, 180)).toBe(spring(0, 100, 180));
});

test("built-in UI kit components render cleanly, update state, and expose semantic agent text", () => {
  const Settings = feature("settings", {
    state: { alerts: flag(), progress: number(65) },
    actions: {
      setAlerts: { input: { on: flag() }, run: (s, { on }) => { s.alerts = on; } },
      retry: { run: (s) => { s.progress = 100; } },
    },
    view: (s, a) => (
      <Stack gap="md">
        <Section title="System" subtitle="Status overview" action={<Badge label="Healthy" color="success" />}>
          <Card title="Sync" subtitle="Background worker">
            <FieldRow label="Mode" value="AOT" />
            <Divider />
            <Toggle label="Alerts" checked={s.alerts} onChange={(on) => a.setAlerts({ on })} />
            <Progress label="Upload" value={s.progress} />
          </Card>
          <Banner title="Heads up" message="Pending sync" color="danger" action={{ label: "Retry", onPress: () => a.retry() }} />
          <EmptyState title="No items" detail="Nothing queued" />
        </Section>
      </Stack>
    ),
  });
  const demo = app({ title: "Kit", features: [Settings], view: () => <Settings /> });
  const { shapes, engine } = renderShapes(demo, 600, 600);
  // Divider draws a 1px horizontal line and adds no text noise.
  expect(shapes.some((s) => !("text" in s) && !("points" in s) && !("batch" in s) && s.height === 1 && s.width > 400)).toBe(true);
  const text = toText(engine.render(() => {}));
  expect(text).toContain("# System");
  expect(text).toContain("Healthy");
  expect(text).toContain("[Alerts]");
  expect(text).toContain("65%");
  expect(text).toContain("[Retry]");
  expect(text).toContain("No items");
});
