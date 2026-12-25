// What the page does for a change that only one part of it shows.
import { expect, test } from "bun:test";
import { app, feature, Input, Press, Scroll, Stack, Text, text } from "../src";
import { mountWebApp } from "@doomed/web";
import { createBrowserEnv, findAll } from "./browser-env";

const Draft = feature("draft", {
  state: { note: text("") },
  actions: { type: { input: { note: text("") }, run: (state, { note }) => void (state.note = note) } },
  view: (state, { type }) => <Input id="note" label="Note" value={state.note} onChange={(note) => type({ note })} />,
});

const Others = feature("others", {
  state: { lines: text("one") },
  actions: { ignore: { run: () => {} }, add: { run: (state) => void (state.lines += " more") } },
  view: (state, { ignore, add }) => (
    <Stack id="others">
      <Input id="fixed" label="Fixed" value="same" onChange={() => ignore()} />
      <Stack id="group" label="Group" direction="row" roving="horizontal">
        <Press id="one" label="One" onPress={() => add()} />
        <Press id="two" label="Two" onPress={() => ignore()} />
      </Stack>
      <Scroll id="feed" label="Feed" maxHeight={80} stickToBottom>
        <Input id="reply" label="Reply" value="" onChange={() => ignore()} />
        <Text>{state.lines}</Text>
      </Scroll>
    </Stack>
  ),
});

const Demo = app({ title: "Demo", features: [Draft, Others], view: () => <Stack><Draft /><Others /></Stack> });

function open() {
  const env = createBrowserEnv("/");
  const unmount = mountWebApp(Demo, { root: env.root });
  const of = (id: string) => findAll(env.root, (each) => each.getAttribute("id") === id)[0];
  return {
    of,
    async type(id: string, value: string) {
      of(id).value = value;
      of(id).dispatch("input");
      await Bun.sleep(0);
    },
    async press(id: string) {
      of(id).dispatch("click");
      await Bun.sleep(0);
    },
    [Symbol.dispose]() {
      unmount();
      env.restore();
    },
  };
}

test("typing in one place leaves the others alone", async () => {
  using page = open();
  let writes = 0;
  let layouts = 0;
  for (const node of findAll(page.of("others"), () => true)) {
    const { setAttribute, removeAttribute } = node;
    node.setAttribute = (...args: [string, string]) => (writes++, setAttribute(...args));
    node.removeAttribute = (name: string) => (writes++, removeAttribute(name));
    Object.defineProperty(node, "scrollHeight", { get: () => (layouts++, 200) });
  }
  await page.type("note", "a");
  await page.type("note", "ab");
  expect(page.of("note").value).toBe("ab");
  expect({ writes, layouts }).toEqual({ writes: 0, layouts: 0 });
});

test("text that the app didn't take goes away again", async () => {
  using page = open();
  await page.type("fixed", "other");
  expect(page.of("fixed").value).toBe("same");
});

test("the Tab stop of a group is what has the focus", async () => {
  using page = open();
  const stops = () => ["one", "two"].map((id) => page.of(id).getAttribute("tabindex"));
  expect(stops()).toEqual(["0", "-1"]);
  page.of("two").focus();
  await page.type("note", "a");
  expect(stops()).toEqual(["-1", "0"]);
});

test("a list stays at its end, but not once it was scrolled up", async () => {
  using page = open();
  const feed = page.of("feed");
  Object.assign(feed, { scrollHeight: 300, clientHeight: 80 });
  await page.press("one");
  expect(feed.scrollTop).toBe(300);
  Object.assign(feed, { scrollTop: 40 });
  feed.dispatch("scroll");
  await page.press("one");
  expect(feed.scrollTop).toBe(40);
  Object.assign(feed, { scrollTop: 220 });
  feed.dispatch("scroll");
  feed.scrollHeight = 320;
  await page.press("one");
  expect(feed.scrollTop).toBe(320);
});
