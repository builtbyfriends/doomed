// Seven Years design system tokens (Build With Friends) mapped directly onto Doomed's Material 3 token schema.
// Source values come from `packages/seven-years/tokens/tokens.json` in OKLCH space.
import { oklch, oklchOver, type Design } from "doomed";

const bgLight = oklch(0.97, 0.003, 264.54); // --surface-0 (light)
const bgDark = oklch(0.177, 0.007, 258.37); // --surface-0 (dark)
const surfLight = 0xffffff; // crisp light content panes
const surfDark = oklch(0.205, 0.007, 258.37); // --gray-3 (dark content)

export const sevenYearsDesign: Design = {
  theme: "system",
  page: 0, // Full-bleed edge-to-edge desktop split panes
  minContrast: 5, // The diff and call counts also stand on `control` and `surfaceLow`
  color: {
    // M3 tonal surface hierarchy mapped from Seven Years surface roles
    background: { light: bgLight, dark: bgDark },
    surfaceLow: {
      light: oklch(0.922, 0.016, 246), // cool blue-slate desktop sidebar
      dark: oklch(0.172, 0.008, 252), // quiet dark sidebar
    },
    surface: { light: surfLight, dark: surfDark },
    surfaceHigh: {
      light: oklch(0.946, 0.004, 250), // collapsible status group header strip
      dark: oklch(0.252, 0.007, 258),
    },
    control: {
      light: oklch(0.92, 0.004, 250), // active tabs, user bubble, metadata pills
      dark: oklchOver(0.93, 0.003, 247.86, 0.11, surfDark),
    },

    // M3 outlineVariant / outline mapped from Seven Years line-1 / line-2
    border: {
      light: oklch(0.9, 0.005, 250), // subtle pane hairline
      dark: oklchOver(0.93, 0.003, 247.86, 0.09, surfDark),
    },
    borderStrong: {
      light: oklch(0.835, 0.006, 250), // pill composer & outline buttons
      dark: oklchOver(0.93, 0.003, 247.86, 0.18, surfDark),
    },

    // M3 onSurface / onSurfaceVariant / inverseSurface
    text: { light: oklch(0.206, 0, 0), dark: oklch(0.985, 0, 0) },
    muted: {
      light: oklch(0.47, 0.006, 250), // >= 4.5:1 across surface, surfaceLow, surfaceHigh, control
      dark: oklch(0.75, 0.006, 250),
    },
    contrast: { light: oklch(0.19, 0, 0), dark: oklch(0.96, 0, 0) },

    // M3 semantic roles mapped directly from Seven Years OKLCH signal tokens
    accent: { light: oklch(0.549, 0.228, 294.32), dark: oklch(0.73, 0.19, 294.11) }, // purple (Pixel / Workspace)
    info: { light: oklch(0.589, 0.209, 255.49), dark: oklch(0.619, 0.206, 255.51) }, // blue (Launch Pad / Scout / Working)
    warning: { light: oklch(0.668, 0.164, 64.33), dark: oklch(0.707, 0.174, 63.99) }, // orange/amber (Needs you / Juno)
    danger: { light: oklch(0.584, 0.235, 23.74), dark: oklch(0.76, 0.17, 23.73) }, // red (Diff minus / Maya)
    success: { light: oklch(0.632, 0.173, 154.34), dark: oklch(0.73, 0.17, 154.62) }, // green (Done / Ledger / Online)

    focusRing: { light: oklch(0.206, 0, 0), dark: oklch(0.985, 0, 0) },
  },
  space: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 },
  text: { xs: 12, sm: 13, md: 14, lg: 16, xl: 20 },
  radius: { sm: 6, md: 8, lg: 14, full: 999 },
  layout: { sidebar: 248 },
  motion: { fast: 150, normal: 200, slow: 300 },
};
