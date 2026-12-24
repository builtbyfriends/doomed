import type { Tile } from "../../types";
import { BrewTimer } from "./brew-timer";
import { EmojiPicker } from "./emoji-picker";
import { EmptyTrash } from "./empty-trash";
import { FilmStrip } from "./film-strip";
import { NoteHistory } from "./note-history";
import { SightMap } from "./sight-map";
import { SlideGroup } from "./slide-group";
import { StickyChat } from "./sticky-chat";
import { WeekSpans } from "./week-spans";

export const tiles: Tile[] = [
  { id: "studio-map", title: "Fit the whole city.", blurb: "Zoom to fit all, or just your picks.", size: "large", Demo: SightMap },
  { id: "studio-notes", title: "Take it back.", blurb: "Typing undoes in runs, not letters.", tone: "paper", Demo: NoteHistory },
  { id: "studio-trash", title: "Press twice.", blurb: "It arms first, then disarms itself.", Demo: EmptyTrash },
  { id: "studio-timer", title: "Run it from outside.", blurb: "Buttons drive it through a controller.", tone: "ink", Demo: BrewTimer },
  { id: "studio-week", title: "Block out the week.", blurb: "Draw, move and stretch across days.", size: "wide", tone: "paper", Demo: WeekSpans },
  { id: "studio-chat", title: "Follow the thread.", blurb: "Scroll up and new replies wait.", size: "tall", tone: "sky", Demo: StickyChat },
  { id: "studio-emoji", title: "React in a word.", blurb: "Fuzzy search, then arrows through the grid.", tone: "butter", Demo: EmojiPicker },
  { id: "studio-film", title: "A year on one strip.", blurb: "Only the frames in view exist.", size: "wide", Demo: FilmStrip },
  { id: "studio-slide", title: "Move them together.", blurb: "Shift-click to group, then drag one.", tone: "blueprint", Demo: SlideGroup },
];
