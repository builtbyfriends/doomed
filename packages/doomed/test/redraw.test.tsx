// A change must cost as little as what it changes: views, layout and pixels.
import { expect, test } from "bun:test";
import { app, Canvas, Choice, choice, circles, feature, flag, Input, lines, list, number, Press, record, rects, Stack, Surface as Box, Text, text } from "../src";
import { Simulation } from "../src/ui/simulation";
import { estimatedMetrics, remembered } from "../src/text";
import { Engine } from "../src/ui/engine";
import { controls, toText } from "../src/ui/screen";
import { Surface, type SurfaceState } from "../src/ui/surface";
import type { InputEvent, Page, Shape } from "../src/window";
import { changedAreas, repaint } from "../src/window/changes";
import { setShmWriter, ShmHost, ShmWriter } from "../src/window/shm";
import { Viewport } from "../src/window/viewport";

const WIDTH = 500;
const HEIGHT = 400;

let views: string[] = [];

const Search = feature("search", {
  state: { query: text() },
  actions: { type: { input: { query: text() }, run: (s, { query }) => { s.query = query; } } },
  view: (s, a) => {
    views.push("search");
    return <Input label="Search" value={s.query} onChange={(query) => a.type({ query })} />;
  },
});

interface RowProps {
  row: { name: string; count: number };
  onAdd(): void;
  onRemove(): void;
}
const Row = ({ row, onAdd, onRemove }: RowProps) => {
  views.push(row.name);
  return (
    <Stack direction="row">
      <Text>{row.name}</Text>
      <Press label={`Add ${row.count}`} onPress={onAdd} />
      <Press label="Remove" disabled={row.count > 2} onPress={() => onRemove()} />
    </Stack>
  );
};

const Rows = feature("rows", {
  state: { rows: list(record({ id: number(), name: text(), count: number() })), next: number(), size: choice(["s", "m"]), wide: flag() },
  actions: {
    fill: { input: { count: number() }, run: (s, { count }) => { for (let i = 0; i < count; i++) s.rows.push({ id: s.next++, name: `Row ${s.next}`, count: 0 }); } },
    first: { run: (s) => { s.rows.unshift({ id: s.next++, name: `Row ${s.next}`, count: 0 }); } },
    remove: { input: { id: number() }, run: (s, { id }) => { s.rows = s.rows.filter((row) => row.id !== id); } },
    add: { input: { id: number() }, run: (s, { id }) => { s.rows.find((row) => row.id === id)!.count++; } },
    size: { input: { size: text() }, run: (s, { size }) => { s.size = size as typeof s.size; } },
    widen: { run: (s) => { s.wide = !s.wide; } },
  },
  view: (s, a) => {
    views.push("rows");
    return (
      <Stack gap={s.wide ? "lg" : "sm"}>
        <Choice label="Size" value={s.size} options={["s", "m"]} onChange={(size) => a.size({ size })} />
        <Stack direction="row"><Press label="First" onPress={() => a.first()} /><Press label="Widen" selected={s.wide} onPress={() => a.widen()} /></Stack>
        {s.rows.map((row) => row.id % 2 === 0 ? (
          <Row key={row.id} row={row} onAdd={() => a.add({ id: row.id })} onRemove={() => a.remove({ id: row.id })} />
        ) : (
          <Stack direction="row">
            <Text>{row.name}</Text>
            <Press label={`Add ${row.count}`} onPress={() => a.add({ id: row.id })} />
            <Press label="Remove" disabled={row.count > 2} onPress={() => a.remove({ id: row.id })} />
          </Stack>
        ))}
      </Stack>
    );
  },
});

/** Shows another feature inside its own view. */
const Around = feature("around", {
  state: { presses: number() },
  actions: { press: { run: (s) => { s.presses++; } } },
  view: (s, a) => {
    views.push("around");
    return <Box><Press label={`Around ${s.presses}`} onPress={() => a.press()} /><Search /></Box>;
  },
});

const definition = app({ title: "Rows", features: [Search, Rows, Around], view: () => <Stack><Around /><Rows /></Stack> });

