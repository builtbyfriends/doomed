// The sights of the map card, and the picture of the city.
import { type Drawing, fitView, type View } from "doomed";
import { colors } from "../../colors";

export const VIEW = { width: 659, height: 470 };
export const ZOOM = { min: 0.3, max: 2.5 };

/** A drawing can't measure text, so `nameWidth` says how wide the name is in bold at 12 px. */
export const SIGHTS = [
  { id: "bamboo", name: "Bamboo Grove", nameWidth: 84, kind: "nature", x: 92, y: 318 },
  { id: "kinkaku", name: "Kinkaku-ji", nameWidth: 59, kind: "temple", x: 352, y: 96 },
  { id: "nijo", name: "Nijō Castle", nameWidth: 64, kind: "temple", x: 452, y: 282 },
  { id: "nishiki", name: "Nishiki Market", nameWidth: 83, kind: "market", x: 554, y: 346 },
  { id: "gion", name: "Gion", nameWidth: 27, kind: "street", x: 716, y: 384 },
  { id: "kiyomizu", name: "Kiyomizu-dera", nameWidth: 84, kind: "temple", x: 742, y: 460 },
  { id: "path", name: "Philosopher’s Path", nameWidth: 107, kind: "nature", x: 792, y: 196 },
  { id: "inari", name: "Fushimi Inari", nameWidth: 74, kind: "temple", x: 676, y: 618 },
] as const;

const KINDS = { temple: 0xe04a3a, market: 0xd99a16, nature: 0x2f9e5b, street: 0x2f7fd0 };

/** Where to look so that all these sights show. */
export function fit(ids: readonly string[], padding: number, maxZoom: number): View {
  const at = SIGHTS.filter(({ id }) => ids.includes(id));
  const [x, y] = [Math.min(...at.map((p) => p.x)), Math.min(...at.map((p) => p.y))];
  return fitView({ x, y, width: Math.max(...at.map((p) => p.x)) - x, height: Math.max(...at.map((p) => p.y)) - y }, VIEW, { padding, min: ZOOM.min, max: maxZoom });
}

const HILLS = [-850, -650, 1750, -650, 1750, 40, 1500, 55, 1200, 40, 900, 58, 600, 46, 200, 58, -300, 44, -850, 70];
const WEST = [-850, 100, -200, 140, 60, 190, 170, 260, 175, 330, 140, 420, 150, 520, 100, 700, -10, 1000, -60, 1350, -850, 1350];
const EAST = [1750, 60, 1100, 110, 880, 180, 846, 300, 830, 430, 842, 560, 870, 760, 940, 1040, 1000, 1350, 1750, 1350];
const KAMO = [612, -650, 605, -200, 616, 60, 622, 200, 616, 320, 626, 520, 634, 900, 628, 1350];
const KATSURA = [-400, -100, -100, -20, 60, 130, 150, 380, 200, 620, 250, 900, 300, 1350];

export function drawMap(camera: View, selected: readonly string[]): Drawing[] {
  const { x, y, zoom } = camera;
  const put = (points: readonly number[]) => points.map((n, i) => (i % 2 ? n * zoom + y : n * zoom + x));
  const shapes: Drawing[] = [{ box: true, x: 0, y: 0, width: VIEW.width, height: VIEW.height, color: 0xf3efe4 }];
  for (const hill of [HILLS, WEST, EAST]) shapes.push({ points: put(hill), stroke: 0, fill: 0xd6e6c9, color: 0xd6e6c9 });

  // Only the blocks in sight.
  for (let row = 0; row < 13; row++) {
    for (let column = 0; column < 12; column++) {
      const [left, top] = [(299 + column * 40) * zoom + x, (115 + row * 40) * zoom + y];
      const size = 34 * zoom;
      if (left > VIEW.width || top > VIEW.height || left + size < 0 || top + size < 0) continue;
      shapes.push({ box: true, x: left, y: top, width: size, height: size, radius: 2, color: 0xe6e0d0 });
    }
  }
  for (const road of [[296, 352, 780, 352], [516, 112, 516, 652], [436, 112, 436, 652], [296, 192, 780, 192]]) shapes.push({ points: put(road), stroke: 6 * zoom, color: 0xfffdf6 });
  shapes.push({ box: true, x: 482 * zoom + x, y: 150 * zoom + y, width: 84 * zoom, height: 104 * zoom, radius: 6 * zoom, color: 0xbcd9ab });
  shapes.push({ points: put(KAMO), stroke: 16 * zoom, color: 0x9cc9e6 }, { points: put(KATSURA), stroke: 24 * zoom, color: 0x9cc9e6 });
  for (const [name, nameX, nameY] of [["Kamo River", 612, 530], ["Arashiyama", 60, 430], ["Higashiyama", 900, 330]] as const) {
    shapes.push({ x: nameX * zoom + x, y: nameY * zoom + y, text: name, size: "sm", serif: true, italic: true, color: 0x5f7a68, align: "center" });
  }

  for (const sight of SIGHTS) {
    const on = selected.includes(sight.id);
    const [left, top] = [sight.x * zoom + x, sight.y * zoom + y];
    if (zoom < 0.45 && !on) {
      shapes.push({ circle: true, x: left, y: top, radius: 7, color: KINDS[sight.kind], border: 0xffffff, borderWidth: 2 });
      continue;
    }
    // A label with a point at the sight.
    const width = sight.nameWidth + 33;
    const back = on ? colors.ink : 0xffffff;
    shapes.push(
      { box: true, x: left - width / 2, y: top - 31, width, height: 24, radius: 9, color: back, shadow: "sm" },
      { points: [left - 5, top - 8, left, top - 2, left + 5, top - 8], stroke: 0, fill: back },
      { circle: true, x: left - width / 2 + 13, y: top - 19, radius: 5, color: KINDS[sight.kind] },
      { x: left - width / 2 + 23, y: top - 27, text: sight.name, size: "xs", bold: true, color: on ? 0xffffff : colors.ink },
    );
  }
  return shapes;
}
