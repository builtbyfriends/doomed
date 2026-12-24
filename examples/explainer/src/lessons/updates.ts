import { broken, dialog, sameWindow } from "../stage/demos/dialog";
import { size, swap, twoProcesses } from "../stage/demos/processes";
import type { Chapter } from "./types";

export const UPDATES: Chapter = {
  title: "New code, same window",
  about: "Updates that nobody has to click",
  groups: [
    {
      title: "An update is ready",
      sections: [
        {
          id: "dialog",
          text: `
You know this one. You're in the middle of something, and your app would like a word. *An update is ready.* Restart now, or later?

Later. It's always later. It may be the most pressed button in software.

And if you ever do press *restart*, the window closes. Whatever you had in it, that little star for example, goes with it.`,
          stage: dialog,
        },
        {
          id: "same-window",
          text: `
What if the app just... changed?

The window stays open. The code behind it is *new*. Your star is still there, because why wouldn't it be?

Doomed apps do this. No dialog, no restart, and nothing to click. But a program can't pull out its own floor while it's standing on it. So how does it work?`,
          stage: sameWindow,
        },
      ],
    },
    {
      title: "Two programs",
      sections: [
        {
          id: "two",
          text: `
The trick is that a Doomed app is secretly *two* programs.

One has the *window*. It draws, and it listens to your mouse and your keyboard. That's its whole job. It has never heard of a shopping cart.

The other one has your *code*, and the state. It has never seen a window.

When you *click*, the click goes down. The code decides what it means, and the state changes. Then a new *drawing* goes up, and the window shows it.

So the window doesn't care who sends the drawings. That's our way in.`,
          stage: twoProcesses,
        },
        {
          id: "swap",
          text: `
Here's version *one*, doing its job. On the server, version *two* appears.

The server sends only the difference. Version one takes it, and *builds* the new program out of its own.

Then version two *starts*. It runs, but nobody can see it yet.

Now version one *hands* over the star, and it stops. And version two *draws*. In the same window.

The code is new, and the work is still there. That's a live update.`,
          stage: swap,
        },
        {
          id: "size",
          text: `
How big was that? The whole program is *sixty-one* megabytes. That's this entire square.

We changed one color, and measured what the server sent. It was less than *eight* kilobytes. That's this dot. No, closer. *There*.

And while one version took over from the other, how long was the window on its own? A *millisecond*, at most. You can't blink that fast.`,
          stage: size,
        },
      ],
    },
    {
      title: "When it goes wrong",
      sections: [
        {
          id: "broken",
          text: `
Fine. But what if version two is *broken*? It has happened to better people.

A new version has three seconds to start. After that it's on *trial*, for five more. The old one isn't thrown away yet.

And then version two *crashes*. So version one gets *started* again, with the star it handed over, and draws in the same window.

You saw a flicker. Somebody else got a bad afternoon.`,
          stage: broken,
        },
      ],
    },
  ],
};
