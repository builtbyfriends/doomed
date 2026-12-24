import { defineConfig } from "doomed";

export default defineConfig({
  id: "dev.doomed.workspace",
  name: "Workspace",
  version: "0.1.0",
  entry: "src/app.tsx",
  window: { width: 1080, height: 680 },
  design: { page: 0 },
});
