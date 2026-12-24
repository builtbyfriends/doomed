// Looks at the app's window from outside the app, through the operating system.

export interface DesktopWindow {
  /** The operating system's own id. A window that is closed and reopened gets a new one. */
  id: number;
  title: string;
}

export interface Capture {
  /** The 0xRRGGBB color at a position in logical pixels from the top left of the content. */
  colorAt(x: number, y: number): number;
}

export interface Desktop {
  /** The open window of a process, or the one with this id. On macOS it may be behind other windows or on another Space. */
  findWindow(pid: number, id?: number): DesktopWindow | undefined;
  capture(window: DesktopWindow, contentHeight: number): Promise<Capture>;
  /** Asks the app to close, as the user would. */
  requestClose(pid: number, window: DesktopWindow): void;
}

async function load(): Promise<Desktop> {
  switch (process.platform) {
    case "darwin":
      return import("./macos");
    case "linux":
      return import("./linux");
    case "win32":
      return import("./windows");
    default:
      throw new Error(`No desktop to test on ${process.platform}`);
  }
}

export const desktop = await load();
