// IBM Carbon Design System v11 (Gray 100 dark & White light themes).
// Official token palette: https://carbondesignsystem.com/elements/color/tokens/
// Sharp Swiss-grid geometry (0px/2px corners), IBM Blue 60 ($button-primary = #0f62fe with #ffffff ink),
// Red 60 (#da1e28), Green 60/40 (#198038 / #42be65), Yellow 60/30 (#8e6a00 / #f1c21b).
import type { Design } from "doomed";

export const carbonDesign: Design = {
  theme: "dark", // Carbon Gray 100 (g100) default; toggles cleanly to Carbon White
  page: 0,
  color: {
    // Carbon v11 Background & Layering ($background, $layer-01, $layer-02, $layer-03)
    background: { light: 0xf4f4f4, dark: 0x161616 }, // Gray 10 / Gray 100
    surfaceLow: { light: 0xf4f4f4, dark: 0x161616 }, // Shell rail & recessed workspace canvas
    surface: { light: 0xffffff, dark: 0x262626 }, // White / Gray 90 ($layer-01 cards)
    surfaceHigh: { light: 0xe8e8e8, dark: 0x393939 }, // Gray 20 / Gray 80 ($layer-02 wells)
    control: { light: 0xe0e0e0, dark: 0x393939 }, // Gray 20 / Gray 80

    // Carbon v11 Borders ($border-subtle-01, $border-strong-01)
    border: { light: 0xd9d9d9, dark: 0x393939 }, // Gray 20 / Gray 80
    borderStrong: { light: 0x8d8d8d, dark: 0x6f6f6f }, // Gray 50 / Gray 60

    // Carbon v11 Text ($text-primary, $text-secondary, $text-inverse)
    text: { light: 0x161616, dark: 0xffffff }, // Gray 100 / Crisp White
    muted: { light: 0x525252, dark: 0xc6c6c6 }, // Gray 70 / Gray 30
    contrast: { light: 0x161616, dark: 0xffffff }, // Gray 100 / White

    // Carbon v11 Interactive & Support semantic tokens
    // Blue 60 (#0f62fe) guarantees crisp #ffffff white text on primary buttons in BOTH Gray 100 and White!
    // Blue 30 (#a6c8ff) and Green 30 (#6fdc8c) match Carbon g100 tag contrast for crisp small pills.
    accent: { light: 0x0f62fe, dark: 0x0f62fe }, // Blue 60 ($button-primary)
    info: { light: 0x0043ce, dark: 0xa6c8ff }, // Blue 70 / Blue 30 ($tag-color-blue)
    warning: { light: 0x8e6a00, dark: 0xfddc69 }, // Yellow 60 / Yellow 20 ($support-warning)
    danger: { light: 0xda1e28, dark: 0xda1e28 }, // Red 60 ($button-danger-primary)
    success: { light: 0x198038, dark: 0x6fdc8c }, // Green 60 / Green 30 ($tag-color-green)
    focusRing: { light: 0x0f62fe, dark: 0xffffff }, // Blue 60 / White ($focus)
  },
  // Carbon 2x Grid spacing & sharp architectural radii (0px cards/controls, 2px tags)
  space: { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 },
  text: { xs: 12, sm: 13, md: 14, lg: 18, xl: 24 },
  radius: { sm: 0, md: 0, lg: 0, full: 2 },
  layout: { sidebar: 256 },
  motion: { preset: "crisp", fast: 110, normal: 150, slow: 240 },
};
