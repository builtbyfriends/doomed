import { type CanvasColor, type Drawing, lerp } from "doomed";

interface BoxLook {
  color?: CanvasColor;
  border?: CanvasColor;
  alpha?: number;
}

export const box = (x: number, y: number, width: number, height: number, { color = "surface", border = "borderStrong", alpha = 1 }: BoxLook = {}): Drawing => ({
  box: true, x, y, width, height, radius: 8, color, border, alpha,
});

export const words = (x: number, y: number, text: string, color: CanvasColor = "text", more: { bold?: boolean; mono?: boolean; alpha?: number; align?: "start" | "center" | "end" } = {}): Drawing => ({
  x, y, text, color, size: "sm", ...more,
});

/** Something small that goes from one place to another. It only shows on its way. */
export function packet(from: readonly [number, number], to: readonly [number, number], part: number, text: string, color: CanvasColor = "accent"): Drawing[] {
  if (part <= 0 || part >= 1) return [];
  const [x, y] = [lerp(from[0], to[0], part), lerp(from[1], to[1], part)];
  const width = text.length * 8.6 + 18;
  return [
    { box: true, x: x - width / 2, y: y - 13, width, height: 26, radius: 13, color },
    { ...(words(x, y - 9, text, "background", { bold: true, align: "center" }) as object) } as Drawing,
  ];
}

export const line = (points: number[], color: CanvasColor = "borderStrong"): Drawing => ({ points, stroke: 1.5, color });
