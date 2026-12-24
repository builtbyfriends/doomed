import type { Drawing } from "doomed";

type Lines = { points: readonly number[]; stroke?: number };
type Shape = { x: number; y: number; width?: number; height?: number; radius?: number; size?: string; text?: string };

const isLine = (drawing: Drawing): boolean => "points" in drawing && !("x" in drawing);

/** Moves drawings. */
export const shift = (drawings: readonly Drawing[], dx: number, dy: number): Drawing[] =>
  drawings.map((drawing) => {
    if (isLine(drawing)) return { ...drawing, points: (drawing as Lines).points.map((n, i) => n + (i % 2 ? dy : dx)) } as Drawing;
    const { x, y } = drawing as Shape;
    return { ...drawing, x: x + dx, y: y + dy } as Drawing;
  });

export const LARGER = 1.28;
const NEXT: Record<string, string> = { xs: "sm", sm: "md", md: "lg", lg: "xl", xl: "xl" };

/** Makes drawings larger, for a stage with a lot of room. Text gets the next size. */
export const enlarge = (drawings: readonly Drawing[]): Drawing[] =>
  drawings.map((drawing) => {
    if (isLine(drawing)) {
      const { points, stroke } = drawing as Lines;
      return { ...drawing, points: points.map((n) => n * LARGER), ...(stroke && { stroke: stroke * 1.15 }) } as Drawing;
    }
    const { x, y, width, height, radius, size, text } = drawing as Shape;
    return {
      ...drawing,
      x: x * LARGER,
      y: y * LARGER,
      ...(width !== undefined && { width: width * LARGER, height: height! * LARGER }),
      ...(radius !== undefined && { radius: radius * LARGER }),
      ...(text !== undefined && { size: NEXT[size ?? "sm"] }),
    } as Drawing;
  });