/** What a window that opens with this content shows. */
function shownAt(shapes: Shape[], page: Page, height: number): Shape[] {
  const viewport = new Viewport(() => {});
  viewport.draw(shapes, page, height);
  return viewport.shapes(height);
}

function open(rows: number) {
  const engine = new Engine(definition);
  let asked: unknown[] | undefined;
  const act = (name: string, input: any) => void (asked ? asked.push([name, input]) : engine.apply({ type: "action", name, input, by: "person", at: 0, seed: 1 }));
  act("rows.fill", { count: rows });
  let measured = 0;
  let draws = 0;
  const viewport = new Viewport(() => {});
  const height = (): number => surface?.size.height ?? HEIGHT;
  const shapes = () => viewport.shapes(height());
  const surface: Surface = new Surface({
    metrics: { ...estimatedMetrics, width: (...args) => (measured++, estimatedMetrics.width(...args)) },
    width: WIDTH,
    height: HEIGHT,
    render: () => engine.render(act),
    draw: (drawn, page) => {
      viewport.draw(drawn, page, height());
      draws++;
    },
    copy() {},
  });
  surface.draw();
  return {
    engine,
    surface,
    viewport,
    act,
    get shapes() {
      return shapes();
    },
    /** Which action each button asks for, without running it. */
    get asks() {
      asked = [];
      try {
        for (const { props } of controls(engine.render(act))) props.onPress?.();
        return asked;
      } finally {
        asked = undefined;
      }
    },
    /** What one thing that happens costs. */
    cost(body: () => void) {
      const before = shapes();
      views = [];
      measured = draws = 0;
      body();
      surface.draw();
      return { views, measured, draws, areas: changedAreas(before, shapes(), { width: WIDTH, height: HEIGHT }) };
    },
  };
}
const key = (name: string): InputEvent => ({ type: "key", key: name, text: name.length === 1 ? name : "", shift: false, option: false, command: false });

test("only the view of the feature that changed runs again", () => {
  const screen = open(5);
  expect(screen.cost(() => screen.act("search.type", { query: "a" })).views).toEqual(["search"]);
  expect(screen.cost(() => screen.act("around.press", {})).views).toEqual(["around"]);
  expect(screen.cost(() => screen.act("rows.widen", {})).views).toEqual(["rows"]);
});

test("a component only runs again when its props change", () => {
  const screen = open(1_000);
  expect(screen.cost(() => screen.act("rows.widen", {})).views).toEqual(["rows"]);
  // The same object as before, but with something else in it.
  expect(screen.cost(() => screen.act("rows.add", { id: 500 })).views).toEqual(["rows", "Row 501"]);
  expect(screen.cost(() => screen.act("rows.add", { id: 501 })).views).toEqual(["rows"]);
  expect(screen.cost(() => screen.act("rows.remove", { id: 502 })).views).toEqual(["rows"]);
});

test("a component that didn't run again calls the newest function, and one that shows what a function returns runs", () => {
  let runs = 0;
  const Button = ({ onPress }: { onPress(): void }) => { runs++; return <Press label="Button" onPress={onPress} />; };
  const Show = ({ content }: { content(): string }) => <Text>{content()}</Text>;
  const Inside = ({ content }: { content(): string }) => <Stack><Show content={content} /></Stack>;
  const Counter = feature("counter", {
    state: { count: number(), pressed: number() },
    actions: {
      more: { run: (s) => { s.count++; } },
      press: { input: { at: number() }, run: (s, { at }) => { s.pressed = at; } },
    },
    view: (s, a) => {
      const { count } = s;
      return <Stack><Button onPress={() => a.press({ at: count })} /><Inside content={() => `Count ${count}`} /></Stack>;
    },
  });
  const engine = new Engine(app({ title: "Counter", features: [Counter], view: () => <Counter /> }));
  const act = (name: string, input: any) => void engine.apply({ type: "action", name, input, by: "person", at: 0, seed: 1 });
  engine.render(act);
  for (let count = 1; count <= 3; count++) {
    act("counter.more", {});
    const elements = engine.render(act);
    controls(elements)[0]!.props.onPress();
    expect(engine.state.counter.pressed).toBe(count);
    expect(toText(elements)).toContain(`Count ${count}`);
  }
  expect(runs).toBe(1);
});

