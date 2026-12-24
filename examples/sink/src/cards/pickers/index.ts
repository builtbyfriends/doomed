import type { Tile } from "../../types";
import { AvatarCrop } from "./avatar-crop";
import { BrandColor } from "./brand-color";
import { ContrastCheck } from "./contrast-check";
import { PickupTime } from "./pickup-time";
import { StayRating } from "./stay-rating";

export const tiles: Tile[] = [
  { id: "forms-brand-color", title: "Pick the brand color.", blurb: "Drag, paste a hex or tap a preset; the site follows.", size: "large", Demo: BrandColor },
  { id: "forms-contrast", title: "Will it pass AA?", blurb: "Any CSS color in, a WCAG ratio out.", size: "tall", tone: "paper", Demo: ContrastCheck },
  { id: "forms-avatar-crop", title: "Frame your avatar.", blurb: "Drag to pan, scroll to zoom, then save.", size: "wide", tone: "ink", Demo: AvatarCrop },
  { id: "forms-pickup-time", title: "Set the pickup time.", blurb: "Type or arrow through each part.", tone: "sky", Demo: PickupTime },
  { id: "forms-stay-rating", title: "Rate your stay.", blurb: "Half stars by pointer or arrow keys.", tone: "butter", Demo: StayRating },
];
