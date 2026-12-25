// Closed 16x16 vector icon set rendered natively via Line/Box shapes on desktop and inline SVG on web.
import type { Shape } from "@doomed/window";
import type { CanvasColor, Drawing, Ink } from "../feature";
import { isColorToken, ownColorOf, type ColorToken, type Look } from "@doomed/protocol/tokens";
import { type IconPath, partsOf } from "./icon-path";

export type IconName =
  | "pencil"
  | "inbox"
  | "bot"
  | "clock"
  | "pr"
  | "board"
  | "hash"
  | "voice"
  | "sidebar"
  | "search"
  | "back"
  | "plus"
  | "more"
  | "check"
  | "filter"
  | "list"
  | "columns"
  | "file"
  | "sun"
  | "up"
  | "chevronDown"
  | "chevronRight"
  | "chevronUp"
  | "chevronLeft"
  | "close"
  | "refresh"
  | "upload"
  | "statusNeeds"
  | "statusWorking"
  | "statusQueued"
  | "statusDone"
  | "dot"
  | "pixelBot";

export interface IconPart {
  kind: "line" | "box";
  points?: number[];
  stroke?: number;
  /** Fills the area that the line goes around. */
  fill?: boolean;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  r?: number;
  border?: boolean;
  /** Optional tint fill (uses soft tint background when true, contrast ink when "eye"). */
  tone?: "main" | "tint" | "eye";
}

function rectPoints(x: number, y: number, w: number, h: number): number[] {
  return [x, y, x + w, y, x + w, y + h, x, y + h, x, y];
}

function circlePoints(cx: number, cy: number, r: number, steps = 16, start = 0, end = Math.PI * 2): number[] {
  const pts: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = start + ((end - start) * i) / steps;
    pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  return pts;
}

const DASHED_RING: IconPart[] = [0, 1, 2, 3, 4, 5].map((i) => {
  const a0 = (i * Math.PI) / 3 + 0.14;
  const a1 = a0 + Math.PI / 3 - 0.34;
  return { kind: "line", points: circlePoints(8, 8, 5.2, 4, a0, a1), stroke: 1.4 };
});

