// A price with a small currency and small decimals, wherever a place puts them.
import { Divider, feature, SegmentedControl, Stack, Surface, text, Text } from "doomed";
import { Column } from "../../components/parts";

const PRICES: Record<string, { currency: string; night: number; low: number; high: number }> = {
  "en-US": { currency: "USD", night: 1249.99, low: 120, high: 340 },
  "de-DE": { currency: "EUR", night: 1149.5, low: 110, high: 315 },
  "ja-JP": { currency: "JPY", night: 186400, low: 17900, high: 50800 },
  "hi-IN": { currency: "INR", night: 104250, low: 9990, high: 28400 },
};

export const Price = feature("language-price", {
  state: { place: text("en-US") },
  actions: { choose: { input: { place: text() }, run: (s, { place }) => { s.place = place; } } },
  view: (s, a) => {
    const { currency, night, low, high } = PRICES[s.place]!;
    const parts = new Intl.NumberFormat(s.place, { style: "currency", currency }).formatToParts(night);
    const decimal = parts.findIndex(({ type }) => type === "decimal");
    const small = (i: number) => parts[i]!.type === "currency" || (decimal >= 0 && i >= decimal);
    // Next to each other, parts of one size are one text.
    const runs = parts.reduce<{ text: string; small: boolean }[]>((out, { value }, i) => { if (out.at(-1)?.small === small(i)) out.at(-1)!.text += value; else out.push({ text: value, small: small(i) }); return out; }, []);
    const range = new Intl.NumberFormat(s.place, { style: "currency", currency, maximumFractionDigits: 0 }).formatRange(low, high);
    return (
      <Column maxWidth={270} >
        <Stack align="center"><SegmentedControl id="price-place" label="Locale of the price" options={Object.keys(PRICES).map((value) => ({ value, label: value }))} value={s.place} onChange={(place) => a.choose({ place })} /></Stack>
        <Surface padding="md" border="none" shadow="md">
          <Stack gap="xs">
            <Text size="xs" color="muted">Ocean suite</Text>
            <Stack direction="row" gap="none" align="end">
              {runs.map((run, i) => <Text key={i} size={run.small ? "md" : "xl"} weight="bold">{run.text}</Text>)}
              <Text size="sm" color="muted">{"\u00a0/ night"}</Text>
            </Stack>
            <Divider />
            <Text size="xs" color="muted">{"Other rooms "}<Text weight="medium" color="text">{range}</Text></Text>
          </Stack>
        </Surface>
      </Column>
    );
  },
});
