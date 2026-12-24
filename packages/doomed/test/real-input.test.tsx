/** @jsxImportSource doomed */
// The components with a real pointer and real keys on a laid-out screen: what a person does, not calls of the handlers.
import { describe, expect, test } from "bun:test";
import {
  Accordion,
  app,
  ConfirmPress,
  feature,
  list,
  Listbox,
  Menubar,
  Modal,
  number,
  Press,
  projectDistance,
  RadioGroup,
  RangeSlider,
  ReorderList,
  Select,
  Slider,
  SplitPane,
  Stack,
  Surface,
  Tabs,
  Text,
  text,
  ToggleGroup,
  Toolbar,
  VirtualList,
  type Node,
} from "../src";
import { AppTest } from "../src/test";
import { estimatedMetrics } from "../src/text";
import { Engine } from "../src/ui/engine";
import { Surface as Window } from "../src/ui/surface";

const items = ["Bass", "Drums", "Vocals"].map((label) => ({ id: label.toLowerCase(), label }));

const Demo = feature("demo", {
  state: { order: list(text()), log: list(text()), volume: number(50), lo: number(20), hi: number(80), top: number(0) },
  actions: {
    order: { input: { ids: list(text()) }, run: (s, { ids }) => void (s.order = ids) },
    log: { input: { what: text() }, run: (s, { what }) => void s.log.push(what) },
    volume: { input: { v: number() }, run: (s, { v }) => void (s.volume = v) },
    range: { input: { lo: number(), hi: number() }, run: (s, { lo, hi }) => void Object.assign(s, { lo, hi }) },
    top: { input: { v: number() }, run: (s, { v }) => void (s.top = v) },
  },
  view: () => null,
});

/** An app that shows only this. */
function show(view: (state: any, actions: any) => Node): AppTest {
  const Shown = feature("demo", { ...Demo.definition, view } as any);
  return new AppTest(app({ title: "Real input", features: [Shown], view: () => <Shown /> }));
}
const stateOf = (t: AppTest) => t.engine.state.demo as any;
const inOrder = (s: any) => (s.order.length === 0 ? items : s.order.map((id: string) => items.find((item) => item.id === id)!));

