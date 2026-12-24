// Pragmatic Material Design 3-aligned design tokens.
// Closed vocabulary: apps override token values (or supply OKLCH colors) and name their own colors in `doomed.config.ts`, never invent ad-hoc CSS.

/** 0xRRGGBB, for each theme. */
export interface Color {
  light: number;
  dark: number;
}

/** Converts CSS Color 4 OKLCH (`l` in 0..1, `c` >= 0, `h` in degrees) to packed `0xRRGGBB`. */
export function oklch(l: number, c: number, h: number): number {
  const rad = (h * Math.PI) / 180;
  const a = c * Math.cos(rad);
  const b = c * Math.sin(rad);
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;
  const L = l_ * l_ * l_;
  const M = m_ * m_ * m_;
  const S = s_ * s_ * s_;
  const lr = +4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S;
  const lg = -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S;
  const lb = -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S;
  const encode = (x: number) => {
    const clamped = Math.max(0, Math.min(1, x));
    const s = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
    return Math.round(Math.max(0, Math.min(1, s)) * 255);
  };
  return (encode(lr) << 16) | (encode(lg) << 8) | encode(lb);
}

/** Composites an OKLCH color with opacity `alpha` (0..1) over an opaque `0xRRGGBB` base surface. */
export const oklchOver = (l: number, c: number, h: number, alpha: number, onto: number): number => mix(onto, oklch(l, c, h), alpha);

const COLORS = {
  /** Base window surface (warm editorial stone light / deep obsidian dark). */
  background: { light: 0xf5f4f0, dark: 0x121211 },
  /** Recessed/secondary container such as sidebars (M3 `surfaceContainerLow`). */
  surfaceLow: { light: 0xeeede8, dark: 0x181816 },
  /** Primary content cards and inputs (crisp pure white in light, elevated obsidian in dark). */
  surface: { light: 0xffffff, dark: 0x1e1e1c },
  /** Elevated containers, wells, composer, popovers (M3 `surfaceContainerHigh`). */
  surfaceHigh: { light: 0xfafaf8, dark: 0x262623 },
  /** Interactive neutral controls: buttons and segmented tracks. */
  control: { light: 0xebeae4, dark: 0x2d2d2a },
  /** Subtle hairline dividers and card borders (M3 `outlineVariant`). */
  border: { light: 0xe3e2dc, dark: 0x32322e },
  /** Emphasized borders for inputs and elevated edges (M3 `outline`). */
  borderStrong: { light: 0xcbcac2, dark: 0x464640 },
  /** Primary foreground ink (M3 `onSurface`). */
  text: { light: 0x181816, dark: 0xf2f2ee },
  /** Secondary/supporting ink (M3 `onSurfaceVariant`). */
  muted: { light: 0x64635c, dark: 0x9f9e96 },
  /** Primary brand / action / AI role (M3 `primary`). */
  accent: { light: 0x2558d4, dark: 0x7ca5ff },
  /** Informational / links / in-progress role (M3 `secondary`). */
  info: { light: 0x1d68c4, dark: 0x6eb0ff },
  /** Decision / pending / warning role (M3 `tertiary`). */
  warning: { light: 0x9c6200, dark: 0xf0b44c },
  /** Error / destructive role (M3 `error`). */
  danger: { light: 0xb3261e, dark: 0xf28b82 },
  /** Success / live / online role. */
  success: { light: 0x19753c, dark: 0x6cc788 },
  /** High-contrast monochrome solid fill (M3 `inverseSurface`: solid black in light, solid white in dark). */
  contrast: { light: 0x181816, dark: 0xf4f4f0 },
  /** Keyboard focus ring color (defaults to `accent` when omitted in custom designs). */
  focusRing: { light: 0x2558d4, dark: 0x7ca5ff },
  /** Highlighted code. Each is adjusted when needed, so that people can read it on all surfaces and on added or removed lines. */
  keyword: { light: 0xa8265e, dark: 0xff8fa8 },
  string: { light: 0x19753c, dark: 0x8fd6a1 },
  number: { light: 0x9c6200, dark: 0xf0b44c },
  comment: { light: 0x64635c, dark: 0x9f9e96 },
  function: { light: 0x6a3fc4, dark: 0xbfa6ff },
  type: { light: 0x0f6a78, dark: 0x6fd0dd },
} satisfies Record<string, Color>;

