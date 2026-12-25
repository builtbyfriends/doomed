// 3-seed perceptual OKLCH theme generator (`fromPalette`), inspired by Rune's `Kit::from_palette` and Linear's LCH theme engine.
// Tree-shakable: imported only by apps that call `fromPalette()`.
import type { Color, ColorName, Design } from "../tokens";
import { clamp01, contrast, inkOn, mix, oklchGamutMap, READABLE, rgbToOklch } from "./color-math";
import { isDarkHalation } from "./apca";

/** Minimal 3-color input to derive a complete, WCAG-verified light & dark Doomed `Design`. */
export interface PaletteSeed {
  /** Base window background (`0xRRGGBB` or `{ light, dark }`). */
  background: number | Color;
  /** Primary foreground ink (`0xRRGGBB` or `{ light, dark }`). */
  text: number | Color;
  /** Primary brand / action color (`0xRRGGBB` or `{ light, dark }`). */
  accent: number | Color;
  /** Minimum contrast ratio target (defaults to WCAG AA `4.5`). */
  minContrast?: number;
}

const isPair = (value: number | Color): value is Color => typeof value === "object" && value !== null;

/** Finds an OKLCH lightness preserving `(c, h)` that achieves `target` contrast against every background. */
function solveLightness(
  startL: number,
  c: number,
  h: number,
  backgrounds: readonly number[],
  towardLight: boolean,
  target: number,
): number {
  const minRatio = (rgb: number) => Math.min(...backgrounds.map((bg) => contrast(rgb, bg)));
  const initial = oklchGamutMap(startL, c, h);
  if (minRatio(initial) >= target) return initial;

  // Binary search from startL toward pure white (1) or black (0).
  let low = 0;
  let high = 1;
  const endL = towardLight ? 0.99 : 0.04;
  for (let i = 0; i < 16; i++) {
    const mid = (low + high) / 2;
    const l = startL + (endL - startL) * mid;
    const cand = oklchGamutMap(l, c * (1 - mid * 0.35), h);
    if (minRatio(cand) >= target) high = mid;
    else low = mid;
  }
  const solved = oklchGamutMap(startL + (endL - startL) * high, c * (1 - high * 0.35), h);
  if (minRatio(solved) >= target) return solved;
  return towardLight ? 0xffffff : 0x111111;
}

/** Ensures `inkOn(accent, target)` meets `target` contrast on `accent`, nudging OKLCH lightness out of the ~0.55 dead zone only when required. */
function readableFill(rgb: number, isDark: boolean, target: number): number {
  if (contrast(inkOn(rgb, target), rgb) >= target) return rgb;
  const { l, c, h } = rgbToOklch(rgb);
  // Search both lighter and darker and pick the smaller perceptual lightness shift.
  const lighter = solveLightness(l, c, h, [0x1d1d1b], true, target);
  const darker = solveLightness(l, c, h, [0xffffff], false, target);
  const okL = contrast(inkOn(lighter, target), lighter) >= target;
  const okD = contrast(inkOn(darker, target), darker) >= target;
  if (okL && okD) {
    const dL = Math.abs(rgbToOklch(lighter).l - l);
    const dD = Math.abs(rgbToOklch(darker).l - l);
    return isDark ? (dL <= dD + 0.08 ? lighter : darker) : dD <= dL + 0.08 ? darker : lighter;
  }
  return okL ? lighter : okD ? darker : isDark ? 0x9ec0ff : 0x1e4fc2;
}

interface ModeColors {
  background: number;
  surfaceLow: number;
  surface: number;
  surfaceHigh: number;
  control: number;
  border: number;
  borderStrong: number;
  text: number;
  muted: number;
  accent: number;
  info: number;
  warning: number;
  danger: number;
  success: number;
  contrast: number;
  focusRing: number;
  keyword: number;
  string: number;
  number: number;
  comment: number;
  function: number;
  type: number;
}

