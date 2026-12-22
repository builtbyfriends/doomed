// The process with the window. It stays open while updates replace the app's code.
import { launch, type Launch } from "./launch";
import { Requests } from "./requests";
import { Updater, type UpdateOptions, type UpdateStep } from "./updater";
import { openWindow, type AppWindow, type InputEvent, type Shape, type WindowOptions } from "./window";

export interface RuntimeOptions {
  /** The version of the app's code that this executable has. */
  version: number;
  /**
   * Stands for everything that the window and the app's code have to agree on. If it is different in an update, that
   * waits for the next launch, when it opens its own window.
   */
  contract: string;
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
  const launched = launch(options.app, options.version, options.updates);
  try {
    return await openApp(options, launched);
  } catch (error) {
    if (!launched.onTrial) throw error;
    console.error("The window of an update failed.", error);
    return launched.goBack();
  }
}

async function openApp(options: RuntimeOptions, launched: Launch): Promise<never> {
  let window: AppWindow | undefined;
  /** What the app's code drew before there was a window. */
  let early: Shape[] | undefined;
  const requests = new Requests((id, reply) => updater.input({ type: "reply", id, reply }));
  let title = options.window.title;
  let resetTitle: Timer | undefined;

  const updater: Updater = new Updater(options.app, options.version, options.contract, options.updates, launched, {
    size: () => window?.size() ?? { width: options.window.width, height: options.window.height },
    onDraw: (shapes) => (window ? window.draw(shapes) : void (early = shapes)),
    onCopy: (text) => window?.copy(text),
    onRequest: (id, request) => requests.send(id, request),
    onTitle: (changed) => {
      title = changed;
      window?.setTitle(title);
    },
    // The app's code decided to end the app, or crashed.
    onExit: (code) => process.exit(code),
    onStep(step) {
      if (!options.showUpdateSteps) return;
      clearTimeout(resetTitle);
      window?.setTitle(`${title} (${STEP_TITLES[step]})`);
      // Long enough to read.
      if (step === "downloading" || step === "installing") return Bun.sleep(STEP_MS);
      resetTitle = setTimeout(() => window?.setTitle(title), RESULT_MS);
    },
  });
  // At the same time, because macOS takes long to open a window, and the app's code takes long to draw the first time.
  const started = updater.start();
  window = await openWindow(options.window, (event) => updater.input({ type: "event", event }));
  window.setTitle(title);
  if (early) window.draw(early);
  const { width, height } = window.size();
  if (width !== options.window.width || height !== options.window.height) updater.input({ type: "event", event: { type: "resize", width, height } });
  await started;
  if (process.env.DOOMED_HIDDEN === "1") void postEventsFromInput(window.post);
  await window.run();
  await updater.close();
  process.exit();
}

/** For tests: a hidden window gets no clicks or keys, so each line of the program's input is one event. */
async function postEventsFromInput(post: (event: InputEvent) => void): Promise<void> {
  for await (const line of console) if (line) post(JSON.parse(line));
}
