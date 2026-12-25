/** @jsxImportSource doomed */
// The controls that people hold, drag, flick and pull, with a real pointer and real keys on a laid-out screen.
import { describe, expect, test } from "bun:test";
import {
  AlertDialog,
  app,
  Board,
  boxPartAt,
  Carousel,
  Checkbox,
  CommandPalette,
  ColorPicker,
  dragSpan,
  Drawer,
  feature,
  flag,
  grabSpan,
  HoldPress,
  hsvToRgb,
  ImageCropper,
  isSpanFree,
  list,
  map,
  matchLetters,
  matchPieces,
  matchScore,
  Menu,
  moveTreeRow,
  nextSpan,
  nudgeSpan,
  number,
  NumberInput,
  OtpInput,
  Pad,
  parseHex,
  Scroll,
  Surface,
  Popover,
  Press,
  RadioGroup,
  Rating,
  removeActiveSpan,
  RepeatPress,
  resizeBox,
  rgbToHsv,
  SegmentedControl,
  spanLanes,
  type Span,
  springStep,
  springTo,
  Stack,
  SuggestList,
  suggestKey,
  Input,
  TagsInput,
  Text,
  text,
  toContent,
  toHex,
  inView,
  revealView,
  wheelView,
  WheelPicker,
  type Node,
} from "../src";
import { AppTest } from "@doomed/ui/test";

const Demo = feature("demo", {
  state: { log: list(text()), n: number(3), at: number(0), open: flag(true), word: text("one"), words: list(text()), lists: { ...map(list(text())), first: { todo: ["a", "b"], done: ["c"] } as Record<string, string[]> } },
  actions: {
    log: { input: { what: text() }, run: (s, { what }) => void s.log.push(what) },
    n: { input: { to: number() }, run: (s, { to }) => void (s.n = to) },
    at: { input: { to: number() }, run: (s, { to }) => void (s.at = to) },
    open: { input: { to: flag() }, run: (s, { to }) => void (s.open = to) },
    word: { input: { to: text() }, run: (s, { to }) => void (s.word = to) },
    words: { input: { to: list(text()) }, run: (s, { to }) => void (s.words = to) },
    focus: { input: { on: text() }, run: (s, { on }, { ui }) => { s.open = true; ui.focus(on); } },
    put: {
      input: { item: text(), column: text(), index: number() },
      run: (s, { item, column, index }) => {
        for (const id of Object.keys(s.lists)) s.lists[id] = s.lists[id]!.filter((other) => other !== item);
        s.lists[column]!.splice(index, 0, item);
      },
    },
  },
  view: () => null,
});
function show(view: (state: any, actions: any) => Node): AppTest {
  const Shown = feature("demo", { ...Demo.definition, view } as any);
  return new AppTest(app({ title: "Pointer controls", features: [Shown], view: () => <Shown /> }));
}
const stateOf = (t: AppTest) => t.engine.state.demo as any;

