// A song to scrub. The playhead snaps to where a part starts.
import { type Drawing, feature, flag, hsvToRgb, Kbd, number, Pad, Stack, Surface, Text } from "doomed";
import { Ends } from "../../components/parts";

const PARTS = [{ at: 0, label: "Intro", hue: 215 }, { at: 9.5, label: "Verse", hue: 178 }, { at: 24, label: "Chorus", hue: 38 }, { at: 38.5, label: "Bridge", hue: 140 }, { at: 52, label: "Outro", hue: 10 }];
const SONG = 60;
const VIEW = { width: 640, height: 112 };
const clock = (time: number) => `${Math.floor(time / 60)}:${(time % 60).toFixed(1).padStart(4, "0")}`;
const partAt = (time: number) => PARTS.findLast(({ at }) => at <= time)!;
const x = (time: number) => (time / SONG) * VIEW.width;
const color = (hue: number) => hsvToRgb({ h: hue, s: 0.45, v: 0.9 });

/** Quiet at the start, loud in the chorus, and it fades at the end. */
const BARS = Array.from({ length: 120 }, (_, i) => {
  const time = ((i + 0.5) / 120) * SONG;
  const { label, hue } = partAt(time);
  const energy = { Intro: 0.32, Verse: 0.56, Chorus: 0.9, Bridge: 0.48, Outro: 0.5 - (time - 52) / 20 }[label]!;
  const noise = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
  return { time, color: color(hue), size: Math.max(0.08, energy * (0.55 + 0.45 * noise) * (0.72 + 0.28 * Math.sin(i * 0.9))) };
});

export const TimelineDemo = feature("drag-timeline", {
  state: { time: number(17) },
  actions: {
    seek: { input: { to: number(), free: flag() }, run: (s, { to, free }) => { const time = Math.max(0, Math.min(SONG, Math.round(to * 10) / 10)); s.time = (!free && PARTS.find(({ at }) => Math.abs(at - time) <= 1.5)?.at) || time; } },
    /** With a key, it stops at the start of a part when it would go past it. */
    step: { input: { by: number(), free: flag() }, run: (s, { by, free }) => { const to = Math.max(0, Math.min(SONG, Math.round((s.time + by) * 10) / 10)); const stop = free ? undefined : PARTS.find(({ at }) => (at > s.time && at < to) || (at < s.time && at > to)); s.time = stop ? stop.at : to; } },
  },
  checks: { "it's in the song": (s) => s.time >= 0 && s.time <= SONG },
  view: (s, a) => {
    const part = partAt(s.time);
    const exact = part.at === s.time;
    const shapes: Drawing[] = [
      ...PARTS.flatMap(({ at, label, hue }, i): Drawing[] => [{ box: true, x: x(at) + 1, y: 0, width: x((PARTS[i + 1]?.at ?? SONG) - at) - 2, height: 20, radius: 5, color: color(hue), alpha: exact && label === part.label ? 1 : 0.28 }, { x: x(at) + 8, y: 2, text: label, size: "xs", bold: true, color: exact && label === part.label ? 0x15110d : color(hue) }, { box: true, x: x(at) + 1, y: 0, width: 2, height: 20, radius: 1, color: color(hue) }]),
      ...BARS.map(({ time, color, size }, i): Drawing => ({ box: true, x: (i + 0.18) * (VIEW.width / 120), y: 60 - size * 30, width: 3.4, height: size * 60, radius: 1.5, color, alpha: time <= s.time ? 1 : 0.32 })),
      { box: true, x: x(s.time) - 1, y: 22, width: 2, height: 74, radius: 1, color: "text" },
      { circle: true, x: Math.max(6, Math.min(VIEW.width - 6, x(s.time))), y: 26, radius: 6, color: "text" },
      ...["0:00", "0:15", "0:30", "0:45", "1:00"].map((text, i): Drawing => ({ x: (i / 4) * VIEW.width, y: 96, text, size: "xs", mono: true, align: i === 0 ? "start" : i === 4 ? "end" : "center", color: "muted" })),
    ];
    return (
      <Stack gap="sm">
        <Ends
          start={<Stack direction="row" gap="sm" align="center"><Surface color="surface" padding="xs"><Stack direction="row" gap="sm" align="center"><Text size="lg" mono color="accent">{clock(s.time)}</Text><Text size="xs" mono color="muted">/ 1:00.0</Text></Stack></Surface><Text size="sm" color={exact ? "accent" : "muted"} role="status">{exact ? part.label : `In ${part.label}`}</Text></Stack>}
          end={<Stack direction="row" gap="xs" align="center"><Text size="xs" color="muted">Glasshouse · demo 3</Text><Kbd>⌘</Kbd><Text size="xs" color="muted">scrubs freely</Text></Stack>}
        />
        <Pad
          id="playhead"
          label={`Playhead, ${clock(s.time)}, ${part.label}`}
          {...VIEW}
          value={{ min: 0, max: SONG, now: s.time }}
          shapes={shapes}
          onStart={(at) => a.seek({ to: (at.x / VIEW.width) * SONG, free: at.mod })}
          onMove={(at) => a.seek({ to: (at.x / VIEW.width) * SONG, free: at.mod })}
          onKey={(e) => {
            const by = { ArrowLeft: -0.1, ArrowDown: -0.1, ArrowRight: 0.1, ArrowUp: 0.1, PageDown: -5, PageUp: 5, Home: -SONG, End: SONG }[e.key];
            if (!by) return;
            a.step({ by: e.shift && Math.abs(by) < 1 ? by * 50 : by, free: e.mod || Math.abs(by) === SONG });
            return true;
          }}
        />
      </Stack>
    );
  },
});
