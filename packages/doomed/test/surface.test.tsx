// Clicks and keys, from their positions to what the app does. Text has estimated widths, so this runs everywhere.
import { expect, test } from "bun:test";
import { app, Choice, choice, feature, Input, number, Press, Stack, Surface as Box, Text, text, type Element } from "../src";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { Surface, type SurfaceState } from "@doomed/ui/surface";
import { contrast, lookOf, unreadable, type Design } from "@doomed/protocol/tokens";
import type { Box as BoxShape, Shape, TextLine } from "@doomed/window";
import { Viewport } from "@doomed/window/viewport";

const Form = feature("form", {
  state: { name: text(), size: choice(["small", "large"]), sent: text(), presses: number() },
  actions: {
    name: { input: { name: text() }, run: (s, { name }) => { s.name = name; } },
    size: { input: { size: text() }, run: (s, { size }) => { s.size = size as typeof s.size; } },
    press: { run: (s) => { s.presses++; } },
    send: { run: (s) => { s.sent = s.name; } },
  },
  view: (s, a) => (
    <Stack>
      <Input label="Name" value={s.name} onChange={(name) => a.name({ name })} onSubmit={() => a.send()} />
      <Choice label="Size" value={s.size} options={["small", "large"]} onChange={(size) => a.size({ size })} />
      <Press label="Count" onPress={() => a.press()} />
      <Press label="Never" disabled onPress={() => a.press()} />
      <Box><Text color="muted">{"A sentence that is long enough to need several lines. ".repeat(20)}</Text></Box>
      <Press label="Last" onPress={() => a.press()} />
    </Stack>
  ),
});
const form = app({ title: "Form", features: [Form], view: () => <Form /> });

function open(engine = new Engine(form), state?: SurfaceState) {
  let shapes: Shape[] = [];
  const viewport = new Viewport(() => {});
  const copied: string[] = [];
  const surface = new Surface({
    metrics: estimatedMetrics,
    width: 400,
    height: 300,
    state,
    render: () => engine.render((name, input) => void engine.apply({ type: "action", name, input, by: "person", at: 0, seed: 1 })),
    draw: (drawn, page) => {
      viewport.draw(drawn, page, 300);
      shapes = viewport.shapes(300);
    },
    copy: (added) => void copied.push(added),
  });
  surface.draw();
  const line = (content: string) => {
    surface.draw();
    return shapes.find((shape): shape is TextLine => "text" in shape && shape.text === content);
  };
  return {
    engine,
    surface,
    copied,
    line,
    get shapes() {
      surface.draw();
      return shapes;
    },
    down(content: string, clicks = 1) {
      const { x, y } = line(content)!;
      surface.handle({ type: "down", x: x + 1, y: y + 5, clicks, shift: false });
    },
    up(content: string) {
      const { x, y } = line(content)!;
      surface.handle({ type: "up", x: x + 1, y: y + 5 });
    },
    click(content: string) {
      this.down(content);
      this.up(content);
    },
    key(key: string, modifiers: { shift?: boolean; command?: boolean; option?: boolean } = {}) {
      surface.handle({ type: "key", key, text: key.length === 1 && !modifiers.command ? key : "", shift: false, option: false, command: false, ...modifiers });
    },
    type(content: string) {
      for (const character of content) this.key(character);
    },
    get state() {
      return engine.state.form;
    },
  };
}

test("a click presses what is under it, unless the mouse moves away or it is disabled", () => {
  const screen = open();
  screen.click("Count");
  expect(screen.state.presses).toBe(1);
  screen.down("Count");
  screen.up("small");
  screen.click("Never");
  expect(screen.state.presses).toBe(1);
  screen.click("large");
  expect(screen.state.size).toBe("large");
});

test("typing changes the input that was clicked, and Enter submits it", () => {
  const screen = open();
  screen.type("lost");
  screen.click("Name");
  screen.type("Ann Lee");
  screen.key("ArrowLeft", { option: true });
  screen.type("van ");
  screen.key("End");
  screen.key("Backspace");
  expect(screen.state.name).toBe("Ann van Le");
  screen.key("Enter");
  expect(screen.state.sent).toBe("Ann van Le");
});