describe("holding", () => {
  test("RepeatPress steps at once, then again and again, and stops at the release", () => {
    const t = show((s, a) => <RepeatPress id="more" label="More" onStep={() => a.n({ to: s.n + 1 })} />);
    t.click("More");
    expect(stateOf(t).n).toBe(4);
    t.drag("More", { x: 0, ms: 0, hold: () => t.wait(1) });
    const held = stateOf(t).n;
    expect(held).toBeGreaterThan(8);
    t.wait(2);
    expect(stateOf(t).n).toBe(held);
    t.key("Enter");
    expect(stateOf(t).n).toBe(held + 1);
  });

  test("RepeatPress stops when it gets disabled", () => {
    const t = show((s, a) => <RepeatPress id="more" label="More" disabled={s.n >= 6} onStep={() => a.n({ to: s.n + 1 })} />);
    t.drag("More", { x: 0, ms: 0, hold: () => t.wait(2) });
    expect(stateOf(t).n).toBe(6);
  });

  test("NumberInput repeats while its buttons are held, up to the maximum", () => {
    const t = show((s, a) => <NumberInput id="guests" label="Guests" value={s.n} min={0} max={9} onChange={(to) => a.n({ to })} />);
    t.click("Increase Guests");
    expect(stateOf(t).n).toBe(4);
    t.drag("Increase Guests", { x: 0, ms: 0, hold: () => t.wait(3) });
    expect(stateOf(t).n).toBe(9);
    t.drag("Decrease Guests", { x: 0, ms: 0, hold: () => t.wait(3) });
    expect(stateOf(t).n).toBe(0);
  });

  test("HoldPress only works after the whole time", () => {
    const t = show((_s, a) => <HoldPress id="erase" label="Erase" time={1000} onHold={() => a.log({ what: "erased" })} onEarly={() => a.log({ what: "early" })} />);
    t.drag("Erase", { x: 0, ms: 0, hold: () => t.wait(0.5) });
    expect(stateOf(t).log).toEqual(["early"]);
    t.drag("Erase", { x: 0, ms: 0, hold: () => t.wait(1.2) });
    expect(stateOf(t).log).toEqual(["early", "erased"]);
  });

  test("HoldPress with a key: it repeats while it's down, and Escape cancels", () => {
    const t = show((_s, a) => <HoldPress id="erase" label="Erase" time={1000} onHold={() => a.log({ what: "erased" })} onEarly={() => a.log({ what: "early" })} />);
    const hold = (seconds: number) => { for (let i = 0; i < seconds * 10; i++) { t.key("Enter"); t.wait(0.1); } };
    t.click("Erase");
    stateOf(t).log.length = 0;
    hold(0.3);
    t.key("Escape");
    t.wait(2);
    expect(stateOf(t).log).toEqual([]);
    hold(0.3);
    t.wait(2);
    expect(stateOf(t).log).toEqual(["early"]);
    hold(1.1);
    expect(stateOf(t).log).toContain("erased");
  });
});

describe("dragging on a drawing", () => {
  test("Pad gives places in the units of its drawing", () => {
    const got: any[] = [];
    const t = show(() => <Pad id="pad" label="Pad" width={200} height={100} shapes={[]} onStart={({ x, y }) => got.push([x, y])} onEnd={({ x, dx }) => got.push([x, dx])} />);
    t.drag("Pad", { x: 50 });
    expect(got).toEqual([[100, 50], [150, 50]]);
  });

  test("Rating: click, drag, half stars and keys, as one Tab stop", () => {
    const t = show((s, a) => <Stack><Rating id="stars" label="Stars" step={0.5} size={30} value={s.n} onChange={(to) => a.n({ to })} /><Press label="Next" onPress={() => {}} /></Stack>);
    t.click("Stars");
    expect(stateOf(t).n).toBe(2.5);
    t.drag("Stars", { x: 60 });
    expect(stateOf(t).n).toBe(4.5);
    t.key("ArrowLeft");
    expect(stateOf(t).n).toBe(4);
    t.key("Home");
    expect(stateOf(t).n).toBe(0);
    t.key("Tab");
    expect(t.focused).toBe("Next");
  });

  test("ColorPicker: the area, the hue and a typed color", () => {
    const t = show((s, a) => <ColorPicker id="brand" label="Brand" width={200} value={s.word === "one" ? "#6e56cf" : s.word} onChange={(to) => a.word({ to })} />);
    t.click("Brand saturation and brightness");
    const middle = rgbToHsv(parseHex(stateOf(t).word)!);
    expect(middle.s).toBeCloseTo(0.5, 1);
    expect(middle.v).toBeCloseTo(0.5, 1);
    // To black and back: the hue stays.
    t.drag("Brand saturation and brightness", { y: 200 });
    expect(stateOf(t).word).toBe("#000000");
    t.drag("Brand saturation and brightness", { x: 100, y: -200 });
    expect(rgbToHsv(parseHex(stateOf(t).word)!).h).toBeCloseTo(middle.h, -1);
    t.click("Brand hue");
    expect(rgbToHsv(parseHex(stateOf(t).word)!).h).toBeCloseTo(180, -1);
    t.type("Brand", "#ff0000");
    expect(stateOf(t).word).toBe("#ff0000");
  });

  test("ImageCropper moves and zooms with the keys", () => {
    const got: any[] = [];
    const t = show(() => <ImageCropper id="crop" label="Photo" width={200} height={100} onCropChange={(to) => got.push(to)} />);
    t.click("crop-pad");
    t.key("+");
    t.key("+");
    t.key("+");
    t.key("+");
    expect(got.at(-1).zoom).toBe(2);
    const { x } = got.at(-1);
    t.key("ArrowRight");
    expect(got.at(-1).x).toBe(x + 4);
  });

  test("WheelPicker: keys, a click on a value, and a drag that stops on a value", () => {
    const t = show((s, a) => <WheelPicker id="hour" label="Hour" options={["1", "2", "3", "4", "5", "6"]} value={s.at} onChange={(to) => a.at({ to })} />);
    t.click("hour");
    stateOf(t).at = 0;
    t.key("Home");
    t.key("ArrowDown");
    t.key("ArrowDown");
    t.wait(1);
    expect(stateOf(t).at).toBe(2);
    t.drag("hour", { y: -40, ms: 4000 });
    const { from } = t.widgetState("wheel-picker:hour")!;
    t.wait(1);
    expect(stateOf(t).at).toBe(Math.round((from + 40) / 32));
    expect(t.widgetState("wheel-picker:hour")!.top % 32).toBe(0);
  });
});

