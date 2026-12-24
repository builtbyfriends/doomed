import { defineConfig } from "doomed";

/** The same value in both themes: a card keeps its color. */
const both = (rgb: number) => ({ light: rgb, dark: rgb });
const palette = <Name extends string>(colors: Record<Name, number>) =>
  Object.fromEntries(Object.entries<number>(colors).map(([name, rgb]) => [name, both(rgb)])) as Record<Name, { light: number; dark: number }>;
/** One look in the light theme and one in the dark theme, for a panel that chooses its theme. */
const pair = (day: Record<string, number>, night: Record<string, number>) => Object.fromEntries(Object.keys(night).map((name) => [name, { light: day[name] ?? night[name]!, dark: night[name]! }]));

/** Warm paper with dark ink. */
const DAY = {
  background: 0xf7f4ee,
  surfaceLow: 0xfefdfb,
  surface: 0xffffff,
  surfaceHigh: 0xf7f4ee,
  control: 0xf0ece4,
  border: 0xdfdad2,
  borderStrong: 0xc9c2b8,
  text: 0x201914,
  muted: 0x5d534b,
  accent: 0xe75623,
  contrast: 0x201914,
  success: 0x19753c,
  danger: 0xb3261e,
  info: 0x1f68bc,
  warning: 0x8a5a00,
};

/** The same card at night. */
const NIGHT = {
  background: 0x1a1511,
  surfaceLow: 0x1a1511,
  surface: 0x28231e,
  surfaceHigh: 0x322d28,
  control: 0x322d28,
  border: 0x37322d,
  borderStrong: 0x524c46,
  text: 0xf4f1ed,
  muted: 0xb4b0aa,
  accent: 0xf98942,
  contrast: 0xf4f1ed,
  info: 0x6eb0ff,
  warning: 0xf0b44c,
  danger: 0xf28b82,
  success: 0x6cc788,
};

/** The colors that the preview on the "Theme" card can have. */
const ACCENTS = { iris: [0x5b5bd6, 0x9e9ef5], moss: [0x3f7a3f, 0x86c586], ember: [0xc2410c, 0xf98942] } as const;

export default defineConfig({
  id: "dev.doomed.sink",
  name: "Doomed Sink",
  version: "0.1.0",
  entry: "src/app.tsx",
  window: { width: 1480, height: 900 },
  design: {
    theme: "light",
    color: palette(DAY),
    // The colors of the cards. On a card, `surfaceLow` is the card and `surface` is a panel on it.
    palettes: {
      /** White, also for a panel on a card with another color. */
      white: palette(DAY),
      /** White, or the ink of the night cards. */
      ticket: pair(DAY, NIGHT),
      paper: palette({ ...DAY, surfaceLow: 0xf0ece4, surface: 0xfefdfb, surfaceHigh: 0xeae6dd, control: 0xe6e1d7 }),
      ink: palette(NIGHT),
      blueprint: palette({
        background: 0x153358,
        surfaceLow: 0x153358,
        surface: 0x1f4169,
        surfaceHigh: 0x254872,
        control: 0x264a74,
        border: 0x325780,
        borderStrong: 0x4a7099,
        text: 0xe0f1fe,
        muted: 0xa4c2dc,
        accent: 0x5ce9f0,
        contrast: 0xe0f1fe,
        info: 0x9ccaff,
        warning: 0xf6c667,
        danger: 0xffb0a8,
        success: 0x86dda0,
      }),
      // Darker than the original (0xe9622e), where white text has a contrast of only 3.3.
      signal: palette({
        background: 0xbf4306,
        surfaceLow: 0xbf4306,
        surface: 0xae3b04,
        surfaceHigh: 0xb64005,
        control: 0xa83803,
        border: 0xd9693a,
        borderStrong: 0xe88a60,
        text: 0xfffbf5,
        muted: 0xffeee0,
        accent: 0x2a140c,
        contrast: 0xfffbf5,
        info: 0xfffbf5,
        warning: 0xfffbf5,
        danger: 0xfffbf5,
        success: 0xfffbf5,
      }),
      sage: palette({ ...DAY, background: 0xcee5d2, surfaceLow: 0xcee5d2, surface: 0xf4fbf3, surfaceHigh: 0xe3f1e4, control: 0xbfd9c3, border: 0xaac6af, borderStrong: 0x8fb097, text: 0x102719, muted: 0x395542, accent: 0x156f41, contrast: 0x102719 }),
      sky: palette({ ...DAY, background: 0xc9e6f9, surfaceLow: 0xc9e6f9, surface: 0xf6fdff, surfaceHigh: 0xe2f3fd, control: 0xb9daee, border: 0xa7cae1, borderStrong: 0x86b0cb, text: 0x0f253b, muted: 0x34536f, accent: 0x1f68bc, contrast: 0x0f253b }),
      butter: palette({ ...DAY, background: 0xf9e7b3, surfaceLow: 0xf9e7b3, surface: 0xfffced, surfaceHigh: 0xfdf3cf, control: 0xefd99e, border: 0xe1cc99, borderStrong: 0xc9b078, text: 0x362512, muted: 0x675136, accent: 0x3b2a17, contrast: 0x362512 }),
      ...Object.fromEntries(
        Object.entries(ACCENTS).map(([name, [day, night]]) => [name, pair({ ...DAY, accent: day }, { ...NIGHT, accent: night })]),
      ),
    },
  },
});
