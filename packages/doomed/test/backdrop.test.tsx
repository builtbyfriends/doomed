/** @jsxImportSource doomed */
// Tests for what is drawn behind the content of a `Surface` or a `Stack`.
import { describe, expect, test } from "bun:test";
import { app, circles, feature, Input, number, Press, rects, Scroll, Stack, Surface as Card, text, Text, type Drawing, type Node } from "../src";
import { estimatedMetrics } from "@doomed/window/text";
import { auditFrame } from "@doomed/ui/inspect/audit";
import { toMarkdown } from "@doomed/ui/inspect";
import { Engine } from "@doomed/ui/engine";
import { toText } from "@doomed/ui/screen";
import { Surface, type SurfaceOptions } from "@doomed/ui/surface";
import type { Box, Shape, Size } from "@doomed/window";

const DOT = 0x123456;
const dotAt = (x: number): Drawing => ({ box: true, x, y: 5, width: 10, height: 10, color: DOT });

type Actions = { tick(): void; type(input: { email: string }): void; press(): void };
interface State {
  seconds: number;
  email: string;
  pressed: number;
}

function open(view: (state: State, actions: Actions) => Node, options: Partial<SurfaceOptions> = {}) {
  const Page = feature("page", {
    state: { seconds: number(0), email: text(""), pressed: number(0) },
    actions: {
      tick: { run: (state) => void state.seconds++ },
      type: { input: { email: text() }, run: (state, { email }) => void (state.email = email) },
      press: { run: (state) => void state.pressed++ },
    },
    view: (state, actions) => view(state, actions as unknown as Actions),
  });
  const engine = new Engine(app({ title: "Backdrop", features: [Page], view: () => <Page /> }));
  const run = (name: string, input: unknown = {}) => void engine.apply({ type: "action", name, input, by: "person", at: 0, seed: 1 });
  let shapes: Shape[] = [];
  const surface = new Surface({
    metrics: estimatedMetrics,
    width: 600,
    height: 400,
    render: () => engine.render(run),
    draw: (drawn) => void (shapes = drawn),
    copy() {},
    ...options,
  });
  surface.draw();
  return {
    engine,
    surface,
    shapes: () => shapes,
    dots: () => shapes.filter((shape): shape is Box => "color" in shape && shape.color === DOT),
    run(name: string, input?: unknown) {
      run(`page.${name}`, input);
      surface.draw();
    },
  };
}

describe("A backdrop", () => {
  const form = (sizes: Size[] = []) =>
    open((state, actions) => (
      <Card
        label="Sign up"
        backdrop={(size) => {
          sizes.push(size);
          return [dotAt(state.seconds), rects(1).add(0, 0, size.width, size.height, "accent"), { x: 1, y: 1, text: "Decoration" }];
        }}
      >
        <Text role="heading">Headline</Text>
        <Input label="Email" value={state.email} onChange={(email) => actions.type({ email })} />
        <Press label="Send" onPress={() => actions.press()} />
      </Card>
    ));

  test("is above the fill and below the children, inside of the border and its corners", () => {
    const { shapes, dots } = form();
    const all = shapes();
    const at = all.indexOf(dots()[0]!);
    expect(at).toBe(1);
    expect(all.findIndex((shape) => "text" in shape && shape.text === "Headline")).toBeGreaterThan(at);
    const card = all[0] as Box;
    const inside = { x: card.x + 1, y: card.y + 1, width: card.width - 2, height: card.height - 2 };
    expect(dots()[0]!.clip).toEqual({ ...inside, round: { ...inside, radius: card.radius! - 1 } });
    expect(dots()[0]!.x).toBe(card.x);
  });

  test("changes no layout, and isn't in what screen readers, agents and clicks find", () => {
    const { surface, engine, shapes } = form();
    const plain = open((state, actions) => (
      <Card label="Sign up">
        <Text role="heading">Headline</Text>
        <Input label="Email" value={state.email} onChange={(email) => actions.type({ email })} />
        <Press label="Send" onPress={() => actions.press()} />
      </Card>
    ));
    expect(shapes().filter(({ backdrop }) => !backdrop)).toEqual(plain.shapes());
    const places = (surface: Surface) => surface.targets().map(({ element, x, y, width, height }) => [element.type, x, y, width, height]);
    expect(places(surface)).toEqual(places(plain.surface));
    expect(surface.picture.page.a11y).toEqual(plain.surface.picture.page.a11y);
    expect(toText(surface.elements)).not.toContain("Decoration");
    expect(toMarkdown(engine, surface.elements)).toBe(toMarkdown(plain.engine, plain.surface.elements));
    expect(auditFrame(surface)).toEqual(auditFrame(plain.surface));
  });

  test("lets clicks through to a control over it", () => {
    const { surface, engine } = form();
    const { x, y, width, height } = surface.targets().find(({ element }) => element.type === "Press")!;
    const at = { x: x + width / 2, y: y + height / 2 };
    surface.handle({ type: "down", ...at, clicks: 1, shift: false });
    surface.handle({ type: "up", ...at });
    expect(engine.state.page!.pressed).toBe(1);
  });

  test("moves without a new layout", () => {
    const { surface, run, dots } = form();
    const { elements } = surface;
    const before = surface.perfReport().layoutRebuilds;
    const { x } = dots()[0]!;
    run("tick");
    run("tick");
    expect(dots()[0]!.x).toBe(x + 2);
    expect(surface.elements).toBe(elements);
    expect(surface.perfReport().layoutRebuilds).toBe(before);
  });

  test("gets the size of its element, and the new one when that changes", () => {
    const sizes: Size[] = [];
    const { surface, shapes } = form(sizes);
    const { width, height } = shapes()[0] as Box;
    expect(sizes.at(-1)).toEqual({ width, height });
    surface.handle({ type: "resize", width: 300, height: 400 });
    surface.draw();
    expect(sizes.at(-1)!.width).toBe(width - 300);
    expect((shapes()[0] as Box).width).toBe(width - 300);
  });

  test("works behind a Stack, whose corners aren't round", () => {
    const { dots, shapes } = open(() => (
      <Stack start={<Text>Start</Text>} backdrop={() => [dotAt(0)]}>
        <Text>Middle</Text>
      </Stack>
    ));
    expect(shapes()[0]).toBe(dots()[0]!);
    expect(dots()[0]!.clip!.round).toBeUndefined();
  });
});

