import type { Tile } from "../../types";
import { Note } from "./note";
import { Player } from "./player";
import { Receipts } from "./receipts";
import { Split } from "./split";
import { Stack } from "./stack";
import { Theme } from "./theme";

export const tiles: Tile[] = [
  { id: "overlays-theme", title: "Light, dark or system.", blurb: "Themes its preview, and remembers after a reload.", size: "large", tone: "paper", Demo: Theme },
  { id: "overlays-split", title: "The split remembers.", blurb: "Drag it, reload, and it stays put.", Demo: Split },
  { id: "overlays-player", title: "Plays under a modal.", blurb: "The player stays live above the dialog.", tone: "ink", Demo: Player },
  { id: "overlays-discard", title: "Discard changes?", blurb: "Escape asks first. Save and Cancel don’t.", tone: "butter", Demo: Note },
  { id: "overlays-receipt", title: "Expand the receipt.", blurb: "Each panel animates to its own height.", size: "tall", Demo: Receipts },
  { id: "overlays-stack", title: "Escape closes the top.", blurb: "Stacked layers close from the top down.", size: "wide", tone: "sky", Demo: Stack },
];
