// The rows of a blended diff: the file as it is now. An edited line is one row, and removed lines are only a mark between two rows.
import { LineDiffRangeCache } from "@pierre/diffs";
import type { CodeRun } from "./highlight";
import type { Changes, Fold, Line, Pair } from "./rows";

/** From one place in a line up to another. */
type Range = readonly [start: number, end: number];

/** What changed in a line. */
export interface Changed {
  /** Where the new words are in the new line. */
  added: readonly Range[];
  /** The places in the new line where words are gone. */
  gone: readonly number[];
  /** Where those words are in the old line. */
  removed: readonly Range[];
}
/** An old line and what it is now, which are alike enough to show as one. */
export interface Edit extends Changed {
  type: "edit";
  before: Line;
  after: Line;
}
/** The same, with the places of the two lines in their lists. */
export interface LineEdit extends Changed {
  before: number;
  after: number;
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

/** Where words are. Two with only a space between them are one place, and spaces alone, such as an indent, are none. */
function places(code: string, ranges: readonly Range[]): Range[] {
  const out: [number, number][] = [];
  for (const [from, to] of ranges) {
    const part = code.slice(from, to);
    if (!part.trim()) continue;
    const [start, end] = [from + part.length - part.trimStart().length, to - part.length + part.trimEnd().length];
    const last = out.at(-1);
    if (last && !code.slice(last[1], start).trim()) last[1] = end;
    else out.push([start, end]);
  }
  return out;
}

/** What changed in a line, or nothing if the two lines don't have enough in common. */
export function editOf(before: string, after: string): (Changed & { alike: number }) | undefined {
  if (before === after) return { added: [], gone: [], removed: [], alike: 1 };
  if (Math.max(before.length, after.length) > MAX_LINE_LENGTH) return undefined;
  const { deletion, addition } = new LineDiffRangeCache("word", MAX_LINE_LENGTH).get(0, before, after);
  const longer = Math.max(inkOf(before), inkOf(after));
  const alike = longer > 0 ? inkOf(without(after, addition)) / longer : 1;
  if (alike < ALIKE) return undefined;

  const added = places(after, addition);
  const gone = new Set<number>();
  let cut = 0;
  for (const [start, end] of deletion) {
    // As far into the new line as there is text before it that stayed.
    let place = start - cut;
    for (const [from, to] of addition) if (from < place) place += to - from;
    cut += end - start;
    if (!before.slice(start, end).trim()) continue;
    const at = added.find(([from, to]) => from < place && place <= to)?.[0] ?? place;
    // Words with only a space between them went together.
    const last = [...gone].at(-1);
    if (last === undefined || after.slice(last, at).trim()) gone.add(at);
  }
  return { added, gone: [...gone], removed: places(before, deletion), alike };
}

/** With more pairs of lines than this in one change, only the lines that Pierre puts next to each other are compared. */
const MAX_COMPARED = 600;

/** Which removed lines of one change became which added ones, in the order of both. All together they are as alike as possible. */
export function editsOf(old: readonly string[], now: readonly string[]): LineEdit[] {
  const compare = (before: number, after: number) => {
    const found = editOf(old[before]!, now[after]!);
    if (!found) return undefined;
    const { alike, ...changed } = found;
    return { alike, edit: { before, after, ...changed } satisfies LineEdit };
  };
  if (old.length * now.length > MAX_COMPARED) return old.slice(0, now.length).flatMap((_, at) => compare(at, at)?.edit ?? []);
  const compared = old.map((_, before) => now.map((_, after) => compare(before, after)));
  // best[i][j] is for the old lines from i on and the new ones from j on.
  const best = Array.from({ length: old.length + 1 }, () => new Array<number>(now.length + 1).fill(0));
  const together = (i: number, j: number) => (compared[i]![j] ? compared[i]![j].alike + best[i + 1]![j + 1]! : -1);
  for (let i = old.length - 1; i >= 0; i--) {
    for (let j = now.length - 1; j >= 0; j--) best[i]![j] = Math.max(best[i + 1]![j]!, best[i]![j + 1]!, together(i, j));
  }
  const edits: LineEdit[] = [];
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
    for (const edit of editsOf(old.map(({ index }) => before[index]!), now.map(({ index }) => after[index]!))) {
      rest(edit.before, edit.after);
      out.push({ ...edit, type: "edit", before: old[edit.before]!, after: now[edit.after]! });
      [i, j] = [edit.before + 1, edit.after + 1];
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
