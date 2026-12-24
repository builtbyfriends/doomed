// A year of film frames. Only the ones in sight are drawn.
import { feature, IconButton, number, Pad, Press, projectDistance, Stack, Text, type Drawing, type KeyEvent } from "doomed";
import { Labeled } from "../../components/parts";
import { colors } from "../../colors";

const FRAME = 66;
const DAYS = 365;
const LATEST = 306;
const VIEW = { width: 640, height: 138 };
const END = DAYS * FRAME - VIEW.width;
const clamp = (x: number) => Math.max(0, Math.min(END, x));
const HOME = clamp((LATEST + 0.5) * FRAME - VIEW.width / 2);
const dates = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** Always the same number from 0 to 1 for a day. */
const noise = (day: number, seed: number) => {
  const wave = Math.sin(day * 12.9898 + seed * 78.233) * 43758.5453;
  return wave - Math.floor(wave);
};
const SKIES = [0xa9cdf0, 0xb7d6ee, 0x9cc3e8, 0xf2b98c, 0xeda27f];
const GROUNDS = [[0x5d7fa8, 0x6f8fb3], [0x4f9a5c, 0x6aab54], [0xb9973a, 0xc7a648], [0xa85a32, 0xb96a3a]];

/** A small landscape in the colors of the season. */
function frame(day: number, x: number): Drawing[] {
  const width = FRAME - 8;
  const blank = day > LATEST;
  const label: Drawing[] = [
    { x: x + 4, y: 14, text: String(day + 1), size: "xs", mono: true, color: blank ? 0x7a7067 : 0xf98942 },
    { x: x + 4, y: 108, text: dates.format(Date.UTC(2026, 0, day + 1)), size: "xs", mono: true, color: blank ? 0x7a7067 : colors.film, bold: day === LATEST },
  ];
  if (blank) return [...label, { box: true, x: x + 4, y: 34, width, height: 70, radius: 4, color: 0x28231e, border: 0x3a332d }];
  const horizon = 36 + noise(day, 5) * 16;
  const grounds = GROUNDS[Math.floor(((day + 20) % 365) / 91.25)]!;
  return [
    ...label,
    { box: true, x: x + 4, y: 34, width, height: 70, radius: 4, color: SKIES[Math.floor(noise(day, 2) * SKIES.length)]!, gradient: { to: 0xfff0d8 } },
    ...(noise(day, 6) > 0.4 ? [{ circle: true as const, x: x + 14 + noise(day, 7) * (width - 20), y: 34 + horizon - 9, radius: 4, color: 0xfff3cf }] : []),
    { box: true, x: x + 4, y: 34 + horizon, width, height: 70 - horizon, radius: 4, color: grounds[Math.floor(noise(day, 1) * 2)]! },
    ...(day === LATEST ? [{ points: [x + 4, 34, x + 4 + width, 34, x + 4 + width, 104, x + 4, 104, x + 4, 34], stroke: 2, color: "accent" as const }] : []),
  ];
}

