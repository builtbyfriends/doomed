import { app } from "doomed";
import { Bridge } from "./bridge";
import { Bundles } from "./bundles";
import { Shell } from "./shell";
import { veinSync } from "./sync";

export default app({
  title: "Vein Control Plane",
  sync: veinSync,
  features: [Shell, Bundles, Bridge],
  view: () => <Shell />,
});
