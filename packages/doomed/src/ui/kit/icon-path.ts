// Turns the path of an SVG icon into parts on a 16 × 16 grid.
import type { IconPart } from "./icons";
import { linesOf } from "./path";

/** A drawing from an SVG icon. */
export interface IconPath {
  /** The `d` of its `<path>`, or of each of them. */
  path: string | string[];
  /** The `viewBox` of the SVG, such as `"0 0 24 24"`, or only its size. */
  viewBox: number | string;
  /** How thick its lines are, in the units of the `viewBox`. Without this, the path is filled. */
  stroke?: number;
  /** What a filled path does with parts inside each other, as in SVG. */
  fillRule?: "nonzero" | "evenodd";
}

type Point = readonly [x: number, y: number];

const GRID = 16;
/** Curves are made as if the icon is this large, before points that change nothing are removed. */
const FINE = 160;
/** How far a line can be from its curve, on the grid. */
const TOLERANCE = 0.04;
/** The GPU of a Mac draws lines of any size with up to this many points. */
const GPU_POINTS = 32;
/** The length of a line that only has its round ends. */
const DOT = 0.02;
/** How far points of an area with holes are from each other while it looks for the way to a hole, on the grid. */
const NEAR = 1;
/** The edge of a filled area has a line too, which is too thin to see. */
const FILL_STROKE = 0.05;

export function partsOf({ path, viewBox, stroke, fillRule = "nonzero" }: IconPath): IconPart[] {
  const [left, top, width, height] = boxOf(viewBox);
  const size = Math.max(width, height);
  const scale = GRID / size;
  const [moveX, moveY] = [(GRID - width * scale) / 2 - left * scale, (GRID - height * scale) / 2 - top * scale];
  return [path].flat().flatMap((one): IconPart[] => {
    const lines = linesOf(one, FINE / size).map((numbers) => {
      const points: Point[] = [];
      for (let i = 0; i < numbers.length; i += 2) points.push([round(numbers[i]! * scale + moveX), round(numbers[i + 1]! * scale + moveY)]);
      return simple(points);
    });
    if (stroke !== undefined) return lines.filter((line) => line.length > 1).map(visible).flatMap(short).map((line) => ({ kind: "line", points: line.flat(), stroke: stroke * scale }));
    return areasOf(lines, fillRule === "evenodd").map((area) => ({ kind: "line", points: area.flat(), stroke: FILL_STROKE, fill: true }));
  });
}

function boxOf(viewBox: number | string): [left: number, top: number, width: number, height: number] {
  const numbers = typeof viewBox === "number" ? [0, 0, viewBox, viewBox] : viewBox.trim().split(/[\s,]+/).map(Number);
  const [left, top, width, height] = numbers;
  if (numbers.length !== 4 || !numbers.every(Number.isFinite) || width! <= 0 || height! <= 0) throw new Error(`Its viewBox is "${viewBox}", but it needs a size, such as 24, or "0 0 24 24"`);
  return [left!, top!, width!, height!];
}

const round = (value: number) => Math.round(value * 1000) / 1000;
const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Leaves out the points that are almost on the line between others (Ramer-Douglas-Peucker). */
function simple(points: Point[]): Point[] {
  if (points.length < 3) return points;
  const [from, to] = [points[0]!, points.at(-1)!];
  const [x, y] = [to[0] - from[0], to[1] - from[1]];
  const long = x * x + y * y;
  let [most, farthest] = [0, 0];
  for (let i = 1; i < points.length - 1; i++) {
    const at = points[i]!;
    const along = long === 0 ? 0 : Math.max(0, Math.min(1, ((at[0] - from[0]) * x + (at[1] - from[1]) * y) / long));
    const away = distance(at, [from[0] + along * x, from[1] + along * y]);
    if (away > most) [most, farthest] = [away, i];
  }
  if (most <= TOLERANCE) return [from, to];
  return [...simple(points.slice(0, farthest + 1)), ...simple(points.slice(farthest)).slice(1)];
}

/** A line without a length, such as "h.01" for a dot, isn't drawn in every browser. */
const visible = (line: Point[]): Point[] => (line.every((point) => distance(point, line[0]!) < DOT) ? [line[0]!, [line[0]![0] + DOT, line[0]![1]]] : line);

