// Finds which parts of the window a change touches, so that only those are drawn again.
import type { Area, Box, Clip, Shape, Size, TextLine } from ".";
import { movedClip } from "./clip";
import { boldKey } from "../text";

/** Smooth edges and slanted letters can reach a little outside a shape. */
const MARGIN = 2;
/** With more areas than this, keeping them apart costs more than it saves. */
const MAX_AREAS = 8;
/** With more shapes than this between the first and the last change, finding the ones that stayed costs more than drawing them. */
const MAX_COMPARED = 200;

export interface Repaint {
  /** How far down what is there can move before the areas are drawn. */
  moved: number;
  areas: Area[];
}

/** The least that has to be drawn after a change. Scrolling moves most of the picture, so only what comes in is new. */
export function repaint(before: Shape[], after: Shape[], size: Size, scale: number): Repaint {
  const moved = movedBy(before, after);
  // Half a pixel would blur what moves.
  const wholePixels = Math.abs(moved * scale - Math.round(moved * scale)) < 0.001;
  if (moved === 0 || !wholePixels || Math.abs(moved) >= size.height) return { moved: 0, areas: changedAreas(before, after, size) };
  const height = Math.min(size.height, Math.abs(moved) + MARGIN);
  const added = { x: 0, y: moved > 0 ? 0 : size.height - height, width: size.width, height };
  const down = <T extends { y: number }>(item: T): T => ({ ...item, y: item.y + moved });
  const there = before.map((shape) => ("clip" in shape && shape.clip ? { ...down(shape), clip: movedClip(shape.clip, 0, moved) } : down(shape)));
  return { moved, areas: [added, ...changedAreas(there, after, size, added)] };
}

/** How far down most of the text moved, or 0. */
function movedBy(before: Shape[], after: Shape[]): number {
  if (before.length === after.length) {
    let unchanged = true;
    for (let index = 0; index < before.length; index++) {
      const a = before[index]!;
      const b = after[index]!;
      if ("text" in a !== "text" in b || ("text" in a && "text" in b && (a.x !== b.x || a.y !== b.y || a.text !== b.text))) {
        unchanged = false;
        break;
      }
    }
    if (unchanged) return 0;
  }
  // Only unclipped page-level text votes for whole-window scroll blits; clipped nested <Scroll> text repaints in place.
  const texts = (shapes: Shape[]) => shapes.filter((shape): shape is TextLine => "text" in shape && !shape.clip);
  const places = new Map<string, number | undefined>();
  // Text that is there twice doesn't tell which one moved where.
  for (const { text, x, y } of texts(before)) places.set(`${x} ${text}`, places.has(`${x} ${text}`) ? undefined : y);
  const votes = new Map<number, number>();
  for (const { text, x, y } of texts(after)) {
    const place = places.get(`${x} ${text}`);
    if (place === undefined) continue;
    const by = rounded(y - place);
    votes.set(by, (votes.get(by) ?? 0) + 1);
  }
  const [by, count] = [...votes].reduce((most, vote) => (vote[1] > most[1] ? vote : most), [0, 0]);
  return count > places.size / 2 ? by : 0;
}

/** Adding and subtracting the same number can leave a tiny difference. */
const rounded = (value: number) => Math.round(value * 1_000) / 1_000;
const roundInt = (value: number | undefined) => (value === undefined ? "" : Math.round(value * 1_000));
const sameNum = (a: number | undefined, b: number | undefined) =>
  a === b || (a !== undefined && b !== undefined && Math.round(a * 1_000) === Math.round(b * 1_000));
const sameArea = (a: Area | undefined, b: Area | undefined) =>
  a === b || (a !== undefined && b !== undefined && sameNum(a.x, b.x) && sameNum(a.y, b.y) && sameNum(a.width, b.width) && sameNum(a.height, b.height));
const sameClip = (a: Clip | undefined, b: Clip | undefined) =>
  a === b || (sameArea(a, b) && sameArea(a?.round, b?.round) && sameNum(a?.round?.radius, b?.round?.radius));
const areaKey = (c: Area) => `${roundInt(c.x)},${roundInt(c.y)},${roundInt(c.width)},${roundInt(c.height)}`;
const clipKey = (c: Clip | undefined) => (c ? `${areaKey(c)}${c.round ? `,${areaKey(c.round)},${roundInt(c.round.radius)}` : ""}` : "");

const alphaKey = (a: number | undefined) => (a === undefined || a >= 0.999 ? "" : Math.round(a * 1_000));
const sameAlpha = (a: number | undefined, b: number | undefined) => Math.round((a ?? 1) * 1_000) === Math.round((b ?? 1) * 1_000);