export const ICON_DATA: Record<string, IconPart[]> = {
  pencil: [
    { kind: "line", points: [3, 13, 4, 10, 11, 3, 13, 5, 6, 12, 3, 13], stroke: 1.4 },
    { kind: "line", points: [9.5, 4.5, 11.5, 6.5], stroke: 1.3 },
  ],
  inbox: [
    { kind: "line", points: rectPoints(2.4, 3.2, 11.2, 9.6), stroke: 1.4 },
    { kind: "line", points: [2.5, 9, 5.5, 9, 6.6, 10.6, 9.4, 10.6, 10.5, 9, 13.5, 9], stroke: 1.4 },
  ],
  bot: [
    { kind: "line", points: rectPoints(2.8, 4.6, 10.4, 8.2), stroke: 1.4 },
    { kind: "line", points: [8, 2.2, 8, 4.6], stroke: 1.4 },
    { kind: "box", x: 5.4, y: 7.6, w: 1.5, h: 1.8, r: 0.6 },
    { kind: "box", x: 9.1, y: 7.6, w: 1.5, h: 1.8, r: 0.6 },
  ],
  clock: [
    { kind: "line", points: circlePoints(8, 8, 5.6, 18), stroke: 1.4 },
    { kind: "line", points: [8, 4.8, 8, 8, 10.4, 9.4], stroke: 1.4 },
  ],
  pr: [
    { kind: "line", points: circlePoints(4.5, 4.2, 1.7, 10), stroke: 1.4 },
    { kind: "line", points: circlePoints(4.5, 12, 1.7, 10), stroke: 1.4 },
    { kind: "line", points: circlePoints(11.5, 12, 1.7, 10), stroke: 1.4 },
    { kind: "line", points: [4.5, 6, 4.5, 10.2], stroke: 1.4 },
    { kind: "line", points: [11.5, 10.2, 11.5, 5.6, 9.4, 4.2, 7.6, 4.2], stroke: 1.4 },
  ],
  board: [
    { kind: "line", points: rectPoints(2.4, 2.8, 11.2, 10.4), stroke: 1.4 },
    { kind: "line", points: [6.2, 3, 6.2, 13], stroke: 1.3 },
    { kind: "line", points: [9.8, 3, 9.8, 13], stroke: 1.3 },
  ],
  hash: [
    { kind: "line", points: [6.2, 2.8, 4.8, 13.2], stroke: 1.5 },
    { kind: "line", points: [11.2, 2.8, 9.8, 13.2], stroke: 1.5 },
    { kind: "line", points: [3, 6, 13, 6], stroke: 1.5 },
    { kind: "line", points: [2.5, 10, 12.5, 10], stroke: 1.5 },
  ],
  voice: [
    { kind: "line", points: [3, 6.5, 5.5, 6.5, 8.5, 4, 8.5, 12, 5.5, 9.5, 3, 9.5, 3, 6.5], stroke: 1.4 },
    { kind: "line", points: circlePoints(9.2, 8, 2.5, 8, -0.8, 0.8), stroke: 1.4 },
    { kind: "line", points: circlePoints(9.2, 8, 4.5, 8, -0.9, 0.9), stroke: 1.3 },
  ],
  sidebar: [
    { kind: "line", points: rectPoints(2.4, 3.2, 11.2, 9.6), stroke: 1.4 },
    { kind: "line", points: [6, 3.5, 6, 12.5], stroke: 1.3 },
  ],
  search: [
    { kind: "line", points: circlePoints(7, 7, 4.2, 16), stroke: 1.5 },
    { kind: "line", points: [10.2, 10.2, 13.4, 13.4], stroke: 1.6 },
  ],
  back: [
    { kind: "line", points: [12.5, 8, 3.8, 8], stroke: 1.5 },
    { kind: "line", points: [7.2, 4.4, 3.6, 8, 7.2, 11.6], stroke: 1.5 },
  ],
  plus: [
    { kind: "line", points: [8, 3.5, 8, 12.5], stroke: 1.5 },
    { kind: "line", points: [3.5, 8, 12.5, 8], stroke: 1.5 },
  ],
  more: [
    { kind: "box", x: 3, y: 7, w: 2, h: 2, r: 1 },
    { kind: "box", x: 7, y: 7, w: 2, h: 2, r: 1 },
    { kind: "box", x: 11, y: 7, w: 2, h: 2, r: 1 },
  ],
  check: [{ kind: "line", points: [3.2, 8.2, 6.4, 11.4, 12.8, 4.6], stroke: 1.6 }],
  filter: [
    { kind: "line", points: [2.8, 4.5, 13.2, 4.5], stroke: 1.5 },
    { kind: "line", points: [4.6, 8, 11.4, 8], stroke: 1.5 },
    { kind: "line", points: [6.4, 11.5, 9.6, 11.5], stroke: 1.5 },
  ],
  list: [
    { kind: "line", points: [3, 4.5, 13, 4.5], stroke: 1.5 },
    { kind: "line", points: [3, 8, 13, 8], stroke: 1.5 },
    { kind: "line", points: [3, 11.5, 13, 11.5], stroke: 1.5 },
  ],
  columns: [
    { kind: "line", points: rectPoints(2.6, 3.2, 10.8, 9.6), stroke: 1.4 },
    { kind: "line", points: [6.2, 3.5, 6.2, 12.5], stroke: 1.3 },
    { kind: "line", points: [9.8, 3.5, 9.8, 12.5], stroke: 1.3 },
  ],
  file: [
    { kind: "line", points: [4, 2.5, 9.5, 2.5, 12, 5, 12, 13.5, 4, 13.5, 4, 2.5], stroke: 1.4 },
    { kind: "line", points: [9.2, 2.6, 9.2, 5.2, 11.8, 5.2], stroke: 1.3 },
  ],
  sun: [
    { kind: "line", points: circlePoints(8, 8, 2.6, 12), stroke: 1.4 },
    { kind: "line", points: [8, 2.2, 8, 3.6], stroke: 1.4 },
    { kind: "line", points: [8, 12.4, 8, 13.8], stroke: 1.4 },
    { kind: "line", points: [2.2, 8, 3.6, 8], stroke: 1.4 },
    { kind: "line", points: [12.4, 8, 13.8, 8], stroke: 1.4 },
    { kind: "line", points: [3.9, 3.9, 4.9, 4.9], stroke: 1.4 },
    { kind: "line", points: [11.1, 11.1, 12.1, 12.1], stroke: 1.4 },
    { kind: "line", points: [11.1, 4.9, 12.1, 3.9], stroke: 1.4 },
    { kind: "line", points: [3.9, 12.1, 4.9, 11.1], stroke: 1.4 },
  ],
  up: [
    { kind: "line", points: [8, 12.5, 8, 3.8], stroke: 1.6 },
    { kind: "line", points: [4.5, 7.2, 8, 3.6, 11.5, 7.2], stroke: 1.6 },
  ],
  chevronUp: [{ kind: "line", points: [4.5, 9.8, 8, 6.2, 11.5, 9.8], stroke: 1.5 }],
  chevronLeft: [{ kind: "line", points: [9.8, 4.5, 6.2, 8, 9.8, 11.5], stroke: 1.5 }],
  close: [
    { kind: "line", points: [4, 4, 12, 12], stroke: 1.5 },
    { kind: "line", points: [12, 4, 4, 12], stroke: 1.5 },
  ],
  refresh: [
    { kind: "line", points: circlePoints(8, 8, 5.2, 16, -0.3, -Math.PI * 1.8), stroke: 1.4 },
    { kind: "line", points: [13.4, 3, 13.4, 6.4, 10, 6.4], stroke: 1.4 },
  ],
  upload: [
    { kind: "line", points: [8, 10, 8, 2.8], stroke: 1.4 },
    { kind: "line", points: [5, 5.6, 8, 2.8, 11, 5.6], stroke: 1.4 },
    { kind: "line", points: [2.8, 9.6, 2.8, 13, 13.2, 13, 13.2, 9.6], stroke: 1.4 },
  ],
  chevronDown: [{ kind: "line", points: [4.5, 6.2, 8, 9.8, 11.5, 6.2], stroke: 1.5 }],
  chevronRight: [{ kind: "line", points: [6.2, 4.5, 9.8, 8, 6.2, 11.5], stroke: 1.5 }],
  statusNeeds: [
    { kind: "line", points: circlePoints(8, 8, 5.2, 16), stroke: 1.5 },
    { kind: "box", x: 6.2, y: 6.2, w: 3.6, h: 3.6, r: 1.8 },
  ],
  statusWorking: [{ kind: "line", points: circlePoints(8, 8, 5.2, 16), stroke: 1.5 }],
  statusQueued: DASHED_RING,
  statusDone: [
    { kind: "line", points: circlePoints(8, 8, 5.4, 16), stroke: 1.4 },
    { kind: "line", points: [5.4, 8.2, 7.2, 10, 10.8, 6.2], stroke: 1.5 },
  ],
  dot: [{ kind: "box", x: 5, y: 5, w: 6, h: 6, r: 3 }],
  pixelBot: [
    { kind: "box", x: 1, y: 1, w: 14, h: 14, r: 4, tone: "tint" },
    { kind: "box", x: 7.2, y: 2.2, w: 1.6, h: 1.8, r: 0.5, tone: "main" },
    { kind: "box", x: 3.6, y: 4.5, w: 8.8, h: 7.6, r: 2, tone: "main" },
    { kind: "box", x: 5.4, y: 7, w: 1.6, h: 2, r: 0.5, tone: "eye" },
    { kind: "box", x: 9, y: 7, w: 1.6, h: 2, r: 0.5, tone: "eye" },
  ],
};

