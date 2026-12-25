import { counterBelow, keyboard, readers, twoProducts } from "../stage/demos/meet";
import type { Chapter } from "./types";
import { colors } from "../colors";

const FILE = "src/counter.tsx";

const NAME = `export const Counter = feature("counter", {
});`;
const WANTED = "// a button that counts";
const STATE = `export const Counter = feature("counter", {
  state: { count: number() },
});`;
const ACTIONS = `export const Counter = feature("counter", {
  state: { count: number() },
  actions: {
    increment: {
      run: (s) => { s.count++; },
    },
  },
});`;
const VIEW = `export const Counter = feature("counter", {
  state: { count: number() },
  actions: {
    increment: {
      run: (s) => { s.count++; },
    },
  },
  view: (s, a) => (
    <Press
      label={\`Count: \${s.count}\`}
      onPress={() => a.increment()}
    />
  ),
});`;

const LOAD = `actions: {
  buy: {
    input: { name: text() },
    run: (s, { name }) => {
      s.cart.push(name);
    },
  },
}`;
const CLEVER = `actions: {
  buy: {
    input: { name: text() },
    run: async (s, { name }) => {
      const price = await fetch(PRICES + name);
      s.cart.push({ name, price });
    },
  },
}`;

export const MEET: Chapter = {
  title: "Meet Doomed",
  about: "What it is, and how to write an app",
  groups: [
    {
      title: "Welcome",
      sections: [
        {
          id: "welcome",
          text: `
Hello! This page talks. Each word lights up when it's said, and the things over here move along with it.

You have a remote control. \`Space\` stops me in the middle of a sentence, and \`Space\` again lets me finish it. The \`↑|up\` and \`↓|down\` keys go to another section, and \`R\` starts this one over.

At the end of a section I stop and wait for you. I'm patient. I'm a file.`,
          stage: keyboard,
        },
        {
          id: "what",
          text: `
So, *Doomed*. It's a framework for desktop apps. You put TypeScript in, and you get a Mac app out. It's machine code, and there's no browser hiding inside.

It's also made for an unusual kind of programmer. The code is written by *agents*. People say what they want, and people use the result.

That changes what a good framework looks like. An agent doesn't need ten clever ways to do something. It needs one way, and a tool that says no to the other nine.`,
          stage: twoProducts,
        },
      ],
    },
    {
      title: "One button",
      sections: [
        {
          id: "feature",
          text: `
Let's build the most important app in the history of software: a button that counts.

Everything in a Doomed app lives in a \`feature\`. First, what does it remember? That's its \`state\`. Ours remembers one number, the \`count\`.

Next, what can happen to it? Those are its \`actions\`. We have one, \`increment\`, and it adds one.

And what do you see? That's the \`view\`. It gets the state, and gives back a button.

That's the whole thing. Name, state, actions, view.`,
          stage: {
            file: FILE,
            code: "",
            steps: [
              { on: "button", code: WANTED },
              { on: "feature", code: NAME, hand: "feature" },
              { on: "state", code: STATE, focus: ["state:"], hand: "state" },
              { on: "count", hand: "count" },
              { on: "actions", code: ACTIONS, focus: ["actions:", "increment:", "run:", "    },", "  },"], hand: "actions" },
              { on: "increment", hand: "increment" },
              { on: ["one", 3], hand: "count++", burst: { text: "count++", symbol: "+1" } },
              { on: "view", code: VIEW, focus: ["view:", "<Press", "label=", "onPress", "/>", "  ),"], hand: "view" },
              { on: "button", hand: "<Press" },
              { on: "that's", focus: null, hand: null },
              { on: "name", hand: '"counter"' },
              { on: "state", hand: "state" },
              { on: "actions", hand: "actions" },
              { on: "view", hand: "view" },
            ],
          },
        },
        {
          id: "press",
          text: `
Now somebody presses it. What happens?

The button calls \`a.increment()|a dot increment\`. It can't do anything else. It doesn't know what a count is.

So the action runs, and it changes the \`count\`. This is the only line in the app that can.

The state is new, so the \`view\` runs again. It reads the count, and the button says one.

Press, action, view. Every Doomed app is this loop, also the big ones.`,
          stage: {
            file: FILE,
            code: VIEW,
            steps: [
              { on: "calls", focus: ["onPress"], hand: "a.increment", glow: { text: "a.increment()", color: colors.runs } },
              { on: "action", focus: ["increment: {", "run:"], hand: "run", glow: { text: "s.count++", color: colors.runs } },
              { on: ["count", 2], hand: "s.count++", burst: { text: "s.count++", symbol: "+1" } },
              { on: "view", focus: ["view:", "label="], hand: "view", glow: null },
              { on: "reads", hand: "${s.count}", glow: { text: "${s.count}", color: colors.runs } },
              { on: "every", focus: null, hand: null, glow: null },
            ],
            below: counterBelow,
          },
        },
        {
          id: "no",
          text: `
Here's another action. It puts something in a cart. And let's say an agent gets clever, and asks a server for the price, right in the middle of it.

Doomed says *no*. An action can't be \`async\`, and it can't \`fetch\`. \`doomed check\` finds both, and shows how to write it instead.

That's strict. But it buys us something. The same state and the same input always give the same result. No server, no clock and no luck can change it.

Remember this one. In the third chapter it turns into a *time machine*.`,
          stage: {
            file: "src/shop.tsx",
            code: LOAD,
            steps: [
              { on: "cart", focus: ["s.cart"], hand: "cart" },
              { on: "clever", code: CLEVER, focus: ["async", "fetch", "price }"], hand: null },
              { on: "server", hand: "fetch" },
              { on: "async", hand: "async", glow: { text: "async", color: colors.wrong }, burst: { text: "async", symbol: "✕" } },
              { on: "fetch", hand: "fetch", glow: { text: "await fetch(PRICES + name)", color: colors.wrong }, burst: { text: "fetch", symbol: "✕" } },
              { on: "strict", code: LOAD, focus: null, hand: null, glow: null },
              { on: "state", hand: "(s" },
              { on: "input", hand: "{ name }" },
              { on: "result", hand: "s.cart", burst: { text: "s.cart.push(name)", symbol: "=" } },
              { on: "remember", hand: null },
            ],
          },
        },
      ],
    },
    {
      title: "Who's looking?",
      sections: [
        {
          id: "readers",
          text: `
One more thing about that button. Who reads it?

*You* do. You see a shape with some text on it. A *screen reader* reads it too, and says: count, three, button.

And an *agent* reads it. It can't see much, so it asks Doomed for a map of the app, and gets text.

All three get the same label. So a \`Press\` without a label isn't something you can forget. It doesn't compile.`,
          stage: readers,
        },
      ],
    },
  ],
};