test("buttons of two features that look the same keep doing their own thing", () => {
  const make = (name: string) => feature(name, {
    state: { presses: number() },
    actions: { press: { run: (s) => { s.presses++; } } },
    view: (_s, a) => <Press label="Press" onPress={() => a.press()} />,
  });
  const [One, Two] = [make("one"), make("two")];
  const Both = feature("both", {
    state: { hidden: flag() },
    actions: { toggle: { run: (s) => { s.hidden = !s.hidden; } } },
    view: (s) => <Stack>{!s.hidden && <One />}<Two /></Stack>,
  });
  const engine = new Engine(app({ title: "Both", features: [One, Two, Both], view: () => <Both /> }));
  const act = (name: string, input: any) => void engine.apply({ type: "action", name, input, by: "person", at: 0, seed: 1 });
  engine.render(act);
  for (let round = 0; round < 2; round++) {
    act("both.toggle", {});
    engine.render(act);
  }
  controls(engine.render(act))[0]!.props.onPress();
  expect([engine.state.one.presses, engine.state.two.presses]).toEqual([1, 0]);
});

test("scrolling and moving the focus run no view, and measure no text that showed before", () => {
  const screen = open(200);
  screen.cost(() => screen.surface.handle({ type: "scroll", by: 300 }));
  for (const event of [{ type: "scroll", by: -300 }, { type: "scroll", by: 300 }, key("Tab"), key("Tab")] as InputEvent[]) {
    const { views, measured } = screen.cost(() => screen.surface.handle(event));
    expect(views).toEqual([]);
    expect(measured).toBeLessThan(10);
  }
});

test("only the rows that show are measured, however many there are", () => {
  const screen = open(0);
  const few = 300;
  expect(screen.cost(() => screen.act("rows.fill", { count: 5_000 })).measured).toBeLessThan(few);
  expect(screen.cost(() => screen.surface.handle({ type: "resize", width: 450, height: HEIGHT })).measured).toBeLessThan(few);
  expect(screen.cost(() => screen.surface.handle({ type: "scroll", by: 50_000 })).measured).toBeLessThan(few);
  // To the last button, and then it shows.
  expect(screen.cost(() => screen.surface.handle({ ...key("Tab"), shift: true } as InputEvent)).measured).toBeLessThan(few);
  expect(screen.shapes.some((shape) => "text" in shape && shape.text === "Row 5000")).toBe(true);
});

test("a list next to something else only measures the rows that show", () => {
  const List = ({ count }: { count: number }) => <Stack>{Array.from({ length: count }, (_, id) => <Text>{`Some row ${id}`}</Text>)}</Stack>;
  const elements = new Engine(app({ title: "Side", features: [], view: () => <Stack direction="row"><Press label="Side" onPress={() => {}} /><List count={5_000} /></Stack> })).render(() => {});
  let measured = 0;
  const width: typeof estimatedMetrics.width = (...args) => (measured++, estimatedMetrics.width(...args));
  new Surface({ metrics: { ...estimatedMetrics, width }, width: WIDTH, height: HEIGHT, render: () => elements, draw() {}, copy() {} }).draw();
  expect(measured).toBeLessThan(300);
});

test("text that keeps showing is measured once, however much other text there is", () => {
  const measured = new Map<string, number>();
  const metrics = remembered((text) => {
    measured.set(text, (measured.get(text) ?? 0) + 1);
    return text.length;
  });
  for (let round = 0; round < 50; round++) {
    for (let index = 0; index < 100; index++) expect(metrics(`Shows ${index}`, 15, false)).toBe(`Shows ${index}`.length);
    for (let index = 0; index < 1_000; index++) metrics(`Typed ${round} ${index}`, 15, false);
  }
  expect(Math.max(...measured.values())).toBe(1);
});

test("a change to one row of many only lays out that row again", () => {
  const screen = open(1_000);
  expect(screen.cost(() => screen.act("rows.add", { id: 500 })).measured).toBeLessThan(20);
  expect(screen.cost(() => screen.act("rows.first", {})).measured).toBeLessThan(20);
  expect(screen.cost(() => screen.act("rows.remove", { id: 500 })).measured).toBeLessThan(20);
});

