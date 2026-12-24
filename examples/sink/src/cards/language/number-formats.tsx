// One amount in five places. The arrows go around.
import { feature, SegmentedControl, Stack, Text, text } from "doomed";
import { money } from "../../numbers";

const PLACES = [
  { id: "en-US", label: "US", name: "United States", currency: "USD", rule: "Commas, then a point" },
  { id: "de-DE", label: "DE", name: "Germany", currency: "EUR", rule: "Points, then a comma" },
  { id: "fr-FR", label: "FR", name: "France", currency: "EUR", rule: "Thin spaces, then a comma" },
  { id: "en-IN", label: "IN", name: "India", currency: "INR", rule: "Lakh and crore grouping" },
  { id: "de-CH", label: "CH", name: "Switzerland", currency: "CHF", rule: "Apostrophes, then a point" },
];

export const NumberFormats = feature("language-number-format", {
  state: { place: text("en-US") },
  actions: { choose: { input: { place: text() }, run: (s, { place }) => { s.place = place; } } },
  view: (s, a) => {
    const place = PLACES.find(({ id }) => id === s.place)!;
    return (
      <Stack gap="md" align="center">
        <Stack gap="none" align="center">
          <Text size="xl" serif role="status">{money(1234567.89, place.id, place.currency)}</Text>
          <Text size="sm" color="muted">{place.rule}</Text>
        </Stack>
        <SegmentedControl id="number-place" label="Number format" value={place.id} options={PLACES.map(({ id, label }) => ({ value: id, label }))} onChange={(id) => a.choose({ place: id })} />
      </Stack>
    );
  },
});
