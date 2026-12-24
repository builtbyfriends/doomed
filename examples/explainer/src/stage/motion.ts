import { type CanvasColor, clamp, type Drawing, ease, lerp } from "doomed";

// All motion on the page. `t` is the time in a move and `at` is when something starts, both in milliseconds.

export const POP = 300;

const part = (t: number, at: number, time: number) => clamp((t - at) / time, 0, 1);

/** The size of something that comes in: from nothing, past its size, and back to it. */
export function popIn(t: number, at: number, peak = 1.2): number {
  const p = part(t, at, POP);
  return p < 0.6 ? lerp(0, peak, ease(p / 0.6, "inOut")) : lerp(peak, 1, ease((p - 0.6) / 0.4, "inOut"));
}

export function popOut(t: number, at: number, peak = 1.2): number {
  const p = part(t, at, POP);
  return p < 0.4 ? lerp(1, peak, ease(p / 0.4, "inOut")) : lerp(peak, 0, ease((p - 0.4) / 0.6, "inOut"));
}

/** 1 for something that is there from `from` until `until`. Without one of them, it was there before or stays. */
export const shown = (t: number, from?: number, until?: number, peak = 1.2) =>
  until !== undefined && t >= until ? popOut(t, until, peak) : from === undefined ? 1 : popIn(t, from, peak);

/** How strong the flash of something that ran again is. */
export const flash = (t: number, at: number) => 0.85 * (1 - Math.abs(part(t, at, 500) * 2 - 1));

export const fade = (t: number, at: number, time = 300) => part(t, at, time);

/** Where something is that goes along a line at one speed. Nothing before it starts and after it arrives. */
export function travel(t: number, at: number, time: number, points: readonly number[]): [x: number, y: number] | undefined {
  const p = part(t, at, time);
  if (p <= 0 || p >= 1) return;
  const lengths: number[] = [];
  for (let i = 2; i < points.length; i += 2) lengths.push(Math.hypot(points[i]! - points[i - 2]!, points[i + 1]! - points[i - 1]!));
  let left = p * lengths.reduce((sum, length) => sum + length, 0);
  for (const [index, length] of lengths.entries()) {
    if (left > length) left -= length;
    else return [lerp(points[index * 2]!, points[index * 2 + 2]!, left / length), lerp(points[index * 2 + 1]!, points[index * 2 + 3]!, left / length)];
  }
}

/** State is a shape, so that people see when it changes. */
export type ShapeName = "square" | "triangle" | "diamond" | "star";
export const STATE: CanvasColor = "accent";
export const RAN: CanvasColor = 0x7c5cff;

/** Corners as angle in turns and distance from the middle. */
const CORNERS: Record<ShapeName, [turn: number, distance: number][]> = {
  square: [[0.125, 1.1], [0.375, 1.1], [0.625, 1.1], [0.875, 1.1]],
  triangle: [[-0.25, 1.15], [0.083, 1.15], [0.417, 1.15]],
  diamond: [[0, 1], [0.25, 1.15], [0.5, 1], [0.75, 1.15]],
  star: Array.from({ length: 10 }, (_, i) => [i / 10 - 0.25, i % 2 ? 0.55 : 1.2]),
};

export function shape(name: ShapeName, x: number, y: number, size: number, { scale = 1, turn = 0, alpha = 1, color = STATE }: { scale?: number; turn?: number; alpha?: number; color?: CanvasColor } = {}): Drawing[] {
  if (scale <= 0 || alpha <= 0) return [];
  const points = CORNERS[name].flatMap(([at, distance]) => {
    const angle = (at + turn / 360) * Math.PI * 2;
    return [x + Math.cos(angle) * distance * size * scale, y + Math.sin(angle) * distance * size * scale];
  });
  return [{ points, fill: color, color, stroke: 1, alpha }];
}

/** One shape turns away and the next one turns in. */
export function swap(t: number, at: number, from: ShapeName, to: ShapeName, x: number, y: number, size: number): Drawing[] {
  if (from === to) return shape(to, x, y, size);
  const [out, into] = [part(t, at, POP), part(t, at + 50, POP)];
  return [...shape(from, x, y, size, { turn: out * 100, alpha: 1 - out }), ...shape(to, x, y, size, { turn: (into - 1) * 100, alpha: into })];
}

/** Goes to its end without passing it. `time` is about when people see it arrive. */
export function spring(t: number, time = 450): number {
  if (t <= 0) return 0;
  const p = (t * Math.PI * 2) / (time * 1.2);
  return p > 14 ? 1 : 1 - (1 + p) * Math.exp(-p);
}

/**
 * The time in an animation whose parts start with words. Each entry is when a part starts, and where that is in the
 * animation. A part that's over before the next one starts waits for it, and one with `true` takes as long as it has.
 */
export function clock(t: number, parts: readonly (readonly [at: number, start: number, isStretched?: boolean])[]): number {
  const index = parts.findLastIndex(([at]) => t >= at);
  if (index < 0) return 0;
  const [at, start, isStretched] = parts[index]!;
  const next = parts[index + 1];
  if (!next) return start + t - at;
  return isStretched ? lerp(start, next[1], (t - at) / (next[0] - at)) : Math.min(next[1], start + t - at);
}
