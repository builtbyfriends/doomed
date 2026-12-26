// The process with the window. It stays open while updates replace the app's code,
// keeping the native OS window and the SyncTransport (HTTP + live WebSocket/SSE) uninterrupted.
import { launch, type Launch } from "./launch";
import type { MacKeychainConfig, MacKeychainMode } from "@doomed/sync/keychain-macos";
import { createDesktopAuthStorage } from "@doomed/sync/storage/sqlite";
import { SyncTransport } from "@doomed/sync/transport";
import type { Fonts } from "@doomed/protocol/tokens";
import { Updater, type UpdateOptions, type UpdateStep } from ".";
import { openWindow, type AppWindow, type InputEvent, type SoundState, type WindowOptions } from "@doomed/window";
import { ShmHost } from "@doomed/window/shm";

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
  /** Explicit macOS Keychain storage policy (guaranteed prompt-free by default). */
  keychain?: MacKeychainMode | MacKeychainConfig;
}

const STEP_MS = 1_000;
const RESULT_MS = 3_000;
/** Enough for the app to draw again after the window opened with another size than it asked for. */
const RESIZE_MS = 50;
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
  /** What the app's code drew last while the window couldn't show it yet. */
  let early: Parameters<AppWindow["draw"]> | undefined;
  let animating = false;
  let trackingPointer = false;
  let showing = false;
  const syncTransport = new SyncTransport(
    (event) => updater.input({ type: "sync", event }),
    createDesktopAuthStorage(options.app, { keychain: options.keychain }),
  );
  const hasTestInput = process.env.DOOMED_TEST_INPUT === "1";
  let fonts: Fonts | undefined;
  let sounds: SoundState[] | undefined;
  let title = options.window.title;
  let resetTitle: Timer | undefined;
  const shm = ShmHost.create();

  const updater: Updater = new Updater(
    options.app,
    options.version,
    options.contract,
    options.updates,
    launched,
    {
      size: () => window?.size() ?? { width: options.window.width, height: options.window.height },
      onDraw: (shapes, page) => (window && showing ? window.draw(shapes, page) : void (early = [shapes, page])),
      onAnimate: (active) => {
        animating = active;
        window?.animate(active);
      },
      onTrackPointer: (active) => {
        trackingPointer = active;
        window?.trackPointer?.(active);
      },
      onCopy: (text) => window?.copy(text),
      onCursor: (cursor) => window?.setCursor?.(cursor),
      onOpenUrl: (url) => window?.openUrl?.(url),
      // Nobody would close the dialog in a test. The test sends a `files` event instead.
      onChooseFiles: (choice) => void (hasTestInput || window?.chooseFiles?.(choice)),
      onTakeFiles: (active) => window?.takeFiles?.(active),
      onSync: (command) => syncTransport.handle(command),
      onTitle: (changed) => {
        title = changed;
        window?.setTitle(title);
      },
      onFonts: (own) => {
        fonts = own;
        window?.setFonts?.(own);
      },
      onSounds: (playing) => {
        sounds = playing;
        window?.setSounds?.(playing);
      },
      // The app's code decided to end the app, or crashed.
      onExit: (code) => {
        syncTransport.close();
        process.exit(code);
      },
      onStep(step) {
        if (!options.showUpdateSteps) return;
        clearTimeout(resetTitle);
        window?.setTitle(`${title} (${STEP_TITLES[step]})`);
        // Long enough to read.
        if (step === "downloading" || step === "installing") return Bun.sleep(STEP_MS);
        resetTitle = setTimeout(() => window?.setTitle(title), RESULT_MS);
      },
    },
    shm?.info,
  );
  // At the same time, because macOS takes long to open a window, and the app's code takes long to draw the first time.
  const started = updater.start();
  window = await openWindow(options.window, (event) => updater.input({ type: "event", event }), () => updater.frame(), shm);
  window.setTitle(title);
  if (fonts) window.setFonts?.(fonts);
  if (sounds) window.setSounds?.(sounds);
  if (animating) window.animate(true);
  if (trackingPointer) window.trackPointer?.(true);
  const { width, height } = window.size();
  if (width !== options.window.width || height !== options.window.height) {
    updater.input({ type: "event", event: { type: "resize", width, height } });
    await started;
    await Bun.sleep(RESIZE_MS);
  }
  showing = true;
  if (early) window.draw(...early);
  await started;
  if (hasTestInput) void postEventsFromInput(window.post);
  await window.run();
  syncTransport.close();
  await updater.close();
  shm?.close();
  process.exit();
}

/** For tests, so that they don't move the real mouse: each line of the program's input is one click, key or other event. */
async function postEventsFromInput(post: (event: InputEvent) => void): Promise<void> {
  for await (const line of console) if (line) post(JSON.parse(line));
}
