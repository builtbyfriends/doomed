// A menu with its own button, and with checks that keep it open.
import { expect, test } from "bun:test";
import { app, choice, feature, list, Menu, Surface as Card, Text } from "../src";
import { AppTest } from "@doomed/ui/test";
import { controls, toText } from "@doomed/ui/screen";
import { Surface } from "@doomed/ui/surface";
import { estimatedMetrics } from "@doomed/window/text";
import { isBox, type Shape } from "@doomed/window";

const STATES = ["open", "done"] as const;

const Filter = feature("filter", {
  state: { on: list(choice([...STATES])) },
  actions: {
    toggle: { input: { state: choice([...STATES]) }, run: (s, { state }) => { s.on = s.on.includes(state) ? s.on.filter((other) => other !== state) : [...s.on, state]; } },
    clear: { run: (s) => { s.on = []; } },
  },
  view: (s, a) => (
    <Menu
      id="filter"
      label="Filter"
      trigger={<Text>{`${s.on.length} on`}</Text>}
      triggerLook={{ variant: "line", radius: "full", selected: s.on.length > 0 }}
      items={[
        ...STATES.map((state) => ({ id: state, label: state, detail: "3", picture: <Text>*</Text>, checked: s.on.includes(state), keepOpen: true, onSelect: () => a.toggle({ state }) })),
        { id: "clear", label: "Clear", onSelect: () => a.clear() },
      ]}
    />
  ),
});

test("checks keep the menu open, and the button shows what the app gives it", () => {
  const t = new AppTest(app({ title: "Filter", features: [Filter], view: () => <Filter /> }));
  const button = () => controls(t.engine.render(() => {}))[0]!.props;
  expect(button()).toMatchObject({ label: "Filter", variant: "line", radius: "full", selected: false });
  expect(toText(button().children)).toBe("0 on");
  t.seesNo("Clear");
  t.press("Filter");
  t.press("open");
  t.press("done");
  expect(t.engine.state.filter.on).toEqual(["open", "done"]);
  expect(toText(button().children)).toBe("2 on");
  t.press("Clear");
  expect(t.engine.state.filter.on).toEqual([]);
  t.seesNo("Clear");
});

test("a menu has the colors around its button, or those of its own palette", () => {
  const [near, far] = [0x101010, 0x202020];
  const boxes = (palette?: string) => {
    const Page = feature("page", {
      state: {},
      actions: {},
      view: () => (
        <Card palette="near">
          <Menu id="more" label="More" palette={palette} items={[{ id: "in", label: "Inside", items: [{ id: "deep", label: "Deep", onSelect: () => {} }] }]} />
        </Card>
      ),
    });
    const palettes = { near: { surfaceHigh: { light: near, dark: near } }, far: { surfaceHigh: { light: far, dark: far } } };
    const t = new AppTest(app({ title: "Colors", features: [Page], view: () => <Page /> }), undefined, { design: { palettes }, autoAudit: false });
    t.press("More");
    t.press("Inside");
    let shapes: Shape[] = [];
    new Surface({ metrics: estimatedMetrics, width: 500, height: 300, design: { palettes }, render: () => t.engine.render(() => {}), draw: (drawn) => void (shapes = drawn), copy() {} }).draw();
    return shapes.filter(isBox).map(({ color }) => color).filter((color) => color === near || color === far);
  };
  // The menu and its submenu.
  expect(boxes()).toEqual([near, near]);
  expect(boxes("far")).toEqual([far, far]);
});