describe("the parts of a drawing", () => {
  const seats = [["a1", 0, 0], ["a2", 60, 0], ["b1", 0, 60], ["b2", 60, 60]].map(([id, x, y]) => ({ id: String(id), label: `Seat ${id}`, x: Number(x), y: Number(y), width: 40, height: 40 }));
  const plan = (more: object = {}) => show((_s, a) => (
    <Stack>
      <Press label="Before" onPress={() => {}} />
      <Pad id="plan" label="Plan" width={100} height={100} shapes={[]} parts={seats} onPartPress={(id) => a.log({ what: id })} {...more} />
      <Press label="After" onPress={() => {}} />
    </Stack>
  ));

  test("arrows go to the closest part in their direction, and all parts are one Tab stop", () => {
    const t = plan();
    t.click("Before");
    t.key("Tab");
    expect(t.focused).toBe("Seat a1");
    t.key("ArrowRight");
    expect(t.focused).toBe("Seat a2");
    t.key("ArrowDown");
    expect(t.focused).toBe("Seat b2");
    t.key("ArrowDown");
    expect(t.focused).toBe("Seat b2");
    t.key("Enter");
    expect(stateOf(t).log).toEqual(["b2"]);
    t.key("Tab");
    expect(t.focused).toBe("After");
  });

  test("a click on a part chooses it and gives it the focus, and a click next to it doesn't", () => {
    const t = plan();
    t.click("plan-a2");
    expect(stateOf(t).log).toEqual(["a2"]);
    expect(t.focused).toBe("Seat a2");
    t.click("plan");
    expect(stateOf(t).log).toEqual(["a2"]);
  });

  test("with `partKeys` tab, Tab goes from part to part, and the keys tell which one has them", () => {
    let last = "";
    const t = plan({ partKeys: "tab", onKey: (e: { key: string }, part?: string) => { if (!e.key.startsWith("Arrow")) return; last = `${part} ${e.key}`; return true; } });
    t.click("Before");
    t.key("Tab");
    t.key("Tab");
    expect(t.focused).toBe("Seat a2");
    t.key("ArrowLeft");
    expect(last).toBe("a2 ArrowLeft");
    expect(t.focused).toBe("Seat a2");
  });

  test("hovering says which part is there, once it leaves too", () => {
    const seen: string[] = [];
    const t = plan({ onHover: (at: { part?: string } | null) => seen.push(at ? (at.part ?? "nothing") : "left") });
    t.hover("plan-b1");
    t.hover("plan");
    t.hover("Before");
    expect(seen).toEqual(["b1", "nothing", "left"]);
  });

  test("a pinch zooms where the pointer is, and the wheel alone only counts with the focus", () => {
    const seen: { x: number; dy: number; zoom: number }[] = [];
    const t = plan({ onWheel: ({ x, dy, zoom }: { x: number; dy: number; zoom: number }) => seen.push({ x, dy, zoom }) });
    t.wheel("plan", { y: 30 });
    expect(seen).toEqual([]);
    t.wheel("plan", { zoom: 2, at: { x: 0.25, y: 0.5 } });
    t.click("plan-a1");
    t.wheel("plan", { y: 30 });
    expect(seen).toEqual([{ x: 25, dy: 0, zoom: 2 }, { x: 50, dy: -30, zoom: 1 }]);
    const view = { x: 0, y: 0, zoom: 1 };
    const near = wheelView(view, { x: 25, y: 50, dx: 0, dy: 0, zoom: 2 });
    expect(toContent(near, { x: 25, y: 50 })).toEqual(toContent(view, { x: 25, y: 50 }));
    expect(inView(revealView(view, { x: 200, y: 0, width: 20, height: 20 }, { width: 100, height: 100 }, 10), { x: 200, y: 0, width: 20, height: 20 })).toEqual({ x: 70, y: 10, width: 20, height: 20 });
  });
});

