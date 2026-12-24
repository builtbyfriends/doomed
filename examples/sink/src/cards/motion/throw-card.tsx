// A deck of cards to throw to the side.
import { type Drawing, feature, flag, list, number, Pad, projectDistance, type SpringPoint, springFields, springPlace, springStep, springTo, text } from "doomed";
import { glyph } from "../../icons";

const PLACES: Record<string, { name: string; kind: string }> = { graca: { name: "Miradouro da Graça", kind: "Viewpoint · Lisbon" }, market: { name: "Time Out Market", kind: "Food hall · Lisbon" }, lello: { name: "Livraria Lello", kind: "Bookshop · Porto" } };
const VIEW = { width: 310, height: 196 };
const CARD = { width: 220, height: 142 };
const HOME = { x: (VIEW.width - CARD.width) / 2, y: 34 };

export const ThrowCard = feature("motion-throw", {
  state: { deck: { ...list(text()), first: Object.keys(PLACES) }, leaves: flag(false), grabX: number(0), grabY: number(0), ...springFields() },
  actions: {
    grab: { input: { x: number(), y: number() }, run: (s, { x, y }) => { if (s.leaves) next(s); s.moving = false; s.grabX = x - s.x; s.grabY = y - s.y; } },
    drag: { input: { x: number(), y: number() }, run: (s, { x, y }) => springPlace(s, x - s.grabX, y - s.grabY) },
    drop: { input: { vx: number(), vy: number() }, run: (s, { vx, vy }) => { const landing = s.x + projectDistance(vx); if (Math.abs(landing) > CARD.width * 0.55) fling(s, Math.sign(landing), vx, vy); else springTo(s, 0, 0, vx, vy); } },
    skip: { input: { way: number() }, run: (s, { way }) => { if (s.leaves) next(s); fling(s, way, way * 1.4, 0); } },
  },
  timers: { spring: { every: (s) => (s.moving ? "frame" : null), run: (s, { now }) => { if ((springStep(s, now, s.leaves ? 90 : 220, s.leaves ? 20 : 18) || Math.abs(s.x) > VIEW.width - 30) && s.leaves) next(s); } } },
  view: (s, a) => {
    const shapes = s.deck.flatMap((id, depth): Drawing[] => {
      const inset = depth * 10;
      const x = HOME.x + (depth ? inset : s.x);
      const y = HOME.y - (depth ? depth * 13 : -s.y);
      const width = CARD.width - inset * 2;
      const alpha = depth ? 1 : Math.max(0, 1 - Math.abs(s.x) / VIEW.width);
      return [
        { box: true, x, y, width, height: CARD.height, radius: 14, color: 0xfffbf5, border: 0xefd9c8, alpha, shadow: "md" },
        { box: true, x: x + 8, y: y + 8, width: width - 16, height: 72, radius: 10, color: 0xe9e3d3, alpha },
        { points: [x + 8, y + 58, x + 52, y + 44, x + 96, y + 62, x + 130, y + 80, x + 8, y + 80], fill: 0xcfe0c2, stroke: 0, alpha },
        { points: [x + 128, y + 8, x + 146, y + 36, x + width - 8, y + 50, x + width - 8, y + 8], fill: 0xa9d3ea, stroke: 0, alpha },
        { points: [x + 8, y + 30, x + 70, y + 34, x + 120, y + 60, x + width - 8, y + 68], stroke: 3, color: 0xffffff, alpha },
        ...glyph("map-pin-fill", x + width / 2 - 11, y + 32, 22, 0xe9622e),
        { x: x + 16, y: y + 90, text: PLACES[id]!.name, size: "md", bold: true, color: 0x2a140c, alpha },
        { x: x + 16, y: y + 113, text: PLACES[id]!.kind, size: "xs", color: 0x7a4a34, alpha },
      ];
    });
    // The top card is drawn last.
    const each = shapes.length / s.deck.length;
    return (
      <Pad
        id="places"
        label={`${PLACES[s.deck[0]!]!.name}. Throw it, or press Left or Right to skip`}
        {...VIEW}
        shapes={[...shapes.slice(each * 2), ...shapes.slice(each, each * 2), ...shapes.slice(0, each)]}
        onStart={({ x, y }) => a.grab({ x, y })}
        onMove={({ x, y }) => a.drag({ x, y })}
        onEnd={({ vx, vy }, cancelled) => a.drop({ vx: cancelled ? 0 : vx, vy: cancelled ? 0 : vy })}
        onKey={(e) => {
          const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
          if (!way) return;
          a.skip({ way });
          return true;
        }}
      />
    );
  },
});

type State = SpringPoint & { deck: string[]; leaves: boolean };
function fling(s: State, way: number, vx: number, vy: number): void {
  s.leaves = true;
  springTo(s, way * VIEW.width, s.y + vy * 80, vx, vy);
}
/** The thrown card goes to the bottom of the deck. */
function next(s: State): void {
  s.deck.push(s.deck.shift()!);
  s.leaves = false;
  springPlace(s, 0, 0);
}
