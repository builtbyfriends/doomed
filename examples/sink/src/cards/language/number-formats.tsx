// One amount in five places. The arrows go around.
import { feature, Press, Stack, Text, text } from "doomed";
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
          <Text size="lg" weight="bold" role="status">{money(1234567.89, place.id, place.currency)}</Text>
          <Text size="sm" color="muted">{place.rule}</Text>
        </Stack>
        <Stack direction="row" gap="xs" roving="horizontal" active={`place-${s.place}`} label="Number format" a11y={{ role: "radiogroup" }}>
          {PLACES.map(({ id, label, name }, i) => (
            <Press key={id} id={`place-${id}`} label={name} compact variant={id === s.place ? "solid" : "outline"} a11y={{ role: "radio", checked: id === s.place }} onPress={() => a.choose({ place: id })} onKey={(e) => { const by = { ArrowRight: 1, ArrowLeft: 4 }[e.key]; if (!by) return; a.choose({ place: PLACES[(i + by) % 5]!.id }); return true; }}>
              <Text size="sm" weight="medium">{label}</Text>
            </Press>
          ))}
        </Stack>
      </Stack>
    );
  },
});
