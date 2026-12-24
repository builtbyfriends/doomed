import type { CanvasColor, Drawing } from "doomed";
import { RAN, type ShapeName, shape } from "./motion";

export const WIDTH = 460;

/** The code of a version is a color. An update changes the color, and an action changes the shape. */
export const VERSION: CanvasColor[] = ["borderStrong", "warning", "success", "info"];

export const words = (
  x: number,
  y: number,
  text: string,
  { color = "text", ...more }: { color?: CanvasColor; bold?: boolean; mono?: boolean; alpha?: number; size?: "xs" | "sm" | "md" | "lg" | "xl"; align?: "start" | "center" | "end" } = {},
): Drawing => ({ x, y, text, color, size: "sm", ...more });

/** The small name above a part of a drawing. */
export const title = (x: number, y: number, text: string, align: "start" | "center" | "end" = "center"): Drawing => words(x, y, text.toUpperCase(), { size: "xs", mono: true, color: "muted", align });

export const line = (points: readonly number[], color: CanvasColor = "borderStrong", alpha = 1): Drawing => ({ points, stroke: 1.5, color, alpha });

interface CardLook {
  scale?: number;
  color?: CanvasColor;
  border?: CanvasColor;
  alpha?: number;
  /** From `flash`: it ran again. */
  ran?: number;
}

/** A box around its middle, so that it can pop. */
export function card(x: number, y: number, width: number, height: number, { scale = 1, color = "surface", border = "borderStrong", alpha = 1, ran = 0 }: CardLook = {}): Drawing[] {
  if (scale <= 0) return [];
  const [w, h] = [width * scale, height * scale];
  const box = { box: true as const, x: x - w / 2, y: y - h / 2, width: w, height: h, radius: 4 };
  return [{ ...box, color, border, borderWidth: 1.5, alpha }, ...(ran > 0 ? [{ ...box, color: RAN, alpha: ran }] : [])];
}

/** An app as people see it: the color is its version, and the shape is its state. */
export function appWindow(x: number, y: number, version: number, state: ShapeName | Drawing[], { scale = 1, ran = 0, alpha = 1 }: CardLook = {}): Drawing[] {
  if (scale <= 0) return [];
  const [w, h] = [150 * scale, 108 * scale];
  const [left, top] = [x - w / 2, y - h / 2];
  const color = VERSION[version]!;
  const bar = (at: number, width: number): Drawing => ({ box: true, x: left + 86 * scale, y: top + at * scale, width: width * scale, height: 7 * scale, radius: 2, color, alpha: alpha * 0.8 });
  return [
    ...card(x, y, 150, 108, { scale, border: color, alpha }),
    { box: true, x: left, y: top, width: w, height: 20 * scale, radius: 4, color, alpha },
    ...[0, 1, 2].map((dot): Drawing => ({ circle: true, x: left + (12 + dot * 10) * scale, y: top + 10 * scale, radius: 3 * scale, color: "background", alpha })),
    bar(44, 50),
    bar(60, 38),
    bar(76, 46),
    ...(typeof state === "string" ? shape(state, left + 44 * scale, top + 64 * scale, 19 * scale, { alpha }) : state),
    ...(ran > 0 ? [{ box: true as const, x: left, y: top, width: w, height: h, radius: 4, color: RAN, alpha: ran }] : []),
  ];
}

/** Where the state is in `appWindow`. */
export const stateIn = (x: number, y: number): [x: number, y: number, size: number] => [x - 31, y + 10, 19];

/** Code or a part of it: a block in the color of its version. */
export const block = (x: number, y: number, version: number, size = 34, scale = 1, alpha = 1): Drawing[] =>
  scale <= 0
    ? []
    : [
        ...card(x, y, size, size, { scale, color: VERSION[version]!, border: "background", alpha }),
        ...(size * scale > 24 ? [words(x, y - 9, `v${version}`, { color: "background", bold: true, align: "center", alpha })] : []),
      ];

const ROW = 252;

/** A process: its code, and room for its state. */
export const process = (x: number, version: number, { scale = 1, ran = 0, alpha = 1 } = {}): Drawing[] => [...card(x, ROW, 150, 80, { scale, ran, alpha }), ...block(x - 36, ROW, version, 42, scale, alpha)];
