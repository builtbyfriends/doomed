import { defineConfig } from "doomed";

export default defineConfig({
  id: "dev.doomed.workspace",
  name: "Workspace",
  version: "0.1.0",
  entry: "src/app.tsx",
  webMcp: true,
  window: { width: 920, height: 760 },
});
