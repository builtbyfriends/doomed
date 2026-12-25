import type { Cue, Section } from "../lessons/types";
import { nameOf, type Part, paragraphsOf } from "../lessons/words";
import TIMES from "../voice/times.json";

// Everything is in one monospace font, so the place of each letter is known without measuring.
const LETTER = 10.8;
export const LINE = 31;
const GAP = 18;
/** Room between code and its box. */
export const BOX = 7;
export const PAD_X = 34;
const PAD_Y = 40;
/** A word lights up a bit before it's heard. */
const LEAD = 180;

export interface PlacedWord {
  x: number;
  y: number;
  parts: (Part & { x: number; width: number })[];
  start: number;
  end: number;
}

export interface Placed {
  height: number;
  words: PlacedWord[];
}

const timesOf = ({ id }: Section): readonly number[] => (TIMES as Record<string, number[]>)[id] ?? [];

/** Until the voice is done, and a moment more. */
export const lengthOf = (section: Section) => (timesOf(section).at(-1) ?? 0) + 500;

const cues = new WeakMap<Section, Cue>();
export function cueOf(section: Section): Cue {
  let cue = cues.get(section);
  if (!cue) {
    const names = paragraphsOf(section.text).flat().map(nameOf);
    const times = timesOf(section);
    cue = (word, nth = 1) => {
      let left = nth;
      const index = names.findIndex((name) => name === word && --left === 0);
      if (index < 0) throw new Error(`Section "${section.id}" doesn't say "${word}" ${nth} times. It says: ${names.join(" ")}`);
      return times[index * 2]! - LEAD;
    };
    cues.set(section, cue);
  }
  return cue;
}

const placed = new WeakMap<Section, Map<number, Placed>>();

/** Breaks the text of a section into lines. */
export function place(section: Section, width: number): Placed {
  let widths = placed.get(section);
  if (!widths) placed.set(section, (widths = new Map()));
  const known = widths.get(width);
  if (known) return known;
  const times = timesOf(section);
  const right = width - PAD_X;
  const words: PlacedWord[] = [];
  let y = PAD_Y;
  for (const paragraph of paragraphsOf(section.text)) {
    let x = PAD_X;
    for (const word of paragraph) {
      let length = 0;
      const parts = word.parts.map((part) => {
        const size = part.text.length * LETTER + (part.code ? BOX * 2 : 0);
        length += size;
        return { text: part.text, code: part.code, strong: part.strong, x: length - size, width: size };
      });
      if (x > PAD_X && x + length > right) {
        x = PAD_X;
        y += LINE;
      }
      const index = words.length * 2;
      words.push({ x, y, parts, start: times[index]! - LEAD, end: times[index + 1]! - LEAD });
      x += length + LETTER;
    }
    y += LINE + GAP;
  }
  const result = { height: y - GAP + PAD_Y, words };
  widths.set(width, result);
  return result;
}