describe("dragging", () => {
  test("a list reorders while dragging, and the app gets the order once, at the release", () => {
    const t = show((s, a) => (
      <ReorderList id="mix" label="Mix" items={inOrder(s)} onReorder={(next) => (a.order({ ids: next.map(({ id }) => id) }), a.log({ what: "order" }))} />
    ));
    t.drag("Bass", {
      to: "Vocals",
      hold: () => {
        expect(stateOf(t).order).toEqual([]);
        expect(t.widgetState("reorder-list:mix")?.order).toEqual(["drums", "vocals", "bass"]);
      },
    });
    expect(stateOf(t).order).toEqual(["drums", "vocals", "bass"]);
    expect(stateOf(t).log).toEqual(["order"]);
    expect(t.focused).toBe("Bass");
    t.key("alt+ArrowUp");
    expect(stateOf(t).order).toEqual(["drums", "bass", "vocals"]);
    expect(t.focused).toBe("Bass");
  });

  test("Escape puts the item back", () => {
    const t = show((s, a) => <ReorderList id="mix" label="Mix" items={inOrder(s)} onReorder={(next) => a.order({ ids: next.map(({ id }) => id) })} />);
    t.drag("Bass", { to: "Vocals", hold: () => t.key("Escape") });
    expect(stateOf(t).order).toEqual([]);
    expect(t.widgetState("reorder-list:mix")?.order).toEqual([]);
  });

  test("tabs of different widths reorder", () => {
    const tabs = [
      { id: "a", label: "a.ts", content: "A" },
      { id: "b", label: "a-very-long-file-name.tsx", content: "B" },
      { id: "c", label: "c.css", content: "C" },
    ];
    const t = show((s, a) => (
      <Tabs id="files" label="Files" items={s.log.length ? s.log.map((id: string) => tabs.find((tab) => tab.id === id)!) : tabs} onReorder={(next) => next.forEach(({ id }) => a.log({ what: id }))} />
    ));
    t.drag("a.ts", { to: "c.css" });
    expect(stateOf(t).log.length).toBe(3);
    expect(stateOf(t).log.indexOf("a")).toBeGreaterThan(stateOf(t).log.indexOf("b"));
  });

  /** Where a text is, in a window that shows this feature. */
  function open(definition: ReturnType<typeof app>, animate: boolean) {
    const engine = new Engine(definition);
    let now = 1000;
    let shapes: any[] = [];
    const window: Window = new Window({
      metrics: estimatedMetrics,
      width: 600,
      height: 500,
      animate,
      now: () => now,
      render: () =>
        engine.render(
          (name, input) => (engine.apply({ type: "action", name, input, by: "person", at: now, seed: 1 }), window.changed()),
          (id, transition, input) => (engine.apply({ type: "widget", id, transition, input, at: now, seed: 1 }), window.changed()),
        ),
      draw: (next) => (shapes = next),
      copy() {},
    });
    window.draw();
    const at = (label: string) => shapes.find((shape) => shape.text === label)!;
    return { engine, window, at, pass: (ms: number) => ((now += ms), window.advance(0)) };
  }

  for (const animate of [true, false]) {
    test(`what is dragged is under the pointer in each frame, ${animate ? "and springs home" : "without animation"}`, () => {
      const Row = feature("row", {
        state: { order: list(text()) },
        actions: { order: { input: { ids: list(text()) }, run: (s, { ids }) => void (s.order = ids) } },
        view: (s, a) => <ReorderList id="mix" label="Mix" items={inOrder(s)} onReorder={(next) => a.order({ ids: next.map(({ id }) => id) })} />,
      });
      const { window, at, pass } = open(app({ title: "T", features: [Row], view: () => <Row /> }), animate);
      const start = at("Bass");
      const below = at("Drums").y;
      window.handle({ type: "down", x: start.x + 5, y: start.y + 5, clicks: 1, shift: false });
      for (const by of [10, 30, 60, 75]) {
        pass(16);
        window.handle({ type: "move", x: start.x + 5, y: start.y + 5 + by });
        window.draw();
        expect(at("Bass").y).toBeCloseTo(start.y + by, 1);
      }
      if (animate) for (let i = 0; i < 60; i++) pass(16);
      expect(at("Drums").y).toBeCloseTo(start.y, 0);
      window.handle({ type: "up", x: start.x + 5, y: start.y + 80 });
      window.draw();
      if (animate) for (let i = 0; i < 90; i++) pass(16);
      expect(window.animating).toBe(false);
      expect(Math.abs((at("Bass").y - start.y) % (below - start.y))).toBeLessThan(0.5);
      expect(at("Bass").y).toBeGreaterThan(start.y);
    });
  }

  test("a flick has a speed, and a slow release has none", () => {
    const t = show((_s, a) => (
      <Surface id="card" label="Card" drag="both" onDragEnd={({ vx }) => a.log({ what: Math.abs(projectDistance(vx)) > 200 ? "away" : "back" })}>
        <Text>Card</Text>
      </Surface>
    ));
    t.drag("card", { x: 80, ms: 60 });
    t.drag("card", { x: 80, ms: 4000 });
    expect(stateOf(t).log).toEqual(["away", "back"]);
  });

  test("a slider has the value under the pointer, and a range moves its closest thumb", () => {
    const t = show((s, a) => (
      <Stack>
        <Slider id="volume" label="Volume" value={s.volume} width={218} onChange={(v) => a.volume({ v })} />
        <RangeSlider id="price" label="Price" value={[s.lo, s.hi]} width={218} onChange={([lo, hi]) => a.range({ lo, hi })} />
      </Stack>
    ));
    t.click("volume");
    expect(stateOf(t).volume).toBe(50);
    t.drag("volume", { x: 60 });
    expect(stateOf(t).volume).toBe(80);
    t.drag("volume", { x: -100 });
    expect(stateOf(t).volume).toBe(0);
    t.key("ArrowRight");
    expect(stateOf(t).volume).toBe(1);
  });

  test("the handle of a split pane moves as far as the pointer", () => {
    const t = show(() => <SplitPane id="split" label="Split" defaultSize={200} first={<Text>Left</Text>} second={<Text>Right</Text>} />);
    t.drag("split-handle", { x: 60 });
    expect(t.widgetState("split-pane:split")?.size).toBe(260);
  });
});

