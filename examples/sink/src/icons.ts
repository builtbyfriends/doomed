// Gives the icons of the sink to Doomed.
import { iconDrawing, registerIcon, type CanvasColor, type Drawing } from "doomed";
import { ICONS } from "./icon-lines";

export type SinkIcon = keyof typeof ICONS;

for (const [name, lines] of Object.entries(ICONS)) {
  registerIcon(
    name,
    lines.split("|").map((line) => ({
      kind: "line",
      stroke: line.startsWith("*") ? 0.2 : 1.3,
      fill: line.startsWith("*"),
      points: line.replace("*", "").split(" ").map(Number),
    })),
  );
}

/** An icon as shapes for a `Canvas`, with its top left at `x`, `y`. */
export const glyph = (name: SinkIcon, x: number, y: number, size: number, color: CanvasColor): Drawing[] => iconDrawing(name, x, y, size, color);
