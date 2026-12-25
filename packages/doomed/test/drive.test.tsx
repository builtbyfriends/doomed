// An agent in the running app: what it does, what the person sees of it, and that both can use the app at once.
import { expect, test } from "bun:test";
import { app, Canvas, Choice, choice, feature, flag, Input, list, number, Press, record, Stack, Surface as Box, Text, text } from "../src";
import { linesOf } from "@doomed/ui/kit/path";
import { parseLine } from "@doomed/cli/agent/drive";
import { estimatedMetrics } from "@doomed/window/text";
import { Drive } from "@doomed/ui/inspect/drive";
import { Engine } from "@doomed/ui/engine";
import { Surface, type SurfaceState } from "@doomed/ui/surface";
import { lookOf } from "@doomed/protocol/tokens";
import type { Line, Page, Shape, TextLine } from "@doomed/window";

const HEIGHT = 400;
const look = lookOf();

const Row = ({ name, count, onAdd }: { name: string; count: number; onAdd(): void }) => (
  <Box label={name}>
    <Stack direction="row"><Text>{name}</Text><Text>{`Count ${count}`}</Text><Press label="Add" onPress={onAdd} /></Stack>
  </Box>
);

const Rows = feature("rows", {
  state: { rows: list(record({ name: text(), count: number() })), draft: text(), note: text(), line: list(number()), level: choice(["low", "high"]), going: flag() },
  actions: {
    fill: { input: { count: number() }, run: (s, { count }) => { for (let row = 1; row <= count; row++) s.rows.push({ name: `Row ${row}`, count: 0 }); } },
    add: { input: { name: text() }, run: (s, { name }) => { s.rows.find((row) => row.name === name)!.count++; } },
    draft: { input: { value: text() }, run: (s, { value }) => { if (value.includes("!")) throw new Error("Not so loud"); s.draft = value; } },
    first: { input: { name: text() }, run: (s, { name }) => { s.rows = [...s.rows.filter((row) => row.name === name), ...s.rows.filter((row) => row.name !== name)]; } },
    insert: { input: { name: text() }, run: (s, { name }) => { s.rows.unshift({ name, count: 0 }); } },
    remove: { input: { name: text() }, run: (s, { name }) => { s.rows = s.rows.filter((row) => row.name !== name); } },
    level: { input: { level: choice(["low", "high"]) }, run: (s, { level }) => { s.level = level; } },
    go: { run: (s) => { s.going = true; } },
    note: { input: { value: text() }, run: (s, { value }) => { s.note = value; } },
    start: { input: { x: number(), y: number() }, run: (s, { x, y }) => { s.line = [x, y]; } },
    move: { input: { x: number(), y: number() }, run: (s, { x, y }) => { s.line.push(x, y); } },
  },
  view: (s, a) => (
    <Stack>
      <Input label="Draft" value={s.draft} onChange={(value) => a.draft({ value })} />
      <Input label="Note" value={s.note} onChange={(value) => a.note({ value })} />
      <Canvas label="Sketch" width={200} height={100} shapes={[{ points: s.line, color: "danger" }, { x: 5, y: 5, text: "Plan \"B\"" }]} onStart={a.start} onMove={a.move} />
      <Stack direction="row">
        <Choice label="Level" value={s.level} options={[{ value: "low", label: "Quiet" }, { value: "high", label: "Loud" }]} onChange={(level) => a.level({ level: level as typeof s.level })} />
        <Press label={s.going ? "Continue with this" : "Go"} onPress={() => a.go()} />
      </Stack>
      {s.rows.map(({ name, count }) => <Row key={name} name={name} count={count} onAdd={() => a.add({ name })} />)}
    </Stack>
  ),
});
const definition = app({ title: "Rows", features: [Rows], view: () => <Rows /> });

