import { DRIVE, RUN_APP_CODE, type AppContext, type FromProgram, type Input, type SyncCommand, type ToProgram } from "./messages";
import type { Fonts } from "@doomed/protocol/tokens";
import type { CursorKind, FileChoice, Size, SoundState } from ".";
import type { ShmInfo } from "./shm";

declare const __DOOMED_STRIP_CHECKS__: boolean | undefined;
/** An app that was built to be installed never lets agents in, whatever its environment says. */
const canBeDriven = typeof __DOOMED_STRIP_CHECKS__ === "undefined" || !__DOOMED_STRIP_CHECKS__;

const START_TIMEOUT_MS = 3_000;
const STOP_TIMEOUT_MS = 1_000;

export interface AppProcessEvents {
  onDraw: AppContext["window"]["draw"];
  onAnimate?(active: boolean): void;
  onTrackPointer?(active: boolean): void;
  onTitle: AppContext["window"]["setTitle"];
  onFonts?(fonts: Fonts): void;
  onSounds?(sounds: SoundState[]): void;
  onCopy: AppContext["window"]["copy"];
  onCursor?(cursor: CursorKind): void;
  onOpenUrl?(url: string): void;
  onChooseFiles?(choice: FileChoice): void;
  onTakeFiles?(active: boolean): void;
  onSync(command: SyncCommand): void;
  /** The app's code had an error that it didn't catch. It is still running. */
  onError(error: string): void;
  onExit(code: number): void;
}

export interface AppProcessOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
  /** Captures child stderr lines (still forwarded to `process.stderr` by default) so dev mode can display compile/runtime errors. */
  onStderr?(chunk: string): void;
  /** Suppress forwarding child stderr to parent `process.stderr` (useful in tests). */
  quietStderr?: boolean;
}

/** The process that runs one version of the app's code. */
export class AppProcess {
  private readonly child: Bun.Subprocess;
  private readonly ready = Promise.withResolvers<void>();
  private readonly started = Promise.withResolvers<void>();
  private readonly stopped = Promise.withResolvers<AppContext["state"] | undefined>();
  private phase: "loading" | "running" | "closing" = "loading";
  private readonly driving: boolean;
  private stderrBuf = "";
  private readonly stderrDone: Promise<void>;

  constructor(
    command: string | string[],
    private readonly events: AppProcessEvents,
    options: AppProcessOptions = {},
  ) {
    // Whoever waits for these gets the error. If nobody does, it isn't one.
    this.ready.promise.catch(() => {});
    this.started.promise.catch(() => {});

    this.driving = canBeDriven && Boolean({ ...process.env, ...options.env }[DRIVE]);
    const argv = Array.isArray(command) ? command : [command];
    const captureStderr = Boolean(options.onStderr || options.quietStderr);
    this.child = Bun.spawn(argv, {
      cwd: options.cwd,
      // Every executable of the app can open the window or run the app's code. This picks the second.
      env: { ...process.env, [RUN_APP_CODE]: "1", ...options.env },
      stdio: ["ignore", "inherit", captureStderr ? "pipe" : "inherit"],
      serialization: "advanced",
      ipc: (message: FromProgram) => this.handle(message),
      // There is no code if a signal ended it.
      onExit: (_child, code) => this.handleExit(code ?? 1),
    });

    if (captureStderr && this.child.stderr && typeof this.child.stderr !== "number") {
      this.stderrDone = this.drainStderr(this.child.stderr as ReadableStream<Uint8Array>, options);
    } else {
      this.stderrDone = Promise.resolve();
    }
  }

  /** Recent stderr output captured when `onStderr` or `quietStderr` is enabled. */
  get stderr(): string {
    return this.stderrBuf;
  }

  /** Waits briefly for captured stderr to finish flushing after a crash. */
  async readStderr(timeoutMs = 150): Promise<string> {
    await Promise.race([this.stderrDone, Bun.sleep(timeoutMs)]);
    return this.stderrBuf.trim();
  }

