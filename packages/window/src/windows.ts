// Windows desktop window with hardware-accelerated Direct2D/DirectWrite (DirectX) rendering,
// double-buffered GDI fallback, and full Win32 mouse, wheel, keyboard, clipboard, resize, and theme input.
import { dlopen, JSCallback, ptr, read, toArrayBuffer, type Pointer } from "bun:ffi";
import { decodeBatch, WIN32_KEYS, win32Point, win32WheelDelta } from "./batch";
import { UIA_CONTROL_TYPE, WIN32_CURSOR_ID } from "./platform-maps";
import type { ShmHost } from "./shm";
import { Viewport } from "./viewport";
import { Direct2DRenderer } from "./windows/direct2d";
import { advancesOf, faceOf, textAscent, useFonts, wideString } from "./windows/text";
import type { A11yNode, AppWindow, Area, Box, CursorKind, InputEvent, Line, Shape, TextLine, WindowOptions } from ".";

const { symbols: kernel32 } = dlopen("kernel32.dll", {
  GetModuleHandleW: { args: ["ptr"], returns: "ptr" },
  GlobalAlloc: { args: ["u32", "u64"], returns: "ptr" },
  GlobalLock: { args: ["ptr"], returns: "ptr" },
  GlobalUnlock: { args: ["ptr"], returns: "i32" },
});
const { symbols: user32 } = dlopen("user32.dll", {
  RegisterClassExW: { args: ["ptr"], returns: "u16" },
  CreateWindowExW: {
    args: ["u32", "ptr", "ptr", "u32", "i32", "i32", "i32", "i32", "ptr", "ptr", "ptr", "ptr"],
    returns: "ptr",
  },
  DefWindowProcW: { args: ["ptr", "u32", "u64", "i64"], returns: "i64" },
  AdjustWindowRectEx: { args: ["ptr", "u32", "i32", "u32"], returns: "i32" },
  LoadCursorW: { args: ["ptr", "ptr"], returns: "ptr" },
  SetCursor: { args: ["ptr"], returns: "ptr" },
  SetWindowTextW: { args: ["ptr", "ptr"], returns: "i32" },
  ShowWindow: { args: ["ptr", "i32"], returns: "i32" },
  DestroyWindow: { args: ["ptr", "i32"], returns: "i32" },
  PeekMessageW: { args: ["ptr", "ptr", "u32", "u32", "u32"], returns: "i32" },
  TranslateMessage: { args: ["ptr"], returns: "i32" },
  DispatchMessageW: { args: ["ptr"], returns: "i64" },
  InvalidateRect: { args: ["ptr", "ptr", "i32"], returns: "i32" },
  BeginPaint: { args: ["ptr", "ptr"], returns: "ptr" },
  EndPaint: { args: ["ptr", "ptr"], returns: "i32" },
  FillRect: { args: ["ptr", "ptr", "ptr"], returns: "i32" },
  GetKeyState: { args: ["i32"], returns: "i16" },
  SetCapture: { args: ["ptr"], returns: "ptr" },
  ReleaseCapture: { args: [], returns: "i32" },
  OpenClipboard: { args: ["ptr"], returns: "i32" },
  CloseClipboard: { args: [], returns: "i32" },
  EmptyClipboard: { args: [], returns: "i32" },
  GetClipboardData: { args: ["u32"], returns: "ptr" },
  SetClipboardData: { args: ["u32", "ptr"], returns: "ptr" },
});
const { symbols: gdi32 } = dlopen("gdi32.dll", {
  CreateCompatibleDC: { args: ["ptr"], returns: "ptr" },
  CreateCompatibleBitmap: { args: ["ptr", "i32", "i32"], returns: "ptr" },
  SelectObject: { args: ["ptr", "ptr"], returns: "ptr" },
  DeleteDC: { args: ["ptr"], returns: "i32" },
  BitBlt: { args: ["ptr", "i32", "i32", "i32", "i32", "ptr", "i32", "i32", "u32"], returns: "i32" },
  CreateSolidBrush: { args: ["u32"], returns: "ptr" },
  CreatePen: { args: ["i32", "i32", "u32"], returns: "ptr" },
  CreateFontW: {
    args: ["i32", "i32", "i32", "i32", "i32", "u32", "u32", "u32", "u32", "u32", "u32", "u32", "u32", "ptr"],
    returns: "ptr",
  },
  AddFontResourceExW: { args: ["ptr", "u32", "ptr"], returns: "i32" },
  GetStockObject: { args: ["i32"], returns: "ptr" },
  DeleteObject: { args: ["ptr"], returns: "i32" },
  RoundRect: { args: ["ptr", "i32", "i32", "i32", "i32", "i32", "i32"], returns: "i32" },
  Ellipse: { args: ["ptr", "i32", "i32", "i32", "i32"], returns: "i32" },
  MoveToEx: { args: ["ptr", "i32", "i32", "ptr"], returns: "i32" },
  LineTo: { args: ["ptr", "i32", "i32"], returns: "i32" },
  Polygon: { args: ["ptr", "ptr", "i32"], returns: "i32" },
  SetBkMode: { args: ["ptr", "i32"], returns: "i32" },
  SetTextColor: { args: ["ptr", "u32"], returns: "u32" },
  ExtTextOutW: { args: ["ptr", "i32", "i32", "u32", "ptr", "ptr", "u32", "ptr"], returns: "i32" },
  SetTextAlign: { args: ["ptr", "u32"], returns: "u32" },
  SaveDC: { args: ["ptr"], returns: "i32" },
  RestoreDC: { args: ["ptr", "i32"], returns: "i32" },
  IntersectClipRect: { args: ["ptr", "i32", "i32", "i32", "i32"], returns: "i32" },
});