test("a key only redraws the input that it changes", () => {
  const screen = open(20);
  screen.cost(() => screen.surface.handle(key("Tab")));
  screen.cost(() => screen.surface.handle(key("Tab")));
  const { areas } = screen.cost(() => screen.surface.handle(key("a")));
  expect(screen.engine.state.search.query).toBe("a");
  expect(areas).toHaveLength(1);
  expect(areas[0]!.width * areas[0]!.height).toBeLessThan(250 * 45);
});

test("a change that doesn't show isn't drawn", () => {
  const screen = open(200);
  expect(screen.cost(() => screen.act("rows.add", { id: 199 })).draws).toBe(0);
});

/** Always the same numbers. */
function numbers(seed: number) {
  return (below: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
}

test("after any changes, the screen and what each control does are the same as when made from nothing", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const random = numbers(seed * 7919);
    const screen = open(random(15));
    for (let step = 0; step < 40; step++) {
      const rows: { id: number }[] = screen.engine.state.rows.rows;
      const events: InputEvent[] = [];
      const at = { x: random(WIDTH), y: random(HEIGHT) };
      switch (random(5)) {
        case 0:
          events.push({ type: "scroll", by: random(400) - 200 });
          break;
        case 1:
          events.push(key(["Tab", "a", "Enter", "ArrowRight", "Backspace"][random(5)]!));
          break;
        case 2:
          events.push({ type: "resize", width: 300 + random(3) * 100, height: 200 + random(3) * 100 });
          break;
        case 3:
          // Several at once, so that other rows end up where these were.
          for (const { id } of rows.filter(() => random(3) === 0)) screen.act("rows.remove", { id });
          if (random(2) === 0) screen.act("rows.fill", { count: random(6) });
          break;
        default:
          events.push({ type: "down", ...at, clicks: 1, shift: false }, { type: "up", ...at });
      }
      for (const event of events) {
        screen.surface.handle(event);
        screen.viewport.resize(screen.surface.size.height);
      }
      screen.surface.draw();

      const engine = new Engine(definition, screen.engine.snapshot());
      let shapes: Shape[] = [];
      const state = structuredClone(screen.surface.state) as SurfaceState;
      const { width, height } = screen.surface.size;
      new Surface({ metrics: estimatedMetrics, width, height, state, render: () => engine.render(() => {}), draw: (drawn, page) => void (shapes = shownAt(drawn, page, height)), copy() {} }).draw();
      expect(screen.shapes).toEqual(shapes);
      const asks: unknown[] = [];
      for (const { props } of controls(new Engine(definition, screen.engine.snapshot()).render((name, input) => asks.push([name, input])))) props.onPress?.();
      expect(screen.asks).toEqual(asks);
    }
  }
});

test("painting only the changed areas gives the same picture as painting everything", () => {
  const size = { width: 60, height: 40 };
  const paint = (pixels: number[], shapes: Shape[], inside: (x: number, y: number) => boolean) => {
    for (let y = 0; y < size.height; y++) {
      for (let x = 0; x < size.width; x++) {
        if (!inside(x, y)) continue;
        const top = shapes.findLast((shape) => x >= shape.x && y >= shape.y && x < shape.x + shape.width! && y < shape.y + shape.height!);
        pixels[y * size.width + x] = top && "color" in top ? top.color : 0;
      }
    }
    return pixels;
  };
  const random = numbers(42);
  const shape = (): Shape => ({ x: random(60) - 5, y: random(40) - 5, width: 1 + random(25), height: 1 + random(15), color: 1 + random(9) });
  let before = Array.from({ length: 8 }, shape);
  let small = 0;
  for (let round = 0; round < 500; round++) {
    // Now and then, so many that they aren't compared one by one.
    const after = round % 50 === 0 ? Array.from({ length: 400 }, shape) : [...before];
    for (let change = random(3); change >= 0; change--) {
      if (after.length < 4) after.push(shape());
      const at = random(after.length);
      if (random(3) === 0) after.splice(at, 1);
      else if (random(2) === 0) after.splice(at, 0, shape());
      else if (random(4) === 0) after.push(after.shift()!);
      else after[at] = shape();
    }
    const areas = changedAreas(before, after, size);
    const pixels = paint(paint([], before, () => true), after, (x, y) => areas.some((area) => x >= area.x && y >= area.y && x < area.x + area.width && y < area.y + area.height));
    expect(pixels).toEqual(paint([], after, () => true));
    if (areas.reduce((sum, { width, height }) => sum + width * height, 0) < (60 * 40) / 2) small++;
    before = after.slice(0, 12);
  }
  expect(small).toBeGreaterThan(200);
});