  private async drainStderr(stream: ReadableStream<Uint8Array>, options: AppProcessOptions): Promise<void> {
    const decoder = new TextDecoder();
    try {
      for await (const chunk of stream) {
        const text = decoder.decode(chunk, { stream: true });
        if (!text) continue;
        this.stderrBuf = (this.stderrBuf + text).slice(-8_192);
        options.onStderr?.(text);
        if (!options.quietStderr) process.stderr.write(text);
      }
    } catch {
      // Process exited or stream closed.
    }
  }

  private send(message: ToProgram): void {
    this.child.send(message);
  }

  private handle(message: FromProgram): void {
    if (message.type === "ready") this.ready.resolve();
    if (message.type === "stopped") this.stopped.resolve(message.state);
    // Whatever a version still does while it is being replaced no longer counts.
    if (this.phase !== "running") return;
    if (message.type === "started") this.started.resolve();
    if (message.type === "draw") {
      this.events.onDraw(message.shapes, message.page);
      this.send({ type: "taken" });
    }
    if (message.type === "animate") this.events.onAnimate?.(message.active);
    if (message.type === "trackPointer") this.events.onTrackPointer?.(message.active);
    if (message.type === "fonts") this.events.onFonts?.(message.fonts);
    if (message.type === "sounds") this.events.onSounds?.(message.sounds);
    if (message.type === "copy") this.events.onCopy(message.text);
    if (message.type === "cursor") this.events.onCursor?.(message.cursor);
    if (message.type === "openUrl") this.events.onOpenUrl?.(message.url);
    if (message.type === "chooseFiles") this.events.onChooseFiles?.(message.choice);
    if (message.type === "takeFiles") this.events.onTakeFiles?.(message.active);
    if (message.type === "sync") this.events.onSync(message.command);
    if (message.type === "title") this.events.onTitle(message.title);
    if (message.type === "error") {
      this.started.reject(new Error(message.error));
      this.events.onError(message.error);
    }
  }

  private handleExit(code: number): void {
    const error = new Error(`The app's code exited with code ${code}`);
    this.ready.reject(error);
    this.started.reject(error);
    this.stopped.resolve(undefined);
    if (this.phase === "running") this.events.onExit(code);
  }

  /** Waits until the code is loaded. It does nothing yet. */
  load(): Promise<void> {
    return this.ready.promise;
  }

  /** Runs the app's `start`, and throws if it fails or takes too long. */
  async start(state: AppContext["state"], size: Size, onTrial: boolean, shm?: ShmInfo): Promise<void> {
    this.phase = "running";
    // If it is still loading, it gets this as soon as it can.
    this.send({ type: "start", state, size, onTrial, driving: this.driving, shm });
    await this.ready.promise;
    await within(START_TIMEOUT_MS, this.started.promise, "The app's start function took too long");
  }

  /** Gives the code something that happened after it started. */
  input(input: Input): void {
    if (this.phase === "running") this.send(input);
  }

  /** Tells the code that the display refreshed. */
  frame(): void {
    if (this.phase === "running") this.send({ type: "frame" });
  }

  /** Stops the app's code, and returns its state if it can still give it. */
  async stop(): Promise<AppContext["state"] | undefined> {
    this.phase = "closing";
    try {
      this.send({ type: "stop" });
      return await within(STOP_TIMEOUT_MS, this.stopped.promise, "The app's code took too long to stop");
    } catch (error) {
      console.error(error);
      return undefined;
    } finally {
      this.kill();
    }
  }

  kill(): void {
    this.phase = "closing";
    this.child.kill("SIGKILL");
  }
}

async function within<T>(ms: number, promise: Promise<T>, problem: string): Promise<T> {
  const timeout = Promise.withResolvers<never>();
  const timer = setTimeout(() => timeout.reject(new Error(problem)), ms);
  try {
    return await Promise.race([promise, timeout.promise]);
  } finally {
    clearTimeout(timer);
  }
}
