import type { Design } from "@doomed/protocol/tokens";
import { loadTextMetrics, type TextMetrics } from "@doomed/window/text";
import type { Shape } from "@doomed/window";

export type ImageFormat = "png" | "jpeg";

export interface Pictures {
  /** The metrics of the letters that the picture has. */
  metrics: TextMetrics;
  shapesToImage(shapes: Shape[], size: { width: number; height: number }, background: number, format?: ImageFormat): Uint8Array | Promise<Uint8Array>;
}

export const canMakePictures = process.platform === "darwin" || process.platform === "linux";

/** Draws shapes into a picture, without a window. */
export async function openPictures(design?: Design): Promise<Pictures> {
  if (process.platform === "darwin") {
    const { shapesToImage } = await import("@doomed/window/macos/draw");
    return { metrics: await loadTextMetrics(design?.fonts), shapesToImage };
  }
  if (process.platform === "linux") {
    const { shapesToImage } = await import("@doomed/window/cairo/picture");
    return { metrics: await loadTextMetrics(design?.fonts), shapesToImage };
  }
  throw new Error("Pictures need macOS or Linux. Use screen or map instead");
}
