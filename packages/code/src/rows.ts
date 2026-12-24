// The rows of a diff. Pierre's parser finds the changes, and which old line belongs next to which new line.
import { type FileDiffMetadata, parseDiffFromFile, parsePatchFiles } from "@pierre/diffs";

/** A line, by its place in the list of old or new lines, and its number in the file. */
export interface Line {
  index: number;
  number: number;
}
/** Two sides that belong together. A line that didn't change has both, an added one only has `after`. */
export interface Pair {
  type: "same" | "change";
  before?: Line;
  after?: Line;
}
export interface Fold {
  type: "fold";
  /** Stays the same while the content does. */
  id: number;
  count: number;
  /** What is in it. A patch doesn't have these lines. */
  lines?: Pair[];
}
export interface Changes {
  before: string[];
  after: string[];
  rows: (Pair | Fold)[];
  added: number;
  removed: number;
}

export type Content = { before: string; after: string; patch?: undefined } | { patch: string; before?: undefined; after?: undefined };

const parse = (path: string, content: Content, context: number): FileDiffMetadata | undefined =>
  content.patch === undefined
    ? parseDiffFromFile({ name: path, contents: content.before }, { name: path, contents: content.after }, { context })
    : filesOf(content.patch).find(({ name }, _, all) => all.length === 1 || name === path);

const filesOf = (patch: string) => parsePatchFiles(patch).flatMap(({ files }) => files);

const same = (before: number, after: number, beforeNumber: number, afterNumber: number, count: number): Pair[] =>
  Array.from({ length: count }, (_, at) => ({ type: "same", before: { index: before + at, number: beforeNumber + at }, after: { index: after + at, number: afterNumber + at } }));

export function changesOf(path: string, content: Content, context = 3): Changes {
  const file = parse(path, content, context);
  if (!file) {
    if (content.patch !== undefined) throw new Error(`The patch has no changes to ${path}. It has: ${filesOf(content.patch).map(({ name }) => name).join(", ") || "no files"}`);
    return { before: [], after: [], rows: [], added: 0, removed: 0 };
  }
  const withoutEnd = (line: string) => line.replace(/\r?\n$/, "");
  const [before, after] = [file.deletionLines.map(withoutEnd), file.additionLines.map(withoutEnd)];
  const changes: Changes = { before, after, rows: [], added: 0, removed: 0 };
  const { rows } = changes;
  let [oldAt, newAt] = [0, 0];
  const fold = (count: number) => {
    if (count <= 0) return;
    rows.push({ type: "fold", id: rows.length, count, ...(!file.isPartial && { lines: same(oldAt, newAt, oldAt + 1, newAt + 1, count) }) });
    if (file.isPartial) return;
    oldAt += count;
    newAt += count;
  };
  for (const hunk of file.hunks) {
    fold(hunk.collapsedBefore);
    const [oldNumber, newNumber] = [hunk.deletionStart - hunk.deletionLineIndex, hunk.additionStart - hunk.additionLineIndex];
    for (const part of hunk.hunkContent) {
      const [oldStart, newStart] = [part.deletionLineIndex, part.additionLineIndex];
      // Counted here, because a hunk without lines on one side has the place of the line before it.
      oldAt += part.type === "context" ? part.lines : part.deletions;
      newAt += part.type === "context" ? part.lines : part.additions;
      if (part.type === "context") rows.push(...same(oldStart, newStart, oldNumber + oldStart, newNumber + newStart, part.lines));
      else {
        changes.removed += part.deletions;
        changes.added += part.additions;
        for (let at = 0; at < Math.max(part.deletions, part.additions); at++) {
          rows.push({
            type: "change",
            ...(at < part.deletions && { before: { index: oldStart + at, number: oldNumber + oldStart + at } }),
            ...(at < part.additions && { after: { index: newStart + at, number: newNumber + newStart + at } }),
          });
        }
      }
    }
  }
  if (!file.isPartial && file.hunks.length > 0) fold(after.length - newAt);
  return changes;
}

/** In one column, all old lines of a change come before the new ones. */
export function inOneColumn(rows: Pair[]): Pair[] {
  const out: Pair[] = [];
  for (let at = 0; at < rows.length; ) {
    if (rows[at]!.type === "same") {
      out.push(rows[at++]!);
      continue;
    }
    const start = at;
    while (at < rows.length && rows[at]!.type === "change") at++;
    const part = rows.slice(start, at);
    for (const { before } of part) if (before) out.push({ type: "change", before });
    for (const { after } of part) if (after) out.push({ type: "change", after });
  }
  return out;
}
