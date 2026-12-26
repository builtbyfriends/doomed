import { AppProcess, type AppProcessEvents } from "@doomed/window/app-process";
import { readCrashRecordingTail, reportCrashIncident, type IncidentStage } from "./incidents";
import { usable, type Launch } from "./launch";
import type { AppContext, Input } from "@doomed/window/messages";
import { rebuild } from "./rebuild";
import { TARGET, verifyRelease, type Release, type SignedRelease } from "./release";
import type { UpdateStore } from "./store";
import { listenForReleases } from "./stream";
import type { Size } from "@doomed/window";
import type { ShmInfo } from "@doomed/window/shm";

/** Fixed when the app is built. */
export interface UpdateOptions {
  server: string;
  /** Checks that updates come from whoever built this app. */
  publicKey: string;
  /** Optional update channel (`canary`, `lkgr`, `stable`). Defaults to `stable`. */
  channel?: string;
}

export type UpdateStep = "downloading" | "installing" | "done" | "failed";

export interface UpdaterEvents extends Pick<AppProcessEvents, "onDraw" | "onAnimate" | "onTrackPointer" | "onTitle" | "onFonts" | "onSounds" | "onCopy" | "onCursor" | "onOpenUrl" | "onChooseFiles" | "onTakeFiles" | "onSync"> {
  /** The size of the window now, or the one that it will open with. */
  size(): Size;
  /** The app's code ended by itself. */
  onExit(code: number): void;
  /** Called at each step of an update. The next step waits for what it returns. */
  onStep(step: UpdateStep): Promise<void> | void;
}

// How long an update has to run without an error before the app relies on it.
const TRIAL_MS = 5_000;

/** Runs the newest version of the app that works, and replaces it when the server sends another. */
export class Updater {
  private readonly store: UpdateStore;
  private readonly closing = new AbortController();
  private process: AppProcess | undefined;
  private running = 0;
  /** The newest version that was rebuilt. The next update applies to it, even if it doesn't work. */
  private newest: { version: number; release?: SignedRelease };
  /** What to go back to if the version that is running fails. */
  private trial: { fallback: number; state: AppContext["state"]; timer: Timer; refused: number } | undefined;
  /** Until this version proves itself as the whole app. */
  private opening: { passed: PromiseWithResolvers<void>; timer: Timer } | undefined;
  /** What happens while one version replaces another, for the new one. */
  private waiting: Input[] | undefined;
  // One at a time, so that nothing else happens halfway through replacing a version.
  private queue = Promise.resolve();

  constructor(
    private readonly app: string,
    /** The version of the executable that has the window. */
    private readonly own: number,
    /** See `RuntimeOptions`. */
    private readonly contract: string,
    private readonly options: UpdateOptions | undefined,
    private readonly launch: Launch,
    private readonly events: UpdaterEvents,
    private readonly shm?: ShmInfo,
  ) {
    this.store = launch.store;
    this.newest = { version: own };
  }

  /** The app's code already starts before the first `await`. */
  async start(): Promise<void> {
    this.newest = { version: this.savedVersion() ?? this.own };
    this.store.keepOnly([this.own]);
    if (this.launch.onTrial) this.opening = { passed: Promise.withResolvers(), timer: setTimeout(() => this.passOpening(), TRIAL_MS) };
    try {
      await this.run(this.newest.version, {});
    } catch (error) {
      if (this.opening) this.failOpening(error);
      // The app stays open, because an update may fix this.
      console.error("The app could not start.", error);
    }

    if (!this.options) return;
    void listenForReleases(
      this.options.server,
      {
        version: () => this.newest.version,
        onDownloadStart: () => this.enqueue(() => this.events.onStep("downloading")),
        onRelease: (release) => this.rebuild(release),
        onNewest: () => this.enqueue(() => this.update()),
      },
      this.closing.signal,
      this.options.channel,
    );
  }

  /** Gives the app's code the time to save its state. */
  async close(): Promise<void> {
    this.closing.abort();
    // Closing the app during a trial doesn't mean that the update failed.
    if (this.trial) this.endTrial(this.trial.refused);
    if (this.opening) this.store.save({ opening: undefined });
    clearTimeout(this.opening?.timer);
    await this.process?.stop();
  }

  /** Gives the version that is running something that happened, such as a click. */
  input(input: Input): void {
    if (this.waiting) this.waiting.push(input);
    else this.process?.input(input);
  }

  /** Tells the version that is running that the display refreshed. */
  frame(): void {
    if (!this.waiting) this.process?.frame();
  }

  private enqueue(task: () => Promise<void> | void): void {
    this.queue = this.queue.then(task).catch((error) => console.error("An update failed.", error));
  }

  /** The app code of an earlier update, if it is newer than the window and works with it. */
  private savedVersion(): number | undefined {
    const release = usable(this.store, this.store.get().release, this.app, this.launch.publicKey, this.own);
    return release?.contract === this.contract ? release.version : undefined;
  }

  private passOpening(): void {
    this.launch.pass();
    this.opening?.passed.resolve();
    this.opening = undefined;
    this.store.keepOnly([this.own, this.running, this.newest.version]);
  }

  private reportRollback(version: number, fallbackVersion: number | undefined, stage: IncidentStage, error: unknown): void {
    if (!this.options?.server) return;
    const recording = readCrashRecordingTail(this.app);
    void reportCrashIncident(this.options.server, {
      app: this.app,
      target: TARGET,
      version,
      fallbackVersion,
      channel: this.options.channel ?? "stable",
      reason: error instanceof Error ? (error.stack ?? error.message) : String(error),
      stage,
      timestamp: Date.now(),
      recording,
    });
  }

