// All cards, in the order of the page.
import { tiles as collections } from "./cards/collections";
import { tiles as drag } from "./cards/drag";
import { tiles as forms } from "./cards/forms";
import { tiles as gestures } from "./cards/gestures";
import { tiles as language } from "./cards/language";
import { tiles as layers } from "./cards/layers";
import { tiles as locale } from "./cards/locale";
import { tiles as motion } from "./cards/motion";
import { tiles as overlays } from "./cards/overlays";
import { tiles as pickers } from "./cards/pickers";
import { tiles as records } from "./cards/records";
import { tiles as reference } from "./cards/reference";
import { tiles as studio } from "./cards/studio";
import { TAGS } from "./tags.generated";
import type { Tile } from "./types";

const GROUPS: Tile[][] = [
  reference,
  [...forms, ...pickers],
  [...overlays, ...layers],
  [...collections, ...records],
  [...motion, ...gestures],
  [...language, ...locale],
  drag,
  studio,
];

/** One card from each group in turn, so that neighbors are about different things. */
function interleave(lists: Tile[][]): Tile[] {
  const longest = Math.max(...lists.map((list) => list.length));
  return Array.from({ length: longest }, (_, i) => lists.flatMap((list) => list[i] ?? [])).flat();
}

/** These open the page, in this order. */
const FEATURED = ["forms-alerts", "overlays-region", "collections-book-contents", "language-sheet"];
const rank = ({ id }: Tile) => (FEATURED.includes(id) ? FEATURED.indexOf(id) : FEATURED.length);

export const tiles: Tile[] = interleave(GROUPS).sort((a, b) => rank(a) - rank(b));

const counts = new Map<string, number>();
for (const { id } of tiles) for (const tag of TAGS[id] ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1);
const isElement = (tag: string) => /^[A-Z]/.test(tag);

/** Elements before helpers, and the rarest first, so that a card starts with what makes it different. */
const ordered = new Map(
  tiles.map(({ id }) => [
    id,
    [...(TAGS[id] ?? [])].sort((a, b) => Number(isElement(b)) - Number(isElement(a)) || counts.get(a)! - counts.get(b)! || (a < b ? -1 : 1)),
  ]),
);
export const tagsOf = (id: string): readonly string[] => ordered.get(id) ?? [];
