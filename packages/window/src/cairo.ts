// Draws shapes with Cairo: in the window on Linux, and for a picture without a window.
import { dlopen, FFIType, type Pointer } from "bun:ffi";
import { decodeBatch, rgbFloat } from "./batch";
import type { ShmHost } from "./shm";
import { isBox, type Box, type BoxGradient, type Clip, type Shape, type ShadowSize, type TextLine } from ".";

const SYMBOLS = {
  cairo_xlib_surface_create: { args: ["ptr", FFIType.u64_fast, "ptr", "i32", "i32"], returns: "ptr" },
  cairo_xlib_surface_set_size: { args: ["ptr", "i32", "i32"], returns: "void" },
  cairo_surface_destroy: { args: ["ptr"], returns: "void" },
  cairo_create: { args: ["ptr"], returns: "ptr" },
  cairo_destroy: { args: ["ptr"], returns: "void" },
  cairo_push_group: { args: ["ptr"], returns: "void" },
  cairo_pop_group_to_source: { args: ["ptr"], returns: "void" },
  cairo_paint: { args: ["ptr"], returns: "void" },
  cairo_save: { args: ["ptr"], returns: "void" },
  cairo_restore: { args: ["ptr"], returns: "void" },
  cairo_rectangle: { args: ["ptr", "f64", "f64", "f64", "f64"], returns: "void" },
  cairo_clip: { args: ["ptr"], returns: "void" },
  cairo_new_sub_path: { args: ["ptr"], returns: "void" },
  cairo_arc: { args: ["ptr", "f64", "f64", "f64", "f64", "f64"], returns: "void" },
  cairo_close_path: { args: ["ptr"], returns: "void" },
  cairo_move_to: { args: ["ptr", "f64", "f64"], returns: "void" },
  cairo_line_to: { args: ["ptr", "f64", "f64"], returns: "void" },
  cairo_set_line_width: { args: ["ptr", "f64"], returns: "void" },
  cairo_set_line_cap: { args: ["ptr", "i32"], returns: "void" },
  cairo_set_line_join: { args: ["ptr", "i32"], returns: "void" },
  cairo_fill: { args: ["ptr"], returns: "void" },
  cairo_fill_preserve: { args: ["ptr"], returns: "void" },
  cairo_stroke: { args: ["ptr"], returns: "void" },
  cairo_select_font_face: { args: ["ptr", "ptr", "i32", "i32"], returns: "void" },
  cairo_set_font_size: { args: ["ptr", "f64"], returns: "void" },
  cairo_show_text: { args: ["ptr", "ptr"], returns: "void" },
  cairo_image_surface_create: { args: ["i32", "i32", "i32"], returns: "ptr" },
  cairo_image_surface_create_from_png: { args: ["ptr"], returns: "ptr" },
  cairo_image_surface_get_width: { args: ["ptr"], returns: "i32" },
  cairo_image_surface_get_height: { args: ["ptr"], returns: "i32" },
  cairo_surface_write_to_png: { args: ["ptr", "ptr"], returns: "i32" },
  cairo_scale: { args: ["ptr", "f64", "f64"], returns: "void" },
  cairo_translate: { args: ["ptr", "f64", "f64"], returns: "void" },
  cairo_paint_with_alpha: { args: ["ptr", "f64"], returns: "void" },
  cairo_set_source_surface: { args: ["ptr", "ptr", "f64", "f64"], returns: "void" },
  cairo_set_source_rgba: { args: ["ptr", "f64", "f64", "f64", "f64"], returns: "void" },
  cairo_set_source: { args: ["ptr", "ptr"], returns: "void" },
  cairo_pattern_create_linear: { args: ["f64", "f64", "f64", "f64"], returns: "ptr" },
  cairo_pattern_create_radial: { args: ["f64", "f64", "f64", "f64", "f64", "f64"], returns: "ptr" },
  cairo_pattern_add_color_stop_rgba: { args: ["ptr", "f64", "f64", "f64", "f64", "f64"], returns: "void" },
  cairo_pattern_destroy: { args: ["ptr"], returns: "void" },
  cairo_text_extents: { args: ["ptr", "ptr", "ptr"], returns: "void" },
  cairo_font_extents: { args: ["ptr", "ptr"], returns: "void" },
  cairo_font_options_create: { args: [], returns: "ptr" },
  cairo_font_options_destroy: { args: ["ptr"], returns: "void" },
  cairo_font_options_set_hint_style: { args: ["ptr", "i32"], returns: "void" },
  cairo_font_options_set_hint_metrics: { args: ["ptr", "i32"], returns: "void" },
  cairo_set_font_options: { args: ["ptr", "ptr"], returns: "void" },
} as const;

