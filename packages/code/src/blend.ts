// The rows of a blended diff: the file as it is now. An edited line is one row, and removed lines are only a mark between two rows.
import { LineDiffRangeCache } from "@pierre/diffs";
import type { CodeRun } from "./highlight";
import type { Changes, Fold, Line, Pair } from "./rows";

/** From one place in a line up to another. */
type Range = readonly [start: number, end: number];

/** An old line and what it is now, which are alike enough to show as one. */
export interface Edit {
  type: "edit";
  before: Line;
  after: Line;
  /** Where the new words are in the new line. */
  added: readonly Range[];
  /** The places in the new line where words are gone. */
  gone: readonly number[];
}
export interface Removed {
  type: "removed";
  lines: Line[];
}
export interface Added {
  type: "added";
  after: Line;
}
export type Blended = Pair | Fold | Edit | Removed | Added;

/** How much of the longer line has to be in both, from 0 to 1. With less, the old line is removed and the new one is added. */
const ALIKE = 0.5;
/** Longer lines aren't compared word by word, because it takes too long. */
const MAX_LINE_LENGTH = 1_000;

/** `code` with what the ranges say about it cut out. */
function without(code: string, ranges: readonly Range[]): string {
  let [kept, at] = ["", 0];
  for (const [start, end] of ranges) {
    kept += code.slice(at, start);
    at = end;
  }
  return kept + code.slice(at);
}
const inkOf = (code: string) => code.replace(/\s+/g, "").length;

/** What changed in a line, or nothing if the two lines don't have enough in common. */
export function editOf(before: string, after: string): (Pick<Edit, "added" | "gone"> & { alike: number }) | undefined {
  if (before === after) return { added: [], gone: [], alike: 1 };
  if (Math.max(before.length, after.length) > MAX_LINE_LENGTH) return undefined;
  const { deletion, addition } = new LineDiffRangeCache("word", MAX_LINE_LENGTH).get(0, before, after);
  const longer = Math.max(inkOf(before), inkOf(after));
  const alike = longer > 0 ? inkOf(without(after, addition)) / longer : 1;
  if (alike < ALIKE) return undefined;

  // Two new words with only a space between them are one place.
  const added: [number, number][] = [];
  for (const [start, end] of addition) {
    const last = added.at(-1);
    if (last && !after.slice(last[1], start).trim()) last[1] = end;
    else added.push([start, end]);
  }
  for (const range of added) {
    const marked = after.slice(...range);
    if (marked.trim()) range[1] -= marked.length - marked.trimEnd().length;
  }

  const gone = new Set<number>();
  let removed = 0;
  for (const [start, end] of deletion) {
    // As far into the new line as there is text before it that stayed.
    let place = start - removed;
    for (const [from, to] of addition) if (from < place) place += to - from;
    removed += end - start;
    gone.add(added.find(([from, to]) => from < place && place <= to)?.[0] ?? place);
  }
  return { added, gone: [...gone], alike };
}

/** With more pairs of lines than this in one change, only the lines that Pierre puts next to each other are compared. */
const MAX_COMPARED = 600;

/** The lines of one change that are the same line, edited, in the order of both files. All together they are as alike as possible. */
function editsOf(old: Line[], now: Line[], before: string[], after: string[]): Edit[] {
  const compare = (from: Line, to: Line) => {
    const found = editOf(before[from.index]!, after[to.index]!);
    return found && { alike: found.alike, edit: { type: "edit", before: from, after: to, added: found.added, gone: found.gone } satisfies Edit };
  };
  if (old.length * now.length > MAX_COMPARED) return old.slice(0, now.length).flatMap((line, at) => compare(line, now[at]!)?.edit ?? []);
  const compared = old.map((from) => now.map((to) => compare(from, to)));
  // best[i][j] is for the old lines from i on and the new ones from j on.
  const best = Array.from({ length: old.length + 1 }, () => new Array<number>(now.length + 1).fill(0));
  const together = (i: number, j: number) => (compared[i]![j] ? compared[i]![j].alike + best[i + 1]![j + 1]! : -1);
  for (let i = old.length - 1; i >= 0; i--) {
    for (let j = now.length - 1; j >= 0; j--) best[i]![j] = Math.max(best[i + 1]![j]!, best[i]![j + 1]!, together(i, j));
  }
  const edits: Edit[] = [];
  for (let [i, j] = [0, 0]; i < old.length && j < now.length; ) {
    if (together(i, j) === best[i]![j]) edits.push(compared[i++]![j++]!.edit);
    else if (best[i + 1]![j] === best[i]![j]) i++;
    else j++;
  }
  return edits;
}

/** Pierre finds the changes. This says which old lines in a change were edited, and which are gone. */
export function blend({ rows, before, after }: Changes): Blended[] {
  const out: Blended[] = [];
  let [old, now]: [Line[], Line[]] = [[], []];
  const finish = () => {
    let [i, j] = [0, 0];
    const rest = (oldEnd: number, newEnd: number) => {
      if (oldEnd > i) out.push({ type: "removed", lines: old.slice(i, oldEnd) });
      for (const line of now.slice(j, newEnd)) out.push({ type: "added", after: line });
    };
    for (const edit of editsOf(old, now, before, after)) {
      const [oldAt, newAt] = [old.indexOf(edit.before), now.indexOf(edit.after)];
      rest(oldAt, newAt);
      out.push(edit);
      [i, j] = [oldAt + 1, newAt + 1];
    }
    rest(old.length, now.length);
    [old, now] = [[], []];
  };
  for (const row of rows) {
    if (row.type !== "change") {
      finish();
      out.push(row);
      continue;
    }
    if (row.before) old.push(row.before);
    if (row.after) now.push(row.after);
  }
  finish();
  return out;
}

export interface MarkedRun extends CodeRun {
  isNew?: boolean;
  /** Words are gone before it. */
  isAfterGone?: boolean;
}

/** The colored parts of a line, cut where an edit starts and ends. */
export function markedRuns(runs: readonly CodeRun[], { added, gone }: Pick<Edit, "added" | "gone">): MarkedRun[] {
  const cuts = [...new Set([...added.flat(), ...gone])].sort((a, b) => a - b);
  const out: MarkedRun[] = [];
  let at = 0;
  for (const { text, color } of runs) {
    const end = at + text.length;
    const places = [at, ...cuts.filter((cut) => cut > at && cut < end), end];
    for (let index = 0; index + 1 < places.length; index++) {
      const start = places[index]!;
      out.push({
        text: text.slice(start - at, places[index + 1]! - at),
        ...(color && { color }),
        ...(added.some(([from, to]) => from <= start && start < to) && { isNew: true }),
        ...(gone.includes(start) && { isAfterGone: true }),
      });
    }
    at = end;
  }
  // Nothing comes after words that are gone from the end of the line.
  if (gone.includes(at)) out.push({ text: " ", isAfterGone: true });
  return out;
}