/** Pieces of a line that the GPU draws. Their round ends hide where they meet. */
function short(line: Point[]): Point[][] {
  const pieces: Point[][] = [];
  for (let i = 0; i === 0 || i < line.length - 1; i += GPU_POINTS - 1) pieces.push(line.slice(i, i + GPU_POINTS));
  return pieces;
}

/** Twice the area that a line goes around. It's negative in the other direction. */
const turn = (line: Point[]) => line.reduce((sum, [x, y], i) => sum + x * line[(i + 1) % line.length]![1] - line[(i + 1) % line.length]![0] * y, 0);

function isInside([x, y]: Point, line: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = line.length - 1; i < line.length; j = i++) {
    const [a, b] = [line[i]!, line[j]!];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Most of its points, because some can be exactly on the edge. */
const isWithin = (line: Point[], other: Point[]) => line.filter((point) => isInside(point, other)).length * 2 > line.length;

/** The filled areas of a path. Each is one line, because that is what every window can fill, so a line with a hole goes to the hole and back. */
function areasOf(lines: Point[][], isEvenOdd: boolean): Point[][] {
  const loops = lines.filter((line) => line.length > 2 && turn(line) !== 0).map((line) => ({ line, size: Math.abs(turn(line)), way: Math.sign(turn(line)) }));
  const areas: { line: Point[]; size: number; holes: Point[][] }[] = [];
  const holes: { line: Point[]; size: number }[] = [];
  for (const loop of loops) {
    const around = loops.filter((other) => other !== loop && other.size > loop.size && isWithin(loop.line, other.line));
    const outside = isEvenOdd ? around.length % 2 : around.reduce((sum, { way }) => sum + way, 0);
    const inside = isEvenOdd ? 1 - outside : outside + loop.way;
    if (!outside && inside) areas.push({ ...loop, holes: [] });
    else if (outside && !inside) holes.push(loop);
  }
  for (const hole of holes) {
    const around = areas.filter(({ line, size }) => size > hole.size && isWithin(hole.line, line)).sort((a, b) => a.size - b.size);
    around[0]?.holes.push(hole.line);
  }
  return areas.map(({ line, holes }) => (holes.length === 0 ? line : withHoles(line, holes)));
}

function withHoles(outer: Point[], holes: Point[][]): Point[] {
  const all = [outer, ...holes];
  const way = turn(outer) > 0;
  let [area, ...left] = all.map((line) => dense(line)) as [Point[], ...Point[][]];
  left = left.map((hole) => (turn(hole) > 0 === way ? hole.reverse() : hole));
  while (left.length > 0) {
    // The nearest hole is first, so that the way to it doesn't go through another.
    let best = { away: Infinity, hole: 0, from: 0, to: 0 };
    left.forEach((line, hole) =>
      line.forEach((point, to) =>
        area.forEach((corner, from) => {
          const away = distance(corner, point);
          if (away < best.away) best = { away, hole, from, to };
        }),
      ),
    );
    const [line] = left.splice(best.hole, 1) as [Point[]];
    area = [...area.slice(0, best.from + 1), ...line.slice(best.to), ...line.slice(0, best.to + 1), ...area.slice(best.from)];
  }
  return straight([...area, area[0]!]);
}

/** Without the points in the middle of a straight line. */
const straight = (line: Point[]) =>
  line.filter((point, i) => {
    const [before, after] = [line[i - 1], line[i + 1]];
    if (!before || !after) return true;
    const [ax, ay, bx, by] = [point[0] - before[0], point[1] - before[1], after[0] - point[0], after[1] - point[1]];
    return Math.abs(ax * by - ay * bx) > 1e-9 || ax * bx + ay * by <= 0;
  });

/** The same loop, without its last point again, and with points near each other, so that the way to a hole is short. */
function dense(line: Point[]): Point[] {
  const loop = distance(line[0]!, line.at(-1)!) < 1e-6 ? line.slice(0, -1) : line;
  return loop.flatMap((point, i) => {
    const next = loop[(i + 1) % loop.length]!;
    const pieces = Math.max(1, Math.ceil(distance(point, next) / NEAR));
    return Array.from({ length: pieces }, (_, piece): Point => [point[0] + ((next[0] - point[0]) * piece) / pieces, point[1] + ((next[1] - point[1]) * piece) / pieces]);
  });
}
