// Restrained Deathcore / 35mm Dark-Film Visual Kit for 1080p60 CoreGraphics + ffmpeg rendering.
// Tasteful millennial-horror restraint (A24 / early-2000s 35mm film / modern extreme-metal minimalism):
// - Deep matte film-black + bleached bone-white + cool ash + sparse muted oxblood crimson
// - Fine photographic 35mm Kodak Tri-X film grain and gentle natural optical vignette (no RGB shift, no VHS gimmicks, no strobe)
// - Clean, razor-legible full-bleed dark Doomed app UI + understated typography + iconic winged DOOMED sigil
import { resolve } from "node:path";
import { clamp } from "../../packages/doomed/src/ui/motion";
import type { Area, Box, ImageShape, Line, Shape, TextLine } from "../../packages/doomed/src/window";
import { textWidth } from "../../packages/doomed/src/window/macos-text";

export const W = 1280;
export const H = 720;
export const FPS = 60;
export const SCALE = 1.5; // 1280x720 logical -> exact 1920x1080 Full HD Retina

export const LOGO_WHITE = resolve(import.meta.dir, "../../docs/images/doomed-logo-5x2.png");
export const LOGO_INK = resolve(import.meta.dir, "../../docs/images/doomed-logo-5x2-ink.png");

/** Restrained matte-black, bone-white, cool ash, and muted oxblood palette. */
export const FILM = {
  bg: 0x09090a,
  panel: 0x101012,
  card: 0x161619,
  cardHi: 0x1d1d21,
  border: 0x28282c,
  borderHi: 0x424147,
  dim: 0x5c5b5e,
  ash: 0x8e8c87,
  bone: 0xe6e2d8,
  boneBright: 0xf4f1ea,
  oxblood: 0xb82932, // Muted dried-crimson accent (used sparingly)
  oxbloodSoft: 0x261012,
  oxbloodLine: 0x6e1f24,
  black: 0x030304,
};

/** Subtle, authentic 35mm silver-halide fine film grain + gentle natural darkroom vignette (zero RGB gimmick). */
export const SUBTLE_FILM_VF =
  "noise=c0s=9:c0f=t+u:c1s=2:c1f=t," +
  "vignette=angle=PI/5.2:eval=init," +
  "eq=contrast=1.04:saturation=0.90:gamma=0.98";

export const box = (x: number, y: number, width: number, height: number, color: number, opts: Partial<Box> = {}): Box => ({
  x,
  y,
  width,
  height,
  color,
  ...opts,
});

export const txt = (x: number, y: number, text: string, size: number, color: number, opts: Partial<TextLine> = {}): TextLine => ({
  x,
  y,
  text,
  size,
  bold: false,
  mono: false,
  color,
  ...opts,
});

export const mono = (x: number, y: number, text: string, size: number, color: number, opts: Partial<TextLine> = {}): TextLine => ({
  x,
  y,
  text,
  size,
  bold: false,
  mono: true,
  color,
  ...opts,
});

export const dot = (cx: number, cy: number, r: number, color: number, border?: number, alpha = 1, borderWidth = 1.2): Box => ({
  x: cx - r,
  y: cy - r,
  width: r * 2,
  height: r * 2,
  radius: r,
  color,
  alpha,
  ...(border !== undefined && { border, borderWidth }),
});

export const measureWidth = (text: string, size: number, bold = true, isMono = false): number =>
  Math.ceil(textWidth(text, size, bold, isMono));

export function polyline(
  pts: readonly { x: number; y: number }[],
  stroke: number,
  color: number,
  alpha = 1,
  clip?: Area,
  fill?: number,
): Line | null {
  if (pts.length < 2) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const flat: number[] = [];
  for (const p of pts) flat.push(p.x - minX, p.y - minY);
  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
    points: flat,
    stroke,
    color,
    alpha,
    ...(fill !== undefined && { fill }),
    ...(clip && { clip }),
  };
}

/** Deterministic PRNG for subtle photographic dust/scratch touches (extremely restrained). */
function hash(n: number): number {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 0xffffffff;
}

/** Minimal 35mm frame finish: occasional faint hairline scratch & tiny film speck (never noisy or distracting). */
export function subtleFilmTouch(frameIdx: number): Shape[] {
  const tick24 = Math.floor(frameIdx / 2.5);
  const out: Shape[] = [];
  // One very faint hairline film scratch ~20% of the time
  if (hash(Math.floor(tick24 / 6) * 73) > 0.78) {
    const x = 60 + hash(Math.floor(tick24 / 6) * 139) * (W - 120);
    out.push(box(x, 0, 1, H, FILM.bone, { alpha: 0.045 }));
  }
  // Occasional tiny subtle dust speck
  if (hash(tick24 * 197) > 0.84) {
    const px = 80 + hash(tick24 * 197 + 1) * (W - 160);
    const py = 60 + hash(tick24 * 197 + 2) * (H - 120);
    out.push(dot(px, py, 1.2, FILM.bone, undefined, 0.14));
  }
  return out;
}

/** Quiet, centered, high-contrast film title card text. */
export function centeredText(
  text: string,
  y: number,
  size: number,
  color: number,
  opts: { bold?: boolean; mono?: boolean; alpha?: number; centerX?: number } = {},
): TextLine {
  const bold = opts.bold ?? true;
  const isMono = opts.mono ?? false;
  const cx = opts.centerX ?? W / 2;
  const w = measureWidth(text, size, bold, isMono);
  return {
    x: Math.round(cx - w / 2),
    y,
    text,
    size,
    bold,
    mono: isMono,
    color,
    alpha: opts.alpha ?? 1,
  };
}