test("selected text is replaced, copied and cut", () => {
  const screen = open();
  screen.click("Name");
  screen.surface.handle({ type: "paste", text: "one two\nthree" });
  expect(screen.state.name).toBe("one two three");
  screen.key("ArrowLeft", { option: true, shift: true });
  screen.key("c", { command: true });
  screen.type("3");
  expect(screen.state.name).toBe("one two 3");
  screen.down("one two 3", 2);
  screen.key("x", { command: true });
  expect(screen.copied).toEqual(["three", "one"]);
  screen.key("a", { command: true });
  screen.key("Backspace");
  expect(screen.state.name).toBe("");
});

test("the caret is between two letters, as high as their line, and gone while text is selected", () => {
  const form = open();
  const name = () => form.line("Hello")!;
  const caret = () => form.shapes.find((shape) => shape.width === 2);
  form.down("Name");
  form.type("Hello");
  // Each letter is 8.25 wide.
  expect(caret()).toMatchObject({ x: name().x + 41.25 - 1, y: name().y, height: Math.round(name().height!) });
  form.key("ArrowLeft");
  expect(caret()).toMatchObject({ x: name().x + 33 - 1 });
  form.key("ArrowLeft", { shift: true });
  expect(caret()).toBeUndefined();
});

test("texts of any size on one line stand on the same line", () => {
  const elements = new Engine(app({ title: "Row", features: [], view: () => (
    <Stack direction="row">
      <Text size="xl" role="heading">Large</Text>
      <Text size="sm">Small</Text>
      <Press label="Button" onPress={() => {}} />
      <Choice label="Kind" value="Option" options={["Option"]} onChange={() => {}} />
    </Stack>
  ) })).render(() => {});
  let shapes: Shape[] = [];
  const surface = new Surface({ metrics: estimatedMetrics, width: 800, height: 300, render: () => elements, draw: (drawn) => void (shapes = drawn), copy() {} });
  surface.draw();
  const texts = shapes.filter((shape): shape is TextLine => "text" in shape);
  expect(texts.map(({ text }) => text)).toEqual(["Large", "Small", "Button", "Option"]);
  expect(new Set(texts.map(({ y, size, bold }) => y + estimatedMetrics.ascent(size, bold))).size).toBe(1);
});

test("boxes and the lines that letters stand on are on whole pixels", () => {
  const form = open();
  form.down("Name");
  form.type("Hello");
  for (const shape of form.shapes) {
    // The window puts the caret on the pixels of the display.
    if (shape.width === 2) continue;
    expect([shape.x, shape.y].map((value) => value % 1)).toEqual([0, 0]);
    if (!("text" in shape)) expect([shape.width, shape.height].map((value) => value % 1)).toEqual([0, 0]);
  }
});

/** Each letter is 8.25 wide. `to` is how far into the text the mouse goes, in letters. */
function select(screen: ReturnType<typeof open>, content: string, clicks: number, ...to: number[]) {
  const { x, y } = screen.line(content)!;
  const at = (letters: number) => ({ x: x + letters * 8.25, y: y + 5 });
  screen.surface.handle({ type: "down", ...at(to[0]!), clicks, shift: false });
  for (const letters of to.slice(1)) screen.surface.handle({ type: "move", ...at(letters) });
  screen.surface.handle({ type: "up", ...at(to.at(-1)!) });
  screen.key("c", { command: true });
  return screen.copied.at(-1);
}

test("the highlight goes from the start of the first selected letter to the end of the last one", () => {
  const screen = open();
  screen.click("Name");
  screen.type("one two");
  expect(select(screen, "one two", 1, 1.2, 4.9)).toBe("ne t");
  const { x, y } = screen.line("one two")!;
  expect(screen.shapes.find((shape) => shape.width === 4 * 8.25)).toMatchObject({ x: x + 8.25, y, height: 18 });
  expect(select(screen, "one two", 1, 4.9, 1.2)).toBe("ne t");
});

test("a double click selects the word under the mouse, and then goes on by words", () => {
  const screen = open();
  screen.click("Name");
  screen.type("one two, three");
  // Also on the last half of its last letter.
  for (const letters of [0.1, 1.5, 2.9]) expect(select(screen, "one two, three", 2, letters)).toBe("one");
  expect(select(screen, "one two, three", 2, 5)).toBe("two");
  expect(select(screen, "one two, three", 2, 5, 5.4)).toBe("two");
  expect(select(screen, "one two, three", 2, 5, 10)).toBe("two, three");
  expect(select(screen, "one two, three", 2, 5, 10, 1)).toBe("one two");
  expect(select(screen, "one two, three", 3, 5, 5.4)).toBe("one two, three");
  expect(select(screen, "one two, three", 2, 30)).toBe("three");
});

