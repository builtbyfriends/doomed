import { type Drawing, lerp } from "doomed";
import type { Section } from "../lessons/types";
import { fade, spring } from "../stage/motion";
import { BOX, LINE, place } from "./layout";
import { colors } from "../colors";

/** How bright a word is before, while and after it's said. */
const PLAYING = { before: 0.3, now: 1, after: 0.55 };
const PAUSED = { before: 0.5, now: 1, after: 0.65 };
const RESTS = 0.3;

export interface Reading {
  /** Milliseconds in the voice. */
  at: number;
  /** From 0 for a section that rests to 1 for the one that people are in. */
  active: number;
  /** From 0 when it's paused to 1 when it plays. */
  playing: number;
}

export function drawTranscript(section: Section, width: number, { at, active, playing }: Reading): Drawing[] {
  const look = (state: keyof typeof PLAYING) => lerp(PAUSED[state], PLAYING[state], playing);
  return place(section, width).words.flatMap((word): Drawing[] => {
    const comes = fade(at, word.start, 120);
    const goes = spring(at - word.end, 2000);
    const said = lerp(lerp(look("before"), 1, comes), look("after"), comes === 1 ? goes : 0);
    const alpha = lerp(RESTS, said, active);
    const light = active * comes * (1 - spring(at - word.end, 500));
    const y = word.y + (LINE - 22) / 2;
    return word.parts.flatMap((part): Drawing[] => {
      const x = word.x + part.x;
      const text = { x: x + (part.code ? BOX : 0), y, text: part.text, mono: true, size: "md" as const };
      return [
        ...(part.code ? [{ box: true as const, x, y: word.y + 2, width: part.width, height: LINE - 5, color: "control" as const, border: 0x3a3a3a, borderWidth: 1, alpha: Math.min(1, alpha + 0.2) }] : []),
        ...(light > 0.02 ? shine(text, light) : []),
        { ...text, color: 0xffffff, alpha: part.strong ? Math.min(1, alpha + 0.2 * active) : alpha },
      ];
    });
  });
}

/** Light around letters. */
const shine = (text: { x: number; y: number; text: string; mono: boolean; size: "md" }, light: number): Drawing[] =>
  [1.2, 2.6, 4.2].flatMap((far, ring) =>
    [0, 1, 2, 3, 4, 5].map((i) => ({ ...text, x: text.x + Math.cos((i * Math.PI) / 3 + ring) * far, y: text.y + Math.sin((i * Math.PI) / 3 + ring) * far, color: colors.marker, alpha: light * [0.13, 0.07, 0.04][ring]! })),
  );
