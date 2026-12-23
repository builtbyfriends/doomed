import { defineConfig } from "doomed";

export default defineConfig({
  id: "dev.doomed.board",
  name: "Board",
  version: "0.1.0",
  entry: "src/app.tsx",
  window: { width: 860, height: 820, background: 0xf7f7f5 },
  updates: { server: "http://localhost:4000" },
});
