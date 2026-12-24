// Several choices in one list, with a count that follows them.
import { feature, list, Select, Stack, Text, text } from "doomed";
import { Column } from "../../components/parts";

const AMENITIES = [
  { value: "breakfast", label: "Breakfast included", share: 0.58 },
  { value: "pool", label: "Pool", share: 0.34 },
  { value: "gym", label: "Gym", share: 0.61 },
  { value: "pets", label: "Pets welcome", share: 0.27 },
  { value: "shuttle", label: "Airport shuttle", share: 0.22 },
];

export const Amenities = feature("forms-amenities", {
  state: { chosen: { ...list(text()), first: ["breakfast", "pool"] } },
  actions: { set: { input: { to: list(text()) }, run: (s, { to }) => { s.chosen = to; } } },
  view: (s, a) => (
    <Column maxWidth={280}>
      <Text size="sm" weight="medium">Hotel amenities</Text>
      <Select id="amenities" multiple label="Hotel amenities" placeholder="Any amenities" options={AMENITIES} values={s.chosen} onValuesChange={(to) => a.set({ to })} />
      <Stack direction="row" gap="sm" align="center">
        <Text size="lg" serif role="status">{`${Math.round(AMENITIES.reduce((stays, { value, share }) => (s.chosen.includes(value) ? stays * share : stays), 640))}`}</Text>
        <Text size="sm" color="muted">stays in Kyoto match</Text>
      </Stack>
    </Column>
  ),
});
