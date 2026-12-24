import type { Tile } from "../../types";
import { Formatting } from "./formatting";
import { Radios } from "./radios";
import { Storage } from "./storage";
import { Volume } from "./volume";

export const tiles: Tile[] = [
  { id: "reference-switches", title: "Stay connected.", blurb: "Switches that slide and submit.", Demo: Radios },
  { id: "reference-storage", title: "Know your quota.", blurb: "A meter, not a progress bar.", tone: "butter", Demo: Storage },
  { id: "reference-volume", title: "Turn it up.", blurb: "Drag, click or use the arrows.", tone: "ink", Demo: Volume },
  { id: "reference-format", title: "One tab stop.", blurb: "Two toggle groups inside a toolbar.", tone: "paper", Demo: Formatting },
];
