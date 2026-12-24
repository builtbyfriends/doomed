// The sink page of UI SDK, made with Doomed. Each card is a feature of its own in src/cards.
import { app } from "doomed";
import { Page } from "./features/page";
import "./icons";
import { tiles } from "./registry";

export default app({
  title: "Doomed Sink",
  features: [...tiles.map(({ Demo }) => Demo), Page],
  view: () => <Page />,
});
