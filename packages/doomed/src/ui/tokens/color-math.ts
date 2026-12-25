// Pure perceptual color math (sRGB, linear RGB, Display P3, HSL, OKLab, OKLCH) and WCAG contrast utilities.
// Kept zero-dependency and tree-shakable so web bundles only pay for functions they import.

/** Enough to read text of any size (WCAG AA). */
export const READABLE = 4.5;

const OKLCH_BISECT_ITERS = 24;

export const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));

/** Decodes an sRGB channel in `[0, 1]` to linear light. */
export const srgbToLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** Encodes a linear light channel to sRGB in `[0, 1]`. */
export const linearToSrgb = (c: number): number => {
  const clamped = clamp01(c);
  return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
};

/** Unpacks `0xRRGGBB` into linear sRGB `[r, g, b]`. */
export function rgbToLinear(rgb: number): [number, number, number] {
  return [
    srgbToLinear(((rgb >> 16) & 0xff) / 255),
    srgbToLinear(((rgb >> 8) & 0xff) / 255),
    srgbToLinear((rgb & 0xff) / 255),
  ];
}

/** Packs linear sRGB `[r, g, b]` into `0xRRGGBB` with channel clamping. */
export function linearToRgb(lr: number, lg: number, lb: number): number {
  const byte = (x: number) => Math.round(clamp01(linearToSrgb(x)) * 255);
  return (byte(lr) << 16) | (byte(lg) << 8) | byte(lb);
}

/** Converts OKLab `(L, a, b)` to linear sRGB `(r, g, b)`. */
export function oklabToLinearSrgb(L: number, a: number, b: number): [number, number, number] {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return [
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** Converts linear sRGB `(r, g, b)` to OKLab `(L, a, b)`. */
export function linearSrgbToOklab(r: number, g: number, b: number): [number, number, number] {
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;
  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);
  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ];
}

const inSrgbGamut = (r: number, g: number, b: number): boolean =>
  r >= -1e-7 && r <= 1 + 1e-7 && g >= -1e-7 && g <= 1 + 1e-7 && b >= -1e-7 && b <= 1 + 1e-7;

export interface OklchColor {
  l: number;
  c: number;
  h: number;
}

/** Converts packed sRGB `0xRRGGBB` to OKLCH (`l` in 0..1, `c` >= 0, `h` in 0..360). */
export function rgbToOklch(rgb: number): OklchColor {
  const [lr, lg, lb] = rgbToLinear(rgb);
  const [L, a, b] = linearSrgbToOklab(lr, lg, lb);
  const c = Math.hypot(a, b);
  const h = c < 1e-7 ? 0 : ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return { l: L, c, h };
}

/** Converts CSS Color 4 OKLCH (`l` in 0..1, `c` >= 0, `h` in degrees) to packed `0xRRGGBB`. */
export function oklch(l: number, c: number, h: number): number {
  const rad = (h * Math.PI) / 180;
  const [lr, lg, lb] = oklabToLinearSrgb(l, c * Math.cos(rad), c * Math.sin(rad));
  return linearToRgb(lr, lg, lb);
}

/**
 * Converts OKLCH to packed sRGB `0xRRGGBB` using CSS Color 4 chroma-bisection gamut mapping so
 * out-of-gamut colors preserve perceptual lightness and hue instead of channel-clipping.
 */
export function oklchGamutMap(l: number, c: number, h: number): number {
  if (l <= 0) return 0x000000;
  if (l >= 1) return 0xffffff;
  const chroma = Math.max(0, c);
  const rad = (h * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const [lr, lg, lb] = oklabToLinearSrgb(l, chroma * cos, chroma * sin);
  if (inSrgbGamut(lr, lg, lb)) return linearToRgb(lr, lg, lb);
  let low = 0;
  let high = chroma;
  for (let i = 0; i < OKLCH_BISECT_ITERS; i++) {
    const mid = (low + high) / 2;
    const [mr, mg, mb] = oklabToLinearSrgb(l, mid * cos, mid * sin);
    if (inSrgbGamut(mr, mg, mb)) low = mid;
    else high = mid;
  }
  const [fr, fg, fb] = oklabToLinearSrgb(l, low * cos, low * sin);
  return linearToRgb(fr, fg, fb);
}

/** Converts OKLab `(L, a, b)` to gamut-mapped sRGB `0xRRGGBB`. */
export function oklabGamutMap(L: number, a: number, b: number): number {
  const c = Math.hypot(a, b);
  const h = c < 1e-7 ? 0 : ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return oklchGamutMap(L, c, h);
}

/** Converts Display P3 `[r, g, b]` in `[0, 1]` to gamut-mapped sRGB `0xRRGGBB`. */
export function displayP3ToRgb(r: number, g: number, b: number): number {
  const pr = srgbToLinear(r);
  const pg = srgbToLinear(g);
  const pb = srgbToLinear(b);
  // CSS Color 4 D65 linear Display P3 -> linear sRGB matrix.
  const sr = 1.2249401763 * pr - 0.2249401763 * pg;
  const sg = -0.0420569547 * pr + 1.0420569547 * pg;
  const sb = -0.0196375546 * pr - 0.0786360456 * pg + 1.0982736002 * pb;
  if (inSrgbGamut(sr, sg, sb)) return linearToRgb(sr, sg, sb);
  const [L, a, ob] = linearSrgbToOklab(sr, sg, sb);
  return oklabGamutMap(L, a, ob);
}

/** Converts HSL (`h` in degrees, `s` and `l` in 0..100 or 0..1 when normalized) to packed `0xRRGGBB`. */
export function hslToRgb(h: number, sPercent: number, lPercent: number): number {
  const hue = ((h % 360) + 360) % 360;
  const s = clamp01(sPercent / 100);
  const l = clamp01(lPercent / 100);
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(clamp01(v) * 255);
  };
  return (channel(0) << 16) | (channel(8) << 8) | channel(4);
}

