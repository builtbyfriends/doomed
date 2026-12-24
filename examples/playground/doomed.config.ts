import { defineConfig } from "doomed";

export default defineConfig({
  id: "dev.doomed.playground",
  name: "Doomed Storybook",
  version: "0.1.0",
  entry: "src/app.tsx",
  window: { width: 1180, height: 820 },
  design: {
    theme: "light",
    color: {
      accent: { light: 0xc84718, dark: 0xff8a5b },
      focusRing: { light: 0xc84718, dark: 0xff8a5b },
    },
  },
});
