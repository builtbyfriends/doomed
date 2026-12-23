import { CString, dlopen, type Pointer } from "bun:ffi";
import { cstring, getClass, loadFramework, message, selector, withAutoreleasePool } from "../../src/window/objc";
import type { Capture, DesktopWindow } from ".";

loadFramework("AppKit", "NSBeep");

const { symbols: coreGraphics } = dlopen("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics", {
  CGWindowListCopyWindowInfo: { args: ["u32", "u32"], returns: "ptr" },
  CGWindowListCreateImage: { args: ["f64", "f64", "f64", "f64", "u32", "u32", "u32"], returns: "ptr" },
  CGImageGetWidth: { args: ["ptr"], returns: "u64" },
  CGImageGetHeight: { args: ["ptr"], returns: "u64" },
  CGImageRelease: { args: ["ptr"], returns: "void" },
  CGColorSpaceCreateWithName: { args: ["ptr"], returns: "ptr" },
  CGColorSpaceRelease: { args: ["ptr"], returns: "void" },
  CGBitmapContextCreate: { args: ["ptr", "u64", "u64", "u64", "u64", "ptr", "u32"], returns: "ptr" },
  CGContextDrawImage: { args: ["ptr", "f64", "f64", "f64", "f64", "ptr"], returns: "void" },
  CGContextRelease: { args: ["ptr"], returns: "void" },
});

const get = message({ args: ["ptr", "ptr"], returns: "ptr" });
const getWithObject = message({ args: ["ptr", "ptr", "ptr"], returns: "ptr" });
const getAt = message({ args: ["ptr", "ptr", "u64"], returns: "ptr" });
const getForPid = message({ args: ["ptr", "ptr", "i32"], returns: "ptr" });
const getInteger = message({ args: ["ptr", "ptr"], returns: "i32" });
const run = message({ args: ["ptr", "ptr"], returns: "bool" });

const nsString = (text: string) =>
  getWithObject(getClass("NSString"), selector("stringWithUTF8String:"), cstring(text));

// Values from the CoreGraphics headers.
const ALL_WINDOWS = 0;
const NORMAL_WINDOW_LAYER = 0;
const INCLUDING_WINDOW = 8;
const IGNORE_SHADOW = 1;
const ONE_PIXEL_PER_POINT = 16;
/** As many pixels as the display has. */
export const BEST_RESOLUTION = 8;
const RGBA = 1;

export function findWindow(pid: number, id?: number): DesktopWindow | undefined {
  return withAutoreleasePool(() => {
    const windows = coreGraphics.CGWindowListCopyWindowInfo(ALL_WINDOWS, 0);
    if (!windows) throw new Error("macOS gave no window list. The tests need a logged-in desktop.");
    get(windows, selector("autorelease"));
    const count = getInteger(windows, selector("count"));
    for (let index = 0; index < count; index++) {
      const info = getAt(windows, selector("objectAtIndex:"), index);
      const value = (key: string) => getWithObject(info, selector("objectForKey:"), nsString(key));
      const integer = (key: string) => getInteger(value(key), selector("intValue"));
      if (integer("kCGWindowOwnerPID") !== pid || integer("kCGWindowLayer") !== NORMAL_WINDOW_LAYER) continue;
      if (id !== undefined && integer("kCGWindowNumber") !== id) continue;
      const title = value("kCGWindowName");
      // AppKit makes other windows for itself, which have no title.
      if (!title || getInteger(title, selector("length")) === 0) continue;
      return {
        id: integer("kCGWindowNumber"),
        title: new CString(get(title, selector("UTF8String")) as Pointer).toString(),
      };
    }
  });
}

/** The window's pixels as RGBA. Unlike the `screencapture` command, this can capture windows that are outside every display. */
export function pixelsOf({ id }: DesktopWindow, resolution = ONE_PIXEL_PER_POINT): { width: number; height: number; pixels: Buffer } {
  // CGRectNull, which means the bounds of the window.
  const image = coreGraphics.CGWindowListCreateImage(Infinity, Infinity, 0, 0, INCLUDING_WINDOW, id, IGNORE_SHADOW | resolution);
  if (!image) throw new Error("Could not capture the window. Does this terminal have the Screen Recording permission?");
  const width = Number(coreGraphics.CGImageGetWidth(image));
  const height = Number(coreGraphics.CGImageGetHeight(image));

  // Captures use the display's own colors, so draw them into an sRGB image.
  const pixels = Buffer.alloc(width * height * 4);
  const srgb = withAutoreleasePool(() => coreGraphics.CGColorSpaceCreateWithName(nsString("kCGColorSpaceSRGB")));
  const context = coreGraphics.CGBitmapContextCreate(pixels, width, height, 8, width * 4, srgb, RGBA);
  coreGraphics.CGColorSpaceRelease(srgb);
  if (!context) throw new Error("Could not make an image to read the window's colors from");
  coreGraphics.CGContextDrawImage(context, 0, 0, width, height, image);
  coreGraphics.CGContextRelease(context);
  coreGraphics.CGImageRelease(image);
  return { width, height, pixels };
}

export async function capture(window: DesktopWindow, contentHeight: number): Promise<Capture> {
  const { width, height, pixels } = pixelsOf(window);
  return {
    // The title bar is part of the capture, so measure from the bottom.
    colorAt: (x, y) => pixels.readUIntBE(((height - contentHeight + y) * width + x) * 4, 3),
  };
}

export function requestClose(pid: number): void {
  withAutoreleasePool(() => {
    const app = getForPid(getClass("NSRunningApplication"), selector("runningApplicationWithProcessIdentifier:"), pid);
    if (!app || !run(app, selector("terminate"))) throw new Error("Could not ask the app to quit");
  });
}