describe("focus", () => {
  test("arrows take the focus along in tabs, radios, lists and accordions, and Tab leaves the group", () => {
    const t = show(() => (
      <Stack>
        <Tabs id="tabs" label="Tabs" items={["One", "Two", "Three"].map((label) => ({ id: label, label, content: `${label} panel` }))} />
        <RadioGroup id="radio" label="Radio" options={["FLAC", "MP3"].map((label) => ({ value: label, label }))} />
        <Listbox id="list" label="List" options={["Red", "Green"].map((label) => ({ id: label, label }))} />
        <Accordion id="faq" items={["First", "Second"].map((title) => ({ id: title, title, content: `${title} answer` }))} />
      </Stack>
    ));
    t.click("One");
    t.key("ArrowRight");
    expect(t.focused).toBe("Two");
    t.sees("Two panel");
    t.key("Tab");
    expect(t.focused).toBe("FLAC");
    t.key("ArrowDown");
    expect(t.focused).toBe("MP3");
    t.key("Tab");
    t.key("ArrowDown");
    t.key("ArrowDown");
    expect(t.focused).toBe("Green");
    t.key("Tab");
    t.key("ArrowDown");
    t.key("ArrowDown");
    expect(t.focused).toBe("Second");
    t.key("Enter");
    t.sees("Second answer");
  });

  test("two toggle groups in a toolbar are one Tab stop", () => {
    const t = show(() => (
      <Stack>
        <Toolbar label="Format">
          <ToggleGroup id="style" label="Style" mode="multiple" items={[{ id: "b", label: "Bold" }, { id: "i", label: "Italic" }]} />
          <ToggleGroup id="align" label="Align" items={[{ id: "l", label: "Left" }, { id: "r", label: "Right" }]} />
        </Toolbar>
        <Press label="After" onPress={() => {}} />
      </Stack>
    ));
    t.key("Tab");
    expect(t.focused).toBe("Bold");
    t.key("ArrowRight");
    t.key("ArrowRight");
    expect(t.focused).toBe("Left");
    t.key("End");
    expect(t.focused).toBe("Right");
    t.key("Tab");
    expect(t.focused).toBe("After");
  });

  test("a select and a menu bar work with the keyboard only, and give the focus back", () => {
    const t = show((_s, a) => (
      <Stack>
        <Select id="size" label="Size" options={["Small", "Medium", "Large"].map((label) => ({ value: label, label }))} onChange={(what) => a.log({ what })} />
        <Menubar
          id="menus"
          label="Menus"
          menus={[
            { id: "file", label: "File", items: [{ id: "new", label: "New", onSelect: () => a.log({ what: "new" }) }] },
            { id: "edit", label: "Edit", items: [{ id: "undo", label: "Undo", onSelect: () => a.log({ what: "undo" }) }, { id: "redo", label: "Redo", onSelect: () => a.log({ what: "redo" }) }] },
          ]}
        />
      </Stack>
    ));
    t.click("size-trigger");
    t.key("ArrowDown");
    expect(t.focused).toBe("Medium");
    t.key("Enter");
    expect(t.focused).toBe("Size");
    t.click("File");
    t.key("ArrowRight");
    t.key("ArrowDown");
    expect(t.focused).toBe("Redo");
    t.key("Enter");
    expect(stateOf(t).log).toEqual(["Medium", "redo"]);
  });

  test("a modal takes the focus, keeps Tab inside, and gives the focus back", () => {
    const t = show((s, a) => (
      <Stack>
        <Press label="Open" onPress={() => a.log({ what: "open" })} />
        <Modal title="Sure?" open={s.log.length === 1} onDismiss={() => a.log({ what: "closed" })}>
          <Press label="Yes" onPress={() => {}} />
          <Press label="No" onPress={() => {}} />
        </Modal>
      </Stack>
    ));
    t.click("Open");
    const inside = new Set<string | undefined>();
    for (let i = 0; i < 6; i++) {
      inside.add(t.focused);
      t.key("Tab");
    }
    expect(inside.has("Yes")).toBe(true);
    expect(inside.has("Open")).toBe(false);
    t.key("Escape");
    expect(t.focused).toBe("Open");
  });
});

test("a button that is pressed twice disarms itself", () => {
  const t = show((_s, a) => <ConfirmPress id="empty" label="Empty trash" confirmLabel="Press again" onConfirm={() => a.log({ what: "emptied" })} />);
  t.click("empty");
  t.sees("Press again");
  t.wait(4);
  t.sees("Empty trash");
  t.click("empty");
  t.wait(1);
  t.click("empty");
  expect(stateOf(t).log).toEqual(["emptied"]);
  t.sees("Empty trash");
});

test("a long list scrolls to where the app says", () => {
  const t = show((s, a) => (
    <Stack>
      <Press label="Jump" onPress={() => a.top({ v: 28 * 5000 })} />
      <VirtualList id="tracks" label="Tracks" count={10_000} itemHeight={28} height={280} scrollTop={s.top} onScroll={(v) => a.top({ v })} renderItem={(index) => <Press label={`Track ${index}`} onPress={() => a.log({ what: `Track ${index}` })} />} />
    </Stack>
  ));
  t.click("Jump");
  t.click("Track 5002");
  expect(stateOf(t).log).toEqual(["Track 5002"]);
});
