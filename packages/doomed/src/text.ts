// How much room text takes. The app's code needs this for the layout, without asking the process with the window.

export interface TextMetrics {
  width(text: string, size: number, bold: boolean): number;
  /** How far a position in a text is from its start. Letters move closer to some others, so this isn't the width of the part before it. */
  widthBefore(text: string, index: number, size: number, bold: boolean): number;
  height(size: number, bold: boolean): number;
  /** From the top of a text to the line that its letters stand on, in whole pixels. */
  ascent(size: number, bold: boolean): number;
}

/** Good enough for tests and for commands that don't show the screen. */
export const estimatedMetrics: TextMetrics = {
  width: (text, size, bold) => text.length * size * (bold ? 0.6 : 0.55),
  widthBefore: (_, index, size, bold) => index * size * (bold ? 0.6 : 0.55),
  height: (size) => size * 1.2,
  ascent: (size) => Math.round(size * 0.97),
};

/** Doesn't measure the last 10,000 texts again, because that takes long. */
export function remembered(measure: TextMetrics["width"]): TextMetrics["width"] {
  let widths = new Map<string, number>();
  let older = new Map<string, number>();
  return (text, size, bold) => {
    const key = `${size} ${bold} ${text}`;
    let width = widths.get(key);
    if (width === undefined) {
      // Text that someone types gives a new width for each key. What nobody asks for again goes away after two rounds.
      if (widths.size >= 10_000) [older, widths] = [widths, new Map()];
      widths.set(key, (width = older.get(key) ?? measure(text, size, bold)));
    }
    return width;
  };
}

export async function loadTextMetrics(): Promise<TextMetrics> {
  if (process.platform !== "darwin") return estimatedMetrics;
  const { textAscent, textHeight, textWidth, widthBefore } = await import("./window/macos-text");
  return { width: remembered(textWidth), widthBefore, height: textHeight, ascent: textAscent };
}
