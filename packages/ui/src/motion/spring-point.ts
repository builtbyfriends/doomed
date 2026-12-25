// A point on a spring, for what an app draws itself. A feature spreads the fields into its state and steps them in a "frame" timer.
import { flag, number } from "@doomed/protocol/fields";
import { stepSpring } from "../motion";

export const springFields = (x = 0, y = 0) => ({ x: number(x), y: number(y), vx: number(0), vy: number(0), toX: number(x), toY: number(y), moving: flag(false), last: number(0) });
export interface SpringPoint { x: number; y: number; vx: number; vy: number; toX: number; toY: number; moving: boolean; last: number }

/** Sends it to a place. The speeds are in pixels per millisecond, as `DragEvent` has them. */
export function springTo(s: SpringPoint, x: number, y: number, vx = 0, vy = 0): void {
  Object.assign(s, { toX: x, toY: y, vx: vx * 1000, vy: vy * 1000, moving: true, last: 0 });
}
/** Puts it somewhere at once. */
export function springPlace(s: SpringPoint, x: number, y: number): void {
  Object.assign(s, { x, y, toX: x, toY: y, vx: 0, vy: 0, moving: false });
}
/** One frame. Gives true when it has arrived. */
export function springStep(s: SpringPoint, now: number, stiffness = 220, damping = 22): boolean {
  const passed = s.last ? Math.min(40, now - s.last) : 16;
  s.last = now;
  const x = stepSpring(s.x, s.vx, s.toX, passed, stiffness, damping);
  const y = stepSpring(s.y, s.vy, s.toY, passed, stiffness, damping);
  Object.assign(s, { x: x.value, vx: x.velocity, y: y.value, vy: y.velocity, moving: !(x.done && y.done) });
  return !s.moving;
}