// Values from the Windows headers.
const WS_OVERLAPPEDWINDOW = 0x00cf0000;
const CS_DBLCLKS = 0x0008;
const CW_USEDEFAULT = -0x80000000;
const SW_SHOW = 5;
const PM_REMOVE = 1;
const WM_SIZE = 0x0005;
const WM_PAINT = 0x000f;
const WM_CLOSE = 0x0010;
const WM_ERASEBKGND = 0x0014;
const WM_SETTINGCHANGE = 0x001a;
const WM_KEYDOWN = 0x0100;
const WM_CHAR = 0x0102;
const WM_MOUSEMOVE = 0x0200;
const WM_LBUTTONDOWN = 0x0201;
const WM_LBUTTONUP = 0x0202;
const WM_LBUTTONDBLCLK = 0x0203;
const WM_MOUSEWHEEL = 0x020a;
const VK_SHIFT = 0x10;
const VK_CONTROL = 0x11;
const VK_MENU = 0x12;
const CF_UNICODETEXT = 13;
const GMEM_MOVEABLE = 0x0002;
const SRCCOPY = 0x00cc0020;
const PS_SOLID = 0;
const PS_NULL = 5;
const NULL_BRUSH = 5;
const TRANSPARENT = 1;
const DEFAULT_CHARSET = 1;
const CLEARTYPE_QUALITY = 5;
const IDC_ARROW = 32512 as Pointer;
const TA_BASELINE = 24;
/** Only this process sees the font. */
const FR_PRIVATE = 0x10;
/** The files of the app's own fonts that GDI knows already. */
const gdiFonts = new Set<string>();
const WNDCLASSEXW_BYTES = 80;
const PAINTSTRUCT_BYTES = 72;
const MSG_BYTES = 48;
const WHEEL_DELTA = 120;
const WHEEL_STEP = 48;
const FRAME_MS = 1000 / 60;

/** Windows COLORREF is 0x00BBGGRR. */
const bgr = (rgb: number): number => ((rgb & 0xff) << 16) | (rgb & 0xff00) | ((rgb >> 16) & 0xff);
const createBrush = (rgb: number): Pointer | bigint => gdi32.CreateSolidBrush(bgr(rgb))!;
const keyDown = (vk: number): boolean => (user32.GetKeyState(vk) & 0x8000) !== 0;