describe("what the parts add to other controls", () => {
  test("when the part with the focus goes away, the active one gets the focus", () => {
    const t = show((s, a) => (
      <Pad id="mail" label="Mail" width={100} height={90} shapes={[]} activePart={s.lists.todo[0]} parts={s.lists.todo.map((id: string, i: number) => ({ id, label: `Mail ${id}`, x: 0, y: i * 30, width: 100, height: 30 }))} onPartPress={(item) => a.put({ item, column: "done", index: 0 })} />
    ));
    t.click("mail-a");
    expect(stateOf(t).lists.todo).toEqual(["b"]);
    expect(t.focused).toBe("Mail b");
  });

  test("where parts overlap, a click is for the one with the highest layer, and it says where the focus came from", () => {
    const seen: string[] = [];
    const parts = ["front", "back"].map((id, i) => ({ id, label: id, x: 0, y: 0, width: 50, height: 50, layer: 1 - i }));
    const t = show(() => <Pad id="desk" label="Desk" width={50} height={50} shapes={[]} parts={parts} partKeys="tab" onPartFocus={(id, from) => seen.push(`${id} ${from}`)} />);
    t.click("desk");
    t.key("Tab");
    expect(seen).toEqual(["front pointer", "back key"]);
  });

  test("Carousel with `itemWidth`: arrows go from slide to slide, and Enter chooses", () => {
    const slides = ["One", "Two", "Three", "Four"].map((id) => ({ id, label: id, draw: () => [] }));
    const t = show((_s, a) => <Carousel id="covers" label="Covers" width={220} itemWidth={100} itemHeight={100} slides={slides} onSelect={(what) => a.log({ what })} />);
    t.click("covers-One");
    for (const _ of [1, 2, 3]) t.key("ArrowRight");
    expect(t.focused).toBe("Four");
    t.key("Enter");
    expect(stateOf(t).log).toEqual(["One", "Four"]);
  });

  test("ImageCropper with an image: a drag moves the picture, and a pinch zooms it", () => {
    let frame = { x: 0, y: 0, zoom: 1, turns: 0 };
    const t = show(() => <ImageCropper id="face" label="Face" width={200} height={200} round image={{ width: 400, height: 300, draw: () => [] }} onFrameChange={(to) => (frame = to)} />);
    t.wheel("face", { zoom: 2 });
    expect(frame.zoom).toBe(2);
    const { x } = frame;
    t.drag("face", { x: -30, ms: 300 });
    expect(frame.x).not.toBe(x);
  });

  test("Rating: hovering previews without a change, and leaving ends it", () => {
    const seen: (number | null)[] = [];
    const t = show((s, a) => <Stack><Press label="Away" onPress={() => {}} /><Rating id="stay" label="Stay" value={s.n} onChange={(to) => a.n({ to })} onPreview={(at) => seen.push(at)} /></Stack>);
    t.hover("stay", { x: 0.95, y: 0.5 });
    t.hover("Away");
    expect(seen).toEqual([5, null]);
    expect(stateOf(t).n).toBe(3);
  });

  test("CommandPalette: an item opens its own list, and Backspace goes back", () => {
    const t = show((_s, a) => (
      <CommandPalette id="commands" inline inputLabel="Find" extraItems={(query, page) => (page ? [] : query ? [{ id: "ask", label: `Ask about ${query}`, onSelect: () => a.log({ what: query }) }] : [])}
        groups={[{ items: [{ id: "theme", label: "Change theme", page: { title: "Theme", groups: [{ items: [{ id: "dark", label: "Dark", onSelect: () => a.log({ what: "dark" }) }] }] } }] }]} />
    ));
    t.click("Find");
    t.key("Enter");
    t.sees("Go back");
    t.key("Backspace");
    expect(t.screen()).not.toContain("Go back");
    t.key("Enter");
    t.click("Dark");
    expect(stateOf(t).log).toEqual(["dark"]);
    expect(t.focused).toBe("Find");
    t.type("Find", "rent");
    t.key("Enter");
    expect(stateOf(t).log).toEqual(["dark", "rent"]);
  });
});

