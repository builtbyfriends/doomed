import { defineColors } from "doomed";

/** The same in each palette and theme, for drawings that keep their colors. */
const both = (rgb: number) => ({ light: rgb, dark: rgb });

export const colors = defineColors({ ink: both(0x201914), film: both(0xf4f1ed), cream: both(0xf4eadc) });