/** Clean winged DOOMED sigil PNG placement (zero cheesy strobe). */
export function sigil(x: number, y: number, w: number, h: number, alpha = 1): ImageShape {
  return { x, y, width: w, height: h, image: LOGO_WHITE, fit: "contain", alpha };
}

/** Sharp minimal monochrome/oxblood badge. */
export function tagBadge(
  x: number,
  y: number,
  label: string,
  opts: {
    fg?: number;
    bg?: number;
    border?: number;
    height?: number;
    size?: number;
    width?: number;
    alpha?: number;
    clip?: Area;
  } = {},
): Shape[] {
  const fg = opts.fg ?? FILM.bone;
  const bg = opts.bg ?? FILM.card;
  const border = opts.border ?? FILM.borderHi;
  const h = opts.height ?? 24;
  const size = opts.size ?? 10.5;
  const alpha = opts.alpha ?? 1;
  const tw = measureWidth(label, size, true, true);
  const w = opts.width ?? tw + 18;
  return [
    box(x, y, w, h, bg, { radius: 3, border, borderWidth: 1, alpha, clip: opts.clip }),
    mono(x + Math.round((w - tw) / 2), y + Math.round((h - size) / 2) - 1, label, size, fg, { bold: true, alpha, clip: opts.clip }),
  ];
}

/** Clean, atmospheric dark-mode Doomed native app window with subtle winged logo mark. */
export function darkAppWindow(
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  rightStatus: string,
  statusColor = FILM.ash,
): Shape[] {
  const rw = measureWidth(rightStatus, 10.5, true, true) + 18;
  return [
    box(x + 8, y + 12, w, h, FILM.black, { radius: 6, alpha: 0.55 }),
    box(x, y, w, h, FILM.panel, { radius: 5, border: FILM.border, borderWidth: 1.2 }),
    box(x + 1, y + 1, w - 2, 38, 0x131316, { radius: 4 }),
    box(x + 1, y + 30, w - 2, 9, 0x131316),
    box(x + 1, y + 39, w - 2, 1, FILM.border),
    sigil(x + 14, y + 6, 70, 28, 0.9),
    box(x + 92, y + 12, 1, 16, FILM.borderHi),
    mono(x + 104, y + 13, title, 11, FILM.ash, { bold: true }),
    box(x + w - rw - 14, y + 8, rw, 22, FILM.card, { radius: 3, border: FILM.border, borderWidth: 1 }),
    mono(x + w - rw - 5, y + 12, rightStatus, 10.5, statusColor, { bold: true }),
  ];
}

/**
 * Clean, understated Human vs. Agent cursors:
 * - Human ("Zack"): crisp bone-white arrow + faint bone trail + minimal dark bone-bordered pill
 * - Agent ("Agent"): deep matte-black arrow with muted oxblood-crimson outline + smooth crimson trail + understated dark oxblood pill
 */
export function cleanCursor(
  x: number,
  y: number,
  opts: {
    kind: "human" | "agent";
    label: string;
    trail?: readonly { x: number; y: number }[];
    pressed?: boolean;
    alpha?: number;
  },
): Shape[] {
  const { kind, label, trail, pressed = false, alpha = 1 } = opts;
  const isAgent = kind === "agent";
  const out: Shape[] = [];

  if (trail && trail.length >= 2) {
    const n = trail.length;
    for (let i = 1; i < n; i++) {
      const ratio = i / (n - 1);
      const col = isAgent ? FILM.oxblood : FILM.bone;
      const stroke = isAgent ? 1.2 + ratio * 2.6 : 1.0 + ratio * 1.6;
      const seg = polyline([trail[i - 1]!, trail[i]!], stroke, col, (0.06 + ratio * 0.42) * alpha);
      if (seg) out.push(seg);
    }
  }

  if (pressed) {
    const ringCol = isAgent ? FILM.oxblood : FILM.bone;
    out.push(dot(x, y, 13, isAgent ? FILM.oxbloodSoft : FILM.cardHi, ringCol, 0.4 * alpha, 1.4));
  }

  out.push({
    x,
    y,
    width: 18,
    height: 20,
    points: [0, 0, 0, 17, 5, 13, 10.5, 18.5, 13.5, 17, 8, 11.5, 14.5, 11, 0, 0],
    stroke: 1.6,
    color: isAgent ? FILM.bone : FILM.black,
    fill: isAgent ? FILM.oxblood : FILM.boneBright,
    alpha,
  });

  const bx = x + 15;
  const by = y + 16;
  const bh = 22;
  const lw = measureWidth(label, 10.5, true, true);
  const bw = lw + 16;
  out.push(
    box(bx, by, bw, bh, isAgent ? FILM.oxbloodSoft : FILM.card, {
      radius: 3,
      border: isAgent ? FILM.oxblood : FILM.borderHi,
      borderWidth: 1.2,
      alpha,
    }),
    mono(bx + 8, by + 5, label, 10.5, isAgent ? FILM.boneBright : FILM.bone, { bold: true, alpha }),
  );
  return out;
}

export function darkFade(alpha: number): Shape[] {
  return alpha > 0.01 ? [box(0, 0, W, H, FILM.bg, { alpha: clamp(alpha, 0, 1) })] : [];
}
