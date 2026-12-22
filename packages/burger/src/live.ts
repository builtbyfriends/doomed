import type { AppWindow } from "./window";

export interface AppContext {
  window: AppWindow;
  /** Kept from one version to the next, so it must only hold what a newer version can read. */
  state: Record<string, unknown>;
}

export interface AppVersion {
  /** Starts this version. The function it returns has to undo what it started, such as timers. */
  start(context: AppContext): (() => void) | void;
}

/** Runs one version of the app at a time, and swaps it for another without a restart. */
export class LiveApp {
  /** Whether a version was started. */
  running = false;
  private stop: (() => void) | void = undefined;

  constructor(private readonly context: AppContext) {}

  /** Stops the version that is running, if any, and starts this one. Throws if it can't start. */
  run(version: AppVersion): void {
    try {
      this.stop?.();
    } catch (error) {
      // A version that can't stop cleanly must not be able to block the update that fixes it.
      console.error("The version before this one didn't stop cleanly.", error);
    }
    this.stop = undefined;
    this.running = true;
    this.stop = version.start(this.context);
  }
}
