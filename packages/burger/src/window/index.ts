/** Colors are 0xRRGGBB. Positions and sizes are logical pixels from the top left. */
export interface WindowOptions {
  title: string;
  width: number;
  height: number;
  background: number;
}

export interface Rectangle {
  x: number;
  y: number;
  width: number;
  height: number;
  color: number;
}

export interface AppWindow {
  /** Replaces everything in the window with these rectangles. Later ones cover earlier ones. */
  draw(rectangles: Rectangle[]): void;
  setTitle(title: string): void;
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

/** Opens the window. The framework supports one window per app so far. */
export async function openWindow(options: WindowOptions): Promise<AppWindow> {
  const platform = await loadPlatform();
  return platform.openWindow(options);
}
