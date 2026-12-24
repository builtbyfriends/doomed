// Colors as hue, saturation and value, for color pickers.
import type { Drawing } from "../feature";

export interface Hsv {
  /** 0 to 360. */
  h: number;
  /** 0 to 1. */
  s: number;
  v: number;
}

/** "#6e56cf" and "6e56cf" and "#abc" as a number, or undefined. */
export function parseHex(text: string): number | undefined {
  const digits = text.trim().replace(/^#/, "");
  if (/^[0-9a-f]{6}$/i.test(digits)) return Number.parseInt(digits, 16);
  if (/^[0-9a-f]{3}$/i.test(digits)) return Number.parseInt([...digits].map((digit) => digit + digit).join(""), 16);
  return undefined;
}
export const toHex = (rgb: number) => `#${rgb.toString(16).padStart(6, "0")}`;
const parts = (rgb: number) => [(rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255] as const;
const join = (channels: readonly number[]) => channels.reduce((rgb, channel) => rgb * 256 + Math.round(Math.max(0, Math.min(255, channel))), 0);

export function hsvToRgb({ h, s, v }: Hsv): number {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255;
  };
  return join([channel(5), channel(3), channel(1)]);
}

export function rgbToHsv(rgb: number): Hsv {
  const [r, g, b] = parts(rgb).map((channel) => channel / 255) as [number, number, number];
  const high = Math.max(r, g, b);
  const range = high - Math.min(r, g, b);
  const sixth = !range ? 0 : high === r ? ((g - b) / range + 6) % 6 : high === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return { h: sixth * 60, s: high ? range / high : 0, v: high };
}

// All colors of a hue: more saturation to the right, darker to the bottom.
const known = new Map<string, Drawing[]>();
const [COLUMNS, ROWS] = [29, 20];

export function colorArea(h: number, width: number, height: number): Drawing[] {
  const hue = Math.round(h);
  const key = `${hue} ${width} ${height}`;
  let cells = known.get(key);
  if (cells) return cells;
  const [w, tall] = [width / COLUMNS, height / ROWS];
  cells = Array.from({ length: COLUMNS * ROWS }, (_, i): Drawing => {
    const [column, row] = [i % COLUMNS, Math.floor(i / COLUMNS)];
    return { box: true, x: column * w, y: row * tall, width: w + 0.5, height: tall + 0.5, color: hsvToRgb({ h: hue, s: (column + 0.5) / COLUMNS, v: 1 - (row + 0.5) / ROWS }) };
  });
  known.set(key, cells);
  return cells;
}
