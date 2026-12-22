// The process with the window. It stays open while updates replace the app's code.
import type { AppContext } from ".";
import { Updater, type UpdateOptions, type UpdateStep } from "./updater";
import { openWindow, type WindowOptions } from "./window";

export interface RuntimeOptions {
  /** The version of the app's code that this executable has. */
  version: number;
  app: string;
  window: WindowOptions;
  updates?: UpdateOptions;
  showUpdateSteps?: boolean;
}

const STEP_MS = 1_000;
const RESULT_MS = 3_000;
const STEP_TITLES: Record<UpdateStep, string> = {
  downloading: "Downloading update…",
  installing: "Installing update…",
  done: "Update done",
  failed: "Update failed",
};

/** Opens the window and runs the app until the window closes. The CLI generates the program that calls this. */
export async function runApp(options: RuntimeOptions): Promise<never> {
  const window = await openWindow(options.window);
  let title = options.window.title;
  let resetTitle: Timer | undefined;

  const updater = new Updater(options.app, options.version, options.updates, {
    onDraw: (rectangles: Parameters<AppContext["window"]["draw"]>[0]) => window.draw(rectangles),
    onTitle: (changed) => window.setTitle((title = changed)),
    // The app's code decided to end the app, or crashed.
    onExit: (code) => process.exit(code),
    onStep(step) {
      if (!options.showUpdateSteps) return;
      clearTimeout(resetTitle);
      window.setTitle(`${title} (${STEP_TITLES[step]})`);
      // Long enough to read.
      if (step === "downloading" || step === "installing") return Bun.sleep(STEP_MS);
      resetTitle = setTimeout(() => window.setTitle(title), RESULT_MS);
    },
  });
  await updater.start();
  await window.run();
  updater.close();
  process.exit();
}