const gradientKey = (g: Box["gradient"]) => (g ? `${g.to},${g.toAlpha ?? 1},${g.radial ? "r" : (g.angle ?? 180)}` : "");

function keyOf(shape: Shape): string {
  if ("text" in shape) {
    return `T|${roundInt(shape.x)},${roundInt(shape.y)},${roundInt(shape.width)},${roundInt(shape.height)}|${shape.size}|${boldKey(shape.bold)}|${shape.mono ? 1 : 0}|${shape.serif ? 1 : 0}|${shape.italic ? 1 : 0}|${shape.color}|${alphaKey(shape.alpha)}|${clipKey(shape.clip)}|${shape.text}`;
  }
  if ("batch" in shape) {
    const src = shape.shm ? `s:${shape.shm.slot}:${shape.shm.offset}:${shape.shm.gen}` : shape.data ? `d:${shape.data.byteLength}:${Bun.hash(shape.data)}` : "";
    return `A|${shape.batch}|${roundInt(shape.x)},${roundInt(shape.y)},${roundInt(shape.width)},${roundInt(shape.height)}|${shape.count}|${shape.palette.join(",")}|${clipKey(shape.clip)}|${src}`;
  }
  if ("image" in shape) {
    return `I|${roundInt(shape.x)},${roundInt(shape.y)},${roundInt(shape.width)},${roundInt(shape.height)}|${shape.fit ?? ""}|${roundInt(shape.radius)}|${alphaKey(shape.alpha)}|${clipKey(shape.clip)}|${shape.image}`;
  }
  if ("points" in shape) {
    let pts = "";
    for (let i = 0; i < shape.points.length; i++) pts += (i ? "," : "") + Math.round(shape.points[i]! * 1_000);
    return `L|${roundInt(shape.x)},${roundInt(shape.y)},${roundInt(shape.width)},${roundInt(shape.height)}|${roundInt(shape.stroke)}|${shape.color}|${shape.fill ?? ""}|${alphaKey(shape.alpha)}|${clipKey(shape.clip)}|${pts}`;
  }
  return `B|${shape.cuts ? "c" : ""}|${gradientKey(shape.gradient)}|${roundInt(shape.x)},${roundInt(shape.y)},${roundInt(shape.width)},${roundInt(shape.height)}|${shape.color}|${shape.border ?? ""}|${roundInt(shape.borderWidth)}|${roundInt(shape.radius)}|${shape.shadow ?? ""}|${alphaKey(shape.alpha)}|${clipKey(shape.clip)}`;
}

/** Fast structural equality for Shape values, matching `keyOf`. */
function isSame(a: Shape | undefined, b: Shape | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (!sameNum(a.x, b.x) || !sameNum(a.y, b.y) || !sameNum(a.width, b.width) || !sameNum(a.height, b.height)) return false;
  if ("text" in a) {
    return "text" in b && a.text === b.text && a.size === b.size && a.bold === b.bold && Boolean(a.mono) === Boolean(b.mono) && Boolean(a.serif) === Boolean(b.serif) && Boolean(a.italic) === Boolean(b.italic) && a.color === b.color && sameAlpha(a.alpha, b.alpha) && sameClip(a.clip, b.clip);
  }
  if ("batch" in a) {
    if (!("batch" in b) || a.batch !== b.batch || a.count !== b.count || !sameClip(a.clip, b.clip)) return false;
    if (a.palette !== b.palette) {
      if (a.palette.length !== b.palette.length) return false;
      for (let i = 0; i < a.palette.length; i++) if (a.palette[i] !== b.palette[i]) return false;
    }
    if (a.shm || b.shm) {
      return a.shm !== undefined && b.shm !== undefined && a.shm.slot === b.shm.slot && a.shm.offset === b.shm.offset && a.shm.length === b.shm.length && a.shm.gen === b.shm.gen;
    }
    if (a.data === b.data) return true;
    return a.data !== undefined && b.data !== undefined && Buffer.compare(a.data, b.data) === 0;
  }
  if ("image" in a) {
    return "image" in b && a.image === b.image && a.fit === b.fit && sameNum(a.radius, b.radius) && sameAlpha(a.alpha, b.alpha) && sameClip(a.clip, b.clip);
  }
  if ("points" in a) {
    if (!("points" in b) || a.color !== b.color || a.fill !== b.fill || !sameNum(a.stroke, b.stroke) || !sameAlpha(a.alpha, b.alpha) || !sameClip(a.clip, b.clip)) return false;
    if (a.points.length !== b.points.length) return false;
    for (let i = 0; i < a.points.length; i++) if (!sameNum(a.points[i], b.points[i])) return false;
    return true;
  }
  return !("text" in b) && !("batch" in b) && !("image" in b) && !("points" in b) && Boolean(a.cuts) === Boolean(b.cuts) && a.color === b.color && gradientKey(a.gradient) === gradientKey(b.gradient) && a.border === b.border && sameNum(a.borderWidth, b.borderWidth) && sameNum(a.radius, b.radius) && a.shadow === b.shadow && sameAlpha(a.alpha, b.alpha) && sameClip(a.clip, b.clip);
}