test("long text stays where it is under the mouse", () => {
  const screen = open();
  const long = "0123456789".repeat(5);
  screen.click("Name");
  screen.type(long);
  const start = () => screen.line(long)!.x;
  const before = start();
  expect(select(screen, long, 1, 30, 35)).toBe("01234");
  expect(start()).toBe(before);
  screen.key("ArrowLeft");
  screen.key("ArrowLeft");
  expect(start()).toBe(before);
  // It only moves to keep the caret in view.
  screen.key("Home");
  expect(start()).toBeGreaterThan(before);
  // After the end there is no empty room.
  screen.key("End");
  screen.key("Backspace");
  expect(screen.line(long.slice(0, -1))!.x).toBeGreaterThan(before);
});

test("an emoji is one character", () => {
  const screen = open();
  screen.click("Name");
  screen.surface.handle({ type: "paste", text: "a👩‍👩‍👧" });
  screen.key("Backspace");
  expect(screen.state.name).toBe("a");
});

test("the keyboard reaches everything that can be used, and scrolls to it", () => {
  const screen = open();
  expect(screen.line("Last")).toBeUndefined();
  screen.key("Tab");
  screen.type("Ann");
  screen.key("Tab");
  screen.key("ArrowRight");
  screen.key("Tab");
  screen.key(" ");
  screen.key("Tab");
  screen.key("Enter");
  expect(screen.state).toEqual({ name: "Ann", size: "large", sent: "", presses: 2 });
  expect(screen.line("Last")).toBeDefined();
  screen.key("Tab", { shift: true });
  screen.key("Enter");
  expect(screen.state.presses).toBe(3);
});

test("the next version continues with the same input, caret and scroll position", () => {
  const before = open();
  before.click("Name");
  before.type("Ann");
  before.key("ArrowLeft");
  before.surface.handle({ type: "scroll", by: 10 });
  before.surface.draw();
  const after = open(new Engine(form, before.engine.snapshot()), structuredClone(before.surface.state));
  expect(after.line("Ann")!.y).toBe(before.line("Ann")!.y);
  after.type("n");
  expect(after.state.name).toBe("Annn");
});

/** What a screen that doesn't change shows. */
function show(content: Element, design?: Design) {
  let shapes: Shape[] = [];
  let background: number | undefined;
  const surface = new Surface({
    metrics: estimatedMetrics,
    width: 400,
    height: 300,
    design,
    render: () => screen,
    draw: (drawn, page) => ([shapes, background] = [drawn, page.background]),
    copy() {},
  });
  const screen = [content];
  surface.draw();
  return {
    surface,
    text: (content: string) => shapes.find((shape): shape is TextLine => "text" in shape && shape.text === content)!,
    get boxes() {
      return shapes.filter((shape): shape is BoxShape => !("text" in shape) && !("points" in shape));
    },
    get background() {
      return background;
    },
  };
}
const words = (value: string): Element => ({ type: "Text", props: { children: [{ type: "text", props: { value } }] } });
const element = (type: string, props: any, ...children: Element[]): Element => ({ type, props: { ...props, children } });

test("a surface can have its own theme, or the one of the computer in an app with only one theme", () => {
  const design = { theme: "light" as const, palettes: { sea: { accent: { light: 0x005588, dark: 0x88ddff } } } };
  const night = lookOf({ ...design, theme: "dark" });
  const inside = (theme: string) => element("Surface", { theme, palette: "sea" }, element("Press", { label: "Save", color: "accent", onPress() {} }));
  const dark = show(inside("dark"), design);
  expect([dark.background, dark.boxes[0]!.color, dark.boxes[1]!.color]).toEqual([lookOf(design).color.background, night.color.surface, 0x88ddff]);
  const system = show(inside("system"), design);
  expect(system.boxes[1]!.color).toBe(0x005588);
  system.surface.handle({ type: "theme", isDark: true });
  system.surface.draw();
  expect([system.background, system.boxes[0]!.color, system.boxes[1]!.color]).toEqual([lookOf(design).color.background, night.color.surface, 0x88ddff]);
});

test("a palette can change while the app runs, and keeps its colors when the theme changes", () => {
  const palettes = { mine: { accent: { light: 0x884400, dark: 0xffbb88 } } };
  const button = (palette: string) => element("Surface", { palette }, element("Press", { label: "Save", color: "accent", onPress() {} }));
  const screen = show(button("mine"), { theme: "light", palettes });
  expect(screen.boxes[1]!.color).toBe(0x884400);
  screen.surface.setPalette("mine", { accent: { light: 0x005588, dark: 0x88ddff } });
  screen.surface.draw();
  expect(screen.boxes[1]!.color).toBe(0x005588);
  screen.surface.setTheme("dark");
  screen.surface.draw();
  expect(screen.boxes[1]!.color).toBe(0x88ddff);
});