const SPACE = { xs: 4, sm: 8, md: 16, lg: 24, xl: 36 };
const TEXT = { xs: 12, sm: 13, md: 15, lg: 20, xl: 34 };
/** Shape corner scale (M3 small / medium / large / full). */
const RADIUS = { sm: 8, md: 12, lg: 16, full: 999 };
/** Semantic pane widths (e.g. Seven Years 248px sidebar). */
const LAYOUT = { sidebar: 248 };
/** Animation durations in milliseconds. */
const MOTION = { fast: 150, normal: 200, slow: 300 };

/** Calibrated motion personality presets selectable via `design.motion.preset` or `doomed_motion_gallery`. */
export type MotionPersonality = "crisp" | "balanced" | "expressive" | "reduced";

/** M3-style spring physics presets (`spatial` for position/size, `effects` for fade/color, `gentle` for settle). */
export interface SpringToken {
  stiffness: number;
  damping: number;
}
const SPRINGS: Record<"spatial" | "effects" | "gentle", SpringToken> = {
  spatial: { stiffness: 400, damping: 28 },
  effects: { stiffness: 500, damping: 45 },
  gentle: { stiffness: 220, damping: 26 },
};

export const MOTION_PERSONALITIES: Record<
  MotionPersonality,
  { spring: Record<"spatial" | "effects" | "gentle", SpringToken>; reducedMotion: boolean }
> = {
  crisp: {
    spring: {
      spatial: { stiffness: 720, damping: 54 },
      effects: { stiffness: 820, damping: 58 },
      gentle: { stiffness: 460, damping: 42 },
    },
    reducedMotion: false,
  },
  balanced: {
    spring: SPRINGS,
    reducedMotion: false,
  },
  expressive: {
    spring: {
      spatial: { stiffness: 280, damping: 16 },
      effects: { stiffness: 440, damping: 42 },
      gentle: { stiffness: 170, damping: 14 },
    },
    reducedMotion: false,
  },
  reduced: {
    spring: {
      spatial: { stiffness: 700, damping: 56 },
      effects: { stiffness: 620, damping: 50 },
      gentle: { stiffness: 620, damping: 50 },
    },
    reducedMotion: true,
  },
};

export type ColorName = keyof typeof COLORS;
/** A color that the app named in `design.color`. */
export type OwnColor = string & {};
/** The values of tokens, and of the app's own colors. */
export type Colors = Partial<Record<ColorName, Color>> & Record<OwnColor, Color>;
export type SurfaceTone = "surface" | "surfaceLow" | "surfaceHigh";
export type Signal = "accent" | "info" | "warning" | "danger" | "success";
/** What a part of highlighted code is. */
export type CodeColor = "keyword" | "string" | "number" | "comment" | "function" | "type";
export type TextSize = keyof typeof TEXT;
export type RadiusName = keyof typeof RADIUS;
export type MotionName = keyof typeof MOTION;

/** The names of the values, without the values. */
export const spaceNames = Object.keys(SPACE);
export const textSizeNames = Object.keys(TEXT);
export const signalNames: readonly Signal[] = ["accent", "info", "warning", "danger", "success"];
export const codeColorNames: readonly CodeColor[] = ["keyword", "string", "number", "comment", "function", "type"];
export const surfaceToneNames: readonly SurfaceTone[] = ["surface", "surfaceLow", "surfaceHigh"];

/** The files of one font, as .ttf or .otf, from the folder of `doomed.config.ts`. Text without a file for its look uses the nearest one, slanted if it's italic. */
export interface FontFiles {
  regular: string;
  /** For `bold`, `medium` and headings. */
  bold?: string;
  italic?: string;
  boldItalic?: string;
}
/** What each kind of text uses: `sans` for all text, `mono` and `serif` for text with that prop. */
export type Fonts = Partial<Record<"sans" | "mono" | "serif", FontFiles>>;

/** The surfaces that can be glass. */
export type GlassTone = SurfaceTone | "control";

/** One number for both themes, or one for each. */
type Level = number | { light: number; dark: number };

/** How a see-through surface looks. Its color stays the one of its token, which is also what shows where the computer has no glass. */
export interface Glass {
  /** How much the color covers what is behind it, from 0 to 1. */
  opacity: Level;
  /** How far it blurs what is behind it, in pixels. A window on a Mac has the blur of macOS instead. */
  blur: number;
  /** Changes to the colors behind it, in browsers. 1 keeps them. */
  saturate?: Level;
  contrast?: Level;
  brightness?: Level;
}

