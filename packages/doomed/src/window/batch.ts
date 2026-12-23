// Shared zero-copy batch decoder and cross-platform key/input helpers for Windows and Linux window backends.
import type { BatchShape } from ".";
import type { ShmHost } from "./shm";

export interface DecodedBatch {
  kind: BatchShape["batch"];
  floats: Float32Array;
  uints: Uint32Array;
  stride: number;
  count: number;
  palette: readonly number[];
}

const STRIDES: Record<BatchShape["batch"], number> = {
  rects: 5,
  circles: 4,
  lines: 6,
};

/** Resolves a packed `BatchShape` (either inline `data` or zero-copy `shm`) into typed-array views. */
export function decodeBatch(shape: BatchShape, shm?: ShmHost): DecodedBatch | undefined {
  const bytes = shape.shm ? shm?.slice(shape.shm.offset, shape.shm.length) : shape.data;
  if (!bytes || shape.count <= 0) return undefined;
  const stride = STRIDES[shape.batch];
  const needed = shape.count * stride * 4;
  if (bytes.byteLength < needed) return undefined;
  const aligned = (bytes.byteOffset & 3) === 0 ? bytes : new Uint8Array(bytes);
  const floats = new Float32Array(aligned.buffer, aligned.byteOffset, shape.count * stride);
  const uints = new Uint32Array(aligned.buffer, aligned.byteOffset, shape.count * stride);
  return { kind: shape.batch, floats, uints, stride, count: shape.count, palette: shape.palette };
}

/** Extracts signed 16-bit `(x, y)` client coordinates from a Win32 `lParam`. */
export function win32Point(lParam: bigint): { x: number; y: number } {
  const rawX = Number(lParam & 0xffffn);
  const rawY = Number((lParam >> 16n) & 0xffffn);
  return {
    x: rawX >= 0x8000 ? rawX - 0x10000 : rawX,
    y: rawY >= 0x8000 ? rawY - 0x10000 : rawY,
  };
}

/** Extracts the signed wheel delta from a Win32 `WM_MOUSEWHEEL` `wParam`. */
export function win32WheelDelta(wParam: bigint): number {
  const raw = Number((wParam >> 16n) & 0xffffn);
  return raw >= 0x8000 ? raw - 0x10000 : raw;
}

/** Maps a Win32 virtual-key code (`VK_*`) to Doomed's web-standard key name. */
export const WIN32_KEYS: Record<number, string> = {
  0x08: "Backspace",
  0x09: "Tab",
  0x0d: "Enter",
  0x1b: "Escape",
  0x23: "End",
  0x24: "Home",
  0x25: "ArrowLeft",
  0x26: "ArrowUp",
  0x27: "ArrowRight",
  0x28: "ArrowDown",
  0x2e: "Delete",
};

/** Maps an X11 keysym (`XK_*`) to Doomed's web-standard key name. */
export const X11_KEYSYMS: Record<number, string> = {
  0xff08: "Backspace",
  0xff09: "Tab",
  0xfe20: "Tab", // ISO_Left_Tab (Shift+Tab)
  0xff0d: "Enter",
  0xff8d: "Enter", // KP_Enter
  0xff1b: "Escape",
  0xff50: "Home",
  0xff51: "ArrowLeft",
  0xff52: "ArrowUp",
  0xff53: "ArrowRight",
  0xff54: "ArrowDown",
  0xff57: "End",
  0xffff: "Delete",
};

/** Converts 0xRRGGBB to normalized `[r, g, b]` in `0..1`. */
export function rgbFloat(color: number): [r: number, g: number, b: number] {
  return [((color >> 16) & 0xff) / 255, ((color >> 8) & 0xff) / 255, (color & 0xff) / 255];
}
