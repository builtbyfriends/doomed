import { createPublicKey, type KeyObject } from "node:crypto";
import type { AppVersion, LiveApp } from "./live";
import { verifyRelease, type Release, type SignedRelease } from "./release";
import { UpdateStore, type Trials } from "./update-store";
import { listenForReleases } from "./update-stream";

/** Fixed when the app is built. */
export interface UpdateOptions {
  /** The id of the app. */
  app: string;
  /** The version that is part of the program. */
  version: number;
  server: string;
  /** Checks that updates come from whoever built this program. */
  publicKey: string;
}

export type UpdateStep = "downloading" | "installing" | "done" | "failed";

interface RunnableVersion {
  version: number;
  module: AppVersion;
  /** Missing for the version that is part of the program. */
  release?: SignedRelease;
}

// How long an update has to run without an error before the app relies on it.
const TRIAL_MS = 5_000;
const LOAD_TIMEOUT_MS = 10_000;

/** Runs the newest version that works, and replaces it as soon as the server pushes another. */
export class Updater {
  private readonly publicKey: KeyObject;
  private readonly store: UpdateStore;
  private readonly closing = new AbortController();
  private trials: Trials = {};
  private trialTimer: Timer | undefined;
  /** The version that is running, last, after the ones to go back to if it fails. */
  private versions: RunnableVersion[];
  // One at a time, so that an older update can't finish loading after a newer one.
  private queue = Promise.resolve();

  constructor(
    private readonly live: LiveApp,
    private readonly options: UpdateOptions,
    builtIn: AppVersion,
    /** Called at each step of an update. The next step waits for what it returns. */
    private readonly onStep: (step: UpdateStep) => Promise<void> | void = () => {},
  ) {
    this.publicKey = createPublicKey(options.publicKey);
    this.store = new UpdateStore(options.app);
    this.versions = [{ version: options.version, module: builtIn }];
  }

  async start(): Promise<void> {
    process.on("uncaughtException", (error) => this.handleError(error));
    process.on("unhandledRejection", (error) => this.handleError(error));

    // A trial that never ended means that the update took the whole app down.
    const { trying = 0, refused = 0 } = this.store.readTrials();
    this.trials = { refused: Math.max(trying, refused) };

    const saved = this.store.readRelease();
    if (saved) await this.install(saved);
    // There may be no saved update, or it may not have loaded.
    if (!this.live.running) this.live.run(this.current.module);

    void listenForReleases(
      this.options.server,
      {
        currentVersion: () => this.newestSeen,
        onDownloadStart: () => this.enqueue(() => this.onStep("downloading")),
        onDownloadEnd: (release) =>
          this.enqueue(async () => {
            await this.onStep("installing");
            await this.onStep((await this.install(release)) ? "done" : "failed");
          }),
        onDownloadLost: () => this.enqueue(() => this.onStep("failed")),
      },
      this.closing.signal,
    );
  }

  private enqueue(task: () => Promise<void> | void): void {
    this.queue = this.queue.then(task);
  }

  /** Call this when the app closes, so that closing it during a trial doesn't count as a crash. */
  close(): void {
    this.closing.abort();
    clearTimeout(this.trialTimer);
    if (this.trials.trying) this.setTrials({ refused: this.trials.refused });
  }

  private get current(): RunnableVersion {
    return this.versions.at(-1)!;
  }

  /** Nothing up to this version is worth downloading. */
  private get newestSeen(): number {
    return Math.max(this.current.version, this.trials.refused ?? 0);
  }

  private setTrials(trials: Trials): void {
    this.trials = trials;
    this.store.writeTrials(trials);
  }

  /** Returns whether the release is running now. */
  private async install(signed: SignedRelease): Promise<boolean> {
    let release: Release;
    try {
      release = verifyRelease(signed, this.options.app, this.publicKey);
    } catch (error) {
      console.error("Ignored an update.", error);
      return false;
    }
    // Otherwise anyone who controls the server could bring back an old version by sending it again.
    const { version, code } = release;
    if (version <= this.newestSeen) return false;

    this.setTrials({ ...this.trials, trying: version });
    let module: AppVersion;
    try {
      module = await load(code);
    } catch (error) {
      console.error(`Update ${version} could not be loaded.`, error);
      this.setTrials({ refused: version });
      return false;
    }
    this.versions.push({ version, module, release: signed });
    this.runCurrent();
    return this.current.version === version;
  }

  private runCurrent(): void {
    clearTimeout(this.trialTimer);
    try {
      this.live.run(this.current.module);
    } catch (error) {
      this.handleError(error);
      return;
    }
    if (this.versions.length > 1) this.trialTimer = setTimeout(() => this.endTrial(), TRIAL_MS);
  }

  /** The current version works, so the next launch can start with it. */
  private endTrial(): void {
    this.versions = [this.current];
    if (this.current.release) this.store.writeRelease(this.current.release);
    this.setTrials({ refused: this.trials.refused });
  }

  /** Goes back to the version before, if the one that is running is still on trial. */
  private handleError(error: unknown): void {
    if (this.versions.length === 1) {
      console.error("The app had an error.", error);
      return;
    }
    const failed = this.versions.pop()!;
    console.error(`Update ${failed.version} failed, so the version before it is back.`, error);
    this.setTrials({
      refused: Math.max(failed.version, this.trials.refused ?? 0),
      trying: this.current.release && this.current.version,
    });
    this.runCurrent();
  }
}

/** Runs the code from memory, so that what runs is exactly what was verified. */
async function load(code: string): Promise<AppVersion> {
  const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  const timeout = Promise.withResolvers<never>();
  const timer = setTimeout(() => timeout.reject(new Error("It took too long to load")), LOAD_TIMEOUT_MS);
  try {
    const module: Partial<AppVersion> = await Promise.race([import(url), timeout.promise]);
    if (typeof module.start !== "function") throw new Error("It doesn't export a start function");
    return module as AppVersion;
  } finally {
    clearTimeout(timer);
    URL.revokeObjectURL(url);
  }
}
