import { defineConfig } from "doomed";

export default defineConfig({
  id: "dev.doomed.motion",
  name: "DOOMED // Motion Studio",
  version: "0.1.0",
  entry: "src/app.tsx",
  window: { width: 840, height: 760 },
  design: {
    theme: "dark",
    motion: { preset: "balanced" },
    radius: { sm: 2, md: 2, lg: 3 },
    color: {
      // Deathcore obsidian void + bleached corpse-bone + visceral crimson
      background: { light: 0xebe6da, dark: 0x050505 },
      surface: { light: 0xf5f2ea, dark: 0x0e0e10 },
      text: { light: 0x050505, dark: 0xebe6da },
      muted: { light: 0x52504a, dark: 0x9b9890 },
      border: { light: 0x1a191b, dark: 0x2b2a2d },
      borderStrong: { light: 0x050505, dark: 0x56545a },
      accent: { light: 0xb8101c, dark: 0xe6202e },
      focusRing: { light: 0xb8101c, dark: 0xe6202e },
    },
  },
});
