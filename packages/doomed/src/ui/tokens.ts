// Pragmatic Material Design 3-aligned design tokens.
// Closed semantic core + statically typed custom token handles (`defineColor`/`defineColors`/`definePalette`) + compact `design.controls` metrics.
import { apcaContrast, apcaMinLc, contrast, inkOn, mix, oklch, oklchOver, READABLE, unmix } from "./tokens/color-math";

export { apcaContrast, apcaMinLc, contrast, inkOn, mix, oklch, oklchOver, READABLE, unmix };

/** 0xRRGGBB, for each theme. */
export interface Color {
  light: number;
  dark: number;
}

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
  /** Secondary/supporting ink (M3 `onSurfaceVariant`, APCA-calibrated for dark legibility). */
  muted: { light: 0x64635c, dark: 0xb4b3ab },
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
  comment: { light: 0x64635c, dark: 0xb4b3ab },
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
export type SurfaceTone = "surface" | "surfaceLow" | "surfaceHigh";
export type Signal = "accent" | "info" | "warning" | "danger" | "success";
/** What a part of highlighted code is. */
export type CodeColor = "keyword" | "string" | "number" | "comment" | "function" | "type";
export type SpaceName = keyof typeof SPACE;
export type TextSize = keyof typeof TEXT;
export type RadiusName = keyof typeof RADIUS;
export type MotionName = keyof typeof MOTION;

/** The names of the values, without the values. */
export const spaceNames = Object.keys(SPACE);
export const textSizeNames = Object.keys(TEXT);
export const signalNames: readonly Signal[] = ["accent", "info", "warning", "danger", "success"];
export const codeColorNames: readonly CodeColor[] = ["keyword", "string", "number", "comment", "function", "type"];
export const surfaceToneNames: readonly SurfaceTone[] = ["surface", "surfaceLow", "surfaceHigh"];

// Nominal custom token handles — zero `.d.ts` files, zero codegen, zero `string & {}` typo holes.
declare const COLOR_TOKEN: unique symbol;
declare const PALETTE_TOKEN: unique symbol;

const TOKEN_NAME_RE = /^[a-zA-Z][a-zA-Z0-9_-]*$/;

/** A statically typed custom color token created with `defineColor()` or `defineColors()`. */
export interface ColorToken<Name extends string = string> extends Color {
  readonly [COLOR_TOKEN]: Name;
  /** Runtime discriminator preserved across JSON serialization and HMR reloads. */
  readonly $token: "color";
  readonly name: Name;
  readonly light: number;
  readonly dark: number;
}

/** Alias kept for ergonomics alongside `ColorToken`. */
export type OwnColor = ColorToken;

/** A statically typed palette handle created with `definePalette()` or `definePalettes()`. */
export interface PaletteToken<Name extends string = string> {
  readonly [PALETTE_TOKEN]: Name;
  readonly $token: "palette";
  readonly name: Name;
  readonly colors: Colors;
}

/** Collection of custom `ColorToken`s registered on `design.customColors` or inside a palette's `custom` field. */
export type CustomColors = readonly ColorToken[] | Record<string, ColorToken>;

/** Overrides for built-in semantic colors, plus optional typed custom color overrides (for palettes and `ui.setPalette`). */
export type Colors = Partial<Record<ColorName, Color>> & {
  custom?: CustomColors;
};

function assertValidTokenName(kind: "color" | "palette", name: string): void {
  if (!TOKEN_NAME_RE.test(name)) {
    throw new Error(`Invalid ${kind} token name "${name}". Use a single identifier starting with a letter (letters, digits, "-" or "_").`);
  }
}

/** Creates a typed custom color token that fails `tsc` on typos and works in `Surface`, `Text`, `Press`, `Button`, `Badge`, `Icon`, and `Canvas`. */
export function defineColor<const Name extends string>(
  name: Name extends ColorName ? never : Name,
  value: Color,
): ColorToken<Name> {
  assertValidTokenName("color", name);
  if (name in COLORS) {
    throw new Error(`Cannot define custom color "${name}" because it is a built-in semantic color. Override it in design.color.${name} instead.`);
  }
  return Object.freeze({ $token: "color" as const, name, light: value.light, dark: value.dark }) as unknown as ColorToken<Name>;
}

