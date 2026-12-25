// A menu with its own button, and with checks that keep it open.
import { expect, test } from "bun:test";
import { app, choice, feature, list, Menu, Text } from "../src";
import { AppTest } from "@doomed/ui/test";
import { controls, toText } from "@doomed/ui/screen";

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
