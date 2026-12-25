import { defineConfig } from "doomed";

export default defineConfig({
  id: "dev.doomed.square",
  name: "Square",
  version: "0.1.0",
  entry: "src/app.tsx",
  window: { width: 640, height: 480, background: 0x14141a },
  design: { page: 0 },
  updates: { server: "http://localhost:4000", showSteps: true },
});
