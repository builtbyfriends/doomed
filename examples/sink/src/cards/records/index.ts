import type { Tile } from "../../types";
import { ActivityFeed } from "./activity-feed";
import { BoardHistory } from "./board-history";
import { CommandLine } from "./command-line";
import { Invoices } from "./invoices";
import { ReleaseHistory } from "./release-history";
import { RequestWaterfall } from "./request-waterfall";

export const tiles: Tile[] = [
  { id: "collections-release-history", title: "Scrub the release history.", blurb: "Arrow keys or a drag move through every version.", size: "wide", tone: "paper", Demo: ReleaseHistory },
  { id: "collections-request-waterfall", title: "Read the request waterfall.", blurb: "Every request on one clock, with the ones it started tucked inside.", size: "large", tone: "white", Demo: RequestWaterfall },
  { id: "collections-invoice-pages", title: "Page 4 of 212.", blurb: "The page list keeps its length, so nothing shifts under the pointer.", size: "tall", tone: "sky", Demo: Invoices },
  { id: "collections-board-history", title: "Undo 'Moved card to Done'.", blurb: "Every change in words, from you or an agent, one step back at a time.", size: "large", tone: "butter", Demo: BoardHistory },
  { id: "collections-command-recall", title: "Recall the last command.", blurb: "Arrow up brings it back, and leaves an IME alone.", size: "small", tone: "ink", Demo: CommandLine },
  { id: "collections-activity-feed", title: "Watch what changed.", blurb: "One stream of every change, who made it and how.", size: "tall", tone: "sage", Demo: ActivityFeed },
];
