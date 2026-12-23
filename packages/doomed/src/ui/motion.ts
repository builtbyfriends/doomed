// Pure, deterministic animation math helpers. Functions depend only on elapsed time or step so replays,
// tests, and tick-level snapshots always produce the exact same frame.

export type Easing = "linear" | "in" | "out" | "inOut";

/** Clamps `value` to `[min, max]`. */
export const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** Linearly interpolates from `from` to `to` at progress `t` in `[0, 1]`. */
export const lerp = (from: number, to: number, t: number): number => from + (to - from) * t;

/** Evaluates a cubic easing curve for normalized progress `t` in `[0, 1]`. */
export function ease(t: number, curve: Easing = "out"): number {
  const x = clamp(t, 0, 1);
  if (curve === "linear") return x;
  if (curve === "in") return x * x * x;
  if (curve === "out") return 1 - (1 - x) ** 3;
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

/** Deterministic transition between `from` and `to` over `durationMs` milliseconds. */
export function tween(from: number, to: number, elapsedMs: number, durationMs: number, curve: Easing = "out"): number {
  if (durationMs <= 0) return elapsedMs >= 0 ? to : from;
  return lerp(from, to, ease(elapsedMs / durationMs, curve));
}

/**
 * Closed-form deterministic damped spring from `from` to `to` at `elapsedMs` milliseconds.
 * Never accumulates floating-point drift across frames or replays.
 */
export function spring(from: number, to: number, elapsedMs: number, stiffness = 240, damping = 22): number {
  if (elapsedMs <= 0) return from;
  const t = elapsedMs / 1_000;
  const omega = Math.sqrt(stiffness);
  const zeta = damping / (2 * omega);
  const delta = from - to;
  let decay: number;
  if (zeta < 1) {
    const wd = omega * Math.sqrt(1 - zeta * zeta);
    decay = Math.exp(-zeta * omega * t) * (Math.cos(wd * t) + (zeta * omega / wd) * Math.sin(wd * t));
  } else if (Math.abs(zeta - 1) < 1e-6) {
    decay = Math.exp(-omega * t) * (1 + omega * t);
  } else {
    const sq = omega * Math.sqrt(zeta * zeta - 1);
    const r1 = -zeta * omega + sq;
    const r2 = -zeta * omega - sq;
    decay = (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r2 - r1);
  }
  return Math.abs(delta * decay) < 1e-4 ? to : to + delta * decay;
}
