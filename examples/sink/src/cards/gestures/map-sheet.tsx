// A sheet over a map that rests at three heights. It can be flicked.
import { type Drawing, feature, flag, number, Pad, projectDistance, rubberBand, springFields, springPlace, springStep, springTo } from "doomed";
import { glyph } from "../../icons";

const CAFES = [["Café Lumen", "4.8", "2 min"], ["Fábrica Coffee", "4.7", "5 min"], ["Copenhagen Coffee Lab", "4.6", "7 min"], ["Hello, Kristof", "4.6", "9 min"], ["Dear Breakfast", "4.5", "11 min"], ["Comoba", "4.5", "12 min"], ["Café Janis", "4.4", "14 min"], ["Heim Café", "4.4", "15 min"]] as const;
const FILTERS = [["Open now", 70], ["Wi-Fi", 46], ["Outdoor seats", 92], ["Oat milk", 62]] as const;
const VIEW = { width: 300, height: 460 };
const STOPS = [64, 230, 450];
const NAMES = ["Peek", "Half", "Full"];
const PINS = [[62, 70], [150, 120], [232, 62], [96, 190], [246, 176]] as const;
const [LOW, , HIGH] = STOPS as [number, number, number];
const nearest = (at: number) => STOPS.reduce((best, stop, i) => (Math.abs(stop - at) < Math.abs(STOPS[best]! - at) ? i : best), 0);

export const MapSheet = feature("motion-sheet", {
  // `y` of the spring is how high the sheet is.
  state: { stop: number(0), held: flag(false), from: number(0), ...springFields(0, LOW) },
  actions: {
    grab: { input: { y: number() }, run: (s, { y }) => { if (y < VIEW.height - s.y) return; s.held = true; s.moving = false; s.from = s.y; } },
    drag: { input: { by: number() }, run: (s, { by }) => { const raw = s.from - by; springPlace(s, 0, raw > HIGH ? HIGH + rubberBand(raw - HIGH, HIGH) : raw < LOW ? LOW - rubberBand(LOW - raw, HIGH) : raw); } },
    drop: {
      input: { v: number() },
      run: (s, { v }) => {
        const up = -v;
        let to = nearest(Math.abs(up) < 0.05 ? s.y : s.y + projectDistance(up));
        // A flick goes at least one stop further.
        const ahead = up > 0.3 ? STOPS.findIndex((stop) => stop > s.y + 1) : up < -0.3 ? STOPS.findLastIndex((stop) => stop < s.y - 1) : -1;
        if (ahead >= 0) to = up > 0 ? Math.max(to, ahead) : Math.min(to, ahead);
        s.held = false;
        s.stop = to;
        springTo(s, 0, STOPS[to]!, 0, up);
      },
    },
    rest: { input: { stop: number() }, run: (s, { stop }) => { s.held = false; s.stop = Math.max(0, Math.min(2, stop)); springTo(s, 0, STOPS[s.stop]!); } },
  },
  timers: { spring: { every: (s) => (s.moving ? "frame" : null), run: (s, { now }) => void springStep(s, now, 260, 28) } },
  view: (s, a) => {
    const top = VIEW.height - s.y;
    const shapes: Drawing[] = [
      { box: true, x: 0, y: 0, ...VIEW, color: 0xe3ecd9 },
      { points: [-10, 330, 90, 300, 190, 330, 310, 296, 310, 470, -10, 470, -10, 330], stroke: 1, color: 0xb5d8ea, fill: 0xb5d8ea },
      { points: [-10, 140, 310, 96], stroke: 12, color: 0xffffff },
      { points: [120, -10, 180, 340], stroke: 10, color: 0xffffff },
      { points: [-10, 250, 310, 232], stroke: 7, color: 0xffffff },
      ...PINS.flatMap(([x, y]): Drawing[] => [{ circle: true, x, y, radius: 11, color: "accent", border: 0xffffff, borderWidth: 2, shadow: "sm" }, ...glyph("coffee", x - 6, y - 6, 12, "onAccent")]),
      { circle: true, x: 196, y: 214, radius: 7, color: 0x2f7be6, border: 0xffffff, borderWidth: 3, shadow: "sm" },
      { box: true, x: 0, y: 0, ...VIEW, color: 0x000000, alpha: Math.max(0, Math.min(1, (s.y - LOW) / (HIGH - LOW))) * 0.3 },
      { box: true, x: 0, y: top, width: VIEW.width, height: VIEW.height + 40, radius: 18, color: "surface", shadow: "lg" },
      { box: true, x: VIEW.width / 2 - 18, y: top + 7, width: 36, height: 4, radius: 2, color: "borderStrong" },
      { x: 16, y: top + 18, text: "Coffee nearby", size: "md", bold: true, color: "text" },
      { x: 16, y: top + 40, text: "8 open now · walking", size: "xs", color: "muted" },
      ...FILTERS.flatMap(([name, width], i): Drawing[] => {
        const x = 14 + FILTERS.slice(0, i).reduce((sum, [, each]) => sum + each + 5, 0);
        return [{ box: true, x, y: top + 68, width, height: 24, radius: 12, color: "surfaceHigh" }, { x: x + width / 2, y: top + 72, text: name, size: "xs", align: "center", color: "text" }];
      }),
      ...CAFES.flatMap(([name, stars, far], i): Drawing[] => {
        const y = top + 104 + i * 42;
        return [
          ...(i ? [{ points: [16, y, VIEW.width - 16, y], stroke: 1, color: "border" as const }] : []),
          ...glyph("coffee", 18, y + 13, 16, "accent"),
          { x: 44, y: y + 12, text: name, size: "sm", color: "text" },
          ...glyph("star-fill", 214, y + 15, 11, "accent"),
          { x: 228, y: y + 13, text: stars, size: "xs", color: "text" },
          { x: VIEW.width - 16, y: y + 13, text: far, size: "xs", align: "end", color: "muted" },
        ];
      }),
    ];
    return (
      <Pad
        id="coffee-sheet"
        label={`Results, ${NAMES[s.stop]!} height`}
        framed
        {...VIEW}
        value={{ min: 0, max: 2, now: s.stop }}
        shapes={shapes}
        onStart={({ y }) => a.grab({ y })}
        onMove={({ dy }) => { if (s.held && (s.y !== s.from || Math.abs(dy) > 3)) a.drag({ by: dy }); }}
        onEnd={({ y, dy, vy }, cancelled) => {
          if (!s.held) return;
          if (cancelled) a.rest({ stop: s.stop });
          else if (Math.abs(dy) <= 3) a.rest({ stop: y - top < 24 ? (s.stop + 1) % 3 : s.stop });
          else a.drop({ v: vy });
        }}
        onPress={() => a.rest({ stop: (s.stop + 1) % 3 })}
        onKey={(e) => {
          const to = { ArrowUp: s.stop + 1, ArrowDown: s.stop - 1, Home: 0, End: 2 }[e.key];
          if (to === undefined) return;
          a.rest({ stop: to });
          return true;
        }}
      />
    );
  },
});
