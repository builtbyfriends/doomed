// Scrolling in the window's process, while the app's code is somewhere else and can be busy.
import { expect, test } from "bun:test";
import { app, Pad, Press, Scroll, Stack, Text } from "../src";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { Surface, type SurfaceState } from "@doomed/ui/surface";
import type { InputEvent, Shape } from "@doomed/window";
import { Viewport } from "@doomed/window/viewport";

const WIDTH = 400;
const HEIGHT = 300;

/** A window and an app that only get each other's messages when the test says so. */
function open(rows = 200) {
  let count = rows;
  const presses: number[] = [];
  const List = ({ count }: { count: number }) => <Stack>{Array.from({ length: count }, (_, id) => id % 5 === 0 ? <Press label={`Press ${id}`} onPress={() => presses.push(id)} /> : <Text>{`Row ${id}`}</Text>)}</Stack>;
  const view = () => new Engine(app({ title: "List", features: [], view: () => <List count={count} /> })).render(() => {});
  let elements = view();
  const toApp: InputEvent[] = [];
  const toWindow: (() => void)[] = [];
  const viewport = new Viewport((event) => void toApp.push(event));
  const start = (state?: SurfaceState) => new Surface({
    state,
    metrics: estimatedMetrics,
    width: WIDTH,
    height: HEIGHT,
    render: () => elements,
    draw: (shapes, page) => void toWindow.push(() => viewport.draw(shapes, page, HEIGHT)),
    copy() {},
  });
  let surface = start();
  const deliver = () => {
    while (toWindow.length + toApp.length > 0) {
      toWindow.splice(0).forEach((draw) => draw());
      for (const event of toApp.splice(0)) surface.handle(event);
      surface.draw();
    }
  };
  surface.draw();
  deliver();
  return {
    viewport,
    get surface() {
      return surface;
    },
    /** Another version of the app takes over. */
    start(state: SurfaceState) {
      surface = start(state);
      surface.draw();
    },
    presses,
    toApp,
    toWindow,
    deliver,
    scroll: (by: number) => viewport.scrollBy(by, HEIGHT),
    get shapes() {
      return viewport.shapes(HEIGHT);
    },
    change(rows: number) {
      count = rows;
      elements = view();
      surface.draw();
    },
    /** What the app would show at the same position if it had no window. */
    get expected() {
      const other = new Viewport(() => {});
      const state = { ...surface.state, scroll: viewport.position };
      new Surface({ metrics: estimatedMetrics, width: WIDTH, height: HEIGHT, state, render: () => elements, draw: (shapes, page) => other.draw(shapes, page, HEIGHT), copy() {} }).draw();
      return other.shapes(HEIGHT);
    },
  };
}
const yOf = (shapes: Shape[], text: string) => shapes.find((shape) => "text" in shape && shape.text === text)?.y;

test("content moves while the app is busy, and there is something to show", () => {
  const screen = open();
  const before = yOf(screen.shapes, "Row 8")!;
  for (let step = 1; step <= 10; step++) {
    expect(screen.scroll(20)).toBe(true);
    expect(screen.shapes).toEqual(screen.expected);
  }
  expect(yOf(screen.shapes, "Row 8")).toBe(before - 200);
});

test("the app isn't asked for more rows until they are needed", () => {
  const screen = open();
  screen.scroll(100);
  expect(screen.toApp).toEqual([]);
  let asked = 0;
  for (let step = 0; step < 200; step++) {
    screen.scroll(20);
    asked += screen.toApp.length;
    screen.deliver();
    expect(screen.shapes).toEqual(screen.expected);
  }
  expect(asked).toBeGreaterThan(5);
  expect(asked).toBeLessThan(40);
});

test("when the app is busy for too long, scrolling stops at the last row, and goes on when there are more", () => {
  const screen = open();
  for (let step = 0; step < 100; step++) screen.scroll(20);
  const stopped = screen.viewport.position;
  expect(stopped).toBeGreaterThanOrEqual(HEIGHT);
  expect(stopped).toBeLessThan(2_000);
  expect(screen.shapes).toEqual(screen.expected);
  screen.deliver();
  expect(screen.viewport.position).toBe(2_000);
  expect(screen.shapes).toEqual(screen.expected);
});

test("a click presses what the window shows, also when the app hasn't seen the scrolling", () => {
  for (const by of [60, 5_000]) {
    const screen = open();
    screen.scroll(by);
    const shown = screen.shapes.find((shape) => "text" in shape && shape.text.startsWith("Press") && shape.y > 50) as Extract<Shape, { text: string }>;
    const at = { x: shown.x + 1, y: shown.y + 5 };
    screen.viewport.tell({ type: "down", ...at, clicks: 1, shift: false });
    screen.viewport.tell({ type: "up", ...at });
    screen.deliver();
    expect(screen.presses.map((id) => `Press ${id}`)).toEqual([shown.text]);
  }
});

test("a drawing that was on its way doesn't move the content back", () => {
  const screen = open();
  screen.change(201);
  screen.scroll(100);
  screen.deliver();
  expect(screen.viewport.position).toBe(100);
});

test("a click is right after an update that only knows an older position", () => {
  const screen = open();
  const before = structuredClone(screen.surface.state);
  screen.scroll(100);
  screen.viewport.tell({ type: "up", x: 0, y: 0 });
  screen.deliver();
  screen.start(before);
  screen.deliver();
  expect(screen.viewport.position).toBe(100);
  screen.viewport.tell({ type: "up", x: 0, y: 0 });
  screen.deliver();
  expect(screen.surface.state.scroll).toBe(100);
});