describe("dragging elements", () => {
  const board = () =>
    show((s, a) => (
      <Board id="plan" label="Plan" columns={["todo", "done"].map((id) => ({ id, label: id, items: s.lists[id].map((item: string) => ({ id: item, label: `Card ${item}` })) }))} onMove={(to) => a.put(to)} />
    ));
  test("Board: a card goes to the other column, by the pointer or the keys, and keeps the focus", () => {
    const t = board();
    t.drag("Card a", { to: "Card c" });
    expect(stateOf(t).lists.done).toContain("a");
    expect(stateOf(t).lists.todo).toEqual(["b"]);
    t.click("Card c");
    t.key("alt+ArrowLeft");
    expect(stateOf(t).lists.todo).toContain("c");
    expect(t.focused).toBe("Card c");
  });
  test("Board: Escape during a drag leaves the card in its column", () => {
    const t = board();
    t.drag("Card a", { to: "Card c", hold: () => t.key("Escape") });
    expect(stateOf(t).lists.done).toEqual(["c"]);
  });

  test("Carousel: a flick or an arrow key shows the next slide", () => {
    const slides = ["One", "Two", "Three"].map((label) => ({ id: label, label, content: <Text>{`Slide ${label}`}</Text> }));
    const t = show(() => <Carousel id="tour" label="Tour" slides={slides} />);
    t.drag("tour-slide-One", { x: -120, ms: 80 });
    t.sees("Slide Two");
    t.drag("tour-slide-Two", { x: -10, ms: 2000 });
    t.sees("Slide Two");
    t.click("Next Slide");
    t.sees("Slide Three");
    t.click("Previous Slide");
    t.key("ArrowLeft");
    t.sees("Slide One");
  });

  test("Drawer: pulling it to its side closes it, a small pull doesn't", () => {
    const t = show((s, a) => <Drawer id="log" title="Log" side="right" open={s.open} onDismiss={() => a.open({ to: false })}><Text>Lines</Text></Drawer>);
    t.drag("log-sheet", { x: 20, ms: 2000 });
    expect(stateOf(t).open).toBe(true);
    t.drag("log-sheet", { x: 300, ms: 100 });
    expect(stateOf(t).open).toBe(false);
  });
});

