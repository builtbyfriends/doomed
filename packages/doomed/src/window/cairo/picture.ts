// A picture of shapes without a window or a desktop, on Linux.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Pointer } from "bun:ffi";
import { paintCairo, type Cairo } from "../cairo";
import { exactText, readyCairo } from "./text";
import type { Shape } from "..";

const SCALE = 2;
const ARGB32 = 0;

/** Bun reads the image files, and Cairo gets them as PNG. */
async function loadImages(cairo: Cairo, shapes: Shape[], folder: string): Promise<Map<string, Pointer>> {
  const images = new Map<string, Pointer>();
  const sources = new Set(shapes.flatMap((shape) => ("image" in shape && !/^https?:/.test(shape.image) ? [shape.image] : [])));
  for (const source of sources) {
    const path = join(folder, `${images.size}.png`);
    try {
      const file = source.startsWith("data:") ? await fetch(source) : Bun.file(source.replace(/^file:\/\//, ""));
      await Bun.write(path, await new Bun.Image(await file.arrayBuffer()).png().bytes());
      images.set(source, cairo.cairo_image_surface_create_from_png(Buffer.from(`${path}\0`)) as Pointer);
    } catch {
      // The picture then shows a gray box, as the window does.
    }
  }
  return images;
}

export async function shapesToImage(
  shapes: Shape[],
  size: { width: number; height: number },
  background: number,
  format: "png" | "jpeg" = "png",
): Promise<Uint8Array> {
  const { cairo } = readyCairo();
  const folder = mkdtempSync(join(tmpdir(), "doomed-picture-"));
  const surface = cairo.cairo_image_surface_create(ARGB32, Math.max(1, Math.ceil(size.width * SCALE)), Math.max(1, Math.ceil(size.height * SCALE))) as Pointer;
  const cr = cairo.cairo_create(surface) as Pointer;
  const images = await loadImages(cairo, shapes, folder);
  try {
    cairo.cairo_scale(cr, SCALE, SCALE);
    exactText(cairo, cr);
    paintCairo(cairo, cr, shapes, background, { images });
    const path = join(folder, "picture.png");
    const status = cairo.cairo_surface_write_to_png(surface, Buffer.from(`${path}\0`));
    if (status !== 0) throw new Error(`Cairo could not write the picture (status ${status})`);
    const png = await Bun.file(path).bytes();
    return format === "png" ? png : await new Bun.Image(png).jpeg({ quality: 90 }).bytes();
  } finally {
    for (const image of images.values()) cairo.cairo_surface_destroy(image);
    cairo.cairo_destroy(cr);
    cairo.cairo_surface_destroy(surface);
    rmSync(folder, { recursive: true, force: true });
  }
}
