import { defineConfig } from "doomed";

export default defineConfig({
  id: "dev.doomed.review",
  name: "Review",
  version: "0.1.0",
  entry: "src/app.tsx",
  window: { width: 1100, height: 760 },
});