describe("choosing", () => {
  const options = [{ value: "one", label: "One" }, { value: "two", label: "Two" }, { value: "three", label: "Three" }];
  test("SegmentedControl and RadioGroup choose with the arrows", () => {
    for (const [key, make] of [
      ["ArrowRight", (s: any, a: any) => <SegmentedControl id="pick" label="Pick" options={options} value={s.word} onChange={(to) => a.word({ to })} />],
      ["ArrowDown", (s: any, a: any) => <RadioGroup id="pick" label="Pick" options={options.map(({ value, label }) => ({ id: value, value, label }))} value={s.word} onChange={(to: string) => a.word({ to })} />],
    ] as const) {
      const t = show(make);
      t.click("Two");
      t.key(key);
      expect(stateOf(t).word).toBe("three");
    }
  });

  test("SuggestList: the focus stays in the field while the arrows and Enter pick", () => {
    const names = ["Ana", "Ben", "Cleo"];
    const t = show((s, a) => (
      <Stack>
        <Input id="who" label="Who" value={s.word} onChange={(to) => a.word({ to })} onKey={(e) => suggestKey(e, { open: s.open, count: 3, move: (by) => a.at({ to: (s.at + by + 3) % 3 }), pick: () => (a.word({ to: names[s.at]! }), a.open({ to: false })), close: () => a.open({ to: false }) })} />
        <SuggestList id="names" label="Names" anchor="who" open={s.open} at={s.at} options={names.map((name) => ({ id: name, label: name }))} onPick={(to) => a.word({ to })} onDismiss={() => a.open({ to: false })} />
      </Stack>
    ));
    t.do("demo.open", { to: false });
    t.click("Who");
    t.do("demo.open", { to: true });
    t.key("ArrowDown");
    t.key("ArrowDown");
    t.key("Enter");
    expect(stateOf(t).word).toBe("Cleo");
    expect(t.focused).toBe("Who");
  });

  test("TagsInput takes a paste with one tag for each line, and keeps what isn't one", () => {
    const t = show((s, a) => <TagsInput id="mail" label="Mail" values={s.words} accept={(typed) => (typed.includes("@") ? typed.toLowerCase() : undefined)} onChange={(to) => a.words({ to })} />);
    t.type("Mail", "Ana@x.co\nben@x.co; nobody");
    expect(stateOf(t).words).toEqual(["ana@x.co", "ben@x.co"]);
    expect(t.widgetState("tags-input:mail")!.draft).toBe("nobody");
  });

  test("Menu opens with an arrow, tells the app, and shows headings, icons and checks", () => {
    const t = show((_s, a) => <Menu id="view" label="View" onOpenChange={(open: boolean) => a.log({ what: String(open) })} items={[{ heading: "Sort" } as any, { id: "name", label: "Name", checked: true, onSelect: () => {} }]} />);
    t.click("View");
    t.key("Escape");
    t.key("ArrowDown");
    expect(stateOf(t).log).toEqual(["true", "false", "true"]);
    t.sees("Sort");
    t.sees("Name");
  });

  const menu = (say: (what: string) => void) => (
    <Menu
      id="row"
      label="Row"
      items={[
        { id: "open", label: "Open", onSelect: () => say("open") },
        { id: "copy", label: "Copy", items: [{ id: "url", label: "Address", onSelect: () => say("url") }, { id: "more", label: "More", items: [{ id: "sha", label: "Commit", onSelect: () => say("sha") }] }] },
        { id: "logs", label: "Logs", onSelect: () => say("logs") },
      ]}
    />
  );

  test("a submenu opens and closes with the keys", () => {
    const t = show((_s, a) => menu((what) => a.log({ what })));
    t.click("Row");
    t.key("ArrowDown");
    t.seesNo("Address");
    t.key("ArrowRight");
    expect(t.focused).toBe("Address");
    t.key("ArrowDown");
    t.key("Enter");
    expect(t.focused).toBe("Commit");
    t.key("ArrowLeft");
    expect(t.focused).toBe("More");
    t.seesNo("Commit");
    t.key("ArrowLeft");
    expect(t.focused).toBe("Copy");
    t.key("ArrowRight");
    t.key("Enter");
    expect(stateOf(t).log).toEqual(["url"]);
    t.seesNo("Copy");
    expect(t.focused).toBe("Row");
  });

  test("a submenu opens under the pointer, and the menu around it stays usable", () => {
    const t = show((_s, a) => menu((what) => a.log({ what })));
    t.click("Row");
    t.hover("row-item-copy");
    t.sees("Address");
    t.hover("row-item-logs");
    t.seesNo("Address");
    t.hover("row-item-copy");
    t.hover("row-item-more");
    t.click("row-item-sha");
    expect(stateOf(t).log).toEqual(["sha"]);
    t.click("Row");
    t.click("row-item-copy");
    t.sees("Address");
    t.click("row-item-open");
    expect(stateOf(t).log).toEqual(["sha", "open"]);
    t.seesNo("Logs");
  });

  test("Escape in a submenu closes all of the menu", () => {
    const t = show((_s, a) => menu((what) => a.log({ what })));
    t.click("Row");
    t.key("End");
    t.key("ArrowUp");
    t.key("ArrowRight");
    t.key("Escape");
    t.seesNo("Open");
    expect(t.focused).toBe("Row");
  });

  test("a menu in a popover opens next to its button", () => {
    const t = show((s, a) => (
      <Stack>
        <Text>{"\n\n\n\n\n\n"}</Text>
        <Press id="share" label="Share" onPress={() => a.open({ to: true })} />
        <Popover id="people" label="People" open={s.open} anchor="share" onDismiss={() => a.open({ to: false })}>
          <Menu id="role" label="Role" items={[{ id: "edit", label: "Can edit", onSelect: () => a.log({ what: "edit" }) }]} />
        </Popover>
      </Stack>
    ));
    t.click("Role");
    const middleOf = (name: string): { x: number; y: number } => (t as any).middleOf(name);
    const [button, line] = [middleOf("role-trigger"), middleOf("role-item-edit")];
    expect(line.y).toBeGreaterThan(button.y);
    expect(line.y - button.y).toBeLessThan(80);
  });

  test("Escape in an AlertDialog cancels", () => {
    const t = show((s, a) => <AlertDialog id="sure" title="Sure?" open={s.open} onConfirm={() => a.log({ what: "yes" })} onCancel={() => (a.open({ to: false }), a.log({ what: "no" }))} />);
    t.click("Cancel");
    t.do("demo.open", { to: true });
    t.click("Cancel");
    expect(stateOf(t).log).toEqual(["no", "no"]);
    t.do("demo.open", { to: true });
    t.key("Escape");
    expect(stateOf(t).log).toEqual(["no", "no", "no"]);
  });

  test("a paste fills all fields of an OtpInput, and a `bare` control works", () => {
    const t = show((s, a) => <Stack><OtpInput id="code" label="Code" length={4} value={s.word === "one" ? "" : s.word} onChange={(to) => a.word({ to })} /><Checkbox id="ok" label="Fine" bare checked={s.open} onChange={(to) => a.open({ to })} /></Stack>);
    t.type("Code digit 1", "1234");
    expect(stateOf(t).word).toBe("1234");
    t.click("Fine");
    expect(stateOf(t).open).toBe(false);
  });

  test("`ui.focus` reaches what the same action shows", () => {
    const t = show((s, a) => <Stack><Press label="Edit" onPress={() => (a.open({ to: false }), a.focus({ on: "Name" }))} />{s.open && <Input label="Name" value="" onChange={() => {}} />}</Stack>);
    t.click("Edit");
    expect(t.focused).toBe("Name");
  });
});

