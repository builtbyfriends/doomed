import type { Feature, TileSize } from "doomed";

/** The color of a card: a palette in doomed.config.ts. */
export type Tone = "white" | "paper" | "ink" | "blueprint" | "signal" | "sage" | "sky" | "butter";

export interface Tile {
  /** Starts with the name of its folder, such as "forms-cabin". */
  id: string;
  /** One to four words. */
  title: string;
  /** One short sentence. */
  blurb: string;
  size?: TileSize;
  tone?: Tone;
  Demo: Feature;
}
