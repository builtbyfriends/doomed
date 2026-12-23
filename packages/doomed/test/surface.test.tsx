// Clicks and keys, from their positions to what the app does. Text has estimated widths, so this runs everywhere.
import { expect, test } from "bun:test";
import { app, Choice, choice, feature, Input, number, Press, Stack, Surface as Box, Text, text } from "../src";
import { estimatedMetrics } from "../src/text";
import { Engine } from "../src/ui/engine";
import { Surface, type SurfaceState } from "../src/ui/surface";
import type { Shape, TextLine } from "../src/window";
import { Viewport } from "../src/window/viewport";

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