describe("the math", () => {
  const rules = { min: 0, max: 600, step: 30, minSize: 30, overlap: false, tracks: ["a", "b"], newTitle: "New" };
  const spans = (): any => ({ spans: [{ id: "x", track: "a", start: 60, end: 120, title: "X" }, { id: "y", track: "a", start: 180, end: 240, title: "Y" }] as Span[], held: "", part: "move", grabAt: 0, before: { track: "", start: 0, end: 0 }, active: "x", made: 0 });
  test("spans move in steps, stop at others and at the ends, resize, and are made on a free place", () => {
    const s = spans();
    grabSpan(s, { id: "x", part: "move", track: "a", at: 70 }, rules);
    dragSpan(s, { track: "a", at: 105 }, rules);
    expect(s.spans[0]).toMatchObject({ start: 90, end: 150 });
    dragSpan(s, { track: "a", at: 190 }, rules);
    expect(s.spans[0]).toMatchObject({ start: 90, end: 150 });
    dragSpan(s, { track: "b", at: 9999 }, rules);
    expect(s.spans[0]).toMatchObject({ track: "b", start: 540, end: 600 });
    nudgeSpan(s, { size: -1 }, rules);
    expect(s.spans[0].end).toBe(570);
    grabSpan(s, { id: "", part: "move", track: "a", at: 65 }, rules);
    expect(s.spans[2]).toMatchObject({ start: 60, end: 90, title: "New" });
    expect(isSpanFree(s.spans, { ...s.spans[2], start: 200, end: 230 })).toBe(false);
    nextSpan(s);
    expect(s.active).toBe("y");
    removeActiveSpan(s);
    expect(s.spans.map(({ id }: Span) => id)).toEqual(["x", "new-1"]);
    const lanes = spanLanes([{ id: "1", track: "", start: 0, end: 20, title: "" }, { id: "2", track: "", start: 10, end: 30, title: "" }, { id: "3", track: "", start: 30, end: 40, title: "" }]);
    expect([...lanes.values()]).toEqual([{ lane: 0, of: 2 }, { lane: 1, of: 2 }, { lane: 0, of: 1 }]);
  });
  test("a box resizes from an edge and stays in its area", () => {
    const box = { x: 10, y: 10, width: 100, height: 50 };
    const limits = { width: 200, height: 100, minWidth: 20, minHeight: 20 };
    expect(boxPartAt(box, 110, 60)).toBe("se");
    expect(boxPartAt(box, 60, 35)).toBe("move");
    expect(boxPartAt(box, 190, 90)).toBe("");
    expect(resizeBox(box, "nw", 90, 90, limits)).toEqual({ x: 90, y: 40, width: 20, height: 20 });
    expect(resizeBox(box, "move", 999, -99, limits)).toEqual({ x: 100, y: 0, width: 100, height: 50 });
  });
  test("a tree row moves with what is under it, and its level has no gap", () => {
    const rows = [{ id: "a", depth: 0 }, { id: "b", depth: 1 }, { id: "c", depth: 0 }, { id: "d", depth: 1 }];
    expect(moveTreeRow(rows, "a", 2, 0).map(({ id }) => id).join("")).toBe("cdab");
    expect(moveTreeRow(rows, "c", 2, 5, 2)).toEqual([{ id: "a", depth: 0 }, { id: "b", depth: 1 }, { id: "c", depth: 2 }, { id: "d", depth: 2 }]);
    expect(moveTreeRow(rows, "b", 0, 1)[0]).toEqual({ id: "b", depth: 0 });
  });
  test("typed letters find names with accents, and closer matches count more", () => {
    expect(matchLetters("São Paulo", "sao", "startsWith")).toEqual([0, 1, 2]);
    expect(matchLetters("New York", "nyk", "contains")).toBeUndefined();
    expect(matchScore("Berlin", matchLetters("Berlin", "ber", "fuzzy")!)).toBeGreaterThan(matchScore("Beirut", matchLetters("Beirut", "brt", "fuzzy")!));
    expect(matchPieces("Berlin", [0, 1])).toEqual([{ text: "Be", hit: true }, { text: "rlin", hit: false }]);
  });
  test("a point on a spring arrives, and colors survive a round trip", () => {
    const s = { x: 0, y: 0, vx: 0, vy: 0, toX: 0, toY: 0, moving: false, last: 0 };
    springTo(s, 100, 50, 1);
    let frames = 0;
    while (!springStep(s, 1000 + ++frames * 16)) expect(frames).toBeLessThan(300);
    expect([s.x, s.y].map(Math.round)).toEqual([100, 50]);
    for (const hex of ["#6e56cf", "#000000", "#ffffff", "#12a594"]) expect(toHex(hsvToRgb(rgbToHsv(parseHex(hex)!)))).toBe(hex);
    expect(parseHex("abc")).toBe(0xaabbcc);
    expect(parseHex("nope")).toBeUndefined();
  });
});

test("a strip moves sideways, by the wheel and to what gets the focus", () => {
  const names = Array.from({ length: 12 }, (_, index) => `Tag number ${index}`);
  const t = show((_s, a) => (
    <Surface maxWidth={300} label="Card">
      <Scroll label="Tags" direction="row" gap="xs" roving="horizontal">
        {names.map((name) => <Press key={name} label={name} variant="line" radius="none" onPress={() => a.log({ what: name })} />)}
      </Scroll>
    </Surface>
  ));
  t.click("Tag number 0");
  const hit = (x: number) => ((t as any).window().targets() as { element: any; x: number; width: number; scrollClipped?: boolean }[]).find((target) => x > target.x && x < target.x + target.width)?.element.props.label;
  const start = (t as any).middleOf("Tag number 0").x;
  t.wheel("Tag number 0", { x: 200 });
  expect(hit(start)).not.toBe("Tag number 0");
  // A wheel that goes down is for the page.
  const before = hit(start);
  t.wheel(before!, { y: 200 });
  expect(hit(start)).toBe(before);
  t.key("End");
  expect(t.focused).toBe("Tag number 11");
  t.click("Tag number 11");
  expect(stateOf(t).log).toEqual(["Tag number 0", "Tag number 11"]);
});
