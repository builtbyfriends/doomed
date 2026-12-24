// Two months to choose a stay in: first the check-in, then the check-out.
import { feature, number, Pad, Stack, text, Text } from "doomed";
import { dayParts, monthShapes, type MonthPlace } from "../../components/month";
import { Tool } from "../../components/parts";
import { addDays, daysBetween, formatDate, formatRange, monthsLater } from "../../dates";

const VIEW = { width: 440, height: 176 };
const months = (month: string): MonthPlace[] => [0, 1].map((i) => ({ month: monthsLater(month, i), locale: "en-GB", first: 0, x: i * 230, y: 0, cell: 30, row: 26 }));

export const Stay = feature("language-stay", {
  state: { from: text("2026-11-12"), to: text("2026-11-16"), at: text("2026-11-12"), month: text("2026-11-01"), hovered: text("") },
  actions: {
    pick: {
      input: { day: text() },
      run: (s, { day }) => {
        s.at = day;
        if (s.from && !s.to && day !== s.from) [s.from, s.to] = day < s.from ? [day, s.from] : [s.from, day];
        else[s.from, s.to] = [day, ""];
      },
    },
    move: { input: { days: number() }, run: (s, { days }) => { s.at = addDays(s.at, days); if (s.at < s.month) s.month = monthsLater(s.month, -1); else if (s.at >= monthsLater(s.month, 2)) s.month = monthsLater(s.month, 1); } },
    /** Between the two presses, the stay up to the day under the pointer. */
    hover: { input: { day: text() }, run: (s, { day }) => { s.hovered = day; } },
    turn: { input: { by: number() }, run: (s, { by }) => { s.month = monthsLater(s.month, by); s.at = s.month; } },
  },
  checks: { "it ends after it starts": (s) => !s.to || s.from < s.to },
  view: (s, a) => {
    const nights = s.to ? daysBetween(s.from, s.to) : 0;
    const end = s.to || (s.hovered > s.from ? s.hovered : "");
    const shapes = months(s.month).flatMap((place) =>
      monthShapes(place, (day, outside) => {
        if (outside) return;
        if (day === s.from || day === s.to) return { fill: "accent", color: "onAccent", bold: true, ring: false };
        return { fill: day > s.from && day < end ? "control" : undefined, ring: day === s.hovered };
      }),
    );
    const name = (i: number) => formatDate(monthsLater(s.month, i), "en-GB", { month: "long", year: "numeric" });
    return (
      <Stack direction="row" gap="md" align="start">
        <Stack gap="xs">
          <Stack direction="row" gap="xs" align="center" start={<Tool icon="caret-left" label="Previous month" onPress={() => a.turn({ by: -1 })} />} end={<Tool icon="caret-right" label="Next month" onPress={() => a.turn({ by: 1 })} />}>
            <Stack width="fill"><Text size="sm" weight="bold" align="center">{`${name(0)} – ${name(1)}`}</Text></Stack>
          </Stack>
          <Pad
            id="stay-days"
            label="Dates of the stay"
            {...VIEW}
            shapes={shapes}
            parts={months(s.month).flatMap(dayParts).map((part) => ({ ...part, label: formatDate(part.id, "en-GB", { weekday: "long", day: "numeric", month: "long" }), a11y: { role: "option", selected: part.id === s.from || part.id === s.to } }))}
            partsRole="listbox"
            activePart={s.at}
            onPartPress={(day) => a.pick({ day })}
            onHover={(at) => { const day = at?.part ?? ""; if (day !== s.hovered) a.hover({ day }); }}
            onKey={(e) => {
              const days = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
              if (days) a.move({ days });
              else if (e.key === "PageUp" || e.key === "PageDown") a.turn({ by: e.key === "PageUp" ? -1 : 1 });
              else return;
              return true;
            }}
          />
        </Stack>
        <Stack gap="xs">
          <Text size="sm" color="muted">Alfama, Lisbon</Text>
          <Stack direction="row" gap="xs" align="center"><Text size="xl" serif>{String(nights)}</Text><Text size="md">{nights === 1 ? "night" : "nights"}</Text></Stack>
          <Text size="sm" role="status">{s.to ? formatRange(s.from, s.to, "en-GB", { day: "numeric", month: "short", year: "numeric" }) : "Pick check-in, then check-out"}</Text>
        </Stack>
      </Stack>
    );
  },
});