/** What an app can change. Everything that is left out keeps its value (or derives from sibling tokens). */
export interface Design {
  /** `system` follows the computer. That is also what happens without this. */
  theme?: "system" | "light" | "dark";
  /** Outer margin around the screen in pixels (defaults to `space.lg`; set `0` for full-bleed desktop shells). */
  page?: number;
  /** Values for the tokens, and colors with a name of your own: `<Surface color="brand">`, `<Text color="brand">` and `Canvas` shapes know them. */
  color?: Colors;
  /** The lowest contrast of text that `check` accepts, instead of 4.5. With less, more people can't read it. */
  minContrast?: number;
  space?: Partial<typeof SPACE>;
  text?: Partial<typeof TEXT>;
  /** The app's own fonts. They become a part of the app. Letters that they don't have come from the computer's fonts. */
  fonts?: Fonts;
  radius?: Partial<typeof RADIUS>;
  /** How surfaces with `glass` look, by their color. The others stay solid. */
  glass?: Partial<Record<GlassTone, Glass>>;
  layout?: Partial<typeof LAYOUT>;
  motion?: Partial<typeof MOTION> & { preset?: MotionPersonality };
  /** Other values for the color tokens, by name. `<Surface palette="night">` uses them for itself and everything in it. */
  palettes?: Record<string, Colors>;
}

export const mix = (from: number, to: number, amount: number): number =>
  [16, 8, 0].reduce((result, shift) => {
    const [a, b] = [(from >> shift) & 0xff, (to >> shift) & 0xff];
    return result | (Math.round(a + (b - a) * amount) << shift);
  }, 0);

