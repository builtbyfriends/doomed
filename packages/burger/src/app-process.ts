import type { AppContext } from ".";
import type { FromProgram, ToProgram } from "./messages";

const START_TIMEOUT_MS = 3_000;
const STOP_TIMEOUT_MS = 1_000;

export interface AppProcessEvents {
  onDraw: AppContext["window"]["draw"];
  onTitle: AppContext["window"]["setTitle"];
  /** The app's code had an error that it didn't catch. It is still running. */
  onError(error: string): void;
  onExit(code: number): void;
}

/** The process that runs one version of the app's code. */
export class AppProcess {
  private readonly child: Bun.Subprocess;
  private readonly ready = Promise.withResolvers<void>();
  private readonly started = Promise.withResolvers<void>();
  private readonly stopped = Promise.withResolvers<AppContext["state"] | undefined>();
  private phase: "loading" | "running" | "closing" = "loading";

  constructor(programFile: string, private readonly events: AppProcessEvents) {
    // Whoever waits for these gets the error. If nobody does, it isn't one.
    this.ready.promise.catch(() => {});
    this.started.promise.catch(() => {});

    this.child = Bun.spawn([process.execPath, "--aot-program-file", programFile], {
      // The app's own executable contains all of Bun. This makes it act as `bun`, which can
      // run any program compiled for it. Both processes then share its memory.
      env: { ...process.env, BUN_BE_BUN: "1" },
      stdio: ["ignore", "inherit", "inherit"],
      serialization: "advanced",
      ipc: (message: FromProgram) => this.handle(message),
      // There is no code if a signal ended it.
      onExit: (_child, code) => this.handleExit(code ?? 1),
    });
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
    if (message.type === "draw") this.events.onDraw(message.rectangles);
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
  async start(state: AppContext["state"]): Promise<void> {
    this.phase = "running";
    this.send({ type: "start", state });
    await within(START_TIMEOUT_MS, this.started.promise, "The app's start function took too long");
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
