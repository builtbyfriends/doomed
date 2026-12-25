// The theme and a palette come from the state, so they are there again after a restart.
import { expect, test } from "bun:test";
import { app, choice, feature, number, oklch, Press } from "../src";
import { AppTest } from "@doomed/ui/test";
import { Engine } from "@doomed/ui/engine";

const Appearance = feature("appearance", {
  state: { theme: choice(["system", "light", "dark"], "system"), hue: number(300) },
  actions: {
    pick: { input: { theme: choice(["system", "light", "dark"]), hue: number() }, run: (s, { theme, hue }) => { [s.theme, s.hue] = [theme, hue]; } },
  },
  view: (_s, a) => <Press label="Dusk" onPress={() => a.pick({ theme: "dark", hue: 80 })} />,
});
const palette = (hue: number) => ({ accent: { light: oklch(0.6, 0.2, hue), dark: oklch(0.7, 0.2, hue) } });
const Painted = app({
  title: "Painted",
  look: ({ appearance }) => ({ theme: appearance!.state.theme, palettes: { mine: palette(appearance!.state.hue) } }),
  features: [Appearance],
  view: () => <Appearance />,
});

test("the look follows the state", () => {
  const t = new AppTest(Painted);
  expect(t.palettes.mine).toEqual(palette(300));
  t.press("Dusk");
  expect(t.theme).toBe("dark");
  expect(t.palettes.mine).toEqual(palette(80));
});

test("the look of the saved state shows before the first picture, and only changes when it has to", () => {
  const engine = new Engine(Painted, { state: { appearance: { theme: "dark", hue: 80 } } });
  const calls: unknown[] = [];
  const ui = { theme: "system" as string, copy() {}, openUrl() {}, focus() {}, setTheme: (theme: string) => { calls.push(ui.theme = theme); }, setPalette: (name: string, colors: unknown) => { calls.push([name, colors]); } };
  engine.setUi(ui as any);
  engine.showLook();
  expect(calls).toEqual(["dark", ["mine", palette(80)]]);
  engine.apply({ type: "action", name: "appearance.pick", input: { theme: "dark", hue: 80 }, by: "person", at: 0, seed: 1 });
  expect(calls).toHaveLength(2);
});
