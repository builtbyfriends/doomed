import { defineConfig } from "doomed";

export default defineConfig({
  id: "dev.doomed.growing-shop",
  name: "Growing Shop",
  version: "1.0.0",
  entry: "src/app.tsx",
  server: "http://localhost:4110",
  window: { width: 760, height: 900 },
  design: { theme: "dark" },
  updates: { server: "http://localhost:4010" },
});
