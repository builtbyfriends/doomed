import { Canvas, type CanvasColor, type Drawing, Press } from "doomed";
import { BAR } from "../player/page";

export const GREEN = 0x34d399;
const DARK_GREEN = 0x10805a;

/** A line of one pixel. */
export const Line = ({ width = 1, height = 1 }: { width?: number; height?: number }) => <Canvas plain label="Line" width={width} height={height} shapes={[{ box: true, x: 0, y: 0, width, height, color: "border" }]} />;

export const small = (x: number, y: number, text: string, color: CanvasColor = "muted", more: { align?: "start" | "center" | "end"; bold?: boolean; alpha?: number } = {}): Drawing => ({ x, y, text, size: "sm", mono: true, color, ...more });

export type IconName = "home" | "restart" | "play" | "pause" | "up" | "down" | "github" | "right";

const stroke = (points: number[], color: CanvasColor = 0xc8c8c8): Drawing => ({ points, stroke: 1.6, color });

/** Icons around (x, y), 14 pixels large. */
export function icon(name: IconName, x: number, y: number): Drawing[] {
  const at = (points: number[]) => points.map((n, i) => n + (i % 2 ? y : x));
  const color = 0xc8c8c8;
  switch (name) {
    case "home":
      return [{ points: at([-7, -0.5, 0, -7, 7, -0.5, 5, -0.5, 5, 6, 1.8, 6, 1.8, 1.5, -1.8, 1.5, -1.8, 6, -5, 6, -5, -0.5]), fill: color, color, stroke: 1 }];
    case "restart": {
      const arc = Array.from({ length: 22 }, (_, i) => -Math.PI * 0.85 + (i / 21) * Math.PI * 1.7).flatMap((a) => [Math.cos(a) * 6, Math.sin(a) * 6]);
      return [stroke(at(arc)), stroke(at([-6.5, -7, -5.6, -2.6, -1.2, -3.4]))];
    }
    case "play":
      return [{ points: at([-4, -6, 6, 0, -4, 6]), fill: color, color, stroke: 1 }];
    case "pause":
      return [-4.5, 1.5].map((dx) => ({ box: true, x: x + dx, y: y - 6, width: 3, height: 12, color }));
    case "up":
    case "down": {
      const s = name === "up" ? 1 : -1;
      return [stroke(at([0, 6.5 * s, 0, -6.5 * s])), stroke(at([-5, -1.5 * s, 0, -6.5 * s, 5, -1.5 * s]))];
    }
    case "right":
      return [stroke(at([-6.5, 0, 6.5, 0])), stroke(at([1.5, -5, 6.5, 0, 1.5, 5]))];
    case "github":
      return [stroke(at([-3, -6, -8, 0, -3, 6])), stroke(at([3, -6, 8, 0, 3, 6]))];
  }
}

interface ButtonProps {
  label: string;
  onPress: () => void;
  width?: number;
  height?: number;
  shapes: readonly Drawing[];
}

/** A part of a bar that can be pressed. The drawing is what people see, and the label is what others get. */
export const Button = ({ label, onPress, width = BAR, height = BAR, shapes }: ButtonProps) => (
  <Press label={label} variant="ghost" flush onPress={onPress}>
    <Canvas plain label={label} width={width} height={height} shapes={shapes} />
  </Press>
);

/** One square for each section of a group: green when it's done, bright when people are in it. */
export const squares = (right: number, y: number, count: number, isDone: (i: number) => boolean, current: number, alpha = 1): Drawing[] =>
  Array.from({ length: count }, (_, i): Drawing => ({ box: true, x: right - (count - i) * 13, y: y - 3, width: 6, height: 6, color: i === current ? (isDone(i) ? GREEN : 0xffffff) : isDone(i) ? DARK_GREEN : 0x3c3c3c, alpha }));

/** A ring that shows how much of a chapter is done. */
export function progress(x: number, y: number, part: number): Drawing[] {
  const steps = Math.ceil(40 * part);
  const points = Array.from({ length: steps + 1 }, (_, i) => -Math.PI / 2 + (i / Math.max(1, steps)) * part * Math.PI * 2).flatMap((a) => [x + Math.cos(a) * 8, y + Math.sin(a) * 8]);
  return [{ circle: true, x, y, radius: 9, color: "background", border: 0x333333, borderWidth: 2 }, ...(part > 0 ? [{ points, stroke: 2, color: GREEN }] : [])];
}
