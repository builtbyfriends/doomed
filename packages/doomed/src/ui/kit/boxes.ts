// Boxes that people move, and resize from their edges and corners.
export interface ResizableBox { x: number; y: number; width: number; height: number }
export interface ResizeLimits { width: number; height: number; minWidth: number; minHeight: number }

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** Which edges a point is on: "nw", "e", "move" for the inside, or nothing. */
export function boxPartAt({ x, y, width, height }: ResizableBox, px: number, py: number, reach = 12, inside = reach): string {
  if (px < x - reach || px > x + width + reach || py < y - reach || py > y + height + reach) return "";
  const at = (point: number, low: number, high: number, names: [string, string]) => (point <= low + inside ? names[0] : point >= high - inside ? names[1] : "");
  return at(py, y, y + height, ["n", "s"]) + at(px, x, x + width, ["w", "e"]) || "move";
}

/** The box after its part moved by a distance. It stays in the area and doesn't get too small. */
export function resizeBox(frame: ResizableBox, part: string, dx: number, dy: number, limits: ResizeLimits): ResizableBox {
  let { x, y, width, height } = frame;
  const [right, bottom] = [x + width, y + height];
  if (part === "move") {
    x = clamp(x + dx, 0, limits.width - width);
    y = clamp(y + dy, 0, limits.height - height);
  }
  if (part.includes("w")) { x = clamp(x + dx, 0, right - limits.minWidth); width = right - x; }
  if (part === "e" || part === "ne" || part === "se") width = clamp(width + dx, limits.minWidth, limits.width - x);
  if (part.startsWith("n")) { y = clamp(y + dy, 0, bottom - limits.minHeight); height = bottom - y; }
  if (part.startsWith("s")) height = clamp(height + dy, limits.minHeight, limits.height - y);
  return { x, y, width, height };
}
