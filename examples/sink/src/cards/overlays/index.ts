import type { Tile } from "../../types";
import { Assignee } from "./assignee";
import { BranchRename } from "./branch-rename";
import { BuildLog } from "./build-log";
import { DeleteProject } from "./delete-project";
import { Deploys } from "./deploys";
import { DiffToolbar } from "./diff-toolbar";
import { Editor } from "./editor";
import { FileTree } from "./file-tree";
import { Inbox } from "./inbox";
import { Invite } from "./invite";
import { LineComments } from "./line-comments";
import { Mention } from "./mention";
import { Palette } from "./palette";
import { Presence } from "./presence";
import { QuickKeys } from "./quick-keys";
import { Region } from "./region";
import { Schedule } from "./schedule";
import { Sidebar } from "./sidebar";
import { Tokens } from "./tokens";

export const tiles: Tile[] = [
  { id: "overlays-palette", title: "Jump anywhere.", blurb: "Search commands, then drill into pages.", size: "large", Demo: Palette },
  { id: "overlays-invite", title: "Bring people in.", blurb: "A dialog that waits while it sends.", tone: "paper", Demo: Invite },
  { id: "overlays-delete", title: "Think twice.", blurb: "Confirm before anything gets deleted.", Demo: DeleteProject },
  { id: "overlays-tokens", title: "Ask, then await.", blurb: "One confirm call answers every row.", tone: "paper", Demo: Tokens },
  { id: "overlays-region", title: "Open from code.", blurb: "Await the region someone picks.", tone: "sky", Demo: Region },
  { id: "overlays-build-log", title: "Pull up the log.", blurb: "Drag the sheet between two heights.", tone: "ink", Demo: BuildLog },
  { id: "overlays-schedule", title: "Pick a time.", blurb: "A small form that points at its button.", Demo: Schedule },
  { id: "overlays-review", title: "Review by keyboard.", blurb: "Tooltips teach the keys that work.", tone: "blueprint", Demo: DiffToolbar },
  { id: "overlays-quick-keys", title: "Keys for your machine.", blurb: "⌘ on a Mac, Ctrl everywhere else.", tone: "signal", Demo: QuickKeys },
  { id: "overlays-mention", title: "Know who’s who.", blurb: "Pause on a mention to meet them.", Demo: Mention },
  { id: "overlays-deploys", title: "Every row, its actions.", blurb: "Menus with submenus, named by tooltips.", size: "wide", Demo: Deploys },
  { id: "overlays-file-tree", title: "Right-click works.", blurb: "A context menu that knows the file.", tone: "paper", Demo: FileTree },
  { id: "overlays-branch", title: "Menu, then dialog.", blurb: "Rename opens a dialog from the menu.", tone: "sage", Demo: BranchRename },
  { id: "overlays-menubar", title: "A real menu bar.", blurb: "Arrow across menus, toggle the view.", size: "wide", tone: "paper", Demo: Editor },
  { id: "overlays-sidebar", title: "Navigate the workspace.", blurb: "Sections open panels beside the sidebar.", size: "tall", Demo: Sidebar },
  { id: "overlays-inbox", title: "Undo anything.", blurb: "Archived notices stack up with Undo.", tone: "butter", Demo: Inbox },
  { id: "overlays-presence", title: "Roll your own.", blurb: "A status popup from core popup parts.", Demo: Presence },
  { id: "overlays-line-comments", title: "Pin it to a line.", blurb: "Placed and dismissed without a component.", tone: "paper", Demo: LineComments },
  { id: "overlays-assignee", title: "Assign in a keystroke.", blurb: "Type a name, press Enter.", tone: "ink", Demo: Assignee },
];