const open = () => dlopen("libcairo.so.2", SYMBOLS).symbols;
export type Cairo = ReturnType<typeof open>;

export function loadCairo(): Cairo | undefined {
  try {
    return open();
  } catch {
    return undefined;
  }
}

const cstring = (text: string) => Buffer.from(`${text}\0`);
const [SANS, MONO, SERIF, SYMBOL] = ["sans-serif", "monospace", "serif", "DejaVu Sans"].map(cstring) as [Buffer, Buffer, Buffer, Buffer];
const ROUND = 1;

type Font = Pick<TextLine, "size" | "bold" | "mono" | "serif" | "italic">;

/** Arrows, key names and other signs. Cairo doesn't look for them in another font by itself. */
const SIGNS = /([\u2190-\u2bff]+)/;

/** The parts of a text that need another font, with the font set for each of them. */
export function eachRun(cairo: Cairo, cr: Pointer, text: string, { size, bold, mono, serif, italic }: Font, use: (run: Buffer) => void): void {
  const own = mono ? MONO : serif ? SERIF : SANS;
  for (const [index, run] of (SIGNS.test(text) ? text.split(SIGNS) : [text]).entries()) {
    if (!run) continue;
    cairo.cairo_select_font_face(cr, index % 2 ? SYMBOL : own, italic ? 1 : 0, bold ? 1 : 0);
    cairo.cairo_set_font_size(cr, size);
    use(cstring(run));
  }
}

function roundedRectPath(cairo: Cairo, cr: Pointer, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.min(r, w / 2, h / 2);
  if (rad <= 0) {
    cairo.cairo_rectangle(cr, x, y, w, h);
    return;
  }
  const halfPi = Math.PI / 2;
  cairo.cairo_new_sub_path(cr);
  cairo.cairo_arc(cr, x + w - rad, y + rad, rad, -halfPi, 0);
  cairo.cairo_arc(cr, x + w - rad, y + h - rad, rad, 0, halfPi);
  cairo.cairo_arc(cr, x + rad, y + h - rad, rad, halfPi, Math.PI);
  cairo.cairo_arc(cr, x + rad, y + rad, rad, Math.PI, Math.PI + halfPi);
  cairo.cairo_close_path(cr);
}

const SHADOWS: Record<ShadowSize, { dy: number; blur: number; alpha: number }> = {
  sm: { dy: 1, blur: 3, alpha: 0.09 },
  md: { dy: 4, blur: 12, alpha: 0.12 },
  lg: { dy: 10, blur: 26, alpha: 0.18 },
};

/** Cairo has no blur, so a shadow is boxes on top of each other that get larger. */
function drawShadow(cairo: Cairo, cr: Pointer, { x, y, width, height, radius = 0, alpha = 1 }: Box, size: ShadowSize): void {
  const { dy, blur, alpha: dark } = SHADOWS[size];
  const steps = Math.min(12, Math.ceil(blur));
  cairo.cairo_set_source_rgba(cr, 0, 0, 0, (dark * alpha) / steps);
  for (let step = 0; step < steps; step++) {
    const by = ((step + 0.5) / steps - 0.5) * blur;
    roundedRectPath(cairo, cr, x - by, y - by + dy, width + 2 * by, height + 2 * by, Math.max(0, radius + by));
    cairo.cairo_fill(cr);
  }
}

