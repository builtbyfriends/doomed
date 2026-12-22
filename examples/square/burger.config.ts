import { defineConfig } from "burger";

export default defineConfig({
  id: "dev.burger.square",
  name: "Square",
  version: "0.1.0",
  entry: "src/app.ts",
  window: { width: 640, height: 480, background: 0x14141a },
  updates: { server: "http://localhost:4000", showSteps: true },
});
