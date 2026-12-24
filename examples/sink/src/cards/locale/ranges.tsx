// Quick ranges of dates, for each place's own week.
import { Canvas, feature, number, Press, SegmentedControl, Stack, text, Text } from "doomed";
import { monthShapes } from "../../components/month";
import { Column } from "../../components/parts";
import { addDays, daysBetween, endOfMonth, firstDayOf, formatDate, formatRange, isoOf, monthsLater, startOfWeek } from "../../dates";

const PLACES = ["en-US", "en-GB", "ar-EG"].map((value) => ({ value, label: value }));
const week = (day: string, first: number): [string, string] => { const start = startOfWeek(day, first); return [start, addDays(start, 6)]; };
const PRESETS: Record<string, (today: string, first: number) => [string, string]> = {
  "This week": (today, first) => [today, week(today, first)[1]],
  "Next week": (today, first) => week(addDays(today, 7), first),
  "This month": (today) => [today, endOfMonth(today)],
  "Next month": (today) => [monthsLater(today, 1), endOfMonth(monthsLater(today, 1))],
  "A year out": (today, first) => week(addDays(today, 365), first),
};

export const Ranges = feature("language-ranges", {
  state: { place: text("en-GB"), preset: text("Next week"), now: number(0) },
  actions: {
    choosePlace: { input: { place: text() }, run: (s, { place }) => { s.place = place; } },
    choose: { input: { preset: text() }, run: (s, { preset }) => { s.preset = preset; } },
  },
  timers: { today: { every: (s) => (s.now ? 60_000 : 1), run: (s, { now }) => { s.now = now; } } },
  view: (s, a) => {
    const first = firstDayOf(s.place);
    const rtl = s.place.startsWith("ar");
    const today = isoOf(s.now);
    const [start, end] = PRESETS[s.preset]!(today, first);
    const shapes = monthShapes({ month: start, locale: s.place, first, x: 0, y: 0, cell: 38, row: 30, six: true, rtl }, (day, outside) => {
      if (day === start || day === end) return { fill: "accent", round: true, color: "onAccent", bold: true };
      const inside = day > start && day < end;
      return { fill: inside ? "surfaceHigh" : undefined, ring: day === today, color: outside && !inside ? "muted" : "text" };
    });
    const facts = [`${daysBetween(start, end) + 1} days`, start.slice(0, 7) === end.slice(0, 7) ? formatDate(start, s.place, { month: "long" }) : "Across two months", start === today ? "From today" : ""];
    return (
      <Column maxWidth={266} gap="md">
        <SegmentedControl id="range-place" label="Locale of the range" options={PLACES} value={s.place} onChange={(place) => a.choosePlace({ place })} />
        <Stack direction="row" gap="xs" label="Out of office">
          {Object.keys(PRESETS).map((preset) => <Press key={preset} label={preset} compact radius="full" variant={preset === s.preset ? "solid" : "outline"} a11y={{ checked: preset === s.preset }} onPress={() => a.choose({ preset })}><Text size="xs">{preset}</Text></Press>)}
        </Stack>
        <Stack gap="none">
          <Text size="md" weight="bold" align={rtl ? "end" : "start"} role="status">{s.now ? formatRange(start, end, s.place, { weekday: "short", day: "numeric", month: "short" }) : " "}</Text>
          <Text size="xs" color="muted">{s.now ? facts.filter(Boolean).join(" · ") : " "}</Text>
        </Stack>
        <Canvas plain label={s.now ? formatDate(start, "en-GB", { month: "long", year: "numeric" }) : ""} width={266} height={202} shapes={s.now ? shapes : []} />
      </Column>
    );
  },
});
