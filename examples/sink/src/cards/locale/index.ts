import type { Tile } from "../../types";
import { AgentFill } from "./agent-fill";
import { Amount } from "./amount";
import { Hours } from "./hours";
import { Price } from "./price";
import { Ranges } from "./ranges";
import { Recipients } from "./recipients";

export const tiles: Tile[] = [
  { id: "language-amount", title: "Type 1.234,5 in German.", blurb: "Each locale reads its own separators.", Demo: Amount },
  { id: "language-price", title: "Big dollars, small cents.", blurb: "A price styled from its parts.", tone: "butter", Demo: Price },
  { id: "language-hours", title: "Snap to a quarter.", blurb: "A dial on the step grid, by drag or arrows.", tone: "ink", Demo: Hours },
  { id: "language-ranges", title: "This week, next month.", blurb: "Quick ranges that start where the locale's week does.", size: "tall", tone: "sage", Demo: Ranges },
  { id: "language-recipients", title: "Paste a list of emails.", blurb: "A codec turns pasted text into tokens.", size: "wide", tone: "sky", Demo: Recipients },
  { id: "language-agent", title: "Let the agent fill it.", blurb: "A scripted agent reads the form and acts through its api.", size: "large", Demo: AgentFill },
];