function open(engine = new Engine(definition), state?: SurfaceState) {
  let shapes: Shape[] = [];
  let page: Page | undefined;
  const drafts: string[] = [];
  const apply = (name: string, input: any, by: string) => {
    drive.saw(engine.apply({ type: "action", name, input, by, at: 0, seed: 1 }));
    if (drafts.at(-1) !== engine.state.rows.draft) drafts.push(engine.state.rows.draft);
    surface.changed();
  };
  const act = (name: string, input: any) => apply(name, input, drive.isActing ? "agent" : "person");
  const surface: Surface = new Surface({
    metrics: estimatedMetrics,
    width: 500,
    height: HEIGHT,
    state,
    render: () => engine.render(act),
    draw: (drawn, on) => void ([shapes, page] = [drawn, on]),
    copy() {},
  });
  const drive: Drive = new Drive(engine, surface, (name, input) => apply(name, input, "agent"));
  surface.draw();
  return {
    engine,
    surface,
    drafts,
    /** A command as an agent writes it. */
    async run(line: string) {
      const { words: [command = "", ...args], options } = parseLine(line);
      return drive.run({ command, args, within: options.in, nth: options.nth, pace: options.pace ?? 0, ...(command === "draw" && { lines: linesOf(args[1]!) }) });
    },
    /** A person who clicks a text. */
    click(content: string) {
      const { x, y } = this.line(content)!;
      surface.handle({ type: "down", x: x + 1, y: y - page!.position + 5, clicks: 1, shift: false });
      surface.handle({ type: "up", x: x + 1, y: y - page!.position + 5 });
    },
    line(content: string) {
      surface.draw();
      return shapes.find((shape): shape is TextLine => "text" in shape && shape.text === content);
    },
    get shapes() {
      surface.draw();
      return shapes;
    },
    get rings() {
      return this.shapes.filter((shape): shape is Line => "points" in shape && shape.stroke === 3);
    },
    get position() {
      return page!.position;
    },
    get state() {
      return engine.state.rows;
    },
  };
}

test("an agent uses one row of a long list by its name", async () => {
  const screen = open();
  await screen.run(`do rows.fill '{"count":2000}'`);
  const reply = await screen.run(`press Add --in "Row 1234"`);
  expect(reply).toEqual({ text: `#2 rows.add {"name":"Row 1234"} (agent)\n    rows.rows[1233].count: 0 → 1`, failed: false });
  expect(screen.state.rows[1233].count).toBe(1);
  expect((await screen.run(`press Add --nth 2001`)).text).toBe(`Only 2000 with the label "Add"`);
  expect((await screen.run(`press Remove --in "Row 7"`)).text).toBe(`No Press is labeled "Remove" in "Row 7". Labels: Add`);
  // An error or an answer about thousands of rows is still short.
  for (const line of [`press Nope`, `press Add --in "Row 0"`, `find "Row 1"`, `find Row`, `screen`]) expect((await screen.run(line)).text.length).toBeLessThan(1_500);
  screen.surface.close();
});

test("an agent must say which one, and can use the words on the screen", async () => {
  const screen = open();
  await screen.run(`do rows.fill '{"count":3}'`);
  expect(await screen.run("press Add")).toEqual({ text: `3 have the label "Add". Say which with --in "Group", or --nth 1 for the first`, failed: true });
  await screen.run("press Add --in 3");
  await screen.run("press Add --nth 1");
  expect(screen.state.rows.map(({ count }: any) => count)).toEqual([1, 0, 1]);
  expect((await screen.run("press Add --in ow")).text).toBe(`No group is labeled "ow". Labels: Row 1, Row 2, Row 3`);
  expect((await screen.run("choose Level Loud")).text).toContain(`rows.level: "low" → "high"`);
  expect((await screen.run("choose Level Louder")).text).toBe(`"Louder" isn't an option of "Level". Options: Quiet, Loud`);
  expect((await screen.run("screen")).text).toContain("Level: Loud (of Quiet, Loud)");
  screen.surface.close();
});

test("the answer says what was added to a long list, moved in it and removed from it", async () => {
  const screen = open();
  const changes = async (line: string) => (await screen.run(line)).text.split("\n").slice(1).map((change) => change.trim());
  expect(await changes(`do rows.fill '{"count":2000}'`)).toEqual(["rows.rows: added 2000 items at [0]"]);
  expect(await changes(`do rows.first '{"name":"Row 1500"}'`)).toEqual([`rows.rows: moved [1499] to [0] {"name":"Row 1500","count":0}`]);
  expect(await changes(`do rows.insert '{"name":"New"}'`)).toEqual([`rows.rows: added [0] {"name":"New","count":0}`]);
  expect(await changes(`do rows.remove '{"name":"Row 7"}'`)).toEqual([`rows.rows: removed [8] {"name":"Row 7","count":0}`]);
  screen.surface.close();
});

test("the ring fits a button that gets another label when it's pressed", async () => {
  const screen = open();
  await screen.run("press Go");
  const width = () => screen.rings[0]!.width;
  const button = screen.line("Continue with this")!;
  expect(width()).toBeGreaterThan(button.width!);
  screen.surface.close();
});

