// A component can take the state and the actions of a feature that its view uses, with their types.
import { test } from "bun:test";
import { app, feature, number, Press, type Used } from "../src";
import { AppTest } from "@doomed/ui/test";

const Counter = feature("counter", {
  state: { count: number(0) },
  actions: { add: { input: { by: number() }, run: (s, { by }) => void (s.count += by) } },
  view: () => null,
});

const Total = ({ state, actions }: Used<typeof Counter>) => <Press label={`Total ${state.count.toFixed(0)}`} onPress={() => actions.add({ by: 2 })} />;

// @ts-expect-error The action takes a number.
const wrong = ({ actions }: Used<typeof Counter>) => actions.add({ by: "2" });

const Page = feature("page", { uses: { Counter }, state: {}, actions: {}, view: (_s, _a, _db, uses) => <Total {...uses.Counter} /> });

test("a component gets a used feature", () => {
  void wrong;
  const t = new AppTest(app({ title: "Used", features: [Counter, Page], view: () => <Page /> }));
  t.press("Total 0");
  t.sees("Total 2");
});
