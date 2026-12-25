import { defineColors } from "doomed";

/** The app is always dark. */
const both = (rgb: number) => ({ light: rgb, dark: rgb });

/** The colors of the app that aren't tokens of Doomed. */
export const colors = defineColors({
  dim: both(0x6a6a6a),
  gray: both(0x8a8a8a),
  soft: both(0xbdbdbd),
  bright: both(0xdadada),
  /** Lights in the code: what runs, and what's wrong. */
  runs: both(0x58a6ff),
  wrong: both(0xf85149),
  /** The word that is read, and what it's about. */
  marker: both(0xffff64),
});
