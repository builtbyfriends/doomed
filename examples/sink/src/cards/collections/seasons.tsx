// The seasons of a podcast. One is open at a time.
import { Accordion, feature, Stack, Text } from "doomed";
import { Column, Ends } from "../../components/parts";

const SEASONS = [
  { id: "s3", title: "Season 3", detail: "2026 · 8 episodes", episodes: [["Night Market Recipes", "38 min"], ["The Ferry Strike", "44 min"]] },
  { id: "s2", title: "Season 2", detail: "2025 · 10 episodes", episodes: [["Ice Road Choir", "51 min"], ["Shortwave Hobbyists", "36 min"]] },
  { id: "s1", title: "Season 1", detail: "2024 · 6 episodes", episodes: [["Pilot: Slack Water", "29 min"], ["The Eel Fishers", "42 min"]] },
];

export const Seasons = feature("collections-seasons", {
  state: {},
  actions: {},
  view: () => (
    <Column maxWidth={276} gap="sm">
      <Text size="sm" color="muted">Low Tide Radio</Text>
      <Accordion
        id="seasons"
        defaultExpanded={["s3"]}
        items={SEASONS.map(({ episodes, ...season }) => ({
          ...season,
          content: <Stack gap="xs">{episodes.map(([title, length]) => <Ends key={title} start={<Text size="xs">{title!}</Text>} end={<Text size="xs" color="muted">{length!}</Text>} />)}</Stack>,
        }))}
      />
    </Column>
  ),
});
