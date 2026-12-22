import { dlopen, FFIType, JSCallback, type Pointer } from "bun:ffi";
import type { Capture, DesktopWindow } from ".";

const { symbols: x11 } = dlopen("libX11.so.6", {
  XOpenDisplay: { args: ["ptr"], returns: "ptr" },
  XSetErrorHandler: { args: ["ptr"], returns: "ptr" },
  XDefaultRootWindow: { args: ["ptr"], returns: FFIType.u64_fast },
  XInternAtom: { args: ["ptr", "ptr", "bool"], returns: FFIType.u64_fast },
  XQueryTree: { args: ["ptr", FFIType.u64_fast, "ptr", "ptr", "ptr", "ptr"], returns: "i32" },
  XGetWindowProperty: {
    args: ["ptr", FFIType.u64_fast, FFIType.u64_fast, FFIType.i64_fast, FFIType.i64_fast, "bool", FFIType.u64_fast, "ptr", "ptr", "ptr", "ptr", "ptr"],
    returns: "i32",
  },
  XGetWindowAttributes: { args: ["ptr", FFIType.u64_fast, "ptr"], returns: "i32" },
  XFetchName: { args: ["ptr", FFIType.u64_fast, "ptr"], returns: "i32" },
  XGetImage: { args: ["ptr", FFIType.u64_fast, "i32", "i32", "u32", "u32", FFIType.u64_fast, "i32"], returns: "ptr" },
  XGetPixel: { args: ["ptr", "i32", "i32"], returns: FFIType.u64_fast },
  XDestroyImage: { args: ["ptr"], returns: "i32" },
  XSendEvent: { args: ["ptr", FFIType.u64_fast, "bool", FFIType.i64_fast, "ptr"], returns: "i32" },
  XFlush: { args: ["ptr"], returns: "i32" },
  XFree: { args: ["ptr"], returns: "i32" },
});
const { symbols: libc } = dlopen("libc.so.6", {
  memcpy: { args: ["ptr", "ptr", FFIType.u64_fast], returns: "ptr" },
  strlen: { args: ["ptr"], returns: FFIType.u64_fast },
});

const cstring = (text: string) => Buffer.from(`${text}\0`);

function copy(from: Pointer, bytes: number): Buffer {
  const copied = Buffer.alloc(bytes);
  if (bytes > 0) libc.memcpy(copied, from, bytes);
  return copied;
}

const display = x11.XOpenDisplay(null);
if (!display) throw new Error("No X11 display. Without a desktop, run the tests with: xvfb-run bun test");

// By default Xlib exits the process on any error, such as a window that has just closed.
const ignoreErrors = new JSCallback(() => 0, { args: ["ptr", "ptr"], returns: "i32" });
x11.XSetErrorHandler(ignoreErrors.ptr);

const atom = (name: string) => x11.XInternAtom(display, cstring(name), false) as number;

// Values from the Xlib headers.
const IS_VIEWABLE = 2;
const ALL_PLANES = 0xffff_ffff;
const Z_PIXMAP = 2;
const CLIENT_MESSAGE = 33;
const XA_CARDINAL = 6;

function children(window: number): number[] {
  const found = new BigUint64Array(4);
  if (!x11.XQueryTree(display, window, found.subarray(0), found.subarray(1), found.subarray(2), found.subarray(3))) {
    return [];
  }
  const list = Number(found[2]) as Pointer;
  const count = Number(found[3]! & 0xffff_ffffn);
  if (!list) return [];
  const bytes = copy(list, count * 8);
  x11.XFree(list);
  return Array.from({ length: count }, (_, index) => Number(bytes.readBigUInt64LE(index * 8)));
}

function ownerOf(window: number): number | undefined {
  const result = new BigUint64Array(5);
  const at = (index: number) => result.subarray(index);
  x11.XGetWindowProperty(display, window, atom("_NET_WM_PID"), 0, 1, false, XA_CARDINAL, at(0), at(1), at(2), at(3), at(4));
  const value = Number(result[4]) as Pointer;
  if (!value) return undefined;
  const pid = copy(value, 4).readUInt32LE();
  x11.XFree(value);
  return pid;
}

/** The size of a window, if it is on screen. */
function visibleSize(window: number) {
  const attributes = Buffer.alloc(136);
  if (!x11.XGetWindowAttributes(display, window, attributes)) return undefined;
  if (attributes.readInt32LE(92) !== IS_VIEWABLE) return undefined;
  return { width: attributes.readInt32LE(8), height: attributes.readInt32LE(12) };
}

function titleOf(window: number): string {
  const result = new BigUint64Array(1);
  x11.XFetchName(display, window, result);
  const text = Number(result[0]) as Pointer;
  if (!text) return "";
  const title = copy(text, libc.strlen(text) as number).toString();
  x11.XFree(text);
  return title;
}

export function findWindow(pid: number): DesktopWindow | undefined {
  // Window managers put app windows inside their own, so search the whole tree.
  const pending = children(x11.XDefaultRootWindow(display) as number);
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    if (ownerOf(id) === pid && visibleSize(id)) return { id, title: titleOf(id) };
    pending.push(...children(id));
  }
}

export async function capture({ id }: DesktopWindow): Promise<Capture> {
  const size = visibleSize(id);
  if (!size) throw new Error("The window is not on screen");
  const { width, height } = size;
  const image = x11.XGetImage(display, id, 0, 0, width, height, ALL_PLANES, Z_PIXMAP);
  if (!image) throw new Error("Could not capture the window");
  const pixels = new Uint32Array(width * height);
  for (let index = 0; index < pixels.length; index++) {
    pixels[index] = x11.XGetPixel(image, index % width, Math.floor(index / width)) as number;
  }
  x11.XDestroyImage(image);
  return { colorAt: (x, y) => pixels[y * width + x]! & 0xffffff };
}

export function requestClose(_pid: number, { id }: DesktopWindow): void {
  const event = Buffer.alloc(192);
  event.writeInt32LE(CLIENT_MESSAGE, 0);
  event.writeBigUInt64LE(BigInt(id), 32);
  event.writeBigUInt64LE(BigInt(atom("WM_PROTOCOLS")), 40);
  event.writeInt32LE(32, 48);
  event.writeBigUInt64LE(BigInt(atom("WM_DELETE_WINDOW")), 56);
  x11.XSendEvent(display, id, false, 0, event);
  x11.XFlush(display);
}
