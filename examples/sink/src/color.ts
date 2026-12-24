import { contrast } from "doomed";

/** White or black, whichever is easier to read on this color. */
export const inkOn = (rgb: number) => (contrast(rgb, 0xffffff) >= contrast(rgb, 0) ? 0xffffff : 0);
