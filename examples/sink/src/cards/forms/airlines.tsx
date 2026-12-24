// Up to four airlines, found by typing.
import { Combobox, feature, list, Stack, Surface, Text, text } from "doomed";
import { Action, Column, Ends } from "../../components/parts";

const AIRLINES = [
  { value: "aer-lingus", label: "Aer Lingus" },
  { value: "air-nz", label: "Air New Zealand" },
  { value: "alaska", label: "Alaska Airlines" },
  { value: "emirates", label: "Emirates" },
  { value: "finnair", label: "Finnair" },
  { value: "klm", label: "KLM" },
  { value: "qantas", label: "Qantas" },
  { value: "singapore", label: "Singapore Airlines" },
  { value: "turkish", label: "Turkish Airlines" },
];
const LIMIT = 4;

export const Airlines = feature("forms-airlines", {
  state: { chosen: { ...list(text()), first: ["finnair", "qantas"] } },
  actions: {
    add: { input: { airline: text() }, run: (s, { airline }) => { if (s.chosen.length < LIMIT && !s.chosen.includes(airline)) s.chosen.push(airline); } },
    remove: { input: { airline: text() }, run: (s, { airline }) => { s.chosen = s.chosen.filter((id) => id !== airline); } },
  },
  checks: { "four at most": (s) => s.chosen.length <= LIMIT },
  view: (s, a) => (
    <Column maxWidth={270}>
      <Ends start={<Text size="sm" weight="medium">Preferred airlines</Text>} end={<Text size="xs" color="muted" role="status">{`${s.chosen.length} of ${LIMIT}`}</Text>} />
      <Surface radius="sm" padding="xs">
        <Stack gap="none">
          <Stack direction="row" gap="xs">
            {s.chosen.map((id) => {
              const { label } = AIRLINES.find(({ value }) => value === id)!;
              return <Action key={id} compact pill variant="default" label={`Remove ${label}`} says={`${label}  ×`} onPress={() => a.remove({ airline: id })} />;
            })}
          </Stack>
          <Combobox variant="plain" key={s.chosen.join()} id="airlines" label="Airline" placeholder={s.chosen.length >= LIMIT ? "Four is the limit" : "Add an airline"} disabled={s.chosen.length >= LIMIT} options={AIRLINES.filter(({ value }) => !s.chosen.includes(value))} onChange={(airline) => a.add({ airline })} />
        </Stack>
      </Surface>
      <Text size="xs" color="muted">Their fares show first in results.</Text>
    </Column>
  ),
});
