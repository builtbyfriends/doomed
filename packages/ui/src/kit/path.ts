// Turns the path of an SVG into points, because agents know how to write those.

/** How many points a curve gets for each pixel between its ends, and at least. */
const DENSITY = 0.2;
const MIN_POINTS = 6;

/** How many numbers each command takes. */
const NUMBERS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

type Point = [x: number, y: number];

/** One line for each part of the path, with an x and a y for each point. With a `detail` of 10, curves have 10 times the points, and points 10 times the precision. */
export function linesOf(path: string, detail = 1): number[][] {
  const lines: number[][] = [];
  let line: number[] = [];
  let [at, start, control]: [Point, Point, Point | undefined] = [[0, 0], [0, 0], undefined];
  const add = ([x, y]: Point) => line.push(Math.round(x * 10 * detail) / (10 * detail), Math.round(y * 10 * detail) / (10 * detail));
  const curve = (to: Point, length: number, point: (t: number) => Point) => {
    const steps = Math.max(MIN_POINTS, Math.ceil(length * detail * DENSITY));
    for (let step = 1; step < steps; step++) add(point(step / steps));
    add(to);
  };
  const begin = (point: Point) => {
    line = [];
    lines.push(line);
    add(point);
  };

  const parts = [...path.matchAll(/([a-z])([^a-z]*(?:e[-+]?\d+[^a-z]*)*)/gi)];
  if (parts.length === 0 || !/^[Mm]/.test(path.trim())) throw new Error(`A path starts with M, such as "M10 10 L90 40", but this is "${path}"`);
  for (const [, letter = "", text = ""] of parts) {
    const command = letter.toUpperCase();
    const count = NUMBERS[command];
    if (count === undefined) throw new Error(`"${letter}" isn't part of a path. These are: ${Object.keys(NUMBERS).join(", ")}`);
    const numbers = command === "A" ? arcNumbers(text) : (text.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
    if (count === 0 ? numbers.length > 0 : numbers.length === 0 || numbers.length % count !== 0) {
      throw new Error(`${letter} takes ${count} numbers, but it has ${numbers.length}: "${letter}${text.trim()}"`);
    }
    if (command === "Z") {
      if (at[0] !== start[0] || at[1] !== start[1]) add(start);
      [at, control] = [start, undefined];
      line = [];
      continue;
    }
    for (let index = 0; index < numbers.length; index += count) {
      const own = numbers.slice(index, index + count);
      const from = at;
      const relative = letter !== command;
      const point = (first: number): Point => [own[first]! + (relative ? from[0] : 0), own[first + 1]! + (relative ? from[1] : 0)];
      const mirrored: Point = control ? [2 * from[0] - control[0], 2 * from[1] - control[1]] : from;
      // After Z, the next part continues from where the last one began.
      if (command !== "M" && line.length === 0) begin(from);
      control = undefined;
      switch (command) {
        case "M":
          at = point(0);
          // More points after an M are lines.
          if (index === 0) {
            start = at;
            begin(at);
          } else add(at);
          break;
        case "L":
          add((at = point(0)));
          break;
        case "H":
          add((at = [own[0]! + (relative ? from[0] : 0), from[1]]));
          break;
        case "V":
          add((at = [from[0], own[0]! + (relative ? from[1] : 0)]));
          break;
        case "C":
        case "S": {
          const [a, b, to] = command === "C" ? [point(0), point(2), point(4)] : [mirrored, point(0), point(2)];
          curve(to, distance(from, a) + distance(a, b) + distance(b, to), (t) => between(between(between(from, a, t), between(a, b, t), t), between(between(a, b, t), between(b, to, t), t), t));
          [at, control] = [to, b];
          break;
        }
        case "Q":
        case "T": {
          const [a, to] = command === "Q" ? [point(0), point(2)] : [mirrored, point(0)];
          curve(to, distance(from, a) + distance(a, to), (t) => between(between(from, a, t), between(a, to, t), t));
          [at, control] = [to, a];
          break;
        }
        case "A":
          at = point(5);
          arc(from, at, own, curve);
          break;
      }
    }
  }
  return lines;
}

/** The two flags of an arc are often written without a space after them, such as "a5 5 0 0110 0". */
function arcNumbers(text: string): number[] {
  const number = String.raw`([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)[\s,]*`;
  const arc = new RegExp(`${number}${number}${number}([01])[\\s,]*([01])[\\s,]*${number}${number}`, "gi");
  return [...text.matchAll(arc)].flatMap((match) => match.slice(1).map(Number));
}

const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const between = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** The way that the SVG specification finds the center of an arc (B.2.4). */
function arc(from: Point, to: Point, [rx = 0, ry = 0, degrees = 0, large, sweep]: number[], curve: (to: Point, length: number, point: (t: number) => Point) => void): void {
  if (rx === 0 || ry === 0) return curve(to, 0, (t) => between(from, to, t));
  if (from[0] === to[0] && from[1] === to[1]) return;
  const turn = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const [halfX, halfY] = [(from[0] - to[0]) / 2, (from[1] - to[1]) / 2];
  const [x, y] = [cos * halfX + sin * halfY, cos * halfY - sin * halfX];
  // An arc that is too small to reach gets larger.
  const scale = Math.max(1, Math.hypot(x / rx, y / ry));
  const [a, b] = [Math.abs(rx) * scale, Math.abs(ry) * scale];
  const rest = Math.max(0, (a * a * b * b - a * a * y * y - b * b * x * x) / (a * a * y * y + b * b * x * x));
  const side = (large === sweep ? -1 : 1) * Math.sqrt(rest);
  const [centerX, centerY] = [(side * a * y) / b, (-side * b * x) / a];
  const first = Math.atan2((y - centerY) / b, (x - centerX) / a);
  let angle = Math.atan2((-y - centerY) / b, (-x - centerX) / a) - first;
  if (sweep && angle < 0) angle += 2 * Math.PI;
  if (!sweep && angle > 0) angle -= 2 * Math.PI;
  curve(to, Math.abs(angle) * Math.max(a, b), (t) => {
    const [px, py] = [a * Math.cos(first + angle * t) + centerX, b * Math.sin(first + angle * t) + centerY];
    return [cos * px - sin * py + (from[0] + to[0]) / 2, sin * px + cos * py + (from[1] + to[1]) / 2];
  });
}