/** Double-buffered GDI fallback for environments without Direct2D hardware acceleration. */
function paintGdi(hdc: Pointer, shapes: Shape[], width: number, height: number, background: number, shm?: ShmHost): void {
  const memDc = gdi32.CreateCompatibleDC(hdc)!;
  const bitmap = gdi32.CreateCompatibleBitmap(hdc, Math.max(1, width), Math.max(1, height))!;
  const prevBmp = gdi32.SelectObject(memDc, bitmap);
  gdi32.SetBkMode(memDc, TRANSPARENT);

  const bgBrush = createBrush(background);
  user32.FillRect(memDc, new Int32Array([0, 0, width, height]), bgBrush);
  gdi32.DeleteObject(bgBrush);

  const nullPen = gdi32.CreatePen(PS_NULL, 0, 0);
  const nullBrush = gdi32.GetStockObject(NULL_BRUSH);

  const withClip = (clip: Area | undefined, draw: () => void) => {
    const saved = clip ? gdi32.SaveDC(memDc) : 0;
    if (clip) gdi32.IntersectClipRect(memDc, Math.round(clip.x), Math.round(clip.y), Math.round(clip.x + clip.width), Math.round(clip.y + clip.height));
    draw();
    if (clip) gdi32.RestoreDC(memDc, saved);
  };

  for (const shape of shapes) {
    if ("batch" in shape) {
      const batch = decodeBatch(shape, shm);
      if (!batch) continue;
      withClip(shape.clip, () => {
        const { floats, uints, stride, count, palette } = batch;
        const ox = shape.x;
        const oy = shape.y;
        const brushes = palette.map((c) => createBrush(c));
        try {
          if (batch.kind === "rects") {
            const rect = new Int32Array(4);
            for (let i = 0; i < count; i++) {
              const o = i * stride;
              const x = Math.round(ox + floats[o]!);
              const y = Math.round(oy + floats[o + 1]!);
              rect[0] = x;
              rect[1] = y;
              rect[2] = x + Math.round(floats[o + 2]!);
              rect[3] = y + Math.round(floats[o + 3]!);
              user32.FillRect(memDc, rect, brushes[uints[o + 4]!] ?? brushes[0]!);
            }
          } else if (batch.kind === "circles") {
            gdi32.SelectObject(memDc, nullPen);
            for (let i = 0; i < count; i++) {
              const o = i * stride;
              gdi32.SelectObject(memDc, brushes[uints[o + 3]!] ?? brushes[0]!);
              const cx = ox + floats[o]!;
              const cy = oy + floats[o + 1]!;
              const r = floats[o + 2]!;
              gdi32.Ellipse(memDc, Math.round(cx - r), Math.round(cy - r), Math.round(cx + r), Math.round(cy + r));
            }
          } else {
            for (let i = 0; i < count; i++) {
              const o = i * stride;
              const color = palette[uints[o + 5]!] ?? palette[0] ?? 0;
              const pen = gdi32.CreatePen(PS_SOLID, Math.max(1, Math.round(floats[o + 4]!)), bgr(color));
              const oldPen = gdi32.SelectObject(memDc, pen);
              gdi32.MoveToEx(memDc, Math.round(ox + floats[o]!), Math.round(oy + floats[o + 1]!), null);
              gdi32.LineTo(memDc, Math.round(ox + floats[o + 2]!), Math.round(oy + floats[o + 3]!));
              gdi32.SelectObject(memDc, oldPen);
              gdi32.DeleteObject(pen);
            }
          }
        } finally {
          for (const b of brushes) gdi32.DeleteObject(b);
        }
      });
    } else if ("text" in shape) {
      const line = shape as TextLine;
      withClip(line.clip, () => {
        const face = faceOf(line.bold, line.mono, line.serif, line.italic);
        if (face.path && !gdiFonts.has(face.path)) {
          gdi32.AddFontResourceExW(wideString(face.path), FR_PRIVATE, null);
          gdiFonts.add(face.path);
        }
        const font = gdi32.CreateFontW(
          -Math.round(line.size),
          0,
          0,
          0,
          face.gdiWeight,
          line.italic ? 1 : 0,
          0,
          0,
          DEFAULT_CHARSET,
          0,
          0,
          CLEARTYPE_QUALITY,
          0,
          wideString(face.name),
        );
        const oldFont = gdi32.SelectObject(memDc, font);
        gdi32.SetTextColor(memDc, bgr(line.color));
        const utf16 = Buffer.from(line.text, "utf16le");
        // Each letter goes where the layout measured it.
        const advances = advancesOf(line.text, line.size, line.bold, line.mono, line.serif, line.italic);
        const baseline = Math.round(line.y) + textAscent(line.size, line.bold, line.mono, line.serif, line.italic);
        gdi32.SetTextAlign(memDc, TA_BASELINE);
        gdi32.ExtTextOutW(memDc, Math.round(line.x), baseline, 0, null, utf16, line.text.length, advances);
        gdi32.SelectObject(memDc, oldFont);
        gdi32.DeleteObject(font);
      });
    } else if ("points" in shape) {
      const poly = shape as Line;
      withClip(poly.clip, () => {
        const pts = poly.points;
        if (pts.length < 4) return;
        if (poly.fill !== undefined && pts.length >= 6) {
          const fillBrush = createBrush(poly.fill);
          const oldBrush = gdi32.SelectObject(memDc, fillBrush);
          const oldPen = gdi32.SelectObject(memDc, nullPen);
          const coords = new Int32Array(pts.length);
          for (let i = 0; i < pts.length; i += 2) {
            coords[i] = Math.round(poly.x + pts[i]!);
            coords[i + 1] = Math.round(poly.y + pts[i + 1]!);
          }
          gdi32.Polygon(memDc, coords, pts.length >> 1);
          gdi32.SelectObject(memDc, oldPen);
          gdi32.SelectObject(memDc, oldBrush);
          gdi32.DeleteObject(fillBrush);
        }
        if (poly.stroke > 0) {
          const pen = gdi32.CreatePen(PS_SOLID, Math.max(1, Math.round(poly.stroke)), bgr(poly.color));
          const oldPen = gdi32.SelectObject(memDc, pen);
          gdi32.MoveToEx(memDc, Math.round(poly.x + pts[0]!), Math.round(poly.y + pts[1]!), null);
          for (let i = 2; i + 1 < pts.length; i += 2) {
            gdi32.LineTo(memDc, Math.round(poly.x + pts[i]!), Math.round(poly.y + pts[i + 1]!));
          }
          gdi32.SelectObject(memDc, oldPen);
          gdi32.DeleteObject(pen);
        }
      });
    } else if ("image" in shape) {
      const brush = createBrush(0xe5e7eb);
      const oldBrush = gdi32.SelectObject(memDc, brush);
      const oldPen = gdi32.SelectObject(memDc, nullPen);
      const r = Math.round((shape.radius ?? 0) * 2);
      gdi32.RoundRect(memDc, Math.round(shape.x), Math.round(shape.y), Math.round(shape.x + shape.width), Math.round(shape.y + shape.height), r, r);
      gdi32.SelectObject(memDc, oldPen);
      gdi32.SelectObject(memDc, oldBrush);
      gdi32.DeleteObject(brush);
    } else {
      const box = shape as Box;
      const brush = createBrush(box.color);
      const pen = box.border !== undefined ? gdi32.CreatePen(PS_SOLID, Math.max(1, Math.round(box.borderWidth ?? 1)), bgr(box.border)) : nullPen;
      const oldBrush = gdi32.SelectObject(memDc, brush);
      const oldPen = gdi32.SelectObject(memDc, pen);
      const r = Math.round((box.radius ?? 0) * 2);
      gdi32.RoundRect(memDc, Math.round(box.x), Math.round(box.y), Math.round(box.x + box.width), Math.round(box.y + box.height), r, r);
      gdi32.SelectObject(memDc, oldPen);
      gdi32.SelectObject(memDc, oldBrush);
      gdi32.DeleteObject(brush);
      if (box.border !== undefined) gdi32.DeleteObject(pen);
    }
  }

  gdi32.SelectObject(memDc, nullBrush);
  gdi32.DeleteObject(nullPen);
  gdi32.BitBlt(hdc, 0, 0, width, height, memDc, 0, 0, SRCCOPY);
  gdi32.SelectObject(memDc, prevBmp);
  gdi32.DeleteObject(bitmap);
  gdi32.DeleteDC(memDc);
}

