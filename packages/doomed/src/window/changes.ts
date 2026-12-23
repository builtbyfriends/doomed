// Finds which parts of the window a change touches, so that only those are drawn again.
import type { Area, Shape, Size } from ".";

/** Smooth edges and slanted letters can reach a little outside a shape. */
const MARGIN = 2;
/** With more areas than this, keeping them apart costs more than it saves. */
const MAX_AREAS = 8;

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
  const there = before.map((shape) => ("text" in shape && shape.clip ? { ...down(shape), clip: down(shape.clip) } : down(shape)));
  return { moved, areas: [added, ...changedAreas(there, after, size, added)] };
}

/** How far down most of the text moved, or 0. */
function movedBy(before: Shape[], after: Shape[]): number {
  const texts = (shapes: Shape[]) => shapes.filter((shape) => "text" in shape);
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
const keyOf = (shape: Shape) => JSON.stringify(shape, (_, value) => (typeof value === "number" ? rounded(value) : value));

/** The parts of the window that look different after a change, except in an area that is drawn again anyway. */
export function changedAreas(before: Shape[], after: Shape[], size: Size, drawn?: Area): Area[] {
  const old = before.map(keyOf);
  const now = after.map(keyOf);
  let start = 0;
  while (start < old.length && start < now.length && old[start] === now[start]) start++;
  let [oldEnd, nowEnd] = [old.length, now.length];
  while (oldEnd > start && nowEnd > start && old[oldEnd - 1] === now[nowEnd - 1]) {
    oldEnd--;
    nowEnd--;
  }
  const oldMiddle = old.slice(start, oldEnd);
  const nowMiddle = now.slice(start, nowEnd);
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
  const room = { x: shape.x - MARGIN, y: shape.y - MARGIN, width: width + 2 * MARGIN, height: height + 2 * MARGIN };
  return "text" in shape && shape.clip ? common(room, shape.clip) : room;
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
