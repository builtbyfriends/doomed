import { dlopen, JSCallback, ptr, type Pointer } from "bun:ffi";
import { isBox, type AppWindow, type Box, type InputEvent, type WindowOptions } from ".";
import { Viewport } from "./viewport";

const { symbols: kernel32 } = dlopen("kernel32.dll", {
  GetModuleHandleW: { args: ["ptr"], returns: "ptr" },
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
  SetWindowTextW: { args: ["ptr", "ptr"], returns: "i32" },
  ShowWindow: { args: ["ptr", "i32"], returns: "i32" },
  DestroyWindow: { args: ["ptr"], returns: "i32" },
  PeekMessageW: { args: ["ptr", "ptr", "u32", "u32", "u32"], returns: "i32" },
  TranslateMessage: { args: ["ptr"], returns: "i32" },
  DispatchMessageW: { args: ["ptr"], returns: "i64" },
  InvalidateRect: { args: ["ptr", "ptr", "i32"], returns: "i32" },
  BeginPaint: { args: ["ptr", "ptr"], returns: "ptr" },
  EndPaint: { args: ["ptr", "ptr"], returns: "i32" },
  FillRect: { args: ["ptr", "ptr", "ptr"], returns: "i32" },
});
const { symbols: gdi32 } = dlopen("gdi32.dll", {
  CreateSolidBrush: { args: ["u32"], returns: "ptr" },
  DeleteObject: { args: ["ptr"], returns: "i32" },
});

// Values from the Windows headers.
const WS_OVERLAPPEDWINDOW = 0x00cf0000;
const CW_USEDEFAULT = -0x80000000;
const SW_SHOW = 5;
const PM_REMOVE = 1;
const WM_PAINT = 0x000f;
const WM_CLOSE = 0x0010;
const IDC_ARROW = 32512 as Pointer;
const WNDCLASSEXW_BYTES = 80;
const PAINTSTRUCT_BYTES = 72;
const MSG_BYTES = 48;

const FRAME_MS = 1000 / 60;

const wideString = (text: string) => Buffer.from(`${text}\0`, "utf16le");

/** Windows stores colors as 0xBBGGRR. */
const createBrush = (rgb: number): Pointer | bigint =>
  gdi32.CreateSolidBrush(((rgb & 0xff) << 16) | (rgb & 0xff00) | (rgb >> 16))!;

export function openWindow(options: WindowOptions, onEvent: (event: InputEvent) => void, onFrame?: () => void): AppWindow {
  let open = true;
  let animating = false;
  const viewport = new Viewport(onEvent);
  let current: Box[] = [];

  function paint(window: Pointer): void {
    const paintInfo = Buffer.alloc(PAINTSTRUCT_BYTES);
    const context = user32.BeginPaint(window, paintInfo);
    for (const { x, y, width, height, color } of current) {
      const brush = createBrush(color);
      user32.FillRect(context, new Int32Array([x, y, x + width, y + height]), brush);
      gdi32.DeleteObject(brush);
    }
    user32.EndPaint(window, paintInfo);
  }

  const windowProcedure = new JSCallback(
    (window: Pointer, type: number, wParam: bigint, lParam: bigint) => {
      if (type === WM_PAINT) {
        paint(window);
        return 0n;
      }
      if (type === WM_CLOSE) {
        open = false;
        return 0n;
      }
      return user32.DefWindowProcW(window, type, wParam, lParam);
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
  writePointer(windowProcedure.ptr, 8);
  writePointer(instance, 24);
  writePointer(user32.LoadCursorW(null, IDC_ARROW), 40);
  writePointer(createBrush(options.background.light), 48);
  writePointer(classPointer, 64);
  if (!user32.RegisterClassExW(windowClass)) throw new Error("Could not register the window class");

  // The size that Windows takes includes the title bar and borders.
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
  user32.ShowWindow(window, SW_SHOW);

  function handlePendingEvents(): void {
    const message = Buffer.alloc(MSG_BYTES);
    while (user32.PeekMessageW(message, null, 0, 0, PM_REMOVE)) {
      user32.TranslateMessage(message);
      user32.DispatchMessageW(message);
    }
  }

  return {
    draw(shapes, page) {
      viewport.draw(shapes, page, options.height);
      current = viewport.shapes(options.height).filter(isBox);
      user32.InvalidateRect(window, null, 1);
    },

    animate(active) {
      animating = active;
    },

    setTitle(title) {
      user32.SetWindowTextW(window, wideString(title));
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
      user32.DestroyWindow(window);
      windowProcedure.close();
    },
  };
}
