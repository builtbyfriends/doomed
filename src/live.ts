import { existsSync, watch } from "node:fs";
import { mkdir } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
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
  private stop: (() => void) | void;

  constructor(
    private version: AppVersion,
    private readonly context: AppContext,
  ) {
    this.stop = version.start(context);
  }

  /** Switches to another version, or goes back to the current one if it fails to start. */
  replace(next: AppVersion): void {
    this.stop?.();
    this.stop = undefined;
    try {
      this.stop = next.start(this.context);
      this.version = next;
    } catch (error) {
      this.stop = this.version.start(this.context);
      throw error;
    }
  }
}

/** Applies the update in `file` now, if there is one, and again whenever the file is replaced. */
export async function applyUpdates(app: LiveApp, file: string): Promise<void> {
  const path = resolve(file);
  let loads = 0;

  async function apply(): Promise<void> {
    if (!existsSync(path)) return;
    try {
      // Modules are cached by URL, so each load needs a new one.
      const next: AppVersion = await import(`${pathToFileURL(path)}?load=${++loads}`);
      app.replace(next);
    } catch (error) {
      console.error("The update failed, so the version before it keeps running.", error);
    }
  }

  // One at a time, so that an older update can't finish loading after a newer one.
  let queue = Promise.resolve();
  const enqueue = () => (queue = queue.then(apply));

  await mkdir(dirname(path), { recursive: true });
  watch(dirname(path), { persistent: false }, (_event, name) => {
    if (name === basename(path)) enqueue();
  });
  await enqueue();
}