test("the content can't scroll past its ends, also when it gets shorter", () => {
  const screen = open();
  screen.scroll(-50);
  expect(screen.viewport.position).toBe(0);
  for (let step = 0; step < 10; step++) screen.scroll(5_000), screen.deliver();
  const last = yOf(screen.shapes, "Row 199")!;
  expect(last).toBeGreaterThan(0);
  expect(last).toBeLessThan(HEIGHT);
  screen.change(20);
  screen.deliver();
  expect(yOf(screen.shapes, "Row 19")).toBeGreaterThan(0);
  screen.change(2);
  screen.deliver();
  expect(screen.viewport.position).toBe(0);
  expect(screen.scroll(20)).toBe(false);
});

test("a taller window shows more at once, and more rows come", () => {
  const screen = open();
  screen.viewport.resize(HEIGHT + 100);
  expect(screen.viewport.shapes(HEIGHT + 100).length).toBeGreaterThan(screen.shapes.length);
  screen.viewport.tell({ type: "resize", width: WIDTH, height: HEIGHT + 100 });
  screen.surface.handle(screen.toApp.pop()!);
  screen.surface.draw();
  expect(screen.toWindow).toHaveLength(1);
});

test("the keyboard scrolls to what it reaches", () => {
  const screen = open();
  for (let press = 0; press < 6; press++) {
    screen.viewport.tell({ type: "key", key: "Tab", text: "", shift: false, option: false, command: false });
    screen.deliver();
  }
  const y = yOf(screen.shapes, "Press 25")!;
  expect(y).toBeGreaterThan(0);
  expect(y).toBeLessThan(HEIGHT);
});

test("scrolling stops at whole pixels of the display, and a click there finds what shows", () => {
  for (const scale of [1, 2]) {
    const screen = open(100);
    screen.viewport.scale = scale;
    screen.scroll(101.3);
    expect(screen.viewport.position).toBe(scale === 1 ? 101 : 101.5);
    screen.deliver();
    const y = yOf(screen.shapes, "Press 5")!;
    expect((y * scale) % 1).toBe(0);
    for (const type of ["down", "up"] as const) screen.viewport.tell({ type, x: 30, y, clicks: 1, shift: false });
    screen.deliver();
    expect(screen.presses).toEqual([5]);
  }
});

test("an app that draws its own shapes gets the scrolling", () => {
  const events: InputEvent[] = [];
  const viewport = new Viewport((event) => void events.push(event));
  const shapes = [{ x: 0, y: 0, width: 10, height: 10, color: 1 }];
  viewport.draw(shapes, undefined, HEIGHT);
  viewport.scrollBy(20, HEIGHT);
  expect(events).toEqual([{ type: "scroll", by: 20 }]);
  expect(viewport.shapes(HEIGHT)).toEqual(shapes);
});

test("a list, a strip and a drawing with the focus take the wheel from a page that scrolls", () => {
  const zooms: number[] = [];
  const view = () => (
    <Stack>
      <Scroll label="List" maxHeight={100}>{Array.from({ length: 30 }, (_, id) => <Text>{`Item ${id}`}</Text>)}</Scroll>
      <Scroll label="Strip" direction="row">{Array.from({ length: 30 }, (_, id) => <Press label={`Tag ${id}`} onPress={() => {}} />)}</Scroll>
      <Pad id="plan" label="Plan" width={100} height={60} shapes={[]} onStart={() => {}} onWheel={({ dy }) => zooms.push(dy)} />
      {Array.from({ length: 60 }, (_, id) => <Text>{`Row ${id}`}</Text>)}
    </Stack>
  );
  const elements = new Engine(app({ title: "Lists", features: [], view })).render(() => {});
  const viewport = new Viewport((event) => { surface.handle(event); surface.draw(); });
  const surface = new Surface({ metrics: estimatedMetrics, width: WIDTH, height: HEIGHT, render: () => elements, draw: (shapes, page) => viewport.draw(shapes, page, HEIGHT), copy() {} });
  surface.draw();
  const wheel = (area: number, by: number, byX = 0) => {
    const { x, y } = surface.picture.page.wheels![area]!;
    const event = { type: "scroll", by, byX, x: x + 5, y: y + 5 - viewport.position } as const;
    if (!viewport.takesWheel(event)) return false;
    viewport.tell(event);
    return true;
  };
  const shows = (text: string) => viewport.shapes(HEIGHT).some((shape) => "text" in shape && shape.text === text);
  expect(surface.picture.page.wheels!.length).toBe(2);
  expect(wheel(0, 120)).toBe(true);
  expect([shows("Item 0"), shows("Row 0")]).toEqual([false, true]);
  // Up and down is for the page, also on a strip.
  expect(wheel(1, 40)).toBe(false);
  expect(wheel(1, 2, 400)).toBe(true);
  expect(shows("Tag 0")).toBe(false);
  expect(viewport.position).toBe(0);
  // A drawing only takes the wheel while it has the focus.
  const plan = surface.targets().find(({ element }) => element.props.label === "Plan")!;
  expect(viewport.takesWheel({ by: 10, x: plan.x + 5, y: plan.y + 5 })).toBe(false);
  viewport.tell({ type: "down", x: plan.x + 5, y: plan.y + 5, clicks: 1, shift: false });
  viewport.tell({ type: "up", x: plan.x + 5, y: plan.y + 5 });
  expect(wheel(2, 10)).toBe(true);
  expect(zooms).toEqual([-10]);
});
