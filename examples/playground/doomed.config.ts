import { defineConfig } from "doomed";

export default defineConfig({
  id: "dev.doomed.playground",
  name: "Doomed Playground",
  version: "0.1.0",
  entry: "src/app.tsx",
  webMcp: true,
  window: { width: 1080, height: 820 },
});
