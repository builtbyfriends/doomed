import { CHAPTERS, sectionsOf } from "../lessons";
import type { Section } from "../lessons/types";
import { LINE, place } from "./layout";

export const BAR = 48;
export const PROMPT = 45;
/** Below this width, the stage is above the text. */
export const NARROW = 860;

export interface Room {
  width: number;
  height: number;
}

export const isNarrow = ({ width }: Room) => width < NARROW;

export interface Frame {
  /** Of the column with the text. */
  width: number;
  /** Of the part of the column that scrolls. */
  height: number;
  stage: Room;
  /** Room above the first group. */
  top: number;
}

export function frameOf(room: Room): Frame {
  if (isNarrow(room)) {
    const stage = Math.round(room.height * 0.42);
    return { width: room.width, height: room.height - stage - BAR * 3 - 4, stage: { width: room.width, height: stage }, top: 0 };
  }
  // Both sides get the same width, next to a line of 1.
  const width = Math.min(640, Math.floor((room.width - 1) / 2));
  return { width, height: room.height - BAR * 2 - 2, stage: { width: room.width - width - 1, height: room.height - BAR * 2 - 2 }, top: 162 };
}

export type Row = { top: number; height: number } & ({ kind: "group"; group: number; first: number; count: number } | { kind: "section"; index: number; section: Section } | { kind: "prompt"; index: number });

/** What is in the column, from top to bottom. The prompt is where people go on. */
export function rowsOf(chapter: number, frame: Frame, prompt?: number): Row[] {
  const rows: Row[] = [];
  let top = frame.top;
  let index = 0;
  const add = (height: number, row: Record<string, unknown>) => {
    rows.push({ ...row, top, height } as Row);
    top += height;
  };
  for (const [group, { sections }] of CHAPTERS[chapter]!.groups.entries()) {
    add(BAR, { kind: "group", group, first: index, count: sections.length });
    for (const section of sections) {
      add(place(section, frame.width).height, { kind: "section", index, section });
      if (prompt === index) add(PROMPT, { kind: "prompt", index });
      index++;
    }
  }
  return rows;
}

/** Room below the last section, so that it can be in the middle too. */
const bottomOf = (frame: Frame) => Math.round(frame.height * 0.45);

/** How high the column is with that room. */
export const totalOf = (rows: readonly Row[], frame: Frame) => rows.at(-1)!.top + rows.at(-1)!.height + bottomOf(frame);

/** If a section is higher than the room for it. Then the column follows the words. */
export const isTall = (section: Section, frame: Frame) => place(section, frame.width).height > frame.height - BAR;

/** How far down the column is when a section, or the word at a time in it, is in the middle. */
export function scrollFor(chapter: number, index: number, frame: Frame, at = 0): number {
  const rows = rowsOf(chapter, frame);
  const row = rows.find((row) => row.kind === "section" && row.index === index);
  if (!row) return 0;
  const total = totalOf(rows, frame);
  const { section } = row as Row & { kind: "section" };
  let middle = row.height / 2;
  if (isTall(section, frame)) middle = Math.max((frame.height - BAR) / 2, (place(section, frame.width).words.findLast((word) => at >= word.start)?.y ?? 0) + LINE);
  return Math.max(0, Math.min(Math.max(0, total - frame.height), Math.round(row.top + middle - (frame.height + BAR) / 2)));
}

export const isLast = (chapter: number, section: number) => section >= sectionsOf(chapter).length - 1;