function luminance(rgb: number): number {
  const [red, green, blue] = [16, 8, 0].map((shift) => {
    const value = ((rgb >> shift) & 0xff) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** Enough to read text of any size (WCAG AA). */
export const READABLE = 4.5;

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

/** Text on a solid fill: white or almost black, whichever has higher contrast. White as soon as it's readable, in a design with its own `minContrast`. */
export const inkOn = (fill: number, readable = READABLE): number => (readable < READABLE ? contrast(0xffffff, fill) >= readable : contrast(0xffffff, fill) >= contrast(0x1d1d1b, fill)) ? 0xffffff : 0x1d1d1b;

/**
 * Derives an M3 `on*Container` / readable signal ink: preserves the exact signal color when already
 * readable (4.5:1, or the design's own `minContrast`) against all target backgrounds (`fill`, `surface`, `background`), and gently deepens/lightens
 * along the hue only when a vivid color (like light-mode yellow, green, or blue) needs extra contrast for text.
 */
function readableInk(signal: number, backgrounds: number[], isDark: boolean, fallback: number, readable = READABLE): number {
  const minContrast = (fg: number) => Math.min(...backgrounds.map((bg) => contrast(fg, bg)));
  if (minContrast(signal) >= readable) return signal;
  const target = isDark ? 0xffffff : 0x111111;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 12; i++) {
    const mid = (low + high) / 2;
    if (minContrast(mix(signal, target, mid)) >= readable) high = mid;
    else low = mid;
  }
  const candidate = mix(signal, target, high);
  return minContrast(candidate) >= readable ? candidate : fallback;
}

/** Tonal container mixing ratios (M3 container + outline). */
const TINT = { fillLight: 0.12, fillDark: 0.18, border: 0.35 };

export interface SignalContainer {
  fill: number;
  border: number;
  /** M3 `on*Container` text color guaranteed readable against `fill`. */
  ink: number;
}

/** All resolved tokens of one theme. */
export type Look = ReturnType<typeof lookOf>;

/** A `Glass` in one theme. */
export type GlassLook = Record<keyof Glass, number>;

const glassLook = (glass: Glass, isDark: boolean): GlassLook => {
  const at = (level: Level = 1) => (typeof level === "number" ? level : isDark ? level.dark : level.light);
  return { opacity: at(glass.opacity), blur: glass.blur, saturate: at(glass.saturate), contrast: at(glass.contrast), brightness: at(glass.brightness) };
};

/** `systemIsDark` is what the computer has, also when `isDark` comes from a theme that the app chose. */
export function lookOf(design: Design = {}, isDarkNow = false, systemIsDark = isDarkNow) {
  const { theme = "system" } = design;
  const isDark = theme === "system" ? isDarkNow : theme === "dark";
  const custom = design.color ?? {};
  const values = { ...COLORS, ...custom };
  const color = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, isDark ? value.dark : value.light])) as Record<ColorName, number>;

  // Derive secondary tonal roles cleanly when an app only customizes the core colors.
  if (!custom.surfaceLow) color.surfaceLow = mix(color.background, color.surface, 0.35);
  if (!custom.surfaceHigh) color.surfaceHigh = isDark ? mix(color.surface, color.text, 0.036) : mix(color.surface, color.background, 0.45);
  if (!custom.borderStrong) color.borderStrong = mix(color.border, color.text, 0.18);
  if (!custom.focusRing && custom.accent) color.focusRing = color.accent;

  const fillMix = isDark ? TINT.fillDark : TINT.fillLight;
  const makeTint = (name: Signal): SignalContainer => {
    const fill = mix(color.surface, color[name], fillMix);
    const border = mix(color.surface, color[name], TINT.border);
    const ink = readableInk(color[name], [fill, color.surface, color.background], isDark, color.text, design.minContrast);
    return { fill, border, ink };
  };
  const [added, removed] = [makeTint("success"), makeTint("danger")];
  const codeBackgrounds = [color.background, color.surface, color.surfaceLow, color.surfaceHigh, added.fill, removed.fill];
  const space = { ...SPACE, ...design.space };
  const motionPreset: MotionPersonality = design.motion?.preset ?? "balanced";
  const personality = MOTION_PERSONALITIES[motionPreset] ?? MOTION_PERSONALITIES.balanced;
  return {
    design,
    isDark,
    systemIsDark,
    /** The name of the palette, inside a surface that has one. */
    palette: undefined as string | undefined,
    color: {
      ...color,
      /** High-contrast foreground on solid `accent` fills (M3 `onPrimary`). */
      onAccent: inkOn(color.accent, design.minContrast),
      /** High-contrast foreground on solid `contrast` fills (M3 `inverseOnSurface`). */
      onContrast: inkOn(color.contrast, design.minContrast),
      /** Selected option pill inside a `Choice` control track. */
      raised: isDark ? mix(color.control, color.text, 0.16) : color.surface,
      /** Selected text highlight inside an `Input`. */
      selection: mix(color.surface, color.accent, 0.28),
      /** Agent cursor/focus ring color. */
      agent: isDark ? 0xa877ff : 0x8b3dff,
    },
    tint: {
      accent: makeTint("accent"),
      info: makeTint("info"),
      warning: makeTint("warning"),
      danger: removed,
      success: added,
    },
    /** The colors of highlighted code, as text shows them. */
    code: Object.fromEntries(codeColorNames.map((name) => [name, readableInk(color[name], codeBackgrounds, isDark, color.text, design.minContrast)])) as Record<CodeColor, number>,
    space,
    textSize: { ...TEXT, ...design.text },
    radius: { ...RADIUS, ...design.radius },
    glass: Object.fromEntries(Object.entries(design.glass ?? {}).map(([tone, glass]) => [tone, glassLook(glass, isDark)])) as Partial<Record<GlassTone, GlassLook>>,
    layout: { ...LAYOUT, ...design.layout },
    motion: {
      fast: design.motion?.fast ?? MOTION.fast,
      normal: design.motion?.normal ?? MOTION.normal,
      slow: design.motion?.slow ?? MOTION.slow,
    },
    motionPreset,
    spring: personality.spring,
    reducedMotion: personality.reducedMotion,
    /** Outer page margin around the whole screen. */
    page: design.page ?? space.lg,
    /** True when the app explicitly configured `design.page` (overrides automatic full-bleed shell detection). */
    hasExplicitPage: design.page !== undefined,
  };
}

/** The value of a color, also of one that the app named. */
export function colorOf(look: Look, name: ColorName | OwnColor): number {
  const found = (look.color as Record<string, number>)[name];
  if (found === undefined) throw new Error(`There is no color "${name}". Add it to design.color in doomed.config.ts. Known: ${Object.keys(look.color).join(", ")}`);
  return found;
}

/** A color of the app as a surface, with what is written on it, and as text. */
export function ownColorOf(look: Look, name: OwnColor): { fill: number; on: number; ink: number } {
  const fill = colorOf(look, name);
  const { color, isDark, design } = look;
  return { fill, on: inkOn(fill, design.minContrast), ink: readableInk(fill, [color.surface, color.background], isDark, color.text) };
}