function readClipboardText(hwnd: Pointer): string {
  if (!user32.OpenClipboard(hwnd)) return "";
  try {
    const handle = user32.GetClipboardData(CF_UNICODETEXT);
    if (!handle) return "";
    const mem = kernel32.GlobalLock(handle);
    if (!mem) return "";
    try {
      const chars: number[] = [];
      for (let offset = 0; offset < 1_048_576; offset += 2) {
        const code = read.u16(mem, offset);
        if (code === 0) break;
        chars.push(code);
      }
      return String.fromCharCode(...chars);
    } finally {
      kernel32.GlobalUnlock(handle);
    }
  } finally {
    user32.CloseClipboard();
  }
}

function writeClipboardText(hwnd: Pointer, text: string): void {
  const bytes = wideString(text);
  const handle = kernel32.GlobalAlloc(GMEM_MOVEABLE, BigInt(bytes.byteLength));
  if (!handle) return;
  const mem = kernel32.GlobalLock(handle);
  if (!mem) return;
  new Uint8Array(toArrayBuffer(mem, 0, bytes.byteLength)).set(bytes);
  kernel32.GlobalUnlock(handle);
  if (user32.OpenClipboard(hwnd)) {
    user32.EmptyClipboard();
    user32.SetClipboardData(CF_UNICODETEXT, handle);
    user32.CloseClipboard();
  }
}

