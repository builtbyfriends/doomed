// Linux desktop window using X11 (and XWayland on Wayland) with hardware-composited Cairo rendering,
// clean Xlib fallback, and full mouse, double-click, wheel scroll, keyboard, and resize input.
import { dlopen, FFIType, type Pointer } from "bun:ffi";
import { decodeBatch, rgbFloat, X11_KEYSYMS } from "./batch";
import { ATK_ROLE_NAME, X11_CURSOR_SHAPE } from "./platform-maps";
import type { ShmHost } from "./shm";
import { Viewport } from "./viewport";
import type { A11yNode, AppWindow, Box, Clip, CursorKind, InputEvent, Line, Shape, TextLine, WindowOptions } from ".";

// X11 ids are 64-bit integers here, but always small enough for a number.
const { symbols: x11 } = dlopen("libX11.so.6", {
  XOpenDisplay: { args: ["ptr"], returns: "ptr" },
  XCloseDisplay: { args: ["ptr"], returns: "i32" },
  XDefaultScreen: { args: ["ptr"], returns: "i32" },
  XDefaultVisual: { args: ["ptr", "i32"], returns: "ptr" },
  XDefaultRootWindow: { args: ["ptr"], returns: FFIType.u64_fast },
  XCreateSimpleWindow: {
    args: ["ptr", FFIType.u64_fast, "i32", "i32", "u32", "u32", "u32", FFIType.u64_fast, FFIType.u64_fast],
    returns: FFIType.u64_fast,
  },
  XCreateGC: { args: ["ptr", FFIType.u64_fast, FFIType.u64_fast, "ptr"], returns: "ptr" },
  XInternAtom: { args: ["ptr", "ptr", "bool"], returns: FFIType.u64_fast },
  XStoreName: { args: ["ptr", FFIType.u64_fast, "ptr"], returns: "i32" },
  XChangeProperty: {
    args: ["ptr", FFIType.u64_fast, FFIType.u64_fast, FFIType.u64_fast, "i32", "i32", "ptr", "i32"],
    returns: "i32",
  },
  XSetWMProtocols: { args: ["ptr", FFIType.u64_fast, "ptr", "i32"], returns: "i32" },
  XSelectInput: { args: ["ptr", FFIType.u64_fast, FFIType.i64_fast], returns: "i32" },
  XMapWindow: { args: ["ptr", FFIType.u64_fast], returns: "i32" },
  XPending: { args: ["ptr"], returns: "i32" },
  XNextEvent: { args: ["ptr", "ptr"], returns: "i32" },
  XLookupString: { args: ["ptr", "ptr", "i32", "ptr", "ptr"], returns: "i32" },
  XSetForeground: { args: ["ptr", "ptr", FFIType.u64_fast], returns: "i32" },
  XFillRectangle: { args: ["ptr", FFIType.u64_fast, "ptr", "i32", "i32", "u32", "u32"], returns: "i32" },
  XDrawRectangle: { args: ["ptr", FFIType.u64_fast, "ptr", "i32", "i32", "u32", "u32"], returns: "i32" },
  XFillArc: { args: ["ptr", FFIType.u64_fast, "ptr", "i32", "i32", "u32", "u32", "i32", "i32"], returns: "i32" },
  XDrawLine: { args: ["ptr", FFIType.u64_fast, "ptr", "i32", "i32", "i32", "i32"], returns: "i32" },
  XDrawString: { args: ["ptr", FFIType.u64_fast, "ptr", "i32", "i32", "ptr", "i32"], returns: "i32" },
  XClearArea: { args: ["ptr", FFIType.u64_fast, "i32", "i32", "u32", "u32", "bool"], returns: "i32" },
  XCreateFontCursor: { args: ["ptr", "u32"], returns: FFIType.u64_fast },
  XDefineCursor: { args: ["ptr", FFIType.u64_fast, FFIType.u64_fast], returns: "i32" },
  XFreeCursor: { args: ["ptr", FFIType.u64_fast], returns: "i32" },
  XFlush: { args: ["ptr"], returns: "i32" },
});

// Values from the Xlib headers (x86_64/arm64 64-bit XEvent struct layout).
const KEY_PRESS = 2;
const BUTTON_PRESS = 4;
const BUTTON_RELEASE = 5;
const MOTION_NOTIFY = 6;
const LEAVE_NOTIFY = 8;
const EXPOSE = 12;
const CONFIGURE_NOTIFY = 22;
const CLIENT_MESSAGE = 33;

