import { end, offline, rejected, share } from "../stage/demos/share";
import type { Chapter } from "./types";

const LOCAL = `const Mug = collection("mugs", {
  left: number(),
});`;
const SYNC = `const Mug = collection("mugs", {
  left: number(),
});

export const shop = defineSync({
  collections: { mugs: Mug },
});`;
const MUTATOR = `const Mug = collection("mugs", {
  left: number(),
});

export const shop = defineSync({
  collections: { mugs: Mug },
  mutators: {
    sell: {
      input: { id: text() },
      run: (tx, { id }) => {
        const { left } = tx.mugs.get(id)!;
        tx.mugs.patch(id, { left: left - 1 });
      },
    },
  },
});`;

export const TOGETHER: Chapter = {
  title: "More than one of you",
  about: "Shared data, with or without a connection",
  groups: [
    {
      title: "The same mugs",
      sections: [
        {
          id: "define",
          text: `
Until now, the state lived on one computer. But two people sell mugs, and they have to agree on how many are left.

So the mugs go into a \`collection\`. It looks like state, because it is. It just belongs to everybody.

\`defineSync|define sync\` says what is shared. And what can happen to it? You already know the shape of this. A \`mutator\` has an input, and it changes the data. No \`async\`, and no waiting for the server.

Which is odd. There *is* a server.`,
          stage: {
            file: "src/sync.ts",
            code: "",
            steps: [
              { on: "sell", code: "// two people, the same mugs" },
              { on: "collection", code: LOCAL, hand: "collection" },
              { on: "everybody", burst: { text: '"mugs"', symbol: "♥" } },
              { on: "definesync", code: SYNC, focus: ["defineSync", "collections"], hand: "defineSync" },
              { on: "mutator", code: MUTATOR, focus: ["mutators", "sell", "input", "run", "const {", "patch", "      },", "    },"], hand: "mutators" },
              { on: "input", hand: "input" },
              { on: "changes", hand: "patch" },
              { on: "waiting", hand: null, focus: null },
            ],
          },
        },
        {
          id: "share",
          text: `
Ann *sells* a mug. Look at her screen. It says nineteen, right away. It didn't ask anybody.

Behind her back, the change goes *up* to the server. The server does the same thing with its own mugs, and *tells* Bo.

So your screen is never slow because of the network. The network is just how the others *find out*.`,
          stage: share,
        },
      ],
    },
    {
      title: "Pull the plug",
      sections: [
        {
          id: "offline",
          text: `
Ann gets on a *train*. There's a tunnel. There's always a tunnel.

She *sells* another mug. It works like before, and the change waits, on her disk. She could close the app, and it would still wait.

Bo sells one *too*. For a while they don't agree, and that's fine.

Then the train comes *out*. Her change goes up, the server puts it after Bo's, and *everybody* gets seventeen. Two mugs sold, two mugs gone.`,
          stage: offline,
        },
        {
          id: "rejected",
          text: `
And if the server says *no*? Say there's one mug left, and both sell it.

Bo was *first*. So the mug is his. When Ann's change *arrives*, there's nothing left to sell, and the server turns it down.

Ann's app takes that one change *back*. Everything else she did stays. And her app hears why, so it can tell her nicely.`,
          stage: rejected,
        },
        {
          id: "end",
          text: `
That's Doomed. Actions that can't surprise you, a window that doesn't close, and mugs that add up.

Oh, and this page? It's a Doomed app. The section you're in is \`state\`. \`Space\` is an action. The word that's lit right now is a \`view\` of one number, the time. It's the same button that counts, with better *lighting*.

The rest is on GitHub. Your agent can read it to you.`,
          stage: end,
        },
      ],
    },
  ],
};