  private failOpening(error: unknown): never {
    console.error(`Version ${this.own} failed, so the version before it opens.`, error);
    this.reportRollback(this.own, undefined, "opening", error);
    this.process?.kill();
    this.launch.goBack();
  }

  private executable(version: number): string {
    return version === this.own ? process.execPath : this.store.executable(version);
  }

  /** Makes the executable of the next version, without running it. Throws if anything is wrong with it. */
  private async rebuild(signed: SignedRelease): Promise<void> {
    const release: Release = verifyRelease(signed, this.app, this.launch.publicKey!);
    if (release.target !== TARGET) throw new Error(`The update is for ${release.target}, not ${TARGET}`);
    // Otherwise whoever controls the server could bring back an old version.
    if ((release.from ?? this.newest.version) !== this.newest.version || release.version <= this.newest.version) {
      throw new Error(`The update leads from ${release.from ?? "any version"} to ${release.version}, but the app has ${this.newest.version}`);
    }
    await rebuild({
      release,
      content: signed.content,
      from: release.from === undefined ? undefined : this.executable(release.from),
      to: this.store.executable(release.version),
    });
    this.newest = { version: release.version, release: signed };
  }

  /** Replaces the version that is running with the newest one, if there is a newer one that hasn't failed. */
  private async update(): Promise<void> {
    const { version, release } = this.newest;
    const { refused = 0 } = this.store.get();
    if (!release || version <= Math.max(this.running, refused)) return;
    // Otherwise there would be two versions that can fail at the same time.
    await this.opening?.passed.promise;
    const { payload, signature } = release;
    if ((JSON.parse(payload) as Release).contract !== this.contract) {
      this.store.save({ next: { payload, signature } });
      return this.store.keepOnly([this.own, this.running, version]);
    }
    await this.events.onStep("installing");

    const previouslyRefused = this.trial?.refused ?? refused;
    // If the app doesn't get to change this, the update took it down, and it won't be started again.
    this.store.save({ refused: version });

    const previous = this.process;
    let state: AppContext["state"] = this.trial?.state ?? {};
    try {
      await this.run(version, async () => {
        this.events.onAnimate?.(false);
        state = (await previous?.stop()) ?? state;
        clearTimeout(this.trial?.timer);
        this.trial = {
          // An update that hasn't proved itself yet is nothing to go back to.
          fallback: this.trial?.fallback ?? this.running,
          state,
          refused: previouslyRefused,
          timer: setTimeout(() => this.passTrial(release), TRIAL_MS),
        };
        return state;
      });
      await this.events.onStep("done");
    } catch (error) {
      if (this.running !== version) {
        // It didn't even load, so the version before it is still running.
        this.process = previous;
        console.error(`Update ${version} could not be loaded.`, error);
        this.reportRollback(version, this.running, "load", error);
      } else if (this.trial) {
        await this.fallBack(error);
      }
      await this.events.onStep("failed");
    }
  }

  /** Starts a version. If `state` is a function, it loads the version first, so that the one before it runs until then. */
  private async run(version: number, state: AppContext["state"] | (() => Promise<AppContext["state"]>)): Promise<void> {
    const next = new AppProcess(this.executable(version), {
      onDraw: this.events.onDraw,
      onAnimate: this.events.onAnimate,
      onTrackPointer: this.events.onTrackPointer,
      onTitle: this.events.onTitle,
      onFonts: this.events.onFonts,
      onSounds: this.events.onSounds,
      onCopy: this.events.onCopy,
      onCursor: this.events.onCursor,
      onOpenUrl: this.events.onOpenUrl,
      onChooseFiles: this.events.onChooseFiles,
      onTakeFiles: this.events.onTakeFiles,
      onSync: this.events.onSync,
      onError: (error) => {
        if (this.process === next && this.opening) this.failOpening(error);
        if (this.process === next && this.trial) this.enqueue(() => this.fallBack(error, next));
        else console.error("The app had an error.", error);
      },
      onExit: (code) => {
        if (this.process === next && this.opening) this.failOpening(`It exited with code ${code}`);
        if (this.process === next && this.trial) this.enqueue(() => this.fallBack(`It exited with code ${code}`, next));
        else this.events.onExit(code);
      },
    });
    let startState: AppContext["state"];
    if (typeof state === "function") {
      await next.load();
      this.waiting = [];
      startState = await state();
    } else startState = state;
    this.process = next;
    this.running = version;
    const started = next.start(startState, this.events.size(), this.opening !== undefined || this.trial !== undefined, this.shm);
    const waiting = this.waiting ?? [];
    this.waiting = undefined;
    for (const input of waiting) next.input(input);
    await started;
  }

  /** Goes back to the last version that worked. */
  private async fallBack(error: unknown, failed = this.process): Promise<void> {
    // Several errors can arrive for the same failure.
    if (!this.trial || this.process !== failed) return;
    const failedVersion = this.running;
    const { fallback, state, timer } = this.trial;
    console.error(`Update ${failedVersion} failed, so the version before it is back.`, error);
    this.reportRollback(failedVersion, fallback, "trial", error);
    clearTimeout(timer);
    this.trial = undefined;
    this.events.onAnimate?.(false);
    failed?.kill();
    await this.run(fallback, state);
  }

  /** The version that is running works, so the next launch can start with it. */
  private passTrial({ payload, signature }: SignedRelease): void {
    this.store.save({ release: { payload, signature }, next: undefined });
    this.endTrial(this.trial!.refused);
    this.store.keepOnly([this.own, this.running, this.newest.version]);
  }

  private endTrial(refused: number): void {
    clearTimeout(this.trial?.timer);
    this.trial = undefined;
    this.store.save({ refused });
  }
}
