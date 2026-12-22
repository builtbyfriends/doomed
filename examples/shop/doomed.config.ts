import { defineConfig } from "doomed";

export default defineConfig({
  id: "dev.doomed.shop",
  name: "Shop",
  version: "0.1.0",
  entry: "src/app.tsx",
  server: "http://localhost:4100",
  window: { width: 760, height: 820, background: 0xf7f7f5 },
  updates: { server: "http://localhost:4000", showSteps: true },
});
