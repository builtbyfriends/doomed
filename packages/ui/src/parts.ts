// The parts of a drawing: controls without a look of their own, over what the drawing shows. The pointer goes through them.
import type { Element, PartPlace } from "./feature";

export const isPart = ({ props }: Element): boolean => props?.at !== undefined;

/** Overlays and the parts of a drawing don't take room next to other elements. */
export const isInFlow = (element: Element): boolean => element.type !== "Overlay" && element.type !== "Sound" && !isPart(element);

const LEAST = 0.004;
/** Where a part shows. What is out of view stays at the edge, so that it can still get the focus. */
export function placeOf({ x, y, width, height }: PartPlace): PartPlace {
  const along = (start: number, length: number) => {
    const from = Math.max(0, Math.min(1 - LEAST, start));
    return [from, Math.max(LEAST, Math.min(1, start + length) - from)] as const;
  };
  const [left, across] = along(x, width);
  const [top, down] = along(y, height);
  return { x: left, y: top, width: across, height: down };
}

/** The part at a point of the drawing, as ratios of its size: the one with the highest layer, or else the last one. */
export function partAt(siblings: readonly Element[], x: number, y: number): Element | undefined {
  let top: Element | undefined;
  for (const part of siblings) {
    const at: PartPlace | undefined = part.props?.at;
    if (!at || part.props.disabled || x < at.x || x >= at.x + at.width || y < at.y || y >= at.y + at.height) continue;
    if (!top || (at.layer ?? 0) >= (top.props.at.layer ?? 0)) top = part;
  }
  return top;
}

const DIRECTIONS: Record<string, readonly [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };

/** The closest part in the direction of an arrow key. What is straight ahead comes before what is off to the side. */
export function partTowards(parts: readonly Element[], from: Element, key: string): Element | undefined {
  const direction = DIRECTIONS[key];
  const start: PartPlace | undefined = from.props.at;
  if (!direction || !start) return undefined;
  const [dx, dy] = direction;
  let best: Element | undefined;
  let least = Infinity;
  for (const part of parts) {
    const at: PartPlace | undefined = part.props.at;
    if (part === from || !at) continue;
    const x = at.x + at.width / 2 - start.x - start.width / 2;
    const y = at.y + at.height / 2 - start.y - start.height / 2;
    const ahead = x * dx + y * dy;
    const aside = Math.abs(x * dy) + Math.abs(y * dx);
    if (ahead <= 0.001) continue;
    // Parts that overlap in the other direction are in the same row or column.
    const isInLine = dx !== 0 ? at.y < start.y + start.height && start.y < at.y + at.height : at.x < start.x + start.width && start.x < at.x + at.width;
    const distance = ahead + aside * (isInLine ? 0.5 : 3) + (isInLine ? 0 : 0.5);
    if (distance < least) [best, least] = [part, distance];
  }
  return best;
}