/**
 * Adds an icon for `<Icon name="..." />`, from the path of an SVG: `registerIcon("heart", { viewBox: 24, path: "M12 21C..." })`.
 * It also takes parts that are already points on a 16 × 16 grid.
 */
export function registerIcon(name: string, icon: IconPath | (IconPath | IconPart)[]): void {
  try {
    ICON_DATA[name] = [icon].flat().flatMap((part) => ("path" in part ? partsOf(part) : [part]));
  } catch (error) {
    throw new Error(`The icon "${name}" can't be drawn. ${(error as Error).message}`);
  }
}

/** An icon as shapes for a `Canvas`, with its top left at `x`, `y`. */
export function iconDrawing(name: IconName | (string & {}), x: number, y: number, size: number, color: CanvasColor): Drawing[] {
  const scale = size / 16;
  return (ICON_DATA[name] ?? []).map((part): Drawing =>
    part.kind === "box"
      ? { box: true, x: x + (part.x ?? 0) * scale, y: y + (part.y ?? 0) * scale, width: (part.w ?? 0) * scale, height: (part.h ?? 0) * scale, radius: (part.r ?? 0) * scale, color }
      : { points: (part.points ?? []).map((value, i) => value * scale + (i % 2 ? y : x)), stroke: (part.stroke ?? 1.5) * scale, color, ...(part.fill && { fill: color }) },
  );
}