function fillGradient(cairo: Cairo, cr: Pointer, { x, y, width, height, color, alpha = 1 }: Box, { to, toAlpha = 1, angle = 180, radial }: BoxGradient): void {
  const [cx, cy] = [x + width / 2, y + height / 2];
  const [dx, dy] = [Math.sin((angle * Math.PI) / 180), -Math.cos((angle * Math.PI) / 180)];
  const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
  const pattern = (radial
    ? cairo.cairo_pattern_create_radial(cx, cy, 0, cx, cy, Math.max(width, height) / 2)
    : cairo.cairo_pattern_create_linear(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half)) as Pointer;
  cairo.cairo_pattern_add_color_stop_rgba(pattern, 0, ...rgbFloat(color), alpha);
  cairo.cairo_pattern_add_color_stop_rgba(pattern, 1, ...rgbFloat(to), alpha * toAlpha);
  cairo.cairo_set_source(cr, pattern);
  cairo.cairo_fill(cr);
  cairo.cairo_pattern_destroy(pattern);
}

export interface PaintOptions {
  shm?: ShmHost;
  /** From the top of a line of text to the line that its letters stand on. */
  ascent?: (font: Font) => number;
  /** The images that are already loaded, by where they come from. */
  images?: Map<string, Pointer>;
}

