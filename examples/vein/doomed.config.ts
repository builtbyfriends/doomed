import { defineConfig } from "doomed";
import { carbonDesign } from "./src/tokens";

export default defineConfig({
  id: "dev.buildwithfriends.vein.console",
  name: "Vein Control Plane",
  version: "0.1.0",
  entry: "src/app.tsx",
  window: { width: 1320, height: 820 },
  design: carbonDesign,
  sync: {
    url: "http://127.0.0.1:4200/sync",
  },
});
