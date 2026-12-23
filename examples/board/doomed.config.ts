import { defineConfig } from "doomed";

export default defineConfig({
  id: "dev.doomed.board",
  name: "Board",
  version: "0.1.0",
  entry: "src/app.tsx",
  server: "http://localhost:4100",
  window: { width: 860, height: 820 },
  updates: { server: "http://localhost:4000" },
});
