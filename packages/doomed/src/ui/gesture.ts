// How fast a pointer moves, and where something ends up if it goes on at that speed. Both hosts use it for `DragEvent`.

interface Sample {
  t: number;
  x: number;
  y: number;
}

/** Only this much of the drag counts, so that the speed is the one at the release. */
const HORIZON_MS = 80;
/** A pointer that rested this long before the release isn't a flick. */
const REST_MS = 50;

export interface VelocityTracker {
  add(t: number, x: number, y: number): void;
  /** Pixels per millisecond, at time `t`. */
  at(t: number): { vx: number; vy: number };
}

export function createVelocityTracker(): VelocityTracker {
  let samples: Sample[] = [];
  return {
    add(t, x, y) {
      samples = samples.filter((sample) => t - sample.t <= HORIZON_MS);
      samples.push({ t, x, y });
    },
    at(t) {
      const recent = samples.filter((sample) => t - sample.t <= HORIZON_MS);
      const [first, last] = [recent[0], recent.at(-1)];
      if (!first || !last || t - last.t > REST_MS || last.t - first.t < 1) return { vx: 0, vy: 0 };
      const elapsed = last.t - first.t;
      return { vx: (last.x - first.x) / elapsed, vy: (last.y - first.y) / elapsed };
    },
  };
}

/** How far something still goes when it's released at `velocity` (pixels per millisecond) and slows down like a scroll view. */
export const projectDistance = (velocity: number, rate = 0.998): number => (velocity * rate) / (1 - rate);

/** A distance past a limit that gets harder to extend. `size` is the size of what is pulled. */
export const rubberBand = (distance: number, size: number): number =>
  size <= 0 ? 0 : (distance * size * 0.55) / (size + 0.55 * Math.abs(distance));

export type DragAxis = "x" | "y" | "both";

/** How far something with `drag` moves with the pointer. */
export const alongAxis = (axis: DragAxis | undefined, dx: number, dy: number): { x: number; y: number } => ({
  x: axis === "x" || axis === "both" ? dx : 0,
  y: axis === "y" || axis === "both" ? dy : 0,
});
