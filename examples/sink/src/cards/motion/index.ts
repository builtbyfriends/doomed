import type { Tile } from "../../types";
import { Artboard } from "./artboard";
import { Board } from "./board";
import { ColorPad } from "./color-pad";
import { DayCalendar } from "./day-calendar";
import { DropOnDate } from "./drop-on-date";
import { FlowCanvas } from "./flow-canvas";
import { Outline } from "./outline";
import { PinLasso } from "./pin-lasso";
import { PullToRefresh } from "./pull-to-refresh";
import { RadialMenu } from "./radial-menu";
import { SortableLayers } from "./sortable-layers";
import { SplitPanes } from "./split-panes";
import { Stickies } from "./stickies";
import { SwatchGrid } from "./swatch-grid";
import { SwipeRows } from "./swipe-rows";
import { TagDrop } from "./tag-drop";
import { ThemePreview } from "./theme-preview";
import { ThrowCard } from "./throw-card";
import { Timeline } from "./timeline";

export const tiles: Tile[] = [
  { id: "motion-canvas", title: "Wire the flow.", blurb: "Pan, zoom, move nodes, connect ports.", size: "large", tone: "blueprint", Demo: FlowCanvas },
  { id: "motion-layers", title: "Rank the layers.", blurb: "Drag a row, or press Alt and an arrow.", Demo: SortableLayers },
  { id: "motion-throw", title: "Throw it.", blurb: "Flick to skip, or let it spring back.", tone: "signal", Demo: ThrowCard },
  { id: "motion-board", title: "Plan the week.", blurb: "Drag cards across columns, or use the arrows.", size: "wide", tone: "paper", Demo: Board },
  { id: "motion-stickies", title: "Stick it anywhere.", blurb: "Drag notes, or nudge with Alt and arrows.", tone: "butter", Demo: Stickies },
  { id: "motion-day", title: "Stack the day.", blurb: "Overlapping events share the width.", size: "tall", tone: "sky", Demo: DayCalendar },
  { id: "motion-palette", title: "Move a handful.", blurb: "Select a few swatches, then drag one.", tone: "paper", Demo: SwatchGrid },
  { id: "motion-frame", title: "Size the frame.", blurb: "Eight handles, plus the arrow keys.", tone: "blueprint", Demo: Artboard },
  { id: "motion-swipe", title: "Swipe it away.", blurb: "Archive and delete wait behind each row.", Demo: SwipeRows },
  { id: "motion-color", title: "Pick a shade.", blurb: "Saturation across, brightness up.", tone: "ink", Demo: ColorPad },
  { id: "motion-timeline", title: "Book the studio.", blurb: "Draw, move and stretch bookings.", size: "wide", Demo: Timeline },
  { id: "motion-outline", title: "Nest a layer.", blurb: "Drag sideways to change its depth.", Demo: Outline },
  { id: "motion-tags", title: "Tag the card.", blurb: "Drop a label onto the task.", Demo: TagDrop },
  { id: "motion-theme", title: "Try before choosing.", blurb: "Hover a color to preview it.", tone: "paper", Demo: ThemePreview },
  { id: "motion-lasso", title: "Lasso the pins.", blurb: "Drag a box, or Shift-click to add.", Demo: PinLasso },
  { id: "motion-dates", title: "Drop on a date.", blurb: "Hold near the edge to scroll.", tone: "paper", Demo: DropOnDate },
  { id: "motion-pull", title: "Pull to refresh.", blurb: "The list resists the farther you pull.", Demo: PullToRefresh },
  { id: "motion-radial", title: "Pick by direction.", blurb: "Press the pin, swipe toward an action.", tone: "sage", Demo: RadialMenu },
  { id: "motion-split", title: "Split the workspace.", blurb: "Drag the dividers between panels.", tone: "paper", Demo: SplitPanes },
];
