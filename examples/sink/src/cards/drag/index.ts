import type { Tile } from "../../types";
import { BandDemo } from "./band";
import { LassoDemo } from "./lasso";
import { PatchDemo } from "./patch";
import { SidebarDemo } from "./sidebar";
import { TabsDemo } from "./tabs";
import { TimelineDemo } from "./timeline";
import { ToastsDemo } from "./toasts";
import { WindowsDemo } from "./windows";

export const tiles: Tile[] = [
  { id: "drag-sidebar", title: "Fold the sidebar.", blurb: "Drag below its minimum and it eases shut.", size: "large", Demo: SidebarDemo },
  { id: "drag-toasts", title: "Swipe a toast away.", blurb: "Past a third, letting go dismisses it.", size: "tall", tone: "sky", Demo: ToastsDemo },
  { id: "drag-tabs", title: "Reorder the tabs.", blurb: "Each slot snaps the tab in as it nears.", size: "wide", tone: "paper", Demo: TabsDemo },
  { id: "drag-timeline", title: "Scrub to the chorus.", blurb: "The playhead snaps to each section.", size: "wide", tone: "ink", Demo: TimelineDemo },
  { id: "drag-band", title: "Pull past the end.", blurb: "It resists, then springs home.", tone: "signal", Demo: BandDemo },
  { id: "drag-patch", title: "Patch a cable.", blurb: "Drag from a source into a channel.", tone: "paper", Demo: PatchDemo },
  { id: "drag-lasso", title: "Lasso a few photos.", blurb: "Locked ones stay out; Shift adds more.", Demo: LassoDemo },
  { id: "drag-windows", title: "Resize the windows.", blurb: "Grab any edge or corner.", tone: "sage", Demo: WindowsDemo },
];
