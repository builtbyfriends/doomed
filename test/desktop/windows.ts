import { dlopen, type Pointer } from "bun:ffi";
import type { Capture, DesktopWindow } from ".";

const { symbols: user32 } = dlopen("user32.dll", {
  FindWindowExW: { args: ["ptr", "ptr", "ptr", "ptr"], returns: "ptr" },
  GetWindowThreadProcessId: { args: ["ptr", "ptr"], returns: "u32" },
  IsWindowVisible: { args: ["ptr"], returns: "i32" },
  GetWindowTextW: { args: ["ptr", "ptr", "i32"], returns: "i32" },
  GetClassNameW: { args: ["ptr", "ptr", "i32"], returns: "i32" },
  GetClientRect: { args: ["ptr", "ptr"], returns: "i32" },
  GetDC: { args: ["ptr"], returns: "ptr" },
  ReleaseDC: { args: ["ptr", "ptr"], returns: "i32" },
  PrintWindow: { args: ["ptr", "ptr", "u32"], returns: "i32" },
  PostMessageW: { args: ["ptr", "u32", "u64", "i64"], returns: "i32" },
});
const { symbols: gdi32 } = dlopen("gdi32.dll", {
  CreateCompatibleDC: { args: ["ptr"], returns: "ptr" },
  CreateCompatibleBitmap: { args: ["ptr", "i32", "i32"], returns: "ptr" },
  SelectObject: { args: ["ptr", "ptr"], returns: "ptr" },
  GetDIBits: { args: ["ptr", "ptr", "u32", "u32", "ptr", "ptr", "u32"], returns: "i32" },
  DeleteObject: { args: ["ptr"], returns: "i32" },
  DeleteDC: { args: ["ptr"], returns: "i32" },
});

// Values from the Windows headers.
const PW_CLIENTONLY_RENDERFULLCONTENT = 1 | 2;
const WM_CLOSE = 0x0010;

function textOf(read: (buffer: Uint16Array, length: number) => number): string {
  const buffer = new Uint16Array(256);
  return String.fromCharCode(...buffer.subarray(0, read(buffer, buffer.length)));
}

export function findWindow(pid: number): DesktopWindow | undefined {
  const owner = new Uint32Array(1);
  let id: Pointer | null = null;
  while ((id = user32.FindWindowExW(null, id, null, null))) {
    user32.GetWindowThreadProcessId(id, owner);
    if (owner[0] !== pid || !user32.IsWindowVisible(id)) continue;
    const className = textOf((buffer, length) => user32.GetClassNameW(id, buffer, length));
    if (className === "ConsoleWindowClass") continue;
    return { id, title: textOf((buffer, length) => user32.GetWindowTextW(id, buffer, length)) };
  }
}

export async function capture({ id }: DesktopWindow): Promise<Capture> {
  const window = id as Pointer;
  const rect = new Int32Array(4);
  user32.GetClientRect(window, rect);
  const width = rect[2]!;
  const height = rect[3]!;

  const screen = user32.GetDC(null);
  const memory = gdi32.CreateCompatibleDC(screen);
  const bitmap = gdi32.CreateCompatibleBitmap(screen, width, height);
  const previous = gdi32.SelectObject(memory, bitmap);
  const printed = user32.PrintWindow(window, memory, PW_CLIENTONLY_RENDERFULLCONTENT);
  gdi32.SelectObject(memory, previous);

  // A BITMAPINFOHEADER for 32-bit rows, first row at the top.
  const header = Buffer.alloc(44);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(width, 4);
  header.writeInt32LE(-height, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  const pixels = new Uint32Array(width * height);
  const rows = gdi32.GetDIBits(memory, bitmap, 0, height, pixels, header, 0);

  gdi32.DeleteObject(bitmap);
  gdi32.DeleteDC(memory);
  user32.ReleaseDC(null, screen);
  if (!printed || rows !== height) throw new Error("Could not capture the window");
  return { colorAt: (x, y) => pixels[y * width + x]! & 0xffffff };
}

export function requestClose(_pid: number, { id }: DesktopWindow): void {
  user32.PostMessageW(id as Pointer, WM_CLOSE, 0n, 0n);
}
