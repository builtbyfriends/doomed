/** Colors are 0xRRGGBB. Positions and sizes are logical pixels from the top left. */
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

export interface AppWindow {
  /** Draws the square, or moves and recolors it if it is already there. */
  drawSquare(square: Square): void;
  /** Handles window events until the window closes. JavaScript timers and I/O keep running. */
  run(): Promise<void>;
}

async function loadPlatform(): Promise<{ openWindow(options: WindowOptions): AppWindow }> {
  switch (process.platform) {
    case "darwin":
      return import("./macos");
    case "linux":
      return import("./linux");
    case "win32":
      return import("./windows");
    default:
      throw new Error(`Windows can't be opened on ${process.platform} yet`);
  }
}

/** Opens the window. The proof of concept supports one window per program. */
export async function openWindow(options: WindowOptions): Promise<AppWindow> {
  const platform = await loadPlatform();
  return platform.openWindow(options);
}