/** Constraint ensuring `defineColors()` cannot silently shadow built-in semantic color names. */
export type CustomColorMap<T extends Record<string, Color>> = {
  [K in keyof T]: K extends ColorName ? never : Color;
};

/** Defines a group of typed custom color tokens in one call (e.g. `export const brand = defineColors({ sun: { light, dark } })`). */
export function defineColors<const T extends Record<string, Color>>(
  defs: T & CustomColorMap<T>,
): { readonly [K in keyof T & string]: ColorToken<K> } {
  const out: Record<string, ColorToken> = {};
  for (const [name, value] of Object.entries(defs)) {
    out[name] = defineColor(name as never, value);
  }
  return Object.freeze(out) as { readonly [K in keyof T & string]: ColorToken<K> };
}

/** Creates a typed palette override for an existing `ColorToken` (preserves the token's name and compile-time type). */
export function overrideColor<Name extends string>(token: ColorToken<Name>, value: Color): ColorToken<Name> {
  return Object.freeze({ $token: "color" as const, name: token.name, light: value.light, dark: value.dark }) as unknown as ColorToken<Name>;
}

/** Creates a typed palette handle accepted by `<Surface palette={...}>`, `design.palettes`, and `ui.setPalette()`. */
export function definePalette<const Name extends string>(name: Name, colors: Colors): PaletteToken<Name> {
  assertValidTokenName("palette", name);
  return Object.freeze({ $token: "palette" as const, name, colors }) as unknown as PaletteToken<Name>;
}

/** Defines a group of typed palette handles in one call. */
export function definePalettes<const T extends Record<string, Colors>>(
  defs: T,
): { readonly [K in keyof T & string]: PaletteToken<K> } {
  const out: Record<string, PaletteToken> = {};
  for (const [name, colors] of Object.entries(defs)) {
    out[name] = definePalette(name, colors);
  }
  return Object.freeze(out) as { readonly [K in keyof T & string]: PaletteToken<K> };
}

/** Runtime type guard for `ColorToken` handles. */
export const isColorToken = (value: unknown): value is ColorToken =>
  typeof value === "object" && value !== null && (value as { $token?: unknown }).$token === "color" && typeof (value as { name?: unknown }).name === "string";

/** Runtime type guard for `PaletteToken` handles. */
export const isPaletteToken = (value: unknown): value is PaletteToken =>
  typeof value === "object" && value !== null && (value as { $token?: unknown }).$token === "palette" && typeof (value as { name?: unknown }).name === "string";

/** Extracts the canonical string name from a palette name or `PaletteToken`. */
export const paletteNameOf = (palette: string | PaletteToken | undefined): string | undefined =>
  isPaletteToken(palette) ? palette.name : palette;

/** Extracts the underlying `Colors` entry from a `design.palettes` value (plain `Colors` or `PaletteToken`). */
function paletteEntryColors(entry: Colors | PaletteToken | undefined): Colors | undefined {
  if (!entry) return undefined;
  return isPaletteToken(entry) ? entry.colors : entry;
}

/** Flattens a `CustomColors` array or record into an ordered list of `ColorToken`s. */
function customTokenList(custom: CustomColors | undefined): readonly ColorToken[] {
  if (!custom) return [];
  return Array.isArray(custom) ? custom : Object.values(custom);
}

/** True when any built-in or custom color in a palette entry differs between light and dark themes. */
function hasDualThemeColors(entry: Colors): boolean {
  for (const key of Object.keys(COLORS) as ColorName[]) {
    const c = entry[key];
    if (c !== undefined && c.light !== c.dark) return true;
  }
  for (const token of customTokenList(entry.custom)) {
    if (token.light !== token.dark) return true;
  }
  return false;
}

