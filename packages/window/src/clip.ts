// Moves, combines and compares the areas that cut off shapes.
import type { Area, Clip, Shape } from ".";

export const movedClip = (clip: Clip, dx: number, dy: number): Clip => ({
  ...clip,
  x: clip.x + dx,
  y: clip.y + dy,
  ...(clip.round && { round: { ...clip.round, x: clip.round.x + dx, y: clip.round.y + dy } }),
});

/** What is in both. The round corners of the first one stay where they are. */
export function intersectClip(clip: Clip | undefined, area: Area): Clip {
  if (!clip) return area;
  const x = Math.max(clip.x, area.x);
  const y = Math.max(clip.y, area.y);
  const right = Math.min(clip.x + clip.width, area.x + area.width);
  const bottom = Math.min(clip.y + clip.height, area.y + area.height);
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y), ...(clip.round && { round: clip.round }) };
}

export const isSameRound = (a: Clip["round"], b: Clip["round"]): boolean =>
  a === b || (a !== undefined && b !== undefined && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height && a.radius === b.radius);

/** The shapes without the decoration behind the content. */
export const withoutBackdrops = (shapes: Shape[]): Shape[] => (shapes.some(({ backdrop }) => backdrop) ? shapes.filter(({ backdrop }) => !backdrop) : shapes);
