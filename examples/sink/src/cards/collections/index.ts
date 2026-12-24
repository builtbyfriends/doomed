import type { Tile } from "../../types";
import { Backlog } from "./backlog";
import { BookContents } from "./book-contents";
import { BookSearch } from "./book-search";
import { ChapterPrompt } from "./chapter-prompt";
import { ClubNote } from "./club-note";
import { Credits } from "./credits";
import { FolderImport } from "./folder-import";
import { HiddenPassage } from "./hidden-passage";
import { Lyrics } from "./lyrics";
import { MusicFolder } from "./music-folder";
import { NewReleases } from "./new-releases";
import { NowPlaying } from "./now-playing";
import { OfflineSync } from "./offline-sync";
import { PlaylistGenres } from "./playlist-genres";
import { ReadingGoal } from "./reading-goal";
import { RenamePlaylists } from "./rename-playlists";
import { Seasons } from "./seasons";
import { SyncLog } from "./sync-log";
import { TenThousand } from "./ten-thousand";

export const tiles: Tile[] = [
  { id: "collections-now-playing", title: "Now playing.", blurb: "Tabs over three lists, with live progress.", size: "large", Demo: NowPlaying },
  { id: "collections-ten-thousand", title: "Ten thousand tracks.", blurb: "Only the rows in view render.", size: "tall", tone: "paper", Demo: TenThousand },
  { id: "collections-music-folder", title: "Your music folder.", blurb: "A file tree built from plain paths.", size: "wide", Demo: MusicFolder },
  { id: "collections-offline-sync", title: "Pick what syncs.", blurb: "Mixed when partly checked.", tone: "sage", Demo: OfflineSync },
  { id: "collections-book-contents", title: "Contents, flattened.", blurb: "Nested chapters rendered as flat rows.", tone: "paper", Demo: BookContents },
  { id: "collections-seasons", title: "Season by season.", blurb: "One season open at a time.", Demo: Seasons },
  { id: "collections-credits", title: "Read the credits.", blurb: "Liner notes fold away; initials stand in.", tone: "butter", Demo: Credits },
  { id: "collections-backlog", title: "Queue a backlog.", blurb: "Selection holds across every page.", Demo: Backlog },
  { id: "collections-lyrics", title: "Scroll the lyrics.", blurb: "Custom thumb, fades at both edges.", tone: "ink", Demo: Lyrics },
  { id: "collections-new-releases", title: "Fresh this Friday.", blurb: "Swipe, use the arrow keys or the buttons.", size: "wide", tone: "paper", Demo: NewReleases },
  { id: "collections-folder-import", title: "Import in progress.", blurb: "Known sizes fill; unknown ones pulse.", tone: "blueprint", Demo: FolderImport },
  { id: "collections-reading-goal", title: "Reading goal.", blurb: "A meter drawn as a ring.", tone: "signal", Demo: ReadingGoal },
  { id: "collections-club-note", title: "Tag the club.", blurb: "Type @ to mention a reader.", tone: "sky", Demo: ClubNote },
  { id: "collections-chapter-prompt", title: "Ask about chapters.", blurb: "Chapters drop in as tokens.", Demo: ChapterPrompt },
  { id: "collections-book-search", title: "Search the stacks.", blurb: "Results load as you type.", Demo: BookSearch },
  { id: "collections-playlist-genres", title: "Tag a playlist.", blurb: "Each genre you pick becomes a chip.", tone: "paper", Demo: PlaylistGenres },
  { id: "collections-sync-log", title: "Follows the tail.", blurb: "New lines stay in view until you scroll.", tone: "ink", Demo: SyncLog },
  { id: "collections-rename", title: "Rename in place.", blurb: "Enter saves, Escape puts it back.", tone: "paper", Demo: RenamePlaylists },
  { id: "collections-hidden-passage", title: "Found when searched.", blurb: "Find in page opens the hidden passage.", Demo: HiddenPassage },
];
