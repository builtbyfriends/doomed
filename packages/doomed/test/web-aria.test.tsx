// What a screen reader gets from the page: only roles and attributes that go together.
import { expect, test } from "bun:test";
import { app, feature, IconButton, Pad, Press, Scroll, Stack, Text } from "../src";
import { mountWebApp } from "@doomed/web";
import { createBrowserEnv, findAll } from "./browser-env";

const Demo = feature("demo", {
  state: {},
  actions: {},
  view: () => (
    <Stack>
      <Press id="plain" label="Bold" selected onPress={() => {}} />
      <IconButton id="icon" icon="star" label="Star" selected onPress={() => {}} />
      <Stack id="files" label="Files" a11y={{ role: "tablist" }}>
        <Press id="tab" label="One" a11y={{ role: "tab", checked: true }} onPress={() => {}} />
        <Press id="other" label="Two" selected={false} a11y={{ role: "tab" }} onPress={() => {}} />
      </Stack>
      <Press id="item" label="Copy" selected a11y={{ role: "menuitem" }} onPress={() => {}} />
      <Press id="check" label="Wrap" a11y={{ role: "menuitem", checked: true }} onPress={() => {}} />
      <Pad id="map" label="Map" width={100} height={50} shapes={[]} partsRole="listbox" parts={[{ id: "a", label: "A", x: 0, y: 0, width: 10, height: 10, a11y: { role: "option" } }]} />
      <Scroll id="log" label="Log" maxHeight={80}><Text>Line</Text></Scroll>
      <Scroll id="rows" label="Rows" maxHeight={80}><Press label="Row" onPress={() => {}} /></Scroll>
    </Stack>
  ),
});

test("roles and attributes go together", () => {
  const env = createBrowserEnv("/");
  const unmount = mountWebApp(app({ title: "Demo", features: [Demo], view: () => <Demo /> }), { root: env.root });
  try {
    const of = (id: string, ...names: string[]) => {
      const [node] = findAll(env.root, (each) => each.getAttribute("id") === id);
      return names.map((name) => (name === "tag" ? node.tagName : node.getAttribute(name)));
    };
    const states = ["aria-pressed", "aria-selected", "aria-checked"];
    expect(of("plain", ...states)).toEqual(["true", null, null]);
    expect(of("icon", ...states)).toEqual(["true", null, null]);
    expect(of("tab", ...states)).toEqual([null, "true", null]);
    expect(of("other", ...states)).toEqual([null, "false", null]);
    expect(of("item", ...states)).toEqual([null, null, null]);
    expect(of("check", "role", ...states)).toEqual(["menuitemcheckbox", null, null, "true"]);
    expect(of("files", "tag", "aria-label")).toEqual(["DIV", "Files"]);
    expect(of("map-parts", "role", "aria-label")).toEqual(["listbox", "Map"]);
    expect(of("map", "aria-hidden", "tabindex")).toEqual(["true", "-1"]);
    expect(of("log", "tabindex", "role")).toEqual(["0", "group"]);
    expect(of("rows", "tabindex")).toEqual([null]);
    expect(env.root.getAttribute("role")).toBe("main");
  } finally {
    unmount();
    env.restore();
  }
});
