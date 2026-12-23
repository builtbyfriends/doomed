// An app with a mistake that random use finds only now and then.
import { app, feature, number, Press } from "../../src";

const Rare = feature("rare", {
  state: { inARow: number() },
  actions: {
    add: { run: (s) => { s.inARow++; } },
    clear: { run: (s) => { s.inARow = 0; } },
  },
  checks: { "Never 7 in a row": (s) => s.inARow < 7 },
  view: (_, a) => [
    <Press label="Clear" onPress={() => a.clear()} />,
    <Press label="Add" onPress={() => a.add()} />,
    <Press label="Also clear" onPress={() => a.clear()} />,
  ],
});

export default app({ title: "Rare", features: [Rare], view: () => <Rare /> });