describe("With reduced motion", () => {
  const page = (options: Partial<SurfaceOptions>) =>
    open(
      (state) => (
        <Card backdrop={({ width }) => [dotAt(state.seconds + width)]}>
          <Text>{`Hello ${state.email}`}</Text>
        </Card>
      ),
      options,
    );

  test("a backdrop stands still, also when the content changes, until it has another size", () => {
    const { surface, run, dots } = page({ reducedMotion: true });
    const { x } = dots()[0]!;
    run("tick");
    expect(dots()[0]!.x).toBe(x);
    run("type", { email: "you" });
    expect(dots()[0]!.x).toBe(x);
    surface.handle({ type: "resize", width: 500, height: 400 });
    surface.draw();
    expect(dots()[0]!.x).toBe(x - 100 + 1);
  });

  test("it stops and goes on when the setting changes", () => {
    const { surface, run, dots } = page({});
    const { x } = dots()[0]!;
    surface.handle({ type: "reducedMotion", enabled: true });
    surface.draw();
    run("tick");
    expect(dots()[0]!.x).toBe(x);
    surface.handle({ type: "reducedMotion", enabled: false });
    surface.draw();
    expect(dots()[0]!.x).toBe(x + 1);
  });
});

test("A backdrop isn't drawn while it's scrolled out of view", () => {
  let drawn = 0;
  const { surface, dots } = open(() => (
    <Scroll label="Page" maxHeight={300}>
      <Card
        backdrop={() => {
          drawn++;
          return [dotAt(0), circles(1).add(5, 5, 5)];
        }}
      >
        <Text>Top</Text>
      </Card>
      {Array.from({ length: 60 }, (_, index) => <Text key={index}>{`Row ${index}`}</Text>)}
    </Scroll>
  ));
  expect(dots()).toHaveLength(1);
  const before = drawn;
  surface.handle({ type: "scroll", by: 400, x: 100, y: 100 });
  surface.draw();
  expect(dots()).toHaveLength(0);
  expect(drawn).toBe(before);
});

test("A backdrop that fails is told once, and the content still shows", () => {
  const errors: unknown[] = [];
  const { run, shapes } = open(
    (state) => (
      <Card
        backdrop={() => {
          throw new Error(state.seconds < 5 ? "No shapes" : "Other");
        }}
      >
        <Text>Content</Text>
      </Card>
    ),
    { onBackdropError: (error) => void errors.push(error) },
  );
  run("tick");
  expect(errors.map(String)).toEqual(["Error: No shapes"]);
  expect(shapes().some((shape) => "text" in shape && shape.text === "Content")).toBe(true);
});
