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

/** All colors of a hue: more saturation to the right, darker to the bottom. */
export function colorArea(h: number, width: number, height: number): Drawing[] {
  const all = { box: true as const, x: 0, y: 0, width, height };
  return [
    { ...all, color: hsvToRgb({ h, s: 1, v: 1 }) },
    { ...all, color: 0xffffff, gradient: { to: 0xffffff, toAlpha: 0, angle: 90 } },
    { ...all, color: 0x000000, gradient: { to: 0x000000, toAlpha: 0, angle: 0 } },
  ];
}
