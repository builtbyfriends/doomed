import { app } from "doomed";
import { LaunchPad } from "./project-chat";

export default app({
  title: "Launch Pad — Seven Years",
  features: [LaunchPad],
  view: () => <LaunchPad />,
});
