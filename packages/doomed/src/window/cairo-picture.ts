// A picture of shapes without a window or a desktop, on Linux.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Pointer } from "bun:ffi";
import { remembered, type TextMetrics } from "../text";
import { eachRun, loadCairo, paintCairo, type Cairo } from "./cairo";
import type { Shape } from ".";

const SCALE = 2;
const ARGB32 = 0;
const OFF = 1;

let shared: { cairo: Cairo; cr: Pointer } | undefined;

/** Cairo with a small surface to measure text on. */
function ready(): { cairo: Cairo; cr: Pointer } {
  if (shared) return shared;
  const cairo = loadCairo();
  if (!cairo) throw new Error("A picture on Linux needs Cairo and a font. Try: apt-get install -y libcairo2 fonts-inter");
  const cr = cairo.cairo_create(cairo.cairo_image_surface_create(ARGB32, 1, 1)) as Pointer;
  exactText(cairo, cr);
  return (shared = { cairo, cr });
}

/** Letters keep their exact widths, so that a text is as wide in the picture as it was in the layout. */
function exactText(cairo: Cairo, cr: Pointer): void {
  const options = cairo.cairo_font_options_create() as Pointer;
  cairo.cairo_font_options_set_hint_style(options, OFF);
  cairo.cairo_font_options_set_hint_metrics(options, OFF);
  cairo.cairo_set_font_options(cr, options);
  cairo.cairo_font_options_destroy(options);
}

/** How much room text takes in a picture. */
export function cairoMetrics(): TextMetrics {
  const { cairo, cr } = ready();
  const [text, font] = [new Float64Array(6), new Float64Array(5)];
  const width = remembered((content, size, bold, mono, serif, italic) => {
    let sum = 0;
    eachRun(cairo, cr, content, { size, bold, mono, serif, italic }, (run) => {
      cairo.cairo_text_extents(cr, run, text);
      sum += text[4]!;
    });
    return sum;
  });
  const lines = new Map<string, { ascent: number; height: number }>();
  const lineOf = (size: number, bold: boolean, mono?: boolean, serif?: boolean, italic?: boolean) => {
    const key = `${size} ${bold} ${mono} ${serif} ${italic}`;
    let line = lines.get(key);
    if (!line) {
      eachRun(cairo, cr, "x", { size, bold, mono, serif, italic }, () => cairo.cairo_font_extents(cr, font));
      lines.set(key, (line = { ascent: Math.round(font[0]!), height: font[0]! + font[1]! }));
    }
    return line;
  };
  return {
    width,
    widthBefore: (content, index, size, bold, mono, serif, italic) => width(content.slice(0, index), size, bold, mono, serif, italic),
    height: (...style) => lineOf(...style).height,
    ascent: (...style) => lineOf(...style).ascent,
  };
}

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
  const { cairo } = ready();
  const metrics = cairoMetrics();
  const folder = mkdtempSync(join(tmpdir(), "doomed-picture-"));
  const surface = cairo.cairo_image_surface_create(ARGB32, Math.max(1, Math.ceil(size.width * SCALE)), Math.max(1, Math.ceil(size.height * SCALE))) as Pointer;
  const cr = cairo.cairo_create(surface) as Pointer;
  const images = await loadImages(cairo, shapes, folder);
  try {
    cairo.cairo_scale(cr, SCALE, SCALE);
    exactText(cairo, cr);
    paintCairo(cairo, cr, shapes, background, {
      images,
      ascent: ({ size, bold, mono, serif, italic }) => metrics.ascent(size, bold, mono, serif, italic),
    });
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
