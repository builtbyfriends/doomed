import { defineConfig } from "doomed";

export default defineConfig({
  id: "dev.doomed.bench.doomed",
  name: "BenchDoomed",
  version: "1.0.0",
  entry: "src/app.tsx",
  window: { width: 900, height: 700 },
  // The colors of the test app, which are the same in every framework.
  design: {
    theme: "dark",
    color: {
      background: { light: 0x161615, dark: 0x161615 },
      surface: { light: 0x222220, dark: 0x222220 },
      border: { light: 0x3d3d39, dark: 0x3d3d39 },
      text: { light: 0xededea, dark: 0xededea },
      muted: { light: 0xa0a09a, dark: 0xa0a09a },
      accent: { light: 0x3b6bdc, dark: 0x3b6bdc },
    },
  },
});