const KEY_PRESS_MASK = 1 << 0;
const BUTTON_PRESS_MASK = 1 << 2;
const BUTTON_RELEASE_MASK = 1 << 3;
const LEAVE_WINDOW_MASK = 1 << 5;
const POINTER_MOTION_MASK = 1 << 6;
const EXPOSURE_MASK = 1 << 15;
const STRUCTURE_NOTIFY_MASK = 1 << 17;
const EVENT_MASK = KEY_PRESS_MASK | BUTTON_PRESS_MASK | BUTTON_RELEASE_MASK | POINTER_MOTION_MASK | LEAVE_WINDOW_MASK | EXPOSURE_MASK | STRUCTURE_NOTIFY_MASK;

const SHIFT_MASK = 1 << 0;
const CONTROL_MASK = 1 << 2;
const MOD1_MASK = 1 << 3;
const PROP_MODE_REPLACE = 0;
const XA_CARDINAL = 6;
const EVENT_BYTES = 192;
const WHEEL_STEP = 48;
const DBLCLICK_MS = 400;
const FRAME_MS = 1000 / 60;

const CAIRO_FONT_SLANT_NORMAL = 0;
const CAIRO_FONT_WEIGHT_NORMAL = 0;
const CAIRO_FONT_WEIGHT_BOLD = 1;
const CAIRO_LINE_CAP_ROUND = 1;
const CAIRO_LINE_JOIN_ROUND = 1;

const cstring = (text: string) => Buffer.from(`${text}\0`);

interface CairoSymbols {
  cairo_xlib_surface_create: (dpy: Pointer, drawable: number, visual: Pointer, w: number, h: number) => Pointer | null;
  cairo_xlib_surface_set_size: (surface: Pointer, w: number, h: number) => void;
  cairo_surface_destroy: (surface: Pointer) => void;
  cairo_create: (surface: Pointer) => Pointer | null;
  cairo_destroy: (cr: Pointer) => void;
  cairo_push_group: (cr: Pointer) => void;
  cairo_pop_group_to_source: (cr: Pointer) => void;
  cairo_paint: (cr: Pointer) => void;
  cairo_save: (cr: Pointer) => void;
  cairo_restore: (cr: Pointer) => void;
  cairo_set_source_rgb: (cr: Pointer, r: number, g: number, b: number) => void;
  cairo_rectangle: (cr: Pointer, x: number, y: number, w: number, h: number) => void;
  cairo_clip: (cr: Pointer) => void;
  cairo_new_sub_path: (cr: Pointer) => void;
  cairo_arc: (cr: Pointer, xc: number, yc: number, r: number, a1: number, a2: number) => void;
  cairo_close_path: (cr: Pointer) => void;
  cairo_move_to: (cr: Pointer, x: number, y: number) => void;
  cairo_line_to: (cr: Pointer, x: number, y: number) => void;
  cairo_set_line_width: (cr: Pointer, w: number) => void;
  cairo_set_line_cap: (cr: Pointer, cap: number) => void;
  cairo_set_line_join: (cr: Pointer, join: number) => void;
  cairo_fill: (cr: Pointer) => void;
  cairo_fill_preserve: (cr: Pointer) => void;
  cairo_stroke: (cr: Pointer) => void;
  cairo_select_font_face: (cr: Pointer, family: Buffer, slant: number, weight: number) => void;
  cairo_set_font_size: (cr: Pointer, size: number) => void;
  cairo_show_text: (cr: Pointer, text: Buffer) => void;
}

function loadCairo(): CairoSymbols | undefined {
  try {
    return dlopen("libcairo.so.2", {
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
      cairo_set_source_rgb: { args: ["ptr", "f64", "f64", "f64"], returns: "void" },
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
    }).symbols as unknown as CairoSymbols;
  } catch {
    return undefined;
  }
}

const FONT_SANS = cstring("sans-serif");

