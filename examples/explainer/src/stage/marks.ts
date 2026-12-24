import type { CanvasColor, Drawing } from "doomed";
import { lerp } from "doomed";
import { spring } from "./motion";
import { colors } from "../colors";

/** A soft light behind something: many boxes, each larger and as faint. */
export function glow(x: number, y: number, width: number, height: number, color: CanvasColor, strength = 1): Drawing[] {
  return Array.from({ length: 9 }, (_, i): Drawing => {
    const out = 18 - i * 2.6;
    return { box: true, x: x - out, y: y - out * 0.7, width: width + out * 2, height: height + out * 1.4, radius: Math.max(3, out), color, alpha: 0.055 * strength };
  });
}

/** A hand that points at (x, y). */
export function hand(x: number, y: number, alpha = 1): Drawing[] {
  const parts: [x: number, y: number, width: number, height: number, radius: number][] = [
    [-3, 0, 6, 17, 3],
    [2, 8, 5.5, 11, 2.7],
    [6.5, 9, 5.5, 11, 2.7],
    [11, 10.5, 5, 10, 2.5],
    [-8, 11, 6, 9, 3],
    [-5, 13, 21, 12, 5],
  ];
  const at = (grow: number, color: CanvasColor) =>
    parts.map(([dx, dy, width, height, radius]): Drawing => ({ box: true, x: x + dx - grow, y: y + dy - grow, width: width + grow * 2, height: height + grow * 2, radius: radius + grow, color, alpha }));
  return [
    ...at(1.6, 0x000000),
    ...at(0, 0xffffff),
    ...[2.2, 6.7, 11].map((dx): Drawing => ({ points: [x + dx, y + 12, x + dx, y + 17], stroke: 1, color: 0x9a9a9a, alpha })),
  ];
}

/** Some symbols that jump up from a place and fall. `t` is the time since then. */
export function burst(x: number, y: number, symbol: string, t: number): Drawing[] {
  if (t < 0 || t > 1200) return [];
  const p = t / 1200;
  return [-1, 0, 1].map((side): Drawing => {
    const rise = 64 * spring(t, 380) - 34 * p * p;
    return { x: x + side * lerp(4, 34, spring(t, 500)), y: y - rise - (side === 0 ? 14 : 0), text: symbol, size: "md", mono: true, bold: true, align: "center", color: 0xffffff, alpha: Math.min(1, (1 - p) * 2) };
  });
}

/** Letters as lines, in a square of 1 by 1, because the text of a canvas can't turn. */
const LETTERS: Record<string, number[][]> = {
  D: [[0.12, 0, 0.12, 1, 0.5, 1, 0.78, 0.86, 0.9, 0.62, 0.9, 0.38, 0.78, 0.14, 0.5, 0, 0.12, 0]],
  O: [[0.5, 0, 0.78, 0.1, 0.92, 0.34, 0.92, 0.66, 0.78, 0.9, 0.5, 1, 0.22, 0.9, 0.08, 0.66, 0.08, 0.34, 0.22, 0.1, 0.5, 0]],
  M: [[0.06, 1, 0.06, 0, 0.5, 0.62, 0.94, 0, 0.94, 1]],
  E: [[0.86, 0, 0.14, 0, 0.14, 1, 0.86, 1], [0.14, 0.49, 0.74, 0.49]],
  ">": [[0, 0.5, 1, 0.5], [0.62, 0.14, 1, 0.5, 0.62, 0.86]],
};

/** `text` on a circle, turning. A light goes around it. */
export function ring(x: number, y: number, radius: number, text: string, t: number, size = 15): Drawing[] {
  const letters = [...text];
  return letters.flatMap((letter, index) => {
    const turn = (index / letters.length) * Math.PI * 2 + (t / 30000) * Math.PI * 2;
    const phase = (((index / letters.length - t / 8000) % 1) + 1) % 1;
    const light = (1 - Math.cos(phase * Math.PI * 2)) / 2;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    return (LETTERS[letter] ?? []).flatMap((line) => {
      const points = line.map((_, i) => {
        const [u, v] = [(line[i - (i % 2)]! - 0.5) * size * 0.66, (line[i - (i % 2) + 1]! - 0.5) * size - radius];
        return i % 2 ? y + u * sin + v * cos : x + u * cos - v * sin;
      });
      const color = letter === ">" ? colors.gray : 0xffffff;
      return [
        ...[9, 6, 4].map((stroke): Drawing => ({ points, stroke, color, alpha: 0.09 * light * light })),
        { points, stroke: 2.1, color, alpha: 0.35 + 0.65 * light },
      ];
    });
  });
}

/** Rings that grow from a point and fade. */
export const waves = (x: number, y: number, radius: number, t: number, count = 4): Drawing[] => [
  ...Array.from({ length: count }, (_, i): Drawing => {
    const p = ((t / 3000 + i / count) % 1 + 1) % 1;
    const out = 1 - (1 - p) ** 2;
    return { circle: true, x, y, radius: 4 + (radius - 4) * out, color: "background", border: 0xffffff, borderWidth: 1, alpha: 0.55 * (1 - p) };
  }).sort((a, b) => (b as { radius: number }).radius - (a as { radius: number }).radius),
  { circle: true, x, y, radius: 4, color: 0xffffff, alpha: 0.85 },
];

const SPACING = 18;

/** A field of points. `wave` is the time since something hit it at (x, y). */
export function dots(width: number, height: number, base: number, wave?: { x: number; y: number; t: number }, hole?: { x: number; y: number; radius: number }): Drawing[] {
  const drawings: Drawing[] = [];
  const p = wave ? wave.t / 900 : 1;
  const front = 180 * (1 - 2 ** (-10 * p));
  const spread = 50 * (0.4 + p * 0.6);
  for (let y = SPACING / 2; y < height; y += SPACING) {
    for (let x = SPACING / 2; x < width; x += SPACING) {
      let alpha = base;
      if (hole) alpha *= Math.min(1, Math.max(0, (Math.hypot(x - hole.x, y - hole.y) - hole.radius) / 60));
      if (wave && p < 1) alpha += 0.5 * Math.exp(-((Math.hypot(x - wave.x, y - wave.y) - front) ** 2) / (2 * spread * spread)) * Math.exp(-3 * p);
      if (alpha > 0.01) drawings.push({ box: true, x: x - 1.5, y: y - 1.5, width: 3, height: 3, color: 0xffffff, alpha });
    }
  }
  return drawings;
}