test("the theme of the computer changes every color, unless the app has only one theme", () => {
  const button = () => element("Press", { label: "Save", onPress() {} });
  const [light, dark] = [lookOf({}, false), lookOf({}, true)];
  const screen = show(button());
  expect([screen.background, screen.boxes[0]!.color, screen.text("Save").color]).toEqual([light.color.background, light.color.control, light.color.text]);
  screen.surface.handle({ type: "theme", isDark: true });
  screen.surface.draw();
  expect([screen.background, screen.boxes[0]!.color, screen.text("Save").color]).toEqual([dark.color.background, dark.color.control, dark.color.text]);

  const always = show(button(), { theme: "light" });
  always.surface.handle({ type: "theme", isDark: true });
  always.surface.draw();
  expect(always.background).toBe(light.color.background);
});

test("an app's own values replace the ones that it names", () => {
  const accent = { light: 0x7a1fa2, dark: 0xd9a6f0 };
  const screen = show(element("Press", { label: "Save", color: "accent", onPress() {} }), { color: { accent }, radius: { sm: 3 } });
  expect(screen.boxes[0]).toMatchObject({ color: accent.light, radius: 3 });
  expect(screen.text("Save").color).toBe(0xffffff);
});

test("everything can be read in both themes, and a color that can't gets a correction", () => {
  expect(unreadable()).toEqual([]);
  const wrong = unreadable({ color: { muted: { light: 0xbbbbbb, dark: 0xa3a39c } } });
  expect(wrong[0]).toContain("color.muted.light on background");
  expect(wrong[0]).toContain("Make it darker");
  // White text wouldn't show on a light accent.
  expect(contrast(lookOf({}, true).color.onAccent, lookOf({}, true).color.accent)).toBeGreaterThan(4.5);
});

test("a button is only as wide as its text, and only that part can be clicked", () => {
  let presses = 0;
  const screen = show(element("Press", { label: "Add Mug", onPress: () => presses++ }, { type: "text", props: { value: "Add" } }));
  const [{ x, y, width, height }] = screen.boxes as [BoxShape];
  expect(width).toBeLessThan(80);
  expect(screen.text("Add").x).toBeGreaterThan(x);
  for (const at of [x + width - 1, x + width + 1]) {
    screen.surface.handle({ type: "down", x: at, y: y + height / 2, clicks: 1, shift: false });
    screen.surface.handle({ type: "up", x: at, y: y + height / 2 });
  }
  expect(presses).toBe(1);
});

test("a spread row reaches both ends, and a divided list has a line between its rows", () => {
  const row = (name: string) => element("Stack", { direction: "row", spread: true }, words(name), words("$1"));
  const screen = show(element("Stack", { divided: true }, row("Mug"), row("Pan"), row("Pen")));
  const { x, width } = screen.text("$1");
  expect(screen.text("Mug").x).toBe(24);
  // The room for a text is in whole pixels.
  expect(Math.ceil(x + width!)).toBe(400 - 24);
  const lines = screen.boxes.filter(({ height }) => height === 1);
  expect(lines).toHaveLength(2);
  const [mug, pan] = [screen.text("Mug"), screen.text("Pan")];
  // As much room above the line as below it.
  expect(lines[0]!.y + 0.5).toBeCloseTo((mug.y + mug.height! + pan.y) / 2);
});

test("the space in a box can differ between its sides and its top and bottom", () => {
  const Demo = feature("demo", {
    state: {},
    actions: {},
    view: () => (
      <Box padding={{ x: "xl", y: "xs" }}>
        <Text>Inside</Text>
      </Box>
    ),
  });
  const { shapes, surface } = open(new Engine(app({ title: "Box", features: [Demo], view: () => <Demo /> })));
  const box = shapes.find((shape): shape is BoxShape => "color" in shape && !("text" in shape))!;
  const { space } = surface.look;
  const inside = shapes.find((shape): shape is TextLine => "text" in shape && shape.text === "Inside")!;
  expect(inside.x - box.x).toBe(space.xl);
  expect(box.height).toBe(2 * space.xs + 22);
});
