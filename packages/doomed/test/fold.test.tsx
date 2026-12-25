/** @jsxImportSource doomed */
// Tests for a sidebar in a narrow window: it goes behind a button, opens as a drawer, and closes for the next page.
import { describe, expect, test } from "bun:test";
import { app, feature, Press, Stack, Surface as Pane, Text, text, type Element } from "../src";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { SidebarFold } from "@doomed/ui/fold";
import { Surface } from "@doomed/ui/surface";
import type { Shape, TextLine } from "@doomed/window";

const Shell = feature("shell", {
  state: { page: text("Home"), filter: text("All") },
  actions: {
    open: { input: { page: text() }, run: (s, { page }) => void (s.page = page) },
    only: { input: { filter: text() }, run: (s, { filter }) => void (s.filter = filter) },
  },
  view: (s, a) => (
    <Stack direction="row">
      <Pane width="sidebar" label="Pages">
        <Press label="Recent" onPress={() => a.only({ filter: "Recent" })} />
        <Press label="Mail" onPress={() => a.open({ page: "Mail" })} />
      </Pane>
      <Pane width="fill" label="Page">
        <Text role="heading">{s.page}</Text>
      </Pane>
    </Stack>
  ),
});
const definition = app({ title: "Shell", features: [Shell], view: () => <Shell /> });

function open(width: number, shell = definition) {
  const engine = new Engine(shell);
  let shapes: Shape[] = [];
  const act = (name: string, input: unknown) => {
    engine.apply({ type: "action", name, input: input as never, by: "person", at: 0, seed: 1 });
    surface.changed();
  };
  const surface: Surface = new Surface({
    metrics: estimatedMetrics,
    width,
    height: 600,
    render: () => engine.render(act as never),
    draw: (drawn) => void (shapes = drawn),
    copy() {},
  });
  surface.draw();
  const target = (label: string) => surface.targets().find(({ element }) => element.props.label === label);
  return {
    surface,
    target,
    textAt: (content: string) => shapes.find((shape): shape is TextLine => "text" in shape && (shape as TextLine).text === content),
    shows: (content: string) => (surface.draw(), shapes.some((shape) => "text" in shape && (shape as TextLine).text === content)),
    press(label: string) {
      const { x, y } = target(label)!;
      surface.handle({ type: "down", x: x + 4, y: y + 4, clicks: 1, shift: false });
      surface.handle({ type: "up", x: x + 4, y: y + 4 });
      surface.draw();
    },
  };
}

describe("A sidebar in a narrow window", () => {
  test("stays next to the page with enough room", () => {
    const wide = open(900);
    expect(wide.target("Open Pages")).toBeUndefined();
    expect(wide.shows("Mail")).toBe(true);
  });

  test("opens from a button, and closes for another page but not for a filter", () => {
    const narrow = open(420);
    expect(narrow.shows("Mail")).toBe(false);
    expect(narrow.shows("Home")).toBe(true);
    narrow.press("Open Pages");
    expect(narrow.shows("Mail")).toBe(true);
    narrow.press("Recent");
    expect(narrow.shows("Recent")).toBe(true);
    narrow.press("Mail");
    expect(narrow.target("Recent")).toBeUndefined();
    expect(narrow.shows("Home")).toBe(false);
  });

  test("comes back when the window gets wide", () => {
    const { surface, shows, press, target } = open(420);
    press("Open Pages");
    surface.handle({ type: "resize", width: 900, height: 600 });
    expect(shows("Recent")).toBe(true);
    expect(target("Open Pages")).toBeUndefined();
    surface.handle({ type: "resize", width: 420, height: 600 });
    expect(shows("Recent")).toBe(false);
  });

  test("keeps the same elements when nothing changed", () => {
    const elements: Element[] = new Engine(definition).render((() => {}) as never);
    const fold = new SidebarFold(() => {});
    expect(fold.fit(elements, 900, 248)).toBe(elements);
    const narrow = fold.fit(elements, 420, 248);
    expect(narrow[0]).not.toBe(elements[0]);
    expect(fold.fit(elements, 420, 248)[0]).toBe(narrow[0]!);
  });

  test("can be wider than the design says, and then folds sooner", () => {
    const Wide = feature("wide", {
      state: {},
      actions: {},
      view: () => (
        <Stack direction="row">
          <Pane width="sidebar" maxWidth={320} label="Pages">
            <Text>Mail</Text>
          </Pane>
          <Pane width="fill" label="Page">
            <Text>Home</Text>
          </Pane>
        </Stack>
      ),
    });
    const wide = app({ title: "Wide", features: [Wide], view: () => <Wide /> });
    const left = (content: string) => open(1000, wide).textAt(content)!.x;
    expect(left("Home") - left("Mail")).toBeGreaterThanOrEqual(320);
    expect(open(320 + 360, wide).shows("Mail")).toBe(true);
    expect(open(320 + 359, wide).shows("Mail")).toBe(false);
  });
});
