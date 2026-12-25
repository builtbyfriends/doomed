// Which surfaces show what is behind the window. The blur is one layer below everything, so only the lowest surfaces can.
import { unmix } from "@doomed/protocol/tokens";
import { type Area, type Box, isBox, type Shape } from ".";
import { intersectClip } from "./clip";

/** Above this, nobody sees that the shapes on it are solid. */
const NEARLY_SOLID = 0.9;

const meets = (a: Area, b: Area) => a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;
const isIn = (a: Area, b: Area) => a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.width <= b.x + b.width + 0.5 && a.y + a.height <= b.y + b.height + 0.5;
/** What shows of a shape. A text doesn't always say how large it is. */
const areaOf = (shape: Shape): Area => intersectClip(shape.clip, "text" in shape ? { x: shape.x, y: shape.y, width: shape.width ?? 1, height: shape.height ?? shape.size } : shape);

/** Cuts the lowest surfaces with `glass` out of the background and makes them see-through, and mixes the plain boxes on them so that they are too. */
export function throughGlass(shapes: Shape[]): Shape[] {
  if (!shapes.some((shape) => isBox(shape) && shape.glass !== undefined)) return shapes;
  const panes: { box: Box; solid: Box[] }[] = [];
  const shown: Shape[] = [];
  for (const [index, shape] of shapes.entries()) {
    if (!isBox(shape)) {
      shown.push(shape);
      continue;
    }
    const area = areaOf(shape);
    if (shape.glass !== undefined && !shapes.slice(0, index).some((other) => meets(areaOf(other), area))) {
      panes.push({ box: shape, solid: [] });
      const { x, y, width, height, color, radius, alpha, clip } = shape;
      shown.push({ x, y, width, height, color, cuts: true, ...(radius !== undefined && { radius }), ...(alpha !== undefined && { alpha }), ...(clip && { clip }) });
      shown.push({ ...shape, alpha: shape.glass * (shape.alpha ?? 1) });
      continue;
    }
    const pane = panes.findLast(({ box }) => box.glass! < NEARLY_SOLID && isIn(area, areaOf(box)));
    const isPlain = shape.border === undefined && !shape.shadow && !shape.gradient && shape.alpha === undefined;
    if (pane && isPlain && !pane.solid.some((box) => meets(areaOf(box), area))) {
      const { color, alpha } = unmix(pane.box.color, shape.color);
      if (alpha > 0) shown.push({ ...shape, color, alpha });
      if (alpha < 1) continue;
    } else shown.push(shape);
    pane?.solid.push(shape);
  }
  return shown;
}
