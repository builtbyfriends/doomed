// How much room text takes. The app's code needs this for the layout, without asking the process with the window.
import type { Fonts } from "@doomed/protocol/tokens";

export interface TextMetrics {
  width(text: string, size: number, bold: boolean, mono?: boolean, serif?: boolean, italic?: boolean): number;
  /** How far a position in a text is from its start. Letters move closer to some others, so this isn't the width of the part before it. */
  widthBefore(text: string, index: number, size: number, bold: boolean, mono?: boolean, serif?: boolean, italic?: boolean): number;
  height(size: number, bold: boolean, mono?: boolean, serif?: boolean, italic?: boolean): number;
  /** From the top of a text to the line that its letters stand on, in whole pixels. */
  ascent(size: number, bold: boolean, mono?: boolean, serif?: boolean, italic?: boolean): number;
  /** Measures with the app's own fonts from now on. */
  useFonts?(fonts: Fonts | undefined): void;
}

/** Good enough for tests and for commands that don't show the screen. */
export const estimatedMetrics: TextMetrics = {
  width: (text, size, bold, mono = false, serif = false) => text.length * size * (mono ? 0.6 : serif ? 0.56 : bold ? 0.6 : 0.55),
  widthBefore: (_, index, size, bold, mono = false, serif = false) => index * size * (mono ? 0.6 : serif ? 0.56 : bold ? 0.6 : 0.55),
  height: (size) => size * 1.2,
  ascent: (size) => Math.round(size * 0.97),
};

/** Doesn't measure the last 10,000 texts again, because that takes long. */
export function remembered(measure: TextMetrics["width"]): TextMetrics["width"] {
  let widths = new Map<string, number>();
  let older = new Map<string, number>();
  return (text, size, bold, mono = false, serif = false, italic = false) => {
    const key = `${size} ${bold ? 1 : 0} ${mono ? 1 : 0} ${serif ? 1 : 0} ${italic ? 1 : 0} ${text}`;
    let width = widths.get(key);
    if (width === undefined) {
      // Text that someone types gives a new width for each key. What nobody asks for again goes away after two rounds.
      if (widths.size >= 10_000) [older, widths] = [widths, new Map()];
      widths.set(key, (width = older.get(key) ?? measure(text, size, bold, mono, serif, italic)));
    }
    return width;
  };
}

export async function loadTextMetrics(fonts?: Fonts): Promise<TextMetrics> {
  if (process.platform !== "darwin") return estimatedMetrics;
  const { textAscent, textHeight, textWidth, useFonts, widthBefore } = await import("./macos/text");
  const metrics: TextMetrics = {
    width: remembered(textWidth),
    widthBefore,
    height: textHeight,
    ascent: textAscent,
    useFonts(fonts) {
      if (useFonts(fonts)) metrics.width = remembered(textWidth);
    },
  };
  metrics.useFonts!(fonts);
  return metrics;
}