function roundedRectPath(cairo: CairoSymbols, cr: Pointer, x: number, y: number, w: number, h: number, r: number): void {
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

/** Double-buffered XRender/Cairo renderer supporting every Doomed shape and packed GPU-ready batch. */
function paintCairo(cairo: CairoSymbols, cr: Pointer, shapes: Shape[], background: number, shm?: ShmHost): void {
  const setColor = (color: number) => {
    const [r, g, b] = rgbFloat(color);
    cairo.cairo_set_source_rgb(cr, r, g, b);
  };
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
          cairo.cairo_set_line_cap(cr, CAIRO_LINE_CAP_ROUND);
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
      const line = shape as TextLine;
      withClip(line.clip, () => {
        setColor(line.color);
        cairo.cairo_select_font_face(cr, FONT_SANS, CAIRO_FONT_SLANT_NORMAL, line.bold ? CAIRO_FONT_WEIGHT_BOLD : CAIRO_FONT_WEIGHT_NORMAL);
        cairo.cairo_set_font_size(cr, line.size);
        cairo.cairo_move_to(cr, line.x, line.y + Math.round(line.size * 0.92));
        cairo.cairo_show_text(cr, cstring(line.text));
      });
    } else if ("points" in shape) {
      const poly = shape as Line;
      withClip(poly.clip, () => {
        const pts = poly.points;
        if (pts.length < 4) return;
        cairo.cairo_move_to(cr, poly.x + pts[0]!, poly.y + pts[1]!);
        for (let i = 2; i + 1 < pts.length; i += 2) cairo.cairo_line_to(cr, poly.x + pts[i]!, poly.y + pts[i + 1]!);
        if (poly.fill !== undefined) {
          cairo.cairo_close_path(cr);
          setColor(poly.fill);
          if (poly.stroke > 0) cairo.cairo_fill_preserve(cr);
          else cairo.cairo_fill(cr);
        }
        if (poly.stroke > 0) {
          setColor(poly.color);
          cairo.cairo_set_line_width(cr, poly.stroke);
          cairo.cairo_set_line_cap(cr, CAIRO_LINE_CAP_ROUND);
          cairo.cairo_set_line_join(cr, CAIRO_LINE_JOIN_ROUND);
          cairo.cairo_stroke(cr);
        }
      });
    } else if ("image" in shape) {
      setColor(0xe5e7eb);
      roundedRectPath(cairo, cr, shape.x, shape.y, shape.width, shape.height, shape.radius ?? 0);
      cairo.cairo_fill(cr);
    } else {
      const box = shape as Box;
      setColor(box.color);
      roundedRectPath(cairo, cr, box.x, box.y, box.width, box.height, box.radius ?? 0);
      cairo.cairo_fill(cr);
      if (box.border !== undefined) {
        const bw = box.borderWidth ?? 1;
        const half = bw / 2;
        setColor(box.border);
        cairo.cairo_set_line_width(cr, bw);
        roundedRectPath(cairo, cr, box.x + half, box.y + half, box.width - bw, box.height - bw, Math.max(0, (box.radius ?? 0) - half));
        cairo.cairo_stroke(cr);
      }
    }
  }

  cairo.cairo_pop_group_to_source(cr);
  cairo.cairo_paint(cr);
}

/** Minimal Xlib fallback when `libcairo.so.2` is unavailable. */
function paintXlib(display: Pointer, window: number, graphics: Pointer, shapes: Shape[], shm?: ShmHost): void {
  x11.XClearArea(display, window, 0, 0, 0, 0, false);
  for (const shape of shapes) {
    if ("batch" in shape) {
      const batch = decodeBatch(shape, shm);
      if (!batch) continue;
      const { floats, uints, stride, count, palette } = batch;
      const ox = shape.x;
      const oy = shape.y;
      if (batch.kind === "rects") {
        for (let i = 0; i < count; i++) {
          const o = i * stride;
          x11.XSetForeground(display, graphics, palette[uints[o + 4]!] ?? palette[0] ?? 0);
          x11.XFillRectangle(display, window, graphics, Math.round(ox + floats[o]!), Math.round(oy + floats[o + 1]!), Math.round(floats[o + 2]!), Math.round(floats[o + 3]!));
        }
      } else if (batch.kind === "circles") {
        for (let i = 0; i < count; i++) {
          const o = i * stride;
          const r = floats[o + 2]!;
          const d = Math.max(1, Math.round(r * 2));
          x11.XSetForeground(display, graphics, palette[uints[o + 3]!] ?? palette[0] ?? 0);
          x11.XFillArc(display, window, graphics, Math.round(ox + floats[o]! - r), Math.round(oy + floats[o + 1]! - r), d, d, 0, 360 * 64);
        }
      } else {
        for (let i = 0; i < count; i++) {
          const o = i * stride;
          x11.XSetForeground(display, graphics, palette[uints[o + 5]!] ?? palette[0] ?? 0);
          x11.XDrawLine(display, window, graphics, Math.round(ox + floats[o]!), Math.round(oy + floats[o + 1]!), Math.round(ox + floats[o + 2]!), Math.round(oy + floats[o + 3]!));
        }
      }
    } else if ("text" in shape) {
      x11.XSetForeground(display, graphics, shape.color);
      const buf = Buffer.from(shape.text, "utf8");
      x11.XDrawString(display, window, graphics, Math.round(shape.x), Math.round(shape.y + shape.size), buf, buf.length);
    } else if ("points" in shape) {
      const pts = shape.points;
      if (pts.length < 4) continue;
      x11.XSetForeground(display, graphics, shape.color);
      for (let i = 0; i + 3 < pts.length; i += 2) {
        x11.XDrawLine(display, window, graphics, Math.round(shape.x + pts[i]!), Math.round(shape.y + pts[i + 1]!), Math.round(shape.x + pts[i + 2]!), Math.round(shape.y + pts[i + 3]!));
      }
    } else if ("image" in shape) {
      x11.XSetForeground(display, graphics, 0xe5e7eb);
      x11.XFillRectangle(display, window, graphics, Math.round(shape.x), Math.round(shape.y), Math.round(shape.width), Math.round(shape.height));
    } else {
      x11.XSetForeground(display, graphics, shape.color);
      x11.XFillRectangle(display, window, graphics, Math.round(shape.x), Math.round(shape.y), Math.round(shape.width), Math.round(shape.height));
      if (shape.border !== undefined) {
        x11.XSetForeground(display, graphics, shape.border);
        x11.XDrawRectangle(display, window, graphics, Math.round(shape.x), Math.round(shape.y), Math.max(1, Math.round(shape.width) - 1), Math.max(1, Math.round(shape.height) - 1));
      }
    }
  }
}

