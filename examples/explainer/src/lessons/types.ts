import type { CanvasColor, Drawing } from "doomed";

/** The time in milliseconds at which a word starts. `nth` is for a word that comes more than once. */
export type Cue = (word: string, nth?: number) => number;

/** Something in the code on the stage. With a number, the nth place where it is. */
export type Target = string | readonly [text: string, nth: number];

/** What the code does when a word is said. It keeps everything that a step doesn't name. */
export interface Step {
  /** The first time that it's said after the step before this one. */
  on: string | readonly [word: string, nth: number];
  code?: string;
  /** Lines that have one of these texts stay bright. `null` makes all of them bright again. */
  focus?: readonly string[] | null;
  /** Where the hand goes. `null` takes it away. */
  hand?: Target | null;
  glow?: { text: Target; color: CanvasColor } | null;
  burst?: { text: Target; symbol: string };
}

export interface CodeStage {
  file: string;
  code: string;
  steps: readonly Step[];
  /** What is drawn below the code, around x = 0 and from y = 0. */
  below?: { height: number; draw: (t: number, cue: Cue) => Drawing[] };
}

/** A drawing as a function of time, so that people can go back in it. */
export interface DrawStage {
  width: number;
  height: number;
  draw: (t: number, cue: Cue) => readonly Drawing[];
}

export interface Section {
  id: string;
  /**
   * What is said. An empty line starts a paragraph. `code` has a box, and *this* is said with weight. In `a.go()|a go`,
   * the part after the line is what the voice says.
   */
  text: string;
  stage: CodeStage | DrawStage;
}

export interface Group {
  title: string;
  sections: readonly Section[];
}

export interface Chapter {
  title: string;
  about: string;
  groups: readonly Group[];
}
