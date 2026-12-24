import { explore, replay, rewind, writeDown } from "../stage/demos/log";
import type { Chapter } from "./types";
import { colors } from "../colors";

const CHECK = `export const Counter = feature("counter", {
  state: { count: number() },
  actions: {
    increment: { run: (s) => { s.count++; } },
    decrement: { run: (s) => { s.count--; } },
  },
});`;
const CHECKED = CHECK.replace("\n});", `\n  checks: {\n    "Never below zero": (s) => s.count >= 0,\n  },\n});`);

export const TIME: Chapter = {
  title: "The time machine",
  about: "What you get when actions can't surprise",
  groups: [
    {
      title: "Write it down",
      sections: [
        {
          id: "log",
          text: `
Remember the rule? The same state and the same input always give the same result. Time to collect.

Here's a tiny shop. Somebody adds a *mug*. Then a *lamp*. They look at the mug again, and *remove* it. And they add a *chair*.

Doomed writes down every action. Not what the cart looked like after it. Only what was *asked*.

Four short lines. That's all we need.`,
          stage: writeDown,
        },
        {
          id: "rewind",
          text: `
Question. What was in the cart after the *second* step? We never wrote that down.

So we start with an empty cart, and do it again. The *mug*. The *lamp*. There it is.

We can go to the *end*. We can go back to the *start*. Any moment is a list of actions away, and it's always the same moment.

You don't have to save every *second* of an app. You save the beginning, and what happened.`,
          stage: rewind,
        },
      ],
    },
    {
      title: "Catch it",
      sections: [
        {
          id: "bug",
          text: `
Now somebody says: it broke. You ask what they did, and they say what everybody says. *Nothing*.

With a log, you don't have to ask. You *run* it again, and it breaks again, at the same step, in the same way. Every time.

You *fix* it, and run the same log. No more crash. And \`doomed save-test|doomed save test\` turns those steps into a test, so this bug can't come back quietly.`,
          stage: replay,
        },
        {
          id: "checks",
          text: `
Can we find it before somebody does? First, we have to say what broken *means*.

Our counter got a second button, \`decrement\`. And we believe that a count is never below zero. So we write that down, as a \`check\`.

While you're building the app, Doomed tests it after every single action. Look at the two of them together. Do you see the *problem*?

No? Let's have somebody press buttons.`,
          stage: {
            file: "src/counter.tsx",
            code: CHECK,
            steps: [
              { on: "decrement", focus: ["decrement"], hand: "decrement" },
              { on: "check", code: CHECKED, focus: ["checks", "Never below"], hand: "checks" },
              { on: "tests", focus: null, hand: '"Never below zero"' },
              { on: "two", focus: ["decrement", "Never below"], hand: "decrement" },
              { on: "problem", glow: { text: "s.count--", color: colors.wrong }, hand: "s.count--" },
            ],
          },
        },
        {
          id: "explore",
          text: `
Not you. \`doomed explore\` opens your app hundreds of times, and *presses* things. At random, very fast, and without getting bored.

Plus, plus, minus. Fine. Plus, minus, *minus*. There. Below zero.

But that's a long way to a small bug. So it leaves out one step after another, and looks if it still breaks. What's left is the shortest way there: one *press*, on a new counter.

Doomed gives that back to the agent, and the agent fixes it. Nobody had to file anything.`,
          stage: explore,
        },
      ],
    },
  ],
};