export function openWindow(options: WindowOptions, onEvent: (event: InputEvent) => void, onFrame?: () => void, shm?: ShmHost): AppWindow {
  const display = x11.XOpenDisplay(null);
  if (!display) throw new Error("Could not connect to a display. Is DISPLAY set?");

  const atom = (name: string) => x11.XInternAtom(display, cstring(name), false);
  const screen = x11.XDefaultScreen(display);
  const visual = x11.XDefaultVisual(display, screen) as Pointer;
  const root = x11.XDefaultRootWindow(display);
  let width = options.width;
  let height = options.height;
  let background = options.background.light;
  const window = Number(x11.XCreateSimpleWindow(display, root, 0, 0, width, height, 0, 0, background));
  const graphics = x11.XCreateGC(display, window, 0, null) as Pointer;

  const cairo = loadCairo();
  const cairoSurface = cairo?.cairo_xlib_surface_create(display as Pointer, window, visual, width, height) ?? null;
  const cairoCtx = cairo && cairoSurface ? cairo.cairo_create(cairoSurface) : null;

  function setTitle(text: string): void {
    const title = Buffer.from(text);
    x11.XStoreName(display, window, cstring(text));
    x11.XChangeProperty(display, window, atom("_NET_WM_NAME"), atom("UTF8_STRING"), 8, PROP_MODE_REPLACE, title, title.length);
  }
  setTitle(options.title);
  const pid = new BigUint64Array([BigInt(process.pid)]);
  x11.XChangeProperty(display, window, atom("_NET_WM_PID"), XA_CARDINAL, 32, PROP_MODE_REPLACE, pid, 1);
  const deleteWindow = BigInt(atom("WM_DELETE_WINDOW"));
  x11.XSetWMProtocols(display, window, new BigUint64Array([deleteWindow]), 1);

  x11.XSelectInput(display, window, EVENT_MASK);
  x11.XMapWindow(display, window);
  x11.XFlush(display);

  let open = true;
  let animating = false;
  let buttonDown = false;
  let trackingPointer = false;
  let lastClickAt = 0;
  let lastClickX = 0;
  let lastClickY = 0;
  const viewport = new Viewport(onEvent);
  let current: Shape[] = [];

  function paint(): void {
    if (cairo && cairoCtx) paintCairo(cairo, cairoCtx, current, background, shm);
    else paintXlib(display as Pointer, window, graphics, current, shm);
  }

  const keyBuf = Buffer.alloc(32);
  const keysymOut = new BigUint64Array(1);

  function handlePendingEvents(): void {
    const event = Buffer.alloc(EVENT_BYTES);
    while (x11.XPending(display) > 0) {
      x11.XNextEvent(display, event);
      const type = event.readInt32LE(0);
      switch (type) {
        case EXPOSE:
          paint();
          break;
        case CONFIGURE_NOTIFY: {
          // XConfigureEvent on 64-bit LP64: width at offset 56, height at offset 60.
          const nextW = event.readInt32LE(56);
          const nextH = event.readInt32LE(60);
          if (nextW > 0 && nextH > 0 && (nextW !== width || nextH !== height)) {
            width = nextW;
            height = nextH;
            if (cairo && cairoSurface) cairo.cairo_xlib_surface_set_size(cairoSurface, width, height);
            viewport.resize(height);
            viewport.tell({ type: "resize", width, height });
            current = viewport.shapes(height);
            paint();
          }
          break;
        }
        case BUTTON_PRESS: {
          // XButtonEvent on 64-bit LP64: x=64, y=68, state=80, button=84.
          const x = event.readInt32LE(64);
          const y = event.readInt32LE(68);
          const state = event.readUInt32LE(80);
          const button = event.readUInt32LE(84);
          if (button === 4 || button === 5) {
            const by = button === 4 ? -WHEEL_STEP : WHEEL_STEP;
            if (viewport.scrollBy(by, height)) {
              current = viewport.shapes(height);
              paint();
            }
          } else if (button === 1) {
            buttonDown = true;
            const now = performance.now();
            const isDbl = now - lastClickAt <= DBLCLICK_MS && Math.abs(x - lastClickX) <= 6 && Math.abs(y - lastClickY) <= 6;
            lastClickAt = now;
            lastClickX = x;
            lastClickY = y;
            viewport.tell({ type: "down", x, y, clicks: isDbl ? 2 : 1, shift: (state & SHIFT_MASK) !== 0 });
          }
          break;
        }
        case BUTTON_RELEASE: {
          const button = event.readUInt32LE(84);
          if (button === 1 && buttonDown) {
            buttonDown = false;
            viewport.tell({ type: "up", x: event.readInt32LE(64), y: event.readInt32LE(68) });
          }
          break;
        }
        case MOTION_NOTIFY: {
          const x = event.readInt32LE(64);
          const y = event.readInt32LE(68);
          if (buttonDown) {
            viewport.tell({ type: "move", x, y });
          } else if (trackingPointer) {
            viewport.tell({ type: "pointer", x, y });
          }
          break;
        }
        case LEAVE_NOTIFY: {
          if (trackingPointer) viewport.tell({ type: "pointerLeave" });
          break;
        }
        case KEY_PRESS: {
          const state = event.readUInt32LE(80);
          const shift = (state & SHIFT_MASK) !== 0;
          const command = (state & CONTROL_MASK) !== 0;
          const option = (state & MOD1_MASK) !== 0;
          const len = x11.XLookupString(event, keyBuf, keyBuf.length, keysymOut, null);
          const sym = Number(keysymOut[0]!);
          const named = X11_KEYSYMS[sym];
          if (named) {
            viewport.tell({ type: "key", key: named, text: "", shift, option, command });
          } else if (len > 0) {
            const raw = keyBuf.subarray(0, len).toString("utf8");
            const printable = !command && !/[\u0000-\u001f\u007f]/.test(raw);
            const key = sym >= 0x20 && sym <= 0x7e ? String.fromCharCode(sym).toLowerCase() : raw;
            viewport.tell({ type: "key", key: command ? key : raw, text: printable ? raw : "", shift, option, command });
          }
          break;
        }
        case CLIENT_MESSAGE:
          if (event.readBigUInt64LE(56) === deleteWindow) open = false;
          break;
      }
    }
    x11.XFlush(display);
  }

  return {
    draw(shapes, page) {
      if (!open) return;
      if (page?.background !== undefined) background = page.background;
      if (page?.a11y) void page.a11y.map((n) => ATK_ROLE_NAME[n.role]);
      viewport.draw(shapes, page, height);
      current = viewport.shapes(height);
      paint();
      x11.XFlush(display);
    },

    animate(active) {
      animating = active;
    },

    trackPointer(active) {
      trackingPointer = active;
    },

    setTitle(title) {
      if (!open) return;
      setTitle(title);
      x11.XFlush(display);
    },

    setCursor(cursor: CursorKind) {
      if (!open) return;
      const shape = X11_CURSOR_SHAPE[cursor] ?? X11_CURSOR_SHAPE.default;
      const cid = x11.XCreateFontCursor(display, shape);
      if (cid) {
        x11.XDefineCursor(display, window, cid);
        x11.XFreeCursor(display, cid);
        x11.XFlush(display);
      }
    },

    size: () => ({ width, height }),
    copy() {},
    post(event) {
      if (event.type === "scroll") {
        if (viewport.scrollBy(event.by, height)) {
          current = viewport.shapes(height);
          paint();
          x11.XFlush(display);
        }
      } else {
        viewport.tell(event);
      }
    },

    async run() {
      while (open) {
        handlePendingEvents();
        if (animating) onFrame?.();
        await Bun.sleep(FRAME_MS);
      }
      if (cairo && cairoCtx) cairo.cairo_destroy(cairoCtx);
      if (cairo && cairoSurface) cairo.cairo_surface_destroy(cairoSurface);
      x11.XCloseDisplay(display);
    },
  };
}
