import { dlopen, ptr } from "bun:ffi";
// Embedded in the executable by `bun compile`, so the app ships as one file.
import nativePath from "../dist/square_native.lib" with { type: "file" };

const { symbols: native } = dlopen(nativePath, {
  window_open: { args: ["ptr", "f64", "f64", "u32"], returns: "bool" },
  window_set_square: { args: ["f64", "f64", "f64", "u32"], returns: "void" },
  window_pump: { args: [], returns: "bool" },
});

/** Colors are 0xRRGGBB. Positions and sizes are logical pixels. */
export interface WindowOptions {
  title: string;
  width: number;
  height: number;
  background: number;
}

export interface Square {
  x: number;
  y: number;
  size: number;
  color: number;
}

const FRAME_MS = 1000 / 60;

export function openWindow(options: WindowOptions) {
  const title = Buffer.from(`${options.title}\0`);
  if (!native.window_open(ptr(title), options.width, options.height, options.background)) {
    throw new Error("Could not open a native window");
  }

  return {
    drawSquare(square: Square): void {
      native.window_set_square(square.x, square.y, square.size, square.color);
    },

    /** Handles window events until the window closes. JavaScript timers and I/O keep running. */
    async run(): Promise<void> {
      while (native.window_pump()) await Bun.sleep(FRAME_MS);
    },
  };
}