/** Converts an icon token into native Box & Line shapes scaled to `size` pixels. */
export function iconShapes(name: IconName | string, size: number, colorName: Ink | ColorToken | undefined, inheritedInk: number, look: Look): Shape[] {
  const parts = ICON_DATA[name];
  if (!parts) return [];
  const scale = size / 16;
  const own = isColorToken(colorName) ? ownColorOf(look, colorName) : undefined;
  const mainColor = own ? own.ink : colorName ? look.color[colorName as Ink] : inheritedInk;
  const tintColor = own
    ? own.tint.fill
    : colorName && colorName !== "text" && colorName !== "muted"
      ? look.tint[colorName as Exclude<Ink, "text" | "muted">].fill
      : look.color.control;
  const eyeColor = look.color.background;
  const shapes: Shape[] = [];
  for (const part of parts) {
    const col = part.tone === "tint" ? tintColor : part.tone === "eye" ? eyeColor : mainColor;
    if (part.kind === "box") {
      const x = Math.round((part.x ?? 0) * scale);
      const y = Math.round((part.y ?? 0) * scale);
      const width = Math.max(1, Math.round((part.w ?? 0) * scale));
      const height = Math.max(1, Math.round((part.h ?? 0) * scale));
      const radius = Math.round((part.r ?? 0) * scale);
      if (part.border) {
        shapes.push({ x, y, width, height, color: look.color.surface, border: col, borderWidth: Math.max(1, 1.3 * scale), radius });
      } else {
        shapes.push({ x, y, width, height, color: col, radius });
      }
    } else if (part.points && part.points.length >= 4) {
      const raw = part.points;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < raw.length; i += 2) {
        const px = raw[i]! * scale;
        const py = raw[i + 1]! * scale;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
      const stroke = Math.max(part.fill ? 0.2 : 1, (part.stroke ?? 1.5) * scale);
      const pad = Math.ceil(stroke);
      const bx = Math.floor(minX) - pad;
      const by = Math.floor(minY) - pad;
      const rel: number[] = [];
      for (let i = 0; i + 1 < raw.length; i += 2) {
        const px = raw[i];
        const py = raw[i + 1];
        if (px === undefined || py === undefined) continue;
        rel.push(px * scale - bx);
        rel.push(py * scale - by);
      }
      shapes.push({
        x: bx,
        y: by,
        width: Math.ceil(maxX - bx) + pad,
        height: Math.ceil(maxY - by) + pad,
        points: rel,
        stroke,
        color: col,
        ...(part.fill && { fill: col }),
      });
    }
  }
  return shapes;
}
