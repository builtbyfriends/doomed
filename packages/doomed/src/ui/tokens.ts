// The design values. Nothing on the screen has a color or a size that isn't here. An app can change the values, but
// not add a name.

/** 0xRRGGBB, for each theme. */
export interface Color {
  light: number;
  dark: number;
}

const COLORS = {
  /** Behind everything. */
  background: { light: 0xf7f7f5, dark: 0x161615 },
  /** Boxes and inputs. */
  surface: { light: 0xffffff, dark: 0x20201e },
  /** Buttons and choices. */
  control: { light: 0xebebe7, dark: 0x30302d },
  /** Thin lines around and between things. */
  border: { light: 0xdcdcd7, dark: 0x3a3a36 },
  text: { light: 0x1d1d1b, dark: 0xededea },
  /** Text that matters less. */
  muted: { light: 0x65655f, dark: 0xa3a39c },
  /** The app's own color: the main action, what is selected, and the focus. */
  accent: { light: 0x2f5fd0, dark: 0x82a5f8 },
  danger: { light: 0xb3261e, dark: 0xf28b82 },
  success: { light: 0x19753c, dark: 0x6cc788 },
} satisfies Record<string, Color>;

const SPACE = { xs: 4, sm: 8, md: 16, lg: 24, xl: 36 };
const TEXT = { sm: 13, md: 15, lg: 20, xl: 34 };
/** Of controls, and of the boxes around them. */
const RADIUS = { sm: 8, md: 12 };
/** Animation durations in milliseconds. */
const MOTION = { fast: 150, slow: 300 };

export type ColorName = keyof typeof COLORS;
export type Signal = "accent" | "danger" | "success";
export type MotionName = keyof typeof MOTION;

/** The names of the values, without the values. */
export const spaceNames = Object.keys(SPACE);
export const textSizeNames = Object.keys(TEXT);

/** What an app can change. Everything that is left out keeps its value. */
export interface Design {
  /** `system` follows the computer. That is also what happens without this. */
  theme?: "system" | "light" | "dark";
  color?: Partial<Record<ColorName, Color>>;
  space?: Partial<typeof SPACE>;
  text?: Partial<typeof TEXT>;
  radius?: Partial<typeof RADIUS>;
  motion?: Partial<typeof MOTION>;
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

/** How well one color shows on another, from 1 to 21. */
export function contrast(a: number, b: number): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((a, b) => b - a) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/** Text on a color: white or almost black, whichever shows better. */
const inkOn = (fill: number): number => (contrast(0xffffff, fill) >= contrast(0x1d1d1b, fill) ? 0xffffff : 0x1d1d1b);

/** How much of its color something tinted and its edge have. */
const TINT = { fill: 0.1, border: 0.35 };

/** All values of one theme. */
export type Look = ReturnType<typeof lookOf>;

export function lookOf(design: Design = {}, systemIsDark = false) {
  const { theme = "system" } = design;
  const isDark = theme === "system" ? systemIsDark : theme === "dark";
  const values = { ...COLORS, ...design.color };
  const color = Object.fromEntries(Object.entries(values).map(([name, value]) => [name, isDark ? value.dark : value.light])) as Record<ColorName, number>;
  const tint = (name: Signal) => ({ fill: mix(color.surface, color[name], TINT.fill), border: mix(color.surface, color[name], TINT.border) });
  const space = { ...SPACE, ...design.space };
  return {
    color: {
      ...color,
      // An app can't set these, because they follow from the others.
      onAccent: inkOn(color.accent),
      /** The selected one of several options, on the color of a control. */
      raised: isDark ? mix(color.control, color.text, 0.16) : color.surface,
      /** Selected text in an input. */
      selection: mix(color.surface, color.accent, 0.28),
      /** Where an agent is, so that nobody takes it for the person. */
      agent: isDark ? 0xa877ff : 0x8b3dff,
    },
    tint: { accent: tint("accent"), danger: tint("danger"), success: tint("success") },
    space,
    textSize: { ...TEXT, ...design.text },
    radius: { ...RADIUS, ...design.radius },
    motion: { ...MOTION, ...design.motion },
    /** Around the whole screen. */
    page: space.lg,
  };
}

/** What the window shows before the app draws. */
export const backgroundOf = (design: Design = {}): Color => ({ light: lookOf(design, false).color.background, dark: lookOf(design, true).color.background });

/** Enough to read text of any size, from the accessibility guidelines of the web. */
const READABLE = 4.5;

/** Each pair of colors that people couldn't read, with the correction. */
export function unreadable(design: Design = {}): string[] {
  const themes = design.theme === "light" || design.theme === "dark" ? [design.theme] : (["light", "dark"] as const);
  return themes.flatMap((theme) => {
    const { color, tint } = lookOf(design, theme === "dark");
    const inks = ["text", "muted", "accent", "danger", "success"] as const;
    const pairs: [ColorName, string, number][] = inks.flatMap((ink) => [[ink, "background", color.background], [ink, "surface", color.surface]] as [ColorName, string, number][]);
    pairs.push(["text", "control", color.control], ["muted", "control", color.control]);
    for (const signal of ["accent", "danger", "success"] as const) pairs.push([signal, `its own tint`, tint[signal].fill]);
    return pairs.flatMap(([ink, on, fill]) => {
      const found = contrast(color[ink], fill);
      if (found >= READABLE) return [];
      return `color.${ink}.${theme} on ${on} has a contrast of ${found.toFixed(1)}, and people need ${READABLE}\n    Make it ${theme === "dark" ? "lighter" : "darker"}`;
    });
  });
}
