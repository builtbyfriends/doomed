// Linux desktop window using X11 (and XWayland on Wayland) with hardware-composited Cairo rendering,
// clean Xlib fallback, and full mouse, double-click, wheel scroll, keyboard, and resize input.
import { dlopen, FFIType, type Pointer } from "bun:ffi";
import { decodeBatch, X11_KEYSYMS } from "./batch";
import { loadCairo, paintCairo } from "./cairo";
import { exactText, useFonts } from "./cairo/text";
import { Clipboard } from "./linux/clipboard";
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
const PROPERTY_CHANGE_MASK = 1 << 22;
const EVENT_MASK = KEY_PRESS_MASK | BUTTON_PRESS_MASK | BUTTON_RELEASE_MASK | POINTER_MOTION_MASK | LEAVE_WINDOW_MASK | EXPOSURE_MASK | STRUCTURE_NOTIFY_MASK | PROPERTY_CHANGE_MASK;

const SHIFT_MASK = 1 << 0;
const CONTROL_MASK = 1 << 2;
const MOD1_MASK = 1 << 3;
const PROP_MODE_REPLACE = 0;
const XA_CARDINAL = 6;
const EVENT_BYTES = 192;
const WHEEL_STEP = 48;
const DBLCLICK_MS = 400;
const FRAME_MS = 1000 / 60;


const cstring = (text: string) => Buffer.from(`${text}\0`);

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
  if (cairo && cairoCtx) exactText(cairo, cairoCtx as Pointer);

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
  const clipboard = new Clipboard(display as Pointer, window, (text) => viewport.tell({ type: "paste", text }));
  const press = (event: Extract<InputEvent, { type: "key" }>) => {
    if (event.command && event.key === "v") clipboard.paste();
    else viewport.tell(event);
  };
  let current: Shape[] = [];

  function paint(): void {
    if (cairo && cairoCtx) paintCairo(cairo, cairoCtx as Pointer, current, background, { shm });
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
            press({ type: "key", key: named, text: "", shift, option, command });
          } else if (len > 0) {
            const raw = keyBuf.subarray(0, len).toString("utf8");
            const printable = !command && !/[\u0000-\u001f\u007f]/.test(raw);
            const key = sym >= 0x20 && sym <= 0x7e ? String.fromCharCode(sym).toLowerCase() : raw;
            press({ type: "key", key: command ? key : raw, text: printable ? raw : "", shift, option, command });
          }
          break;
        }
        case CLIENT_MESSAGE:
          if (event.readBigUInt64LE(56) === deleteWindow) open = false;
          break;
        default:
          clipboard.handle(event);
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

    setFonts: (fonts) => void useFonts(fonts),
    size: () => ({ width, height }),
    copy: (text) => clipboard.copy(text),
    post(event) {
      if (event.type === "scroll") {
        if (viewport.scrollBy(event.by, height)) {
          current = viewport.shapes(height);
          paint();
          x11.XFlush(display);
        }
      } else if (event.type === "key") {
        press(event);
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