/** Draws everything at once, so that nobody sees half of it. */
export function paintCairo(cairo: Cairo, cr: Pointer, shapes: Shape[], background: number, { shm, ascent = ({ size }) => Math.round(size * 0.92), images }: PaintOptions = {}): void {
  const setColor = (color: number, alpha = 1) => cairo.cairo_set_source_rgba(cr, ...rgbFloat(color), alpha);
  const withClip = (clip: Clip | undefined, draw: () => void) => {
    if (clip) {
      cairo.cairo_save(cr);
      cairo.cairo_rectangle(cr, clip.x, clip.y, clip.width, clip.height);
      cairo.cairo_clip(cr);
      if (clip.round) {
        const { x, y, width, height, radius } = clip.round;
        roundedRectPath(cairo, cr, x, y, width, height, radius);
        cairo.cairo_clip(cr);
      }
    }
    draw();
    if (clip) cairo.cairo_restore(cr);
  };

  cairo.cairo_push_group(cr);
  setColor(background);
  cairo.cairo_paint(cr);

  for (const shape of shapes) {
    if ("batch" in shape) {
      const batch = decodeBatch(shape, shm);
      if (!batch) continue;
      withClip(shape.clip, () => {
        const { floats, uints, stride, count, palette } = batch;
        const ox = shape.x;
        const oy = shape.y;
        let lastColor = -1;
        if (batch.kind === "rects") {
          for (let i = 0; i < count; i++) {
            const o = i * stride;
            const color = palette[uints[o + 4]!] ?? palette[0] ?? 0;
            if (color !== lastColor) {
              setColor(color);
              lastColor = color;
            }
            cairo.cairo_rectangle(cr, ox + floats[o]!, oy + floats[o + 1]!, floats[o + 2]!, floats[o + 3]!);
            cairo.cairo_fill(cr);
          }
        } else if (batch.kind === "circles") {
          for (let i = 0; i < count; i++) {
            const o = i * stride;
            const color = palette[uints[o + 3]!] ?? palette[0] ?? 0;
            if (color !== lastColor) {
              setColor(color);
              lastColor = color;
            }
            cairo.cairo_new_sub_path(cr);
            cairo.cairo_arc(cr, ox + floats[o]!, oy + floats[o + 1]!, floats[o + 2]!, 0, Math.PI * 2);
            cairo.cairo_fill(cr);
          }
        } else {
          cairo.cairo_set_line_cap(cr, ROUND);
          for (let i = 0; i < count; i++) {
            const o = i * stride;
            const color = palette[uints[o + 5]!] ?? palette[0] ?? 0;
            if (color !== lastColor) {
              setColor(color);
              lastColor = color;
            }
            cairo.cairo_set_line_width(cr, floats[o + 4]!);
            cairo.cairo_move_to(cr, ox + floats[o]!, oy + floats[o + 1]!);
            cairo.cairo_line_to(cr, ox + floats[o + 2]!, oy + floats[o + 3]!);
            cairo.cairo_stroke(cr);
          }
        }
      });
    } else if ("text" in shape) {
      withClip(shape.clip, () => {
        setColor(shape.color, shape.alpha);
        // After a text, Cairo stands where the next one goes.
        cairo.cairo_move_to(cr, shape.x, shape.y + ascent(shape));
        eachRun(cairo, cr, shape.text, shape, (run) => cairo.cairo_show_text(cr, run));
      });
    } else if ("points" in shape) {
      const { x, y, points, stroke, color, fill, alpha } = shape;
      if (points.length < 4) continue;
      withClip(shape.clip, () => {
        cairo.cairo_move_to(cr, x + points[0]!, y + points[1]!);
        for (let i = 2; i + 1 < points.length; i += 2) cairo.cairo_line_to(cr, x + points[i]!, y + points[i + 1]!);
        if (fill !== undefined) {
          cairo.cairo_close_path(cr);
          setColor(fill, alpha);
          if (stroke > 0) cairo.cairo_fill_preserve(cr);
          else cairo.cairo_fill(cr);
        }
        if (stroke > 0) {
          setColor(color, alpha);
          cairo.cairo_set_line_width(cr, stroke);
          cairo.cairo_set_line_cap(cr, ROUND);
          cairo.cairo_set_line_join(cr, ROUND);
          cairo.cairo_stroke(cr);
        }
      });
    } else if ("image" in shape) {
      const { x, y, width, height, radius = 0, fit, alpha = 1 } = shape;
      const image = images?.get(shape.image);
      withClip(shape.clip, () => {
        roundedRectPath(cairo, cr, x, y, width, height, radius);
        if (!image) {
          setColor(0xe5e7eb, alpha);
          cairo.cairo_fill(cr);
          return;
        }
        const [w, h] = [cairo.cairo_image_surface_get_width(image), cairo.cairo_image_surface_get_height(image)];
        const scale = Math[fit === "cover" ? "max" : "min"](width / w, height / h);
        cairo.cairo_save(cr);
        cairo.cairo_clip(cr);
        cairo.cairo_translate(cr, x + (width - w * scale) / 2, y + (height - h * scale) / 2);
        cairo.cairo_scale(cr, scale, scale);
        cairo.cairo_set_source_surface(cr, image, 0, 0);
        cairo.cairo_paint_with_alpha(cr, alpha);
        cairo.cairo_restore(cr);
      });
    } else if (isBox(shape)) {
      const { x, y, width, height, radius = 0, color, border, borderWidth = 1, shadow, alpha = 1, gradient } = shape;
      if (alpha <= 0.001) continue;
      withClip(shape.clip, () => {
        if (shadow) drawShadow(cairo, cr, shape, shadow);
        roundedRectPath(cairo, cr, x, y, width, height, radius);
        if (gradient) fillGradient(cairo, cr, shape, gradient);
        else {
          setColor(color, alpha);
          cairo.cairo_fill(cr);
        }
        if (border === undefined) return;
        const half = borderWidth / 2;
        setColor(border, alpha);
        cairo.cairo_set_line_width(cr, borderWidth);
        roundedRectPath(cairo, cr, x + half, y + half, width - borderWidth, height - borderWidth, Math.max(0, radius - half));
        cairo.cairo_stroke(cr);
      });
    }
  }

  cairo.cairo_pop_group_to_source(cr);
  cairo.cairo_paint(cr);
}
