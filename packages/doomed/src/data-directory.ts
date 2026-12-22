import { homedir } from "node:os";
import { join } from "node:path";

/** Where an app keeps its files on this computer. */
export function dataDirectory(app: string): string {
  switch (process.platform) {
    case "darwin":
      return join(homedir(), "Library", "Application Support", app);
    case "win32":
      return join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), app);
    default:
      return join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), app);
  }
}