test("scrolling only draws what comes into the window", () => {
  const screen = open(200);
  screen.cost(() => screen.surface.handle({ type: "scroll", by: 2_000 }));
  for (const by of [20, -20, 7.5, 7.3, 0.3, 130]) {
    const before = screen.shapes;
    screen.cost(() => screen.surface.handle({ type: "scroll", by }));
    const { moved, areas } = repaint(before, screen.shapes, { width: WIDTH, height: HEIGHT }, 2);
    expect(Math.abs(moved + by)).toBeLessThanOrEqual(0.5);
    const drawn = areas.reduce((sum, { width, height }) => sum + width * height, 0);
    expect(drawn).toBeLessThan(WIDTH * (Math.abs(by) + 10));
  }
});

test("moving the picture and painting the areas gives the same as painting everything", () => {
  const size = { width: 60, height: 40 };
  const row = (y: number) => Array.from({ length: size.width }, (_, x) => y * size.width + x);
  const paint = (pixels: number[], shapes: Shape[], inside: (x: number, y: number) => boolean) => {
    for (let y = 0; y < size.height; y++) {
      for (let x = 0; x < size.width; x++) {
        if (!inside(x, y)) continue;
        const top = shapes.findLast((shape) => x >= shape.x && y >= shape.y && x < shape.x + shape.width! && y < shape.y + shape.height!);
        pixels[y * size.width + x] = top && "color" in top ? top.color : 0;
      }
    }
    return pixels;
  };
  const random = numbers(7);
  let moves = 0;
  for (let round = 0; round < 500; round++) {
    const content: Shape[] = Array.from({ length: 40 }, (_, index) => {
      const place = { x: random(50), y: index * 3, width: 1 + random(25), height: 1 + random(6), color: 1 + random(9) };
      if (random(4) === 0) return place;
      // Its points are inside of its area, so they move with it.
      if (random(4) === 0) return { ...place, points: [0, 0, place.width, place.height], stroke: 1, clip: { ...place } };
      return { ...place, text: `Text ${index}`, size: 5, bold: false };
    });
    const at = (scroll: number, changed = -1) =>
      content
        .map((shape, index) => ({
          ...shape,
          y: shape.y - scroll,
          ...("clip" in shape && shape.clip && { clip: { ...shape.clip, y: shape.clip.y - scroll } }),
          ...(index === changed && { color: 10 }),
        }))
        .filter(({ y, height }) => y < size.height && y + height! > 0);
    const from = random(80);
    // Something that stays in place while the rest scrolls.
    const fixed: Shape[] = random(2) === 0 ? [{ x: 5, y: random(35), width: 8, height: 4, color: 11 }] : [];
    const before = [...at(from), ...fixed];
    const after = [...at(from + random(30) - 15, random(80)), ...fixed];
    const { moved, areas } = repaint(before, after, size, 1);
    const old = paint([], before, () => true);
    const pixels = Array.from({ length: size.height }, (_, y) => row(y - moved >= 0 && y - moved < size.height ? y - moved : y).map((index) => old[index]!)).flat();
    paint(pixels, after, (x, y) => areas.some((area) => x >= area.x && y >= area.y && x < area.x + area.width && y < area.y + area.height));
    expect(pixels).toEqual(paint([], after, () => true));
    if (moved !== 0) moves++;
  }
  expect(moves).toBeGreaterThan(300);
});

