import type { Tile } from "../../types";
import { AlarmWheels } from "./alarm-wheels";
import { GuestStepper } from "./guest-stepper";
import { HoldToDelete } from "./hold-to-delete";
import { MapSheet } from "./map-sheet";
import { MentionPreviews } from "./mention-previews";

export const tiles: Tile[] = [
  { id: "motion-hold", title: "Hold to delete.", blurb: "Let go early and nothing happens.", tone: "paper", Demo: HoldToDelete },
  { id: "motion-sheet", title: "Pull the sheet up.", blurb: "Three resting heights; a flick can skip one.", size: "tall", tone: "sky", Demo: MapSheet },
  { id: "motion-guests", title: "Add guests quickly.", blurb: "Hold a button and the count speeds up.", tone: "butter", Demo: GuestStepper },
  { id: "motion-wheel", title: "Spin to the hour.", blurb: "Flick a wheel, or use the arrow keys.", tone: "ink", Demo: AlarmWheels },
  { id: "motion-mentions", title: "Tap opens, hover previews.", blurb: "Mentions adapt to a mouse, a finger or the keys.", size: "wide", Demo: MentionPreviews },
];
