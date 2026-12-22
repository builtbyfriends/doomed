import { CString, dlopen, type Pointer } from "bun:ffi";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cstring, getClass, loadFramework, message, selector, withAutoreleasePool } from "../../src/window/objc";
import type { Capture, DesktopWindow } from ".";

loadFramework("AppKit", "NSBeep");

const { symbols: coreGraphics } = dlopen("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics", {
  CGWindowListCopyWindowInfo: { args: ["u32", "u32"], returns: "ptr" },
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

export async function capture({ id }: DesktopWindow, contentHeight: number): Promise<Capture> {
  const png = join(tmpdir(), `window-${id}.png`);
  const bmp = join(tmpdir(), `window-${id}.bmp`);
  const captured = await Bun.$`screencapture -x -o -l${id} ${png}`.nothrow().quiet();
  if (captured.exitCode !== 0) {
    throw new Error(`Could not capture the window. Does this terminal have the Screen Recording permission? ${captured.stderr}`);
  }
  // Screenshots use the display's own colors, so convert them back to sRGB.
  const srgb = "/System/Library/ColorSync/Profiles/sRGB Profile.icc";
  await Bun.$`sips --matchTo ${srgb} -s format bmp ${png} --out ${bmp}`.quiet();

  const image = Buffer.from(await Bun.file(bmp).arrayBuffer());
  const start = image.readUInt32LE(10);
  const width = image.readInt32LE(18);
  const signedHeight = image.readInt32LE(22);
  const height = Math.abs(signedHeight);
  const bytesPerPixel = image.readUInt16LE(28) / 8;
  const stride = Math.ceil((width * bytesPerPixel) / 4) * 4;
  const scale = await backingScale(png);

  return {
    colorAt(x, y) {
      // The title bar is part of the capture, so measure from the bottom.
      const row = height - Math.round((contentHeight - y) * scale);
      const storedRow = signedHeight > 0 ? height - 1 - row : row;
      return image.readUIntLE(start + storedRow * stride + Math.round(x * scale) * bytesPerPixel, 3);
    },
  };
}

/** 2 on a Retina display, which screenshots record as 144 dots per inch. */
async function backingScale(png: string): Promise<number> {
  const output = await Bun.$`sips -g dpiWidth ${png}`.text();
  return Math.round(Number(output.match(/dpiWidth: ([\d.]+)/)?.[1] ?? 72) / 72);
}

export function requestClose(pid: number): void {
  withAutoreleasePool(() => {
    const app = getForPid(getClass("NSRunningApplication"), selector("runningApplicationWithProcessIdentifier:"), pid);
    if (!app || !run(app, selector("terminate"))) throw new Error("Could not ask the app to quit");
  });
}