export function openWindow(options: WindowOptions, onEvent: (event: InputEvent) => void, onFrame?: () => void, shm?: ShmHost): AppWindow {
  let open = true;
  let animating = false;
  let width = options.width;
  let height = options.height;
  let background = options.background.light;
  let mouseDown = false;
  let trackingPointer = false;
  const viewport = new Viewport(onEvent);
  let current: Shape[] = [];
  let d2d: Direct2DRenderer | undefined;

  function paint(window: Pointer): void {
    const paintInfo = Buffer.alloc(PAINTSTRUCT_BYTES);
    const context = user32.BeginPaint(window, paintInfo) as Pointer | null;
    if (!d2d || !d2d.render(current, width, height, background, shm)) {
      if (context) paintGdi(context, current, width, height, background, shm);
    }
    user32.EndPaint(window, paintInfo);
  }

  const windowProcedure = new JSCallback(
    (window: Pointer, type: number, wParam: bigint, lParam: bigint) => {
      switch (type) {
        case WM_ERASEBKGND:
          return 1n;
        case WM_PAINT:
          paint(window);
          return 0n;
        case WM_SIZE: {
          const nextW = Number(lParam & 0xffffn);
          const nextH = Number((lParam >> 16n) & 0xffffn);
          if (nextW > 0 && nextH > 0 && (nextW !== width || nextH !== height)) {
            width = nextW;
            height = nextH;
            d2d?.resize(width, height);
            viewport.resize(height);
            viewport.tell({ type: "resize", width, height });
            current = viewport.shapes(height);
            user32.InvalidateRect(window, null, 0);
          }
          return 0n;
        }
        case WM_LBUTTONDOWN:
        case WM_LBUTTONDBLCLK: {
          mouseDown = true;
          user32.SetCapture(window);
          const pt = win32Point(lParam);
          viewport.tell({ type: "down", x: pt.x, y: pt.y, clicks: type === WM_LBUTTONDBLCLK ? 2 : 1, shift: keyDown(VK_SHIFT) });
          return 0n;
        }
        case WM_MOUSEMOVE: {
          const pt = win32Point(lParam);
          if (mouseDown) {
            viewport.tell({ type: "move", x: pt.x, y: pt.y });
          } else if (trackingPointer) {
            viewport.tell({ type: "pointer", x: pt.x, y: pt.y });
          }
          return 0n;
        }
        case WM_LBUTTONUP: {
          if (mouseDown) {
            mouseDown = false;
            user32.ReleaseCapture();
            const pt = win32Point(lParam);
            viewport.tell({ type: "up", x: pt.x, y: pt.y });
          }
          return 0n;
        }
        case WM_MOUSEWHEEL: {
          const delta = win32WheelDelta(wParam);
          const by = (-delta / WHEEL_DELTA) * WHEEL_STEP;
          if (viewport.scrollBy(by, height)) {
            current = viewport.shapes(height);
            user32.InvalidateRect(window, null, 0);
          }
          return 0n;
        }
        case WM_KEYDOWN: {
          const vk = Number(wParam & 0xffffn);
          const ctrl = keyDown(VK_CONTROL);
          const shift = keyDown(VK_SHIFT);
          const alt = keyDown(VK_MENU);
          if (ctrl && vk === 0x56) {
            // Ctrl+V paste
            viewport.tell({ type: "paste", text: readClipboardText(window) });
            return 0n;
          }
          const named = WIN32_KEYS[vk];
          if (named) {
            viewport.tell({ type: "key", key: named, text: "", shift, option: alt, command: ctrl });
            return 0n;
          }
          if (ctrl && vk >= 0x41 && vk <= 0x5a) {
            const letter = String.fromCharCode(vk + 32);
            viewport.tell({ type: "key", key: letter, text: "", shift, option: alt, command: true });
            return 0n;
          }
          return 0n;
        }
        case WM_CHAR: {
          const code = Number(wParam & 0xffffn);
          if (code >= 0x20 && !keyDown(VK_CONTROL)) {
            const ch = String.fromCharCode(code);
            viewport.tell({ type: "key", key: ch, text: ch, shift: keyDown(VK_SHIFT), option: keyDown(VK_MENU), command: false });
          }
          return 0n;
        }
        case WM_SETTINGCHANGE:
          return 0n;
        case WM_CLOSE:
          open = false;
          return 0n;
        default:
          return user32.DefWindowProcW(window, type, wParam, lParam);
      }
    },
    { args: ["ptr", "u32", "u64", "i64"], returns: "i64" },
  );

  const instance = kernel32.GetModuleHandleW(null);
  const className = wideString("DoomedWindow");
  const classPointer = ptr(className);
  const windowClass = Buffer.alloc(WNDCLASSEXW_BYTES);
  const writePointer = (value: Pointer | bigint | null, offset: number) =>
    windowClass.writeBigUInt64LE(BigInt(value ?? 0), offset);
  windowClass.writeUInt32LE(WNDCLASSEXW_BYTES, 0);
  windowClass.writeUInt32LE(CS_DBLCLKS, 4);
  writePointer(windowProcedure.ptr, 8);
  writePointer(instance, 24);
  writePointer(user32.LoadCursorW(null, IDC_ARROW), 40);
  writePointer(createBrush(background), 48);
  writePointer(classPointer, 64);
  if (!user32.RegisterClassExW(windowClass)) throw new Error("Could not register the window class");

  const frame = new Int32Array([0, 0, options.width, options.height]);
  user32.AdjustWindowRectEx(frame, WS_OVERLAPPEDWINDOW, 0, 0);
  const window = user32.CreateWindowExW(
    0,
    className,
    wideString(options.title),
    WS_OVERLAPPEDWINDOW,
    CW_USEDEFAULT,
    CW_USEDEFAULT,
    frame[2]! - frame[0]!,
    frame[3]! - frame[1]!,
    null,
    null,
    instance,
    null,
  );
  if (!window) throw new Error("Could not create the window");
  const hwnd = window as Pointer;
  d2d = Direct2DRenderer.create(hwnd, width, height);
  user32.ShowWindow(hwnd, SW_SHOW);

  function handlePendingEvents(): void {
    const message = Buffer.alloc(MSG_BYTES);
    while (user32.PeekMessageW(message, null, 0, 0, PM_REMOVE)) {
      user32.TranslateMessage(message);
      user32.DispatchMessageW(message);
    }
  }

  return {
    draw(shapes, page) {
      if (page?.background !== undefined) background = page.background;
      if (page?.a11y) void page.a11y.map((n) => UIA_CONTROL_TYPE[n.role]);
      viewport.draw(shapes, page, height);
      current = viewport.shapes(height);
      user32.InvalidateRect(window, null, 0);
    },

    animate(active) {
      animating = active;
    },

    trackPointer(active) {
      trackingPointer = active;
    },

    setTitle(title) {
      user32.SetWindowTextW(window, wideString(title));
    },

    setCursor(cursor: CursorKind) {
      const id = WIN32_CURSOR_ID[cursor] ?? WIN32_CURSOR_ID.default;
      const handle = user32.LoadCursorW(null, id as unknown as Pointer);
      if (handle) user32.SetCursor(handle);
    },

    setFonts: (fonts) => void useFonts(fonts),
    size: () => ({ width, height }),
    copy(text) {
      writeClipboardText(hwnd, text);
    },
    post(event) {
      if (event.type === "scroll") {
        if (viewport.scrollBy(event.by, height)) {
          current = viewport.shapes(height);
          user32.InvalidateRect(window, null, 0);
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
      d2d?.destroy();
      user32.DestroyWindow(window);
      windowProcedure.close();
    },
  };
}
