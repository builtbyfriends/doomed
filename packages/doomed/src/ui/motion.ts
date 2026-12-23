// Pure, deterministic animation math: closed-form velocity-preserving damped springs and perceptual OKLab color lerp.
// Every function is unconditionally stable across arbitrary dt (10-120 Hz VRR, tab wakeups, and virtual test clocks).

export type Easing = "linear" | "in" | "out" | "inOut";
/** Closed token motion presets mapped to M3 spring physics (`spatial`, `effects`, `gentle`) or instant (`none`). */
export type MotionPreset = "spatial" | "effects" | "gentle" | "none";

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

export interface SpringStep {
  value: number;
  velocity: number;
  done: boolean;
}

/**
 * Exact closed-form velocity-preserving damped harmonic oscillator step (`value`, `velocity` in units/sec -> next state after `dtMs`).
 * Unconditionally stable at any frame rate (10-120 Hz VRR or background wakeups) with zero integration drift.
 */
export function stepSpring(
  value: number,
  velocity: number,
  target: number,
  dtMs: number,
  stiffness = 400,
  damping = 28,
  posEpsilon = 0.25,
  velEpsilon = 1.0,
): SpringStep {
  if (dtMs <= 0) {
    const done = Math.abs(value - target) <= posEpsilon && Math.abs(velocity) <= velEpsilon;
    return done ? { value: target, velocity: 0, done: true } : { value, velocity, done: false };
  }
  const x0 = value - target;
  if (Math.abs(x0) <= posEpsilon && Math.abs(velocity) <= velEpsilon) {
    return { value: target, velocity: 0, done: true };
  }
  const t = dtMs / 1_000;
  const omega = Math.sqrt(Math.max(1e-4, stiffness));
  const zeta = Math.max(0, damping) / (2 * omega);
  let x: number;
  let v: number;

  if (zeta < 1 - 1e-4) {
    // Under-damped spring
    const wd = omega * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-zeta * omega * t);
    const c1 = x0;
    const c2 = (velocity + zeta * omega * x0) / wd;
    const cos = Math.cos(wd * t);
    const sin = Math.sin(wd * t);
    x = decay * (c1 * cos + c2 * sin);
    v = decay * ((c2 * wd - c1 * zeta * omega) * cos - (c1 * wd + c2 * zeta * omega) * sin);
  } else if (zeta <= 1 + 1e-4) {
    // Critically damped spring (zero overshoot)
    const decay = Math.exp(-omega * t);
    const c1 = x0;
    const c2 = velocity + omega * x0;
    x = decay * (c1 + c2 * t);
    v = decay * (c2 - omega * (c1 + c2 * t));
  } else {
    // Over-damped spring
    const sq = Math.sqrt(zeta * zeta - 1);
    const r1 = -omega * (zeta - sq);
    const r2 = -omega * (zeta + sq);
    const c2 = (velocity - r1 * x0) / (r2 - r1);
    const c1 = x0 - c2;
    const e1 = Math.exp(r1 * t);
    const e2 = Math.exp(r2 * t);
    x = c1 * e1 + c2 * e2;
    v = c1 * r1 * e1 + c2 * r2 * e2;
  }

  if (Math.abs(x) <= posEpsilon && Math.abs(v) <= velEpsilon) {
    return { value: target, velocity: 0, done: true };
  }
  return { value: target + x, velocity: v, done: false };
}

/**
 * Closed-form deterministic damped spring from `from` to `to` at `elapsedMs` milliseconds (zero initial velocity).
 * Never accumulates floating-point drift across frames or replays.
 */
export function spring(from: number, to: number, elapsedMs: number, stiffness = 240, damping = 22): number {
  if (elapsedMs <= 0) return from;
  return stepSpring(from, 0, to, elapsedMs, stiffness, damping, 1e-4, 1e-3).value;
}

// --- Perceptual OKLab color interpolation (avoids sRGB muddy grays & OKLCH zero-chroma hue jumps) ---

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c: number) => {
  const clamped = clamp(c, 0, 1);
  return Math.round((clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055) * 255);
};

function rgbToOklab(rgb: number): [number, number, number] {
  const r = toLinear(((rgb >> 16) & 0xff) / 255);
  const g = toLinear(((rgb >> 8) & 0xff) / 255);
  const b = toLinear((rgb & 0xff) / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToRgb(L: number, a: number, b: number): number {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  return (toSrgb(r) << 16) | (toSrgb(g) << 8) | toSrgb(bl);
}

/** Perceptually uniform color interpolation between two `0xRRGGBB` colors in OKLab space. */
export function lerpColor(from: number, to: number, t: number): number {
  if (from === to || t <= 0) return from;
  if (t >= 1) return to;
  const [L0, a0, b0] = rgbToOklab(from);
  const [L1, a1, b1] = rgbToOklab(to);
  return oklabToRgb(L0 + (L1 - L0) * t, a0 + (a1 - a0) * t, b0 + (b1 - b0) * t);
}
