// Days to add to a date.
import { feature, number, RepeatPress, Stack, Text } from "doomed";
import { addDays, formatDate } from "../../dates";

const ARRIVAL = "2026-10-03";
const short = (iso: string) => formatDate(iso, "en-GB", { weekday: "short", day: "numeric", month: "short" });

export const Nights = feature("language-nights", {
  state: { days: number(30) },
  actions: { set: { input: { days: number() }, run: (s, { days }) => { s.days = Math.max(1, Math.min(90, days)); } } },
  checks: { "at most 90 days": (s) => s.days >= 1 && s.days <= 90 },
  view: ({ days }, a) => (
    <Stack gap="md" align="center">
      <Text size="sm">Days in the Schengen area</Text>
      <Stack
        direction="row"
        gap="md"
        align="center"
        label="Schengen days"
        onKey={(e) => {
          const to = { ArrowUp: days + 1, ArrowDown: days - 1, PageUp: days + 7, PageDown: days - 7, Home: 1, End: 90 }[e.key];
          if (to === undefined) return;
          a.set({ days: to });
          return true;
        }}
      >
        <RepeatPress id="days-less" label="One day fewer" icon="minus" variant="default" radius="full" disabled={days === 1} onStep={() => a.set({ days: days - 1 })} />
        <Text size="xl" serif role="status">{String(days)}</Text>
        <RepeatPress id="days-more" label="One day more" icon="plus" variant="default" radius="full" disabled={days === 90} onStep={() => a.set({ days: days + 1 })} />
      </Stack>
      <Text size="sm">{`In ${short(ARRIVAL)} → out ${short(addDays(ARRIVAL, days))}`}</Text>
    </Stack>
  ),
});