/** The files of one font, as .ttf or .otf, from the folder of `doomed.config.ts`. Text without a file for its look uses the nearest one, slanted if it's italic. */
export interface FontFiles {
  regular: string;
  /** For `medium`, which uses the bold file without it. */
  medium?: string;
  /** For `bold` and headings. */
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

/** Padding specification for control metrics: a space token, exact pixels, or `{ x, y }`. */
export type ControlPadding =
  | "none"
  | SpaceName
  | number
  | { x: "none" | SpaceName | number; y: "none" | SpaceName | number };

/** Corner radius specification for control metrics: a radius token, `"none"`, or exact pixels. */
export type ControlRadius = "none" | RadiusName | number;

/**
 * Compact typed component-layer geometry overrides (`Rune` `k.metrics` / `Qt` `pixelMetric` style).
 * Replaces hardcoded control constants without exploding into hundreds of flat component token keys.
 */
export interface ControlMetrics {
  button?: {
    /** Default inner padding for `Press` / `Button` (default `{ x: 13, y: 7 }`). */
    padding?: ControlPadding;
    /** Inner padding for `compact` buttons (default `{ x: 8, y: 4 }`). */
    compactPadding?: ControlPadding;
    /** Default corner radius for `Press` / `Button` (default `"sm"`). */
    radius?: ControlRadius;
  };
  input?: {
    /** Inner padding for `Input` / `TextArea` (default `{ x: 13, y: 7 }`). */
    padding?: ControlPadding;
    /** Default width in logical pixels (default `220`). */
    width?: number;
    /** Default corner radius for `Input` / `TextArea` (default `"sm"`). */
    radius?: ControlRadius;
  };
  choice?: {
    /** Inner padding for each `Choice` option (default `{ x: 13, y: 7 }`). */
    padding?: ControlPadding;
    /** Inset gap between the `Choice` track and selected pill (default `2`). */
    inset?: number;
    /** Default corner radius for `Choice` (default `"sm"`). */
    radius?: ControlRadius;
  };
  /** What is around the ring of the control with the focus. It has the color `focusRing`. */
  focusRing?: {
    /** How far the ring glows, in pixels up to 32 (default `0`, without a glow). */
    glow?: number;
    /** How strong the glow is, from 0 to 1 (default `0.6`). */
    opacity?: number;
  };
  lineHeight?: {
    /** Line-height multiplier for body text `< 20px` (default `1.45`). */
    text?: number;
    /** Line-height multiplier for headings `>= 20px` (default `1.25`). */
    heading?: number;
  };
}

/** Concrete pixel metrics resolved from `design.controls` for both native layout and web CSS. */
export interface ResolvedControls {
  button: {
    padding: { x: number; y: number };
    compactPadding: { x: number; y: number };
    radius: number;
  };
  input: {
    padding: { x: number; y: number };
    width: number;
    radius: number;
  };
  choice: {
    padding: { x: number; y: number };
    inset: number;
    radius: number;
  };
  focusRing: { glow: number; opacity: number };
  lineHeight: {
    text: number;
    heading: number;
  };
}

const DEFAULT_CONTROL_PADDING = { x: 13, y: 7 };
const DEFAULT_COMPACT_PADDING = { x: 8, y: 4 };
const DEFAULT_INPUT_WIDTH = 220;
const DEFAULT_CHOICE_INSET = 2;
const DEFAULT_FOCUS_RING = { glow: 0, opacity: 0.6 };
const DEFAULT_LINE_HEIGHT = { text: 1.45, heading: 1.25 };

function resolveSpaceDim(value: "none" | SpaceName | number, space: Record<SpaceName, number>): number {
  return typeof value === "number" ? Math.max(0, value) : value === "none" ? 0 : space[value];
}

function resolveControlPadding(
  value: ControlPadding | undefined,
  fallback: { x: number; y: number },
  space: Record<SpaceName, number>,
): { x: number; y: number } {
  if (value === undefined) return fallback;
  if (typeof value === "object") return { x: resolveSpaceDim(value.x, space), y: resolveSpaceDim(value.y, space) };
  const px = resolveSpaceDim(value, space);
  return { x: px, y: px };
}

function resolveControlRadius(value: ControlRadius | undefined, fallback: number, radius: Record<RadiusName, number>): number {
  return value === undefined ? fallback : typeof value === "number" ? Math.max(0, value) : value === "none" ? 0 : radius[value];
}

function resolveControls(
  controls: ControlMetrics | undefined,
  space: Record<SpaceName, number>,
  radius: Record<RadiusName, number>,
): ResolvedControls {
  if (!controls) {
    return {
      button: { padding: DEFAULT_CONTROL_PADDING, compactPadding: DEFAULT_COMPACT_PADDING, radius: radius.sm },
      input: { padding: DEFAULT_CONTROL_PADDING, width: DEFAULT_INPUT_WIDTH, radius: radius.sm },
      choice: { padding: DEFAULT_CONTROL_PADDING, inset: DEFAULT_CHOICE_INSET, radius: radius.sm },
      focusRing: DEFAULT_FOCUS_RING,
      lineHeight: DEFAULT_LINE_HEIGHT,
    };
  }
  return {
    button: {
      padding: resolveControlPadding(controls.button?.padding, DEFAULT_CONTROL_PADDING, space),
      compactPadding: resolveControlPadding(controls.button?.compactPadding, DEFAULT_COMPACT_PADDING, space),
      radius: resolveControlRadius(controls.button?.radius, radius.sm, radius),
    },
    input: {
      padding: resolveControlPadding(controls.input?.padding, DEFAULT_CONTROL_PADDING, space),
      width: Math.max(40, controls.input?.width ?? DEFAULT_INPUT_WIDTH),
      radius: resolveControlRadius(controls.input?.radius, radius.sm, radius),
    },
    choice: {
      padding: resolveControlPadding(controls.choice?.padding, DEFAULT_CONTROL_PADDING, space),
      inset: Math.max(0, controls.choice?.inset ?? DEFAULT_CHOICE_INSET),
      radius: resolveControlRadius(controls.choice?.radius, radius.sm, radius),
    },
    focusRing: {
      glow: Math.max(0, Math.min(32, controls.focusRing?.glow ?? DEFAULT_FOCUS_RING.glow)),
      opacity: Math.max(0, Math.min(1, controls.focusRing?.opacity ?? DEFAULT_FOCUS_RING.opacity)),
    },
    lineHeight: {
      text: controls.lineHeight?.text ?? DEFAULT_LINE_HEIGHT.text,
      heading: controls.lineHeight?.heading ?? DEFAULT_LINE_HEIGHT.heading,
    },
  };
}

/** What an app can change. Everything that is left out keeps its value (or derives from sibling tokens). */
export interface Design {
  /** `system` follows the computer. That is also what happens without this. */
  theme?: "system" | "light" | "dark";
  /** Outer margin around the screen in pixels (defaults to `space.lg`; set `0` for full-bleed desktop shells). */
  page?: number;
  /** Overrides for Doomed's built-in semantic color tokens (misspelled names fail typecheck). */
  color?: Partial<Record<ColorName, Color>>;
  /** App-defined typed color tokens created with `defineColor()` or `defineColors()`. */
  customColors?: CustomColors;
  /** The lowest contrast of text that `check` accepts, instead of 4.5. With less, more people can't read it. */
  minContrast?: number;
  space?: Partial<typeof SPACE>;
  text?: Partial<typeof TEXT>;
  /** The app's own fonts. They become a part of the app. Letters that they don't have come from the computer's fonts. */
  fonts?: Fonts;
  radius?: Partial<typeof RADIUS>;
  /** Compact component-layer geometry overrides (button/input/choice padding, radius, width, line-height). */
  controls?: ControlMetrics;
  /** How surfaces with `glass` look, by their color. The others stay solid. */
  glass?: Partial<Record<GlassTone, Glass>>;
  layout?: Partial<typeof LAYOUT>;
  motion?: Partial<typeof MOTION> & { preset?: MotionPersonality };
  /** Other values for the color tokens, by name or `PaletteToken`. `<Surface palette="night">` or `<Surface palette={palettes.night}>` uses them. */
  palettes?: Record<string, Colors | PaletteToken>;
}

/**
 * Derives an M3 `on*Container` / readable signal ink: preserves the exact signal color when already
 * readable (4.5:1, or the design's own `minContrast`) against all target backgrounds (`fill`, `surface`, `background`), and gently deepens/lightens
 * along the hue only when a vivid color (like light-mode yellow, green, or blue) needs extra contrast for text.
 */
function readableInk(signal: number, backgrounds: number[], isDark: boolean, fallback: number, readable = READABLE): number {
  const minContrast = (fg: number) => Math.min(...backgrounds.map((bg) => contrast(fg, bg)));
  if (minContrast(signal) >= readable) return signal;
  const search = (target: number): number | undefined => {
    let low = 0;
    let high = 1;
    for (let i = 0; i < 12; i++) {
      const mid = (low + high) / 2;
      if (minContrast(mix(signal, target, mid)) >= readable) high = mid;
      else low = mid;
    }
    const candidate = mix(signal, target, high);
    return minContrast(candidate) >= readable ? candidate : undefined;
  };
  const primary = isDark ? 0xffffff : 0x111111;
  const secondary = isDark ? 0x111111 : 0xffffff;
  return search(primary) ?? search(secondary) ?? fallback;
}

/** Tonal container mixing ratios (M3 container + outline). */
const TINT = { fillLight: 0.12, fillDark: 0.18, border: 0.35 };

export interface SignalContainer {
  fill: number;
  border: number;
  /** M3 `on*Container` text color guaranteed readable against `fill`. */
  ink: number;
}

/** Resolved values for a custom `ColorToken` across solid surfaces, tinted buttons/badges, and text. */
export interface CustomColorLook {
  /** Exact resolved `0xRRGGBB` value in the active theme/palette. */
  fill: number;
  /** High-contrast foreground on solid `fill` (`Surface`, `Press variant="solid"`, `Badge`). */
  on: number;
  /** Readable text/icon ink on `surface`, `background`, and `tint.fill`. */
  ink: number;
  /** Tonal container (M3-aligned) for tinted buttons, banners, selected ghost rows, and marks. */
  tint: SignalContainer;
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
export function lookOf(design: Design = {}, isDarkNow = false, systemIsDark = isDarkNow, override?: Colors) {
  const { theme = "system" } = design;
  const isDark = theme === "system" ? isDarkNow : theme === "dark";
  const custom = design.color;
  const given = (k: ColorName): Color | undefined => override?.[k] ?? custom?.[k];
  const pick = (k: ColorName): number => {
    const e = given(k) ?? COLORS[k];
    return isDark ? e.dark : e.light;
  };
  const background = pick("background");
  const surface = pick("surface");
  const border = pick("border");
  const text = pick("text");
  const accent = pick("accent");
  const contrastColor = pick("contrast");
  const control = pick("control");
  const color: Record<ColorName, number> & {
    onAccent: number;
    onContrast: number;
    raised: number;
    selection: number;
    agent: number;
  } = {
    background,
    surfaceLow: given("surfaceLow") ? pick("surfaceLow") : mix(background, surface, 0.35),
    surface,
    surfaceHigh: given("surfaceHigh") ? pick("surfaceHigh") : isDark ? mix(surface, text, 0.036) : mix(surface, background, 0.45),
    control,
    border,
    borderStrong: given("borderStrong") ? pick("borderStrong") : mix(border, text, 0.18),
    text,
    muted: pick("muted"),
    accent,
    info: pick("info"),
    warning: pick("warning"),
    danger: pick("danger"),
    success: pick("success"),
    contrast: contrastColor,
    focusRing: given("focusRing") ? pick("focusRing") : given("accent") ? accent : pick("focusRing"),
    keyword: pick("keyword"),
    string: pick("string"),
    number: pick("number"),
    comment: pick("comment"),
    function: pick("function"),
    type: pick("type"),
    /** High-contrast foreground on solid `accent` fills (M3 `onPrimary`). */
    onAccent: inkOn(accent, design.minContrast),
    /** High-contrast foreground on solid `contrast` fills (M3 `inverseOnSurface`). */
    onContrast: inkOn(contrastColor, design.minContrast),
    /** Selected option pill inside a `Choice` control track. */
    raised: isDark ? mix(control, text, 0.16) : surface,
    /** Selected text highlight inside an `Input`. */
    selection: mix(surface, accent, 0.28),
    /** Agent cursor/focus ring color. */
    agent: isDark ? 0xa877ff : 0x8b3dff,
  };
  const customTokens = customTokenList(design.customColors);
  if (customTokens.length > 0) {
    const colorMap = color as Record<string, number>;
    for (let i = 0; i < customTokens.length; i++) {
      const token = customTokens[i]!;
      colorMap[token.name] = isDark ? token.dark : token.light;
    }
  }

  const fillMix = isDark ? TINT.fillDark : TINT.fillLight;
  const makeTintValue = (raw: number): SignalContainer => {
    const fill = mix(color.surface, raw, fillMix);
    const borderTint = mix(color.surface, raw, TINT.border);
    // Dark-mode tinted containers need slightly higher luminance lift (~6.0:1 WCAG -> |Lc| >= 60 APCA) to stay crisp.
    const targetContrast = isDark ? Math.max(design.minContrast ?? READABLE, 6.0) : design.minContrast;
    const ink = readableInk(raw, [fill, color.surface, color.background], isDark, color.text, targetContrast);
    return { fill, border: borderTint, ink };
  };
  const makeTint = (name: Signal): SignalContainer => makeTintValue(color[name]);
  const [added, removed] = [makeTint("success"), makeTint("danger")];
  const codeBackgrounds = [color.background, color.surface, color.surfaceLow, color.surfaceHigh, added.fill, removed.fill];
  const space = { ...SPACE, ...design.space };
  const radius = { ...RADIUS, ...design.radius };
  const controls = resolveControls(design.controls, space, radius);
  const motionPreset: MotionPersonality = design.motion?.preset ?? "balanced";
  const personality = MOTION_PERSONALITIES[motionPreset] ?? MOTION_PERSONALITIES.balanced;
  const codeColor = (name: CodeColor): number => readableInk(color[name], codeBackgrounds, isDark, color.text, design.minContrast);
  return {
    design,
    isDark,
    systemIsDark,
    /** The name of the palette, inside a surface that has one. */
    palette: undefined as string | undefined,
    color,
    tint: {
      accent: makeTint("accent"),
      info: makeTint("info"),
      warning: makeTint("warning"),
      danger: removed,
      success: added,
    },
    /** The colors of highlighted code, as text shows them. */
    code: {
      keyword: codeColor("keyword"),
      string: codeColor("string"),
      number: codeColor("number"),
      comment: codeColor("comment"),
      function: codeColor("function"),
      type: codeColor("type"),
    },
    space,
    textSize: { ...TEXT, ...design.text },
    radius,
    controls,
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

/** Resolves a built-in color name or custom `ColorToken` (checking config/palette overrides before falling back to the token's own default). */
export function colorOf(look: Look, ref: ColorName | ColorToken | string): number {
  const name = isColorToken(ref) ? ref.name : ref;
  const found = (look.color as Record<string, number>)[name];
  if (found !== undefined) return found;
  if (isColorToken(ref)) return look.isDark ? ref.dark : ref.light;
  throw new Error(`There is no color "${name}". Define it with defineColor() or override a built-in color in design.color. Known: ${Object.keys(look.color).join(", ")}`);
}

/** Resolves a custom `ColorToken` into solid (`fill`, `on`), text (`ink`), and tonal container (`tint`) colors. */
export function ownColorOf(look: Look, ref: ColorToken | string): CustomColorLook {
  const fill = colorOf(look, ref);
  const { color, isDark, design } = look;
  const fillMix = isDark ? TINT.fillDark : TINT.fillLight;
  const tintFill = mix(color.surface, fill, fillMix);
  const tintBorder = mix(color.surface, fill, TINT.border);
  const ink = readableInk(fill, [tintFill, color.surface, color.background], isDark, color.text, design.minContrast);
  return {
    fill,
    on: inkOn(fill, design.minContrast),
    ink,
    tint: { fill: tintFill, border: tintBorder, ink },
  };
}

export const isOwnColor = (value: unknown): boolean => isColorToken(value) || (typeof value === "string" && !(value in COLORS));

/** Unique custom color token names declared across `design.customColors` and `design.palettes`. */
export function ownColorNames(design: Design = {}): string[] {
  const names = new Set<string>();
  for (const token of customTokenList(design.customColors)) names.add(token.name);
  for (const entry of Object.values(design.palettes ?? {})) {
    const colors = paletteEntryColors(entry);
    for (const token of customTokenList(colors?.custom)) names.add(token.name);
  }
  return [...names];
}

const scopedLooks = new WeakMap<Look, Map<string, Look>>();

/** What a `Surface` can change for everything in it. */
export interface Scope {
  palette?: string | PaletteToken;
  theme?: "system" | "light" | "dark";
}

/** Merges base custom tokens with palette-level custom token overrides into an array of `ColorToken`s. */
function mergedCustomTokens(base: CustomColors | undefined, override: CustomColors | undefined): ColorToken[] | undefined {
  const baseList = customTokenList(base);
  const overrideList = customTokenList(override);
  if (baseList.length === 0 && overrideList.length === 0) return undefined;
  const map = new Map<string, ColorToken>();
  for (const t of baseList) map.set(t.name, t);
  for (const t of overrideList) map.set(t.name, t);
  return [...map.values()];
}

/** The tokens inside a `Surface` with a `palette` or a `theme`: the same names and sizes, with other colors. */
export function scopedLook(look: Look, { palette: rawPalette = look.palette, theme }: Scope): Look {
  const name = paletteNameOf(rawPalette);
  const isDark = theme === undefined ? look.isDark : theme === "system" ? look.systemIsDark : theme === "dark";
  if (name === look.palette && isDark === look.isDark) return look;
  const key = `${isDark ? "dark" : "light"} ${name ?? ""}`;
  let known = scopedLooks.get(look);
  if (!known) scopedLooks.set(look, (known = new Map()));
  let scoped = known.get(key);
  if (!scoped) {
    const { palettes, ...design } = look.design;
    const configured = name === undefined ? undefined : paletteEntryColors(palettes?.[name]);
    const entry = configured ?? (isPaletteToken(rawPalette) ? rawPalette.colors : undefined);
    if (name !== undefined && !entry) {
      throw new Error(`There is no palette "${name}". Add it to design.palettes in doomed.config.ts. Known: ${Object.keys(palettes ?? {}).join(", ") || "none"}`);
    }
    const customColors = mergedCustomTokens(design.customColors, entry?.custom);
    // A palette in a palette also comes from the design, so it looks the same everywhere.
    scoped = {
      ...lookOf(
        {
          ...design,
          theme: isDark ? "dark" : "light",
          ...(customColors && { customColors }),
        },
        isDark,
        look.systemIsDark,
        entry,
      ),
      design: look.design,
      palette: name,
    };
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
    ...Object.entries(palettes).flatMap(([name, raw]) => {
      const entry = paletteEntryColors(raw);
      if (!entry) return [];
      const hasDualTheme = hasDualThemeColors(entry);
      const customColors = mergedCustomTokens(base.customColors, entry.custom);
      return unreadableColors(
        {
          ...base,
          theme: hasDualTheme ? "system" : base.theme,
          ...(customColors && { customColors }),
        },
        entry,
      ).map((problem) => `palettes.${name}: ${problem}`);
    }),
  ];
}

function unreadableColors(design: Design, override?: Colors): string[] {
  const needed = design.minContrast ?? READABLE;
  const themes = design.theme === "light" || design.theme === "dark" ? [design.theme] : (["light", "dark"] as const);
  const customNames = customTokenList(design.customColors).map((t) => t.name);
  return themes.flatMap((theme) => {
    const look = lookOf(design, theme === "dark", theme === "dark", override);
    const { color, tint } = look;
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
    for (const name of customNames) {
      const own = ownColorOf(look, name);
      pairs.push([`${name}.on`, name, own.on, own.fill]);
      pairs.push([`${name}.ink`, `${name} container`, own.tint.ink, own.tint.fill]);
      pairs.push([`${name}.ink`, "background", own.ink, color.background]);
      pairs.push([`${name}.ink`, "surface", own.ink, color.surface]);
    }
    return pairs.flatMap(([ink, on, fg, bg]) => {
      const found = contrast(fg, bg);
      if (found >= needed) return [];
      return `color.${ink}.${theme} on ${on} has a contrast of ${found.toFixed(1)}, and people need ${needed}\n    Make it ${theme === "dark" ? "lighter" : "darker"}`;
    });
  });
}
