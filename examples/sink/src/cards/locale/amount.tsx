// An amount as each place types it. A character that doesn't belong isn't accepted.
import { Divider, feature, Input, Kbd, SegmentedControl, Stack, Surface, text, Text } from "doomed";
import { Column, Ends, Framed } from "../../components/parts";
import { formatNumber, isPartial, money, parseNumber, separators } from "../../numbers";

const CURRENCIES: Record<string, string> = { "en-US": "USD", "de-DE": "EUR", "fr-FR": "EUR", "hi-IN": "INR" };
const PLACES = Object.keys(CURRENCIES).map((value) => ({ value, label: value }));
const tidy = (typed: string, from: string, to: string) => { const value = parseNumber(typed, from); return value === undefined ? typed : formatNumber(value, to, { maximumFractionDigits: 2 }); };
const nameOf = (char: string) => (char.trim() ? char : "space");

export const Amount = feature("language-amount", {
  state: { place: text("de-DE"), typed: text("1.234,5"), refused: text("") },
  actions: {
    choose: { input: { place: text() }, run: (s, { place }) => { s.typed = tidy(s.typed, s.place, place); s.place = place; s.refused = ""; } },
    type: { input: { typed: text() }, run: (s, { typed }) => { if (isPartial(typed, s.place)) { s.typed = typed; s.refused = ""; } else s.refused = typed.slice(-1); } },
    finish: { run: (s) => { s.typed = tidy(s.typed, s.place, s.place); } },
  },
  view: (s, a) => {
    const value = parseNumber(s.typed, s.place);
    const currency = CURRENCIES[s.place]!;
    const { group, decimal } = separators(s.place);
    return (
      <Column maxWidth={270}>
        <Stack align="center"><SegmentedControl id="amount-place" label="Locale of the amount" options={PLACES} value={s.place} onChange={(place) => a.choose({ place })} /></Stack>
        <Stack gap="xs">
          <Text size="xs" weight="medium">Transfer amount</Text>
          <Framed end={<Surface border="none" padding="xs"><Text size="xs" mono color="muted">{currency}</Text></Surface>}><Input label="Transfer amount" variant="plain" width="fill" value={s.typed} onChange={(typed) => a.type({ typed })} onSubmit={() => a.finish()} onBlur={() => a.finish()} /></Framed>
        </Stack>
        {s.refused ? <Text size="xs" color="danger" role="alert">{`“${s.refused}” has no place in a ${s.place} number`}</Text> : <Stack direction="row" gap="xs" align="center"><Text size="xs" color="muted">Groups</Text><Kbd>{nameOf(group)}</Kbd><Text size="xs" color="muted">Decimal</Text><Kbd>{nameOf(decimal)}</Kbd></Stack>}
        <Divider />
        <Ends start={<Text size="sm" mono weight="medium">{value === undefined ? "—" : String(value)}</Text>} end={<Text size="xs" color="muted" role="status">{value === undefined ? "Keep typing" : money(value, s.place, currency)}</Text>} />
      </Column>
    );
  },
});