/** The parts of the window that look different after a change, except in an area that is drawn again anyway. */
export function changedAreas(before: Shape[], after: Shape[], size: Size, drawn?: Area): Area[] {
  let start = 0;
  while (start < before.length && start < after.length && isSame(before[start], after[start])) start++;
  let [oldEnd, nowEnd] = [before.length, after.length];
  while (oldEnd > start && nowEnd > start && isSame(before[oldEnd - 1], after[nowEnd - 1])) {
    oldEnd--;
    nowEnd--;
  }
  if (oldEnd - start <= 1 && nowEnd - start <= 1) {
    const areas: Area[] = [];
    if (oldEnd > start) add(areas, before[start]!, size, drawn);
    if (nowEnd > start) add(areas, after[start]!, size, drawn);
    return areas;
  }
  if (Math.max(oldEnd, nowEnd) - start > MAX_COMPARED) {
    const whole = { x: 0, y: 0, ...size };
    const rooms = [...before.slice(start, oldEnd), ...after.slice(start, nowEnd)].map((shape) => common(roomOf(shape), whole));
    const visible = rooms.filter(({ width, height }) => width > 0 && height > 0);
    return visible.length > 0 ? [visible.reduce(around)] : [];
  }
  const oldMiddle = before.slice(start, oldEnd).map(keyOf);
  const nowMiddle = after.slice(start, nowEnd).map(keyOf);
  const inBoth = new Set(oldMiddle).intersection(new Set(nowMiddle));
  const kept = (keys: string[]) => keys.filter((key) => inBoth.has(key));
  // Shapes that are in both only look the same if they also cover each other in the same order.
  if (kept(oldMiddle).join("\n") !== kept(nowMiddle).join("\n")) inBoth.clear();

  const areas: Area[] = [];
  oldMiddle.forEach((key, index) => !inBoth.has(key) && add(areas, before[start + index]!, size, drawn));
  nowMiddle.forEach((key, index) => !inBoth.has(key) && add(areas, after[start + index]!, size, drawn));
  return areas.length > MAX_AREAS ? [areas.reduce(around)] : areas;
}

/** Whether drawing an area again needs this shape. */
export function reaches(shape: Shape, area: Area): boolean {
  const { width, height } = common(roomOf(shape), area);
  return width > 0 && height > 0;
}

function roomOf(shape: Shape): Area {
  // Text that doesn't say how much room it takes can reach any end of the window.
  const width = shape.width ?? Infinity;
  const height = shape.height ?? ("text" in shape ? shape.size * 2 : 0);
  const shadowPad =
    "shadow" in shape && shape.shadow
      ? shape.shadow === "lg"
        ? 36
        : shape.shadow === "md"
          ? 18
          : 6
      : 0;
  const margin = "batch" in shape ? 0 : Math.max(MARGIN, shadowPad);
  const room = { x: shape.x - margin, y: shape.y - margin, width: width + 2 * margin, height: height + 2 * margin };
  return "clip" in shape && shape.clip ? common(room, shape.clip) : room;
}

function add(areas: Area[], shape: Shape, size: Size, drawn?: Area): void {
  let area = common(roomOf(shape), { x: 0, y: 0, ...size });
  if (area.width <= 0 || area.height <= 0) return;
  if (drawn && area.y >= drawn.y && area.y + area.height <= drawn.y + drawn.height) return;
  // The larger area can reach others that the first one didn't.
  for (let index = 0; index < areas.length; index++) {
    const overlap = common(area, areas[index]!);
    if (overlap.width <= 0 || overlap.height <= 0) continue;
    area = around(area, areas.splice(index, 1)[0]!);
    index = -1;
  }
  areas.push(area);
}

function common(a: Area, b: Area): Area {
  const [x, y] = [Math.max(a.x, b.x), Math.max(a.y, b.y)];
  return { x, y, width: Math.min(a.x + a.width, b.x + b.width) - x, height: Math.min(a.y + a.height, b.y + b.height) - y };
}

function around(a: Area, b: Area): Area {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}