export const FilmStrip = feature("studio-film", {
  state: { at: number(HOME), to: number(HOME), grab: number(0), day: number(LATEST) },
  actions: {
    grab: { input: { x: number() }, run: (s, { x }) => { s.grab = x; s.to = s.at; } },
    drag: { input: { x: number() }, run: (s, { x }) => { s.at = s.to = clamp(s.at + s.grab - x); s.grab = x; } },
    /** It rolls on with the speed of the pointer. */
    drop: { input: { vx: number() }, run: (s, { vx }) => { s.to = clamp(s.at - projectDistance(vx)); } },
    roll: { input: { by: number() }, run: (s, { by }) => { s.to = clamp(s.to + by); } },
    /** The frame with the focus. It rolls as far as it takes to show all of it. */
    look: { input: { day: number() }, run: (s, { day }) => { s.day = Math.max(0, Math.min(DAYS - 1, day)); s.to = Math.max((s.day + 1) * FRAME - VIEW.width, Math.min(s.day * FRAME, s.to)); } },
    pickDay: { input: { day: number() }, run: (s, { day }) => { s.day = day; } },
    /** A wheel rolls the strip without a glide. */
    wheel: { input: { by: number() }, run: (s, { by }) => { s.at = s.to = clamp(s.at + by); } },
    latest: { run: (s) => { s.to = HOME; s.day = LATEST; } },
  },
  timers: {
    glide: { every: (s) => (s.at === s.to ? null : "frame"), run: (s) => { s.at = Math.abs(s.to - s.at) < 0.5 ? s.to : s.at + (s.to - s.at) * 0.14; } },
  },
  checks: { "it stays in the year": (s) => s.at >= 0 && s.at <= END },
  view: (s, a) => {
    const first = Math.floor(s.at / FRAME);
    const days = Array.from({ length: Math.min(DAYS - first, Math.ceil(VIEW.width / FRAME) + 1) }, (_, i) => first + i);
    const holes: Drawing[] = Array.from({ length: Math.ceil(VIEW.width / 16) + 2 }, (_, i) => i * 16 - (s.at % 16)).flatMap((x) => [
      { box: true, x, y: 5, width: 8, height: 5, radius: 1.5, color: colors.film },
      { box: true, x, y: 128, width: 8, height: 5, radius: 1.5, color: colors.film },
    ]);
    const page = VIEW.width * 0.8;
    // A frame that was dragged out of sight can't have the focus.
    const day = Math.max(days[0]!, Math.min(days.at(-1)!, s.day));
    const steps: Record<string, number> = { ArrowRight: s.day + 1, ArrowLeft: s.day - 1, PageDown: s.day + 9, PageUp: s.day - 9, Home: 0, End: DAYS - 1 };
    const onKey = (e: KeyEvent) => {
      if (steps[e.key] === undefined) return;
      a.look({ day: steps[e.key]! });
      return true;
    };
    return (
      <Stack gap="xs">
        <Stack
          direction="row"
          align="center"
          start={<Stack direction="row" gap="sm" align="center"><Labeled icon="film-strip-fill" weight="medium">One frame a day</Labeled><Text size="xs" mono color="muted"><Text color="accent">{String(days.length)}</Text>{` of ${DAYS} rendered`}</Text></Stack>}
          end={
            <Stack direction="row" gap="xs" align="center">
              <IconButton id="film-back" icon="caret-left" label="Earlier frames" variant="outline" onPress={() => a.roll({ by: -page })} />
              <Press label="Latest" compact variant="outline" onPress={() => a.latest()} />
              <IconButton id="film-next" icon="caret-right" label="Later frames" variant="outline" onPress={() => a.roll({ by: page })} />
            </Stack>
          }
        />
        <Pad
          id="film"
          label={`Frames from ${dates.format(Date.UTC(2026, 0, Math.round(s.to / FRAME) + 1))}`}
          framed
          {...VIEW}
          shapes={[{ box: true, x: 0, y: 0, ...VIEW, radius: 10, color: 0x1a1511 }, ...holes, ...days.flatMap((day) => frame(day, day * FRAME - s.at))]}
          parts={days.map((each) => ({ id: String(each), label: `${dates.format(Date.UTC(2026, 0, each + 1))}${each > LATEST ? ", no photo yet" : ""}`, x: each * FRAME - s.at, y: 12, width: FRAME, height: 114, radius: "sm", a11y: { role: "option", selected: each === day } }))}
          partsRole="listbox"
          activePart={String(day)}
          onPartFocus={(part, from) => { if (from === "pointer") a.pickDay({ day: Number(part) }); }}
          onWheel={({ dx, dy }) => a.wheel({ by: -(dx || dy) })}
          onStart={({ x }) => a.grab({ x })}
          onMove={({ x }) => a.drag({ x })}
          onEnd={({ vx }) => a.drop({ vx })}
          onKey={onKey}
        />
      </Stack>
    );
  },
});