function deriveMode(rawBg: number, rawText: number, rawAccent: number, isDark: boolean, needed: number): ModeColors {
  const bg = rgbToOklch(rawBg);
  const fg = rgbToOklch(rawText);
  const acc = rgbToOklch(rawAccent);
  const tintC = Math.min(bg.c, 0.012);

  // Surface ladder: crisp paper elevation in light mode, subtle stepped obsidian lift in dark mode.
  const surface = isDark
    ? oklchGamutMap(clamp01(Math.max(bg.l + 0.055, 0.2)), Math.min(tintC, 0.01), bg.h)
    : bg.l >= 0.985
      ? oklchGamutMap(0.972, tintC, bg.h)
      : oklchGamutMap(Math.min(0.998, bg.l + 0.032), Math.min(tintC * 0.4, 0.005), bg.h);

  const surf = rgbToOklch(surface);
  const surfaceLow = mix(rawBg, surface, 0.35);
  const surfaceHigh = isDark
    ? oklchGamutMap(clamp01(surf.l + 0.048), Math.min(tintC, 0.011), bg.h)
    : mix(surface, rawBg, 0.45);
  const control = isDark
    ? oklchGamutMap(clamp01(surf.l + 0.082), Math.min(tintC, 0.012), bg.h)
    : oklchGamutMap(clamp01(Math.min(bg.l, surf.l) - 0.038), Math.min(tintC, 0.013), bg.h);

  const surfaces = [rawBg, surface, surfaceLow, surfaceHigh, control];
  let text = solveLightness(fg.l, Math.min(fg.c, 0.025), fg.h, surfaces, isDark, needed);
  // Avoid dark-mode halation (pure #fff on #000 -> |Lc| >= 104) while keeping high readability.
  if (isDark && isDarkHalation(text, rawBg)) {
    const soft = oklchGamutMap(0.945, Math.min(fg.c, 0.012), fg.h);
    if (Math.min(...surfaces.map((s) => contrast(soft, s))) >= needed) text = soft;
  }

  // Muted ink sits comfortably above `needed` while visibly receding from `text`.
  const mutedTarget = Math.min(Math.max(needed + 0.6, 5.2), 7.5);
  const mutedStartL = isDark ? Math.max(surf.l + 0.44, 0.68) : Math.min(surf.l - 0.44, 0.48);
  const muted = solveLightness(mutedStartL, Math.min(bg.c, 0.014), bg.h, surfaces, isDark, Math.max(needed, Math.min(mutedTarget, contrast(text, control))));

  const border = mix(surface, text, isDark ? 0.14 : 0.12);
  const borderStrong = mix(border, text, 0.22);
  const accent = readableFill(rawAccent, isDark, needed);
  const highContrast = isDark
    ? oklchGamutMap(0.96, Math.min(tintC, 0.006), bg.h)
    : oklchGamutMap(0.19, Math.min(tintC, 0.008), bg.h);

  // Harmonize semantic & syntax hues with the theme polarity and background warmth.
  const sigL = isDark ? 0.76 : 0.48;
  const sigC = Math.max(0.11, Math.min(0.18, acc.c > 0.03 ? acc.c * 0.85 : 0.14));
  const tone = (hue: number, lOffset = 0, cScale = 1) => oklchGamutMap(clamp01(sigL + lOffset), sigC * cScale, hue);

  return {
    background: rawBg,
    surfaceLow,
    surface,
    surfaceHigh,
    control,
    border,
    borderStrong,
    text,
    muted,
    accent,
    info: tone(248, 0, 0.95),
    warning: tone(72, isDark ? 0.04 : -0.02, 0.9),
    danger: tone(25, -0.02, 1.05),
    success: tone(148, 0, 0.92),
    contrast: highContrast,
    focusRing: accent,
    keyword: tone(350, 0, 1.0),
    string: tone(148, 0.02, 0.88),
    number: tone(72, isDark ? 0.04 : -0.02, 0.9),
    comment: muted,
    function: tone(285, 0.01, 0.95),
    type: tone(205, 0, 0.88),
  };
}

function complementBg(rgb: number, toDark: boolean): number {
  const { l, c, h } = rgbToOklch(rgb);
  const targetL = toDark ? clamp01(0.16 + (1 - l) * 0.06) : clamp01(0.965 - l * 0.04);
  return oklchGamutMap(targetL, Math.min(c, 0.012), h);
}

function complementText(rgb: number, toDark: boolean): number {
  const { c, h } = rgbToOklch(rgb);
  return oklchGamutMap(toDark ? 0.95 : 0.18, Math.min(c, 0.014), h);
}

function complementAccent(rgb: number, toDark: boolean): number {
  const { l, c, h } = rgbToOklch(rgb);
  const targetL = toDark ? Math.max(0.7, Math.min(0.82, 1.18 - l)) : Math.max(0.38, Math.min(0.54, 1.08 - l));
  return oklchGamutMap(targetL, Math.max(c, 0.04), h);
}

/**
 * Builds a complete, WCAG-verified light & dark `Design` from just 3 perceptual seed colors
 * (`background`, `text`, `accent`). Single-color seeds automatically synthesize their complementary
 * light/dark mode in OKLCH; `{ light, dark }` pairs keep your exact values in both modes.
 */
export function fromPalette(seed: PaletteSeed): Design {
  const needed = seed.minContrast ?? READABLE;
  const bgSeed = seed.background;
  const seedIsDark = !isPair(bgSeed) && rgbToOklch(bgSeed).l < 0.5;

  const bgLight = isPair(bgSeed) ? bgSeed.light : seedIsDark ? complementBg(bgSeed, false) : bgSeed;
  const bgDark = isPair(bgSeed) ? bgSeed.dark : seedIsDark ? bgSeed : complementBg(bgSeed, true);

  const textLight = isPair(seed.text) ? seed.text.light : seedIsDark ? complementText(seed.text, false) : seed.text;
  const textDark = isPair(seed.text) ? seed.text.dark : seedIsDark ? seed.text : complementText(seed.text, true);

  const accLight = isPair(seed.accent) ? seed.accent.light : seedIsDark ? complementAccent(seed.accent, false) : seed.accent;
  const accDark = isPair(seed.accent) ? seed.accent.dark : seedIsDark ? seed.accent : complementAccent(seed.accent, true);

  const light = deriveMode(bgLight, textLight, accLight, false, needed);
  const dark = deriveMode(bgDark, textDark, accDark, true, needed);

  const color = Object.fromEntries(
    (Object.keys(light) as ColorName[]).map((name) => [name, { light: light[name], dark: dark[name] }]),
  ) as Record<ColorName, Color>;

  return {
    color,
    ...(seed.minContrast !== undefined && { minContrast: seed.minContrast }),
  };
}
