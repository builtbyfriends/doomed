// Runs one version of the app's code, in a process of its own that an update replaces.
import type { App } from "./feature";
import { Drawings } from "@doomed/window/drawings";
import { RUN_APP_CODE, type AppContext, type AppVersion, type FromProgram, type SyncEvent, type ToProgram } from "@doomed/window/messages";
import { startApp, type AppOptions } from "./start";
import { setShmWriter, ShmWriter } from "@doomed/window/shm";

const send = (message: FromProgram) => process.send!(message);

const sendError = (error: unknown) =>
  send({ type: "error", error: error instanceof Error ? (error.stack ?? error.message) : String(error) });

/** The CLI generates the program that calls this. */
export function runProgram(entry: AppVersion | { default: App<any> }, options: AppOptions): void {
  const start = "default" in entry ? (context: AppContext, onTrial: boolean, driving?: boolean) => startApp(entry.default, options, context, onTrial, driving) : entry.start;
  // Otherwise programs that the app starts would inherit it. See `AppProcess`.
  delete process.env[RUN_APP_CODE];

  const drawings = new Drawings((shapes, page) => send({ type: "draw", shapes, page }));
  let state = {};
  let stop: (() => void) | void;
  let shmWriter: ShmWriter | undefined;
  let onEvent: Parameters<AppContext["window"]["onEvent"]>[0] = () => {};
  let onFrame: () => void = () => {};
  let onSyncEvent: (event: SyncEvent) => void = () => {};

  process.on("uncaughtException", sendError);
  process.on("unhandledRejection", sendError);
  // The window is gone, even if the app has timers left.
  process.on("disconnect", () => {
    try {
      stop?.();
    } finally {
      shmWriter?.close();
      process.exit();
    }
  });
  process.on("message", (message: ToProgram) => {
    if (message.type === "event") return onEvent(message.event);
    if (message.type === "frame") return onFrame();
    if (message.type === "taken") return drawings.taken();
    if (message.type === "sync") return onSyncEvent(message.event);
    if (message.type === "start") {
      state = message.state;
      if (message.shm) {
        shmWriter = ShmWriter.open(message.shm);
        setShmWriter(shmWriter);
      }
      try {
        stop = start(
          {
            window: {
              ...message.size,
              draw: (shapes, page) => drawings.draw(shapes, page),
              animate: (active) => send({ type: "animate", active }),
              trackPointer: (active) => send({ type: "trackPointer", active }),
              setTitle: (title) => send({ type: "title", title }),
              setFonts: (fonts) => send({ type: "fonts", fonts }),
              setSounds: (sounds) => send({ type: "sounds", sounds }),
              copy: (text) => send({ type: "copy", text }),
              setCursor: (cursor) => send({ type: "cursor", cursor }),
              openUrl: (url) => send({ type: "openUrl", url }),
              chooseFiles: (choice) => send({ type: "chooseFiles", choice }),
              takeFiles: (active) => send({ type: "takeFiles", active }),
              onEvent: (handler) => void (onEvent = handler),
              onFrame: (handler) => void (onFrame = handler),
            },
            sync: {
              send: (command) => send({ type: "sync", command }),
              onEvent: (handler) => void (onSyncEvent = handler),
            },
            state,
          },
          message.onTrial,
          message.driving,
        );
        send({ type: "started" });
      } catch (error) {
        sendError(error);
      }
      return;
    }
    // A version that can't stop cleanly must not be able to block the update that fixes it.
    try {
      stop?.();
    } catch (error) {
      sendError(error);
    } finally {
      setShmWriter(undefined);
      shmWriter?.close();
      shmWriter = undefined;
    }
    try {
      send({ type: "stopped", state });
    } catch (error) {
      sendError(error);
      send({ type: "stopped" });
    }
  });
  send({ type: "ready" });
  // Frozen code never gets to see the disconnect.
  new Worker(new URL("./watchdog.ts", import.meta.url).href, { argv: [String(process.ppid)] });
}