test("packed rectangles in a Canvas only redraw the canvas area, and frame timers run in simulation", () => {
  const Anim = feature("anim", {
    state: { step: number(), running: flag(true) },
    actions: { stop: { run: (s) => { s.running = false; } } },
    timers: { tick: { every: (s) => (s.running ? "frame" : null), run: (s) => { s.step++; } } },
    view: (s) => {
      const batch = rects(4);
      for (let i = 0; i < 4; i++) batch.add(i * 10 + s.step, i * 10, 12, 12, i % 2 === 0 ? "accent" : "text");
      return (
        <Stack>
          <Text>Title</Text>
          <Canvas label="Squares" width={200} height={100} shapes={[batch]} />
        </Stack>
      );
    },
  });
  const animApp = app({ title: "Anim", features: [Anim], view: () => <Anim /> });
  const sim = new Simulation(animApp, { data: {}, handle: () => ({ status: 200, body: null }) }, { seed: () => 1 });
  expect(toText(sim.screen())).toContain("Squares: a drawing of 200 by 100, with 4 shapes");

  let drawn: Shape[] = [];
  const surface = new Surface({
    metrics: estimatedMetrics,
    width: 300,
    height: 200,
    render: () => sim.screen(),
    draw: (shapes) => void (drawn = shapes),
    copy() {},
  });
  surface.draw();
  const before = drawn;

  sim.wait(50);
  expect(sim.engine.state.anim.step).toBe(3);
  surface.draw();
  const areas = changedAreas(before, drawn, { width: 300, height: 200 });
  expect(areas).toHaveLength(1);
  expect(areas[0]!.width).toBeLessThanOrEqual(200);
  expect(areas[0]!.height).toBeLessThanOrEqual(100);
});

test("packed circles and lines batches work with Canvas reuse, screen text, and zero-copy shared memory", () => {
  const Chart = feature("chart", {
    state: { step: number() },
    actions: { advance: { run: (s) => { s.step++; } } },
    view: (s) => {
      const dots = circles(3).add(10 + s.step, 20, 5, "accent").add(40, 30, 6, "success").add(70, 40, 4, "danger");
      const segs = lines(2).add(10, 20, 40, 30, 2, "text").add(40, 30, 70, 40, 3, "muted");
      return <Canvas label="Plot" width={160} height={80} shapes={[dots, segs]} />;
    },
  });
  const chartApp = app({ title: "Chart", features: [Chart], view: () => <Chart /> });
  const sim = new Simulation(chartApp, { data: {}, handle: () => ({ status: 200, body: null }) }, { seed: () => 1 });
  expect(toText(sim.screen())).toContain("Plot: a drawing of 160 by 80, with 5 shapes");

  if (process.platform === "darwin") {
    const host = ShmHost.create()!;
    const writer = ShmWriter.open(host.info)!;
    setShmWriter(writer);
    try {
      const shmSim = new Simulation(chartApp, { data: {}, handle: () => ({ status: 200, body: null }) }, { seed: () => 1 });
      let drawn: Shape[] = [];
      const surface = new Surface({
        metrics: estimatedMetrics,
        width: 240,
        height: 160,
        render: () => shmSim.screen(),
        draw: (shapes) => void (drawn = shapes),
        copy() {},
      });
      surface.draw();
      const batches = drawn.filter((shape) => "batch" in shape);
      expect(batches).toHaveLength(2);
      expect(batches[0]!.shm).toBeDefined();
      expect(batches[1]!.shm).toBeDefined();
      expect(batches[0]!.shm!.offset % 256).toBe(0);
      expect(batches[1]!.shm!.offset % 256).toBe(0);
      const firstCircle = new Float32Array(host.buffer, batches[0]!.shm!.offset, 4);
      expect(firstCircle[0]).toBe(10);
      expect(firstCircle[1]).toBe(20);
      expect(firstCircle[2]).toBe(5);

      const firstSlot = batches[0]!.shm!.slot;
      shmSim.act("chart.advance", {});
      surface.draw();
      const nextBatches = drawn.filter((shape) => "batch" in shape);
      // Pinning guarantees the next frame allocates a different slot than the currently shown frame.
      expect(nextBatches[0]!.shm!.slot).not.toBe(firstSlot);
      expect(new Float32Array(host.buffer, nextBatches[0]!.shm!.offset, 4)[0]).toBe(11);
      host.adviseFree();
    } finally {
      setShmWriter(undefined);
      writer.close();
      host.close();
    }
  }
});
