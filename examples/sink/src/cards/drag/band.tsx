// Days to page through. Past the ends it resists, and springs back.
import { Canvas, type Drawing, feature, number, Pad, rubberBand, type SpringPoint, springFields, springPlace, springStep, springTo, Stack, Text } from "doomed";
import { Ends } from "../../components/parts";

const DAYS = [{ day: "Day 1 · Fri", title: "Ballarò market", detail: "Arancine by 10:00" }, { day: "Day 2 · Sat", title: "Scala dei Turchi", detail: "Swim before the crowds" }, { day: "Day 3 · Sun", title: "Etna at dusk", detail: "Cable car up at 16:30" }];
const VIEW = { width: 312, height: 164 };
const PEEK = 18;
const CARD = VIEW.width - PEEK * 2;
const PITCH = CARD + 10;

export const BandDemo = feature("drag-band", {
  // `x` of the spring is how far the days are moved.
  state: { page: number(0), from: number(0), speed: number(-1), ...springFields() },
  actions: {
    grab: { run: (s) => { s.moving = false; s.from = s.x; } },
    drag: { input: { by: number() }, run: (s, { by }) => { const raw = s.from + by; const last = -PITCH * 2; springPlace(s, raw > 0 ? rubberBand(raw, VIEW.width) : raw < last ? last - rubberBand(last - raw, VIEW.width) : raw, 0); } },
    drop: {
      input: { v: number() },
      run: (s, { v }) => {
        const moved = s.x + s.page * PITCH;
        const way = Math.abs(v) > 0.35 ? -Math.sign(v) : Math.abs(moved) > PITCH / 2 ? -Math.sign(moved) : 0;
        s.speed = Math.abs(v);
        go(s, s.page + way, v);
      },
    },
    back: { run: (s) => go(s, s.page) },
    /** At an end, a key pushes a little past it. */
    step: { input: { by: number() }, run: (s, { by }) => { const to = s.page + by; go(s, to, to < 0 || to > 2 ? -by * 1.1 : 0); } },
  },
  timers: { spring: { every: (s) => (s.moving ? "frame" : null), run: (s, { now }) => void springStep(s, now, 220, 24) } },
  view: (s, a) => {
    const shapes = DAYS.flatMap(({ day, title, detail }, i): Drawing[] => {
      const x = PEEK + i * PITCH + s.x;
      return [
        { box: true, x, y: 4, width: CARD, height: 150, radius: 14, color: 0xfffaf4, shadow: "sm" },
        ...art(i, x + 8, 12),
        { x: x + 14, y: 88, text: day, size: "xs", color: 0x8a5a44 },
        { x: x + 14, y: 105, text: title, size: "sm", bold: true, color: 0x2a140c },
        { x: x + 14, y: 126, text: detail, size: "xs", color: 0x6d4534 },
      ];
    });
    return (
      <Stack gap="xs">
        <Pad
          id="itinerary"
          label={`Sicily itinerary, ${s.page + 1} of 3: ${DAYS[s.page]!.title}`}
          {...VIEW}
          shapes={shapes}
          onStart={() => a.grab()}
          onMove={({ dx }) => { if (dx) a.drag({ by: dx }); }}
          onEnd={({ vx }, cancelled) => { if (cancelled) a.back(); else a.drop({ v: vx }); }}
          onKey={(e) => {
            const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
            if (!by) return;
            a.step({ by });
            return true;
          }}
        />
        <Ends
          start={<Canvas plain label="" width={40} height={8} shapes={DAYS.map((_, i): Drawing => ({ circle: true, x: 4 + i * 13, y: 4, radius: i === s.page ? 4 : 3, color: "text", alpha: i === s.page ? 1 : 0.4 }))} />}
          end={<Text size="xs" role="status">{s.speed < 0 ? "Drag past the last day" : `Let go at ${s.speed.toFixed(2)} px/ms`}</Text>}
        />
      </Stack>
    );
  },
});

function go(s: SpringPoint & { page: number }, page: number, v = 0): void {
  s.page = Math.max(0, Math.min(2, page));
  springTo(s, -s.page * PITCH, 0, v);
}
/** A market awning, white cliffs at the sea, and a volcano. */
function art(day: number, x: number, y: number): Drawing[] {
  const [width, height] = [CARD - 16, 68];
  const frame = (color: number): Drawing => ({ box: true, x, y, width, height, radius: 9, color });
  if (day === 0) return [frame(0xf6d9a8), ...Array.from({ length: 8 }, (_, i): Drawing => ({ box: true, x: x + 14 + i * 29, y: y + 10, width: 29, height: 26, radius: 3, color: i % 2 ? 0xfffaf4 : 0xc9442b })), { box: true, x: x + 14, y: y + 46, width: 232, height: 22, color: 0x8c5a34 }];
  if (day === 1) return [frame(0xa9d9ec), { circle: true, x: x + 210, y: y + 18, radius: 9, color: 0xfff3c4 }, { points: [x, y + 26, x + 60, y + 22, x + 110, y + 44, x + 150, y + 50, x + 150, y + 68, x, y + 68, x, y + 26], stroke: 1, color: 0xfbf7ee, fill: 0xfbf7ee }, { box: true, x: x + 100, y: y + 52, width: width - 100, height: 16, color: 0x3c93b5 }];
  return [frame(0x3d2a4f), { circle: true, x: x + 130, y: y + 26, radius: 13, color: 0xf0843c, alpha: 0.6 }, { points: [x + 20, y + 68, x + 112, y + 24, x + 148, y + 24, x + 240, y + 68, x + 20, y + 68], stroke: 1, color: 0x1f1530, fill: 0x1f1530 }, { points: [x + 128, y + 24, x + 134, y + 40, x + 126, y + 52], stroke: 3, color: 0xf0843c }];
}
