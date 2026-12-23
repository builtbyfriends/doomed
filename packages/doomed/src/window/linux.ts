// Uses X11, which Wayland desktops also support, through XWayland.
import { dlopen, FFIType } from "bun:ffi";
import { isBox, type AppWindow, type Box, type InputEvent, type WindowOptions } from ".";
import { Viewport } from "./viewport";

// X11 ids are 64-bit integers here, but always small enough for a number.
const { symbols: x11 } = dlopen("libX11.so.6", {
  XOpenDisplay: { args: ["ptr"], returns: "ptr" },
  XCloseDisplay: { args: ["ptr"], returns: "i32" },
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
  XSetForeground: { args: ["ptr", "ptr", FFIType.u64_fast], returns: "i32" },
  XFillRectangle: { args: ["ptr", FFIType.u64_fast, "ptr", "i32", "i32", "u32", "u32"], returns: "i32" },
  XClearArea: { args: ["ptr", FFIType.u64_fast, "i32", "i32", "u32", "u32", "bool"], returns: "i32" },
  XFlush: { args: ["ptr"], returns: "i32" },
});

// Values from the Xlib headers.
const EXPOSE = 12;
const CLIENT_MESSAGE = 33;
const EXPOSURE_MASK = 1 << 15;
const PROP_MODE_REPLACE = 0;
const XA_CARDINAL = 6;
const EVENT_BYTES = 192;

const FRAME_MS = 1000 / 60;

const cstring = (text: string) => Buffer.from(`${text}\0`);

export function openWindow(options: WindowOptions, onEvent: (event: InputEvent) => void, onFrame?: () => void): AppWindow {
  const display = x11.XOpenDisplay(null);
  if (!display) throw new Error("Could not connect to a display. Is DISPLAY set?");

  const atom = (name: string) => x11.XInternAtom(display, cstring(name), false);
  const root = x11.XDefaultRootWindow(display);
  const { width, height, background } = options;
  const window = x11.XCreateSimpleWindow(display, root, 0, 0, width, height, 0, 0, background.light);
  const graphics = x11.XCreateGC(display, window, 0, null);

  function setTitle(text: string): void {
    const title = Buffer.from(text);
    // Older programs read the first name, which can't hold every character. Desktops read the second.
    x11.XStoreName(display, window, cstring(text));
    x11.XChangeProperty(display, window, atom("_NET_WM_NAME"), atom("UTF8_STRING"), 8, PROP_MODE_REPLACE, title, title.length);
  }
  setTitle(options.title);
  // Xlib expects 32-bit properties as an array of 64-bit integers.
  const pid = new BigUint64Array([BigInt(process.pid)]);
  x11.XChangeProperty(display, window, atom("_NET_WM_PID"), XA_CARDINAL, 32, PROP_MODE_REPLACE, pid, 1);
  // Without this the close button would cut the connection and kill the program.
  const deleteWindow = BigInt(atom("WM_DELETE_WINDOW"));
  x11.XSetWMProtocols(display, window, new BigUint64Array([deleteWindow]), 1);

  x11.XSelectInput(display, window, EXPOSURE_MASK);
  x11.XMapWindow(display, window);
  x11.XFlush(display);

  let open = true;
  let animating = false;
  const viewport = new Viewport(onEvent);
  let current: Box[] = [];

  function paint(): void {
    for (const { x, y, width, height, color } of current) {
      x11.XSetForeground(display, graphics, color);
      x11.XFillRectangle(display, window, graphics, x, y, width, height);
    }
  }

  function handlePendingEvents(): void {
    const event = Buffer.alloc(EVENT_BYTES);
    while (x11.XPending(display) > 0) {
      x11.XNextEvent(display, event);
      const type = event.readInt32LE(0);
      if (type === EXPOSE) paint();
      if (type === CLIENT_MESSAGE && event.readBigUInt64LE(56) === deleteWindow) open = false;
    }
    x11.XFlush(display);
  }

  return {
    draw(shapes, page) {
      if (!open) return;
      // A size of 0 clears the whole window.
      x11.XClearArea(display, window, 0, 0, 0, 0, false);
      viewport.draw(shapes, page, options.height);
      current = viewport.shapes(options.height).filter(isBox);
      paint();
      x11.XFlush(display);
    },

    animate(active) {
      animating = active;
    },

    setTitle(title) {
      if (!open) return;
      setTitle(title);
      x11.XFlush(display);
    },

    size: () => ({ width: options.width, height: options.height }),
    copy() {},
    post(event) {
      viewport.tell(event);
    },

    async run() {
      while (open) {
        handlePendingEvents();
        if (animating) onFrame?.();
        await Bun.sleep(FRAME_MS);
      }
      x11.XCloseDisplay(display);
    },
  };
}
