// Album covers that slide under the pointer.
import { type Drawing, feature, number, Pad, projectDistance, Stack } from "doomed";
import { coverShapes } from "../../components/Cover";
import { Ends, Tool, TwoLines } from "../../components/parts";

const RELEASES = [["Soft Machinery", "Lumen Ward", 200], ["Blue Hour Club", "Okra & Lime", 245], ["Northern Rooms", "Saga Holm", 165], ["Midnight Bakery", "The Pastry Saints", 40], ["Concrete Garden", "Juno Vale", 120], ["Heat Haze", "Marisol", 18], ["Second Summer", "Ferris Day", 85], ["Dial Tone Love", "Pip Arroyo", 350]] as const;
const STEP = 122;
const VIEW = { width: 640, height: 146 };
const END = RELEASES.length * STEP - 14 - VIEW.width;
const clamp = (x: number) => Math.max(0, Math.min(END, x));
/** It stops with a cover at the start, or at the end of the list. */
const snap = (x: number) => clamp(Math.round(x / STEP) * STEP);

export const NewReleases = feature("collections-new-releases", {
  state: { at: number(0), to: number(0), grab: number(0) },
  actions: {
    grab: { input: { x: number() }, run: (s, { x }) => { s.grab = x; s.to = s.at; } },
    drag: { input: { x: number() }, run: (s, { x }) => { s.at = s.to = clamp(s.at + s.grab - x); s.grab = x; } },
    drop: { input: { vx: number() }, run: (s, { vx }) => { s.to = snap(s.at - projectDistance(vx)); } },
    step: { input: { by: number() }, run: (s, { by }) => { s.to = snap(s.to + by * STEP); } },
  },
  timers: { glide: { every: (s) => (s.at === s.to ? null : "frame"), run: (s) => { s.at = Math.abs(s.to - s.at) < 0.5 ? s.to : s.at + (s.to - s.at) * 0.18; } } },
  checks: { "it stays in the list": (s) => s.at >= 0 && s.at <= END },
  view: (s, a) => {
    const shapes: Drawing[] = RELEASES.flatMap(([title, artist, hue], i) => {
      const x = i * STEP - s.at;
      if (x < -STEP || x > VIEW.width) return [];
      return [...coverShapes(hue, x, 0, 108, title), { x, y: 112, text: title, size: "xs" as const, bold: true, color: "text" as const }, { x, y: 128, text: artist, size: "xs" as const, color: "muted" as const }];
    });
    return (
      <Stack gap="sm">
        <Ends
          start={<TwoLines title="New this Friday" detail="8 albums from artists you follow" />}
          end={
            <Stack direction="row" gap="xs">
              <Tool id="releases-back" icon="caret-left" label="Previous albums" outline disabled={s.to === 0} onPress={() => a.step({ by: -3 })} />
              <Tool id="releases-next" icon="caret-right" label="Next albums" outline disabled={s.to === END} onPress={() => a.step({ by: 3 })} />
            </Stack>
          }
        />
        <Pad
          id="releases"
          label={`New releases, from ${RELEASES[Math.round(s.to / STEP)]![0]}`}
          {...VIEW}
          framed
          shapes={shapes}
          onStart={({ x }) => a.grab({ x })}
          onMove={({ x }) => a.drag({ x })}
          onEnd={({ vx }) => a.drop({ vx })}
          onKey={(e) => {
            const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
            if (by) a.step({ by });
            return Boolean(by);
          }}
        />
      </Stack>
    );
  },
});
