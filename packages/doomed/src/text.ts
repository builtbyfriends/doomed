// How much room text takes. The app's code needs this for the layout, without asking the process with the window.
import type { FontFiles, Fonts } from "./ui/tokens";

/** How heavy a text is. */
export type Bold = boolean | "medium";

/** For the names of things that are kept for each kind of text. */
export const boldKey = (bold: Bold): 0 | 1 | 2 => (bold === "medium" ? 2 : bold ? 1 : 0);

/** The file of `design.fonts` for a text, and whether its letters have to lean because there is no italic file. */
export function fontFile(files: FontFiles, bold: Bold, italic = false): { file: string; leans: boolean } {
  const own = italic ? (bold ? files.boldItalic : files.italic) : undefined;
  const heavy = (bold === "medium" && files.medium) || files.bold;
  return { file: own ?? ((bold && heavy) || files.regular), leans: italic && !own };
}

export interface TextMetrics {
  width(text: string, size: number, bold: Bold, mono?: boolean, serif?: boolean, italic?: boolean): number;
  /** How far a position in a text is from its start. Letters move closer to some others, so this isn't the width of the part before it. */
  widthBefore(text: string, index: number, size: number, bold: Bold, mono?: boolean, serif?: boolean, italic?: boolean): number;
  height(size: number, bold: Bold, mono?: boolean, serif?: boolean, italic?: boolean): number;
  /** From the top of a text to the line that its letters stand on, in whole pixels. */
  ascent(size: number, bold: Bold, mono?: boolean, serif?: boolean, italic?: boolean): number;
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
    const key = `${size} ${boldKey(bold)} ${mono ? 1 : 0} ${serif ? 1 : 0} ${italic ? 1 : 0} ${text}`;
    let width = widths.get(key);
    if (width === undefined) {
      // Text that someone types gives a new width for each key. What nobody asks for again goes away after two rounds.
      if (widths.size >= 10_000) [older, widths] = [widths, new Map()];
      widths.set(key, (width = older.get(key) ?? measure(text, size, bold, mono, serif, italic)));
    }
    return width;
  };
}

/** The module that measures text with what draws it on this computer. */
function loadMeasuring() {
  if (process.platform === "darwin") return import("./window/macos/text");
  if (process.platform === "win32") return import("./window/windows/text");
  return import("./window/cairo/text");
}

export async function loadTextMetrics(fonts?: Fonts): Promise<TextMetrics> {
  const { textAscent, textHeight, textWidth, useFonts, widthBefore } = await loadMeasuring();
  try {
    textHeight(14, false);
  } catch {
    // Without Cairo or DirectWrite, the window draws in a simpler way too.
    return { ...estimatedMetrics };
  }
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
