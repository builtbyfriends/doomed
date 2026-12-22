import { defineConfig } from "doomed";

export default defineConfig({
  id: "dev.doomed.bench.doomed",
  name: "BenchDoomed",
  version: "1.0.0",
  entry: "src/app.tsx",
  window: { width: 900, height: 700, background: 0xf7f7f5 },
});
