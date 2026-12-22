// How much room text takes. The app's code needs this for the layout, without asking the process with the window.

export interface TextMetrics {
  width(text: string, size: number, bold: boolean): number;
  height(size: number, bold: boolean): number;
}

/** Good enough for tests and for commands that don't show the screen. */
export const estimatedMetrics: TextMetrics = {
  width: (text, size, bold) => text.length * size * (bold ? 0.6 : 0.55),
  height: (size) => size * 1.2,
};

export async function loadTextMetrics(): Promise<TextMetrics> {
  if (process.platform !== "darwin") return estimatedMetrics;
  const { textWidth, textHeight } = await import("./window/macos-draw");
  const widths = new Map<string, number>();
  return {
    width(text, size, bold) {
      const key = `${size} ${bold} ${text}`;
      let width = widths.get(key);
      if (width === undefined) {
        // Text that someone types gives a new width for each key.
        if (widths.size > 10_000) widths.clear();
        widths.set(key, (width = textWidth(text, size, bold)));
      }
      return width;
    },
    height: textHeight,
  };
}
