import { LiveApp, type AppVersion } from "./live";
import { Updater, type UpdateOptions, type UpdateStep } from "./updater";
import { openWindow, type AppWindow, type WindowOptions } from "./window";

export interface RuntimeOptions {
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

/** Shows the steps of an update in the title bar, each for long enough to read. */
function stepsInTitle(window: AppWindow, title: string): (step: UpdateStep) => Promise<void> | void {
  let reset: Timer | undefined;
  return (step) => {
    clearTimeout(reset);
    window.setTitle(`${title} (${STEP_TITLES[step]})`);
    if (step === "downloading" || step === "installing") return Bun.sleep(STEP_MS);
    reset = setTimeout(() => window.setTitle(title), RESULT_MS);
  };
}

/** Opens the window and runs the app until the window closes. The CLI generates the program that calls this. */
export async function runApp(app: AppVersion, options: RuntimeOptions): Promise<never> {
  const window = await openWindow(options.window);
  const live = new LiveApp({ window, state: {} });
  const onStep = options.showUpdateSteps ? stepsInTitle(window, options.window.title) : undefined;
  const updater = options.updates && new Updater(live, options.updates, app, onStep);

  if (updater) await updater.start();
  else live.run(app);
  await window.run();
  updater?.close();

  // The app may have left timers running, which would keep the program open without a window.
  process.exit();
}
