// Cards that go from one column to the other.
import { Board as Columns, feature, Icon, list, map, number, Stack, Text, text } from "doomed";
import { Ends } from "../../components/parts";

const CARDS: Record<string, { title: string; tag: string }> = { icons: { title: "Export app icons", tag: "Assets" }, kerning: { title: "Fix nav kerning", tag: "Type" }, legend: { title: "Map legend colors", tag: "Maps" }, onboarding: { title: "Onboarding flow v3", tag: "Flows" } };
const COLUMNS = [["backlog", "Backlog"], ["week", "This week"]] as const;
const START: Record<string, string[]> = { backlog: ["icons", "legend", "onboarding"], week: ["kerning"] };

export const Board = feature("motion-board", {
  state: { lists: { ...map(list(text())), first: START } },
  actions: {
    put: {
      input: { item: text(), column: text(), index: number() },
      run: (s, { item, column, index }) => {
        if (!CARDS[item] || !s.lists[column]) return;
        for (const [id] of COLUMNS) s.lists[id] = s.lists[id]!.filter((other) => other !== item);
        s.lists[column]!.splice(index, 0, item);
      },
    },
  },
  checks: { "no card is lost": (s) => COLUMNS.flatMap(([id]) => s.lists[id]!).length === Object.keys(CARDS).length },
  view: (s, a) => (
    <Columns
      id="plan"
      label="Plan"
      columns={COLUMNS.map(([id, label]) => ({ id, label, items: s.lists[id]!.map((card) => ({ id: card, label: CARDS[card]!.title })) }))}
      renderItem={({ id, label }) => <Ends start={<Stack direction="row" gap="xs" align="center"><Icon name="dots-six-vertical" size={12} color="muted" /><Text size="sm" weight="medium">{label}</Text></Stack>} end={<Text size="xs" weight="medium" color="accent">{CARDS[id]!.tag}</Text>} />}
      onMove={(to) => a.put(to)}
    />
  ),
});