export const mix = (from: number, to: number, amount: number): number =>
  [16, 8, 0].reduce((result, shift) => {
    const [a, b] = [(from >> shift) & 0xff, (to >> shift) & 0xff];
    return result | (Math.round(a + (b - a) * amount) << shift);
  }, 0);

/** Composites an OKLCH color with opacity `alpha` (0..1) over an opaque `0xRRGGBB` base surface. */
export const oklchOver = (l: number, c: number, h: number, alpha: number, onto: number): number => mix(onto, oklch(l, c, h), alpha);

export function luminance(rgb: number): number {
  const [red, green, blue] = rgbToLinear(rgb);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** The most see-through color that looks like `result` on `below`, so that it also fits when something else shows through `below`. */
export function unmix(below: number, result: number): { color: number; alpha: number } {
  const channels = [16, 8, 0].map((shift) => [(below >> shift) & 0xff, (result >> shift) & 0xff] as const);
  const alpha = Math.max(...channels.map(([from, to]) => (to > from ? (to - from) / (255 - from) : to < from ? (from - to) / from : 0)));
  if (alpha === 0) return { color: result, alpha };
  const color = channels.reduce((all, [from, to]) => (all << 8) | Math.max(0, Math.min(255, Math.round(from + (to - from) / alpha))), 0);
  return { color, alpha };
}

/** How well one color shows on another, from 1 to 21. */
export function contrast(a: number, b: number): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((a, b) => b - a) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/** APCA-W3 (0.0.98G-4g) perceptual luminance for a packed `0xRRGGBB` color. */
function apcaLuminance(rgb: number): number {
  const r = (((rgb >> 16) & 0xff) / 255) ** 2.4;
  const g = (((rgb >> 8) & 0xff) / 255) ** 2.4;
  const b = ((rgb & 0xff) / 255) ** 2.4;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  return y < 0.022 ? y + (0.022 - y) ** 1.414 : y;
}

/**
 * APCA-W3 (0.0.98G-4g) polarity-aware perceptual lightness contrast (`Lc`), in `[-108, +106]`.
 * Positive values indicate dark text on a lighter background; negative values indicate light text on a darker background.
 */
export function apcaContrast(textRgb: number, bgRgb: number): number {
  const yTxt = apcaLuminance(textRgb);
  const yBg = apcaLuminance(bgRgb);
  if (Math.abs(yBg - yTxt) < 0.0005) return 0;
  if (yBg > yTxt) {
    const sapc = (yBg ** 0.56 - yTxt ** 0.57) * 1.14;
    return sapc < 0.1 ? 0 : (sapc - 0.027) * 100;
  }
  const sapc = (yBg ** 0.65 - yTxt ** 0.62) * 1.14;
  return sapc > -0.1 ? 0 : (sapc + 0.027) * 100;
}

/**
 * APCA-W3 `|Lc|` thresholds calibrated by font size, weight, and reading role (Bronze/Silver tiers).
 * Fluent prose (`isBodyProse = true`, multi-line or >= 40 chars) requires Silver `|Lc| >= 60` for comfortable reading;
 * short spot/UI labels and controls use the Bronze `|Lc| >= 45` floor (or `35` for large `>= 20px` display text).
 */
export function apcaMinLc(size: number, bold: boolean, isBodyProse = true): { error: number; warning: number } {
  if (size >= 20) return { error: 35, warning: 45 };
  if (!isBodyProse) return { error: 45, warning: 45 };
  if (bold) return { error: 45, warning: 55 };
  return { error: 45, warning: 60 };
}

/** Text on a solid fill: white or almost black, whichever has higher contrast. White as soon as it's readable, in a design with its own `minContrast`. */
export const inkOn = (fill: number, readable = READABLE): number =>
  (readable < READABLE ? contrast(0xffffff, fill) >= readable : contrast(0xffffff, fill) >= contrast(0x1d1d1b, fill)) ? 0xffffff : 0x1d1d1b;
