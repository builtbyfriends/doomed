import { defineConfig } from "doomed";

export default defineConfig({
  id: "dev.doomed.motion",
  name: "Motion Studio",
  version: "0.1.0",
  entry: "src/app.tsx",
  window: { width: 820, height: 740 },
  design: {
    motion: { preset: "balanced" },
  },
});