export const isOwnColor = (name: string): boolean => !(name in COLORS);

/** The names that the app added. */
export const ownColorNames = ({ color, palettes = {} }: Design = {}): OwnColor[] => [...new Set([color ?? {}, ...Object.values(palettes)].flatMap(Object.keys))].filter(isOwnColor);

const scopedLooks = new WeakMap<Look, Map<string, Look>>();

/** What a `Surface` can change for everything in it. */
export interface Scope {
  palette?: string;
  theme?: "system" | "light" | "dark";
}

/** The tokens inside a `Surface` with a `palette` or a `theme`: the same names and sizes, with other colors. */
export function scopedLook(look: Look, { palette: name = look.palette, theme }: Scope): Look {
  const isDark = theme === undefined ? look.isDark : theme === "system" ? look.systemIsDark : theme === "dark";
  if (name === look.palette && isDark === look.isDark) return look;
  const key = `${isDark ? "dark" : "light"} ${name ?? ""}`;
  let known = scopedLooks.get(look);
  if (!known) scopedLooks.set(look, (known = new Map()));
  let scoped = known.get(key);
  if (!scoped) {
    const { palettes, ...design } = look.design;
    const color = name === undefined ? {} : palettes?.[name];
    if (!color) throw new Error(`There is no palette "${name}". Add it to design.palettes in doomed.config.ts. Known: ${Object.keys(palettes ?? {}).join(", ") || "none"}`);
    // A palette in a palette also comes from the design, so it looks the same everywhere.
    scoped = { ...lookOf({ ...design, theme: isDark ? "dark" : "light", color: { ...design.color, ...color } }, isDark, look.systemIsDark), design: look.design, palette: name };
    known.set(key, scoped);
    scopedLooks.set(scoped, known);
  }
  return scoped;
}

/** What the window shows before the app draws. */
export const backgroundOf = (design: Design = {}): Color => ({ light: lookOf(design, false).color.background, dark: lookOf(design, true).color.background });

/** Each pair of colors in a design that people couldn't read, with the correction. `doomed check` fails for these. */
export function unreadable(design: Design = {}): string[] {
  const { palettes = {}, ...base } = design;
  return [
    ...unreadableColors(base),
    ...Object.entries(palettes).flatMap(([name, color]) =>
      // A palette with two values for a color is for both themes, because a surface can choose its theme.
      unreadableColors({ ...base, theme: Object.values(color).some(({ light, dark }) => light !== dark) ? "system" : base.theme, color: { ...base.color, ...color } }).map((problem) => `palettes.${name}: ${problem}`),
    ),
  ];
}

function unreadableColors(design: Design): string[] {
  const needed = design.minContrast ?? READABLE;
  const themes = design.theme === "light" || design.theme === "dark" ? [design.theme] : (["light", "dark"] as const);
  return themes.flatMap((theme) => {
    const { color, tint } = lookOf(design, theme === "dark");
    const pairs: [string, string, number, number][] = [
      ["text", "background", color.text, color.background],
      ["text", "surface", color.text, color.surface],
      ["text", "surfaceLow", color.text, color.surfaceLow],
      ["text", "surfaceHigh", color.text, color.surfaceHigh],
      ["text", "control", color.text, color.control],
      ["muted", "background", color.muted, color.background],
      ["muted", "surface", color.muted, color.surface],
      ["muted", "surfaceLow", color.muted, color.surfaceLow],
      ["muted", "surfaceHigh", color.muted, color.surfaceHigh],
      ["muted", "control", color.muted, color.control],
      ["onAccent", "accent", color.onAccent, color.accent],
    ];
    for (const signal of signalNames) {
      pairs.push([`${signal}.ink`, `${signal} container`, tint[signal].ink, tint[signal].fill]);
      pairs.push([`${signal}.ink`, "background", tint[signal].ink, color.background]);
      pairs.push([`${signal}.ink`, "surface", tint[signal].ink, color.surface]);
    }
    return pairs.flatMap(([ink, on, fg, bg]) => {
      const found = contrast(fg, bg);
      if (found >= needed) return [];
      return `color.${ink}.${theme} on ${on} has a contrast of ${found.toFixed(1)}, and people need ${needed}\n    Make it ${theme === "dark" ? "lighter" : "darker"}`;
    });
  });
}
