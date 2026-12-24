// Two months to choose a stay in: first the check-in, then the check-out.
import { feature, number, Pad, Stack, text, Text } from "doomed";
import { dayAt, monthShapes, type MonthPlace } from "../../components/month";
import { Tool } from "../../components/parts";
import { addDays, daysBetween, formatDate, formatRange, monthsLater } from "../../dates";

const VIEW = { width: 440, height: 176 };
const months = (month: string): MonthPlace[] => [0, 1].map((i) => ({ month: monthsLater(month, i), locale: "en-GB", first: 0, x: i * 230, y: 0, cell: 30, row: 26 }));

export const Stay = feature("language-stay", {
  state: { from: text("2026-11-12"), to: text("2026-11-16"), at: text("2026-11-12"), month: text("2026-11-01") },
  actions: {
    pick: {
      input: { day: text() },
      run: (s, { day }) => {
        s.at = day;
        if (s.from && !s.to && day !== s.from) [s.from, s.to] = day < s.from ? [day, s.from] : [s.from, day];
        else [s.from, s.to] = [day, ""];
      },
    },
    move: { input: { days: number() }, run: (s, { days }) => { s.at = addDays(s.at, days); if (s.at < s.month) s.month = monthsLater(s.month, -1); else if (s.at >= monthsLater(s.month, 2)) s.month = monthsLater(s.month, 1); } },
    turn: { input: { by: number() }, run: (s, { by }) => { s.month = monthsLater(s.month, by); s.at = s.month; } },
  },
  checks: { "it ends after it starts": (s) => !s.to || s.from < s.to },
  view: (s, a) => {
    const nights = s.to ? daysBetween(s.from, s.to) : 0;
    const shapes = months(s.month).flatMap((place) =>
      monthShapes(place, (day, outside) => {
        if (outside) return;
        if (day === s.from || day === s.to) return { fill: "accent", round: true, color: "onAccent", bold: true, ring: false };
        return { fill: s.to && day > s.from && day < s.to ? "control" : undefined, ring: day === s.at };
      }),
    );
    const name = (i: number) => formatDate(monthsLater(s.month, i), "en-GB", { month: "long", year: "numeric" });
    return (
      <Stack direction="row" gap="md" align="center">
        <Stack gap="xs">
          <Stack direction="row" gap="xs" align="center" start={<Tool icon="caret-left" label="Previous month" onPress={() => a.turn({ by: -1 })} />} end={<Tool icon="caret-right" label="Next month" onPress={() => a.turn({ by: 1 })} />}>
            <Stack width="fill"><Text size="sm" weight="bold" align="center">{`${name(0)} – ${name(1)}`}</Text></Stack>
          </Stack>
          <Pad
            id="stay-days"
            label={`Dates of the stay, ${formatDate(s.at, "en-GB", { weekday: "long", day: "numeric", month: "long" })}`}
            {...VIEW}
            shapes={shapes}
            onEnd={(at) => { const day = months(s.month).map((place) => dayAt(place, at.x, at.y)).find(Boolean); if (day) a.pick({ day }); }}
            onKey={(e) => {
              const days = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
              if (days) a.move({ days });
              else if (e.key === "Enter" || e.key === " ") a.pick({ day: s.at });
              else if (e.key === "PageUp" || e.key === "PageDown") a.turn({ by: e.key === "PageUp" ? -1 : 1 });
              else return;
              return true;
            }}
          />
        </Stack>
        <Stack width="fill" gap="xs">
          <Text size="sm" color="muted">Alfama, Lisbon</Text>
          <Text size="xl" weight="bold">{`${nights} ${nights === 1 ? "night" : "nights"}`}</Text>
          <Text size="sm" role="status">{s.to ? formatRange(s.from, s.to, "en-GB", { day: "numeric", month: "short", year: "numeric" }) : "Pick check-in, then check-out"}</Text>
        </Stack>
      </Stack>
    );
  },
});