test("goto shows any item of a long list at once, in the middle and with a ring", async () => {
  const screen = open();
  await screen.run(`do rows.fill '{"count":5000}'`);
  const start = performance.now();
  const { text } = await screen.run(`goto "Row 4321"`);
  expect(performance.now() - start).toBeLessThan(500);
  expect(text).toContain("Row 4321: Row 4321 · Count 0 · [Add]");
  expect(text).not.toContain("Row 4300");
  const row = screen.line("Row 4321")!;
  expect(Math.abs(row.y - screen.position - HEIGHT / 2)).toBeLessThan(40);
  const [ring] = screen.rings;
  expect(ring!.y).toBeLessThan(row.y);
  expect(ring!.y + ring!.height).toBeGreaterThan(row.y + row.height!);
  // The ring goes away on its own.
  await Bun.sleep(1_600);
  expect(screen.rings).toEqual([]);
  screen.surface.close();
});

test("typing shows each character, and the person can type somewhere else meanwhile", async () => {
  const screen = open();
  screen.click("Note");
  const typing = screen.run(`type Draft "Hi 👩‍👩‍👧 you" --pace 40`);
  for (const key of "mine") {
    await Bun.sleep(15);
    screen.surface.handle({ type: "key", key, text: key, shift: false, option: false, command: false });
  }
  const { text } = await typing;
  expect(screen.drafts).toEqual(["H", "Hi", "Hi ", "Hi 👩‍👩‍👧", "Hi 👩‍👩‍👧 ", "Hi 👩‍👩‍👧 y", "Hi 👩‍👩‍👧 yo", "Hi 👩‍👩‍👧 you"]);
  expect(screen.state.note).toBe("mine");
  // The agent hears what the person did, but of its own typing only the end.
  expect(text).toContain(`rows.note {"value":"mine"}`);
  expect(text.match(/rows\.draft/g)).toHaveLength(2);
  await screen.run(`type Draft "Hi 👩‍👩‍👧 you too"`);
  expect(screen.drafts.at(-4)).toBe("Hi 👩‍👩‍👧 you ");
  screen.surface.close();
});

test("the agent doesn't scroll away what a person looks at, unless it's asked to go somewhere", async () => {
  const screen = open();
  await screen.run(`do rows.fill '{"count":100}'`);
  screen.surface.handle({ type: "scrolled", to: 50 });
  await screen.run(`press Add --in "Row 90"`);
  expect(screen.surface.state.scroll).toBe(50);
  await screen.run(`goto "Row 90"`);
  expect(screen.surface.state.scroll).toBeGreaterThan(1_000);
  screen.surface.close();
});

test("a style stays on its element through changes and updates, and only takes design values", async () => {
  const screen = open();
  await screen.run(`do rows.fill '{"count":5}'`);
  const fills = (from: { shapes: Shape[] }) => from.shapes.filter((shape) => "borderWidth" in shape === false && "border" in shape).map((shape) => ("color" in shape ? shape.color : undefined));
  const plain = fills(screen);
  await screen.run(`style "Row 3" color=danger`);
  const styled = fills(screen);
  expect(styled.filter((fill, index) => fill !== plain[index])).toHaveLength(1);
  expect((await screen.run(`style "Row 3" color=#ff0000`)).text).toBe(
    "color=#ff0000 isn't a style of Surface. Styles: color=surface|surfaceLow|surfaceHigh|accent|info|warning|danger|success, or none",
  );
  await screen.run(`press Add --in "Row 3"`);
  expect(screen.state.rows[2].count).toBe(1);
  expect(fills(screen)).toEqual(styled);
  const next = open(new Engine(definition, screen.engine.snapshot()), structuredClone(screen.surface.state));
  expect(fills(next)).toEqual(styled);
  await next.run(`style "Row 3" none`);
  expect(fills(next)).toEqual(plain);
  screen.surface.close();
  next.surface.close();
});

test("an agent reads the words in a drawing, and what has a style", async () => {
  const screen = open();
  await screen.run(`do rows.fill '{"count":2}'`);
  await screen.run(`style "Row 1" color=danger`);
  await screen.run(`style Add color=success --in "Row 2"`);
  const { text } = await screen.run("screen");
  expect(text).toContain(`Sketch: a drawing of 200 by 100, with 2 shapes and the text "Plan \\"B\\""`);
  expect(text).toContain("Row 1 (style color=danger): Row 1 · Count 0 · [Add]");
  expect(text).toContain("Row 2: Row 2 · Count 0 · [Add] (style color=success)");
  await screen.run(`style "Row 1" none`);
  expect((await screen.run("screen")).text).toContain("Row 1: Row 1");
  screen.surface.close();
});

