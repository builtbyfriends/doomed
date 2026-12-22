import type { AppVersion } from ".";
import { openWindow, type WindowOptions } from "./window";

/** Opens the window and runs the app until the window closes. */
export async function runApp(app: AppVersion, options: { window: WindowOptions }): Promise<never> {
  const window = await openWindow(options.window);
  app.start({ window, state: {} });
  await window.run();
  process.exit();
}
