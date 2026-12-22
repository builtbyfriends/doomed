import { LiveApp, type AppVersion } from "./live";
import { Updater, type UpdateOptions } from "./updater";
import { openWindow, type WindowOptions } from "./window";

export interface RuntimeOptions {
  window: WindowOptions;
  updates?: UpdateOptions;
}

/** Opens the window and runs the app until the window closes. The CLI generates the program that calls this. */
export async function runApp(app: AppVersion, options: RuntimeOptions): Promise<never> {
  const window = await openWindow(options.window);
  const live = new LiveApp({ window, state: {} });
  const updater = options.updates && new Updater(live, options.updates, app);

  if (updater) await updater.start();
  else live.run(app);
  await window.run();
  updater?.close();

  // The app may have left timers running, which would keep the program open without a window.
  process.exit();
}