test("a style of a button that every row has stays with its row", async () => {
  const screen = open();
  await screen.run(`do rows.fill '{"count":5}'`);
  await screen.run(`style Add color=success --in "Row 5"`);
  const styledRow = () => {
    const { shapes } = screen;
    const button = shapes.findIndex((shape) => "text" in shape && shape.text === "Add" && shape.color === look.color.success);
    return shapes.slice(0, button).findLast((shape): shape is TextLine => "text" in shape && shape.text.startsWith("Row"))!.text;
  };
  expect(styledRow()).toBe("Row 5");
  await screen.run(`do rows.first '{"name":"Row 5"}'`);
  expect(styledRow()).toBe("Row 5");
  screen.surface.close();
});

test("an agent and a person draw in the same way", async () => {
  const screen = open();
  expect((await screen.run(`draw Sketch "M90 90 h5 M10 10 h24 v12"`)).text).toStartWith("Drew 2 lines. The last step:\n#");
  expect(screen.state.line).toEqual([10, 10, 22, 10, 34, 10, 34, 22]);
  const line = screen.shapes.find((shape): shape is Line => "points" in shape && shape.color === look.color.danger)!;
  expect(line).toMatchObject({ width: 26, height: 14, stroke: 2, points: [1, 1, 13, 1, 25, 1, 25, 13] });
  // From inside the drawing to far outside of it.
  const canvas = screen.shapes.find((shape) => !("text" in shape) && shape.width === 200)!;
  screen.surface.handle({ type: "down", x: canvas.x + 5, y: canvas.y + 6, clicks: 1, shift: false });
  screen.surface.handle({ type: "move", x: canvas.x + 900, y: canvas.y + 7 });
  screen.surface.handle({ type: "up", x: canvas.x + 900, y: canvas.y + 7 });
  screen.surface.handle({ type: "move", x: canvas.x + 9, y: canvas.y + 9 });
  expect(screen.state.line).toEqual([5, 6, 200, 7]);
  screen.surface.close();
});

test("a mistake is the answer, and the app goes on", async () => {
  const screen = open();
  const failed = async (line: string) => {
    const reply = await screen.run(line);
    expect(reply.failed).toBe(true);
    return reply.text;
  };
  expect(await failed(`type Draft "Hi! You"`)).toContain("Not so loud");
  expect(screen.state.draft).toBe("Hi");
  expect(await failed(`do rows.add '{"name":1}'`)).toContain("rows.add input.name must be text, but it is 1");
  expect(await failed(`do rows.add {`)).toBe("This isn't JSON: {");
  expect(await failed(`goto Mars`)).toContain(`Nothing on the screen has "Mars"`);
  expect(await failed(`fly`)).toContain("Commands: outline, state, screen");
  expect(await failed(`style Draft color=danger`)).toContain("The look of Input is fixed");
  screen.surface.close();
});

test("the path of an SVG becomes lines", () => {
  expect(linesOf("M1 2 3 4L5,6zm10 10h-5V0")).toEqual([[1, 2, 3, 4, 5, 6, 1, 2], [11, 12, 6, 12, 6, 0]]);
  expect(linesOf("M0 0h9zL5 5")).toEqual([[0, 0, 9, 0, 0, 0], [0, 0, 5, 5]]);
  const near = (x: number, y: number, radius: number) => (line: number[]) =>
    line.every((_, index) => index % 2 === 1 || Math.abs(Math.hypot(line[index]! - x, line[index + 1]! - y) - radius) < 0.2);
  const [circle] = linesOf("M50 10a40 40 0 1 1-.1 0z");
  expect(near(50, 50, 40)(circle!)).toBe(true);
  expect(circle!.some((value, index) => index % 2 === 1 && value > 88)).toBe(true);
  expect(near(0, 0, 10)(linesOf("M10 0A10 10 0 010 10")[0]!)).toBe(true);
  const [wave] = linesOf("M0 0Q10 20 20 0T40 0");
  expect(Math.min(...wave!.filter((_, index) => index % 2 === 1))).toBeLessThan(-9);
  expect(() => linesOf("10 10")).toThrow("A path starts with M");
  expect(() => linesOf("M10 10 C1 2 3")).toThrow("C takes 6 numbers, but it has 3");
});
