// Runs one version of the app's code, in a process of its own that an update replaces.
import type { AppVersion } from ".";
import { RUN_APP_CODE, type FromProgram, type ToProgram } from "./messages";

const send = (message: FromProgram) => process.send!(message);

const sendError = (error: unknown) =>
  send({ type: "error", error: error instanceof Error ? (error.stack ?? error.message) : String(error) });

/** The CLI generates the program that calls this. */
export function runProgram(app: AppVersion): void {
  // Otherwise programs that the app starts would inherit it. See `AppProcess`.
  delete process.env[RUN_APP_CODE];

  let state = {};
  let stop: (() => void) | void;

  process.on("uncaughtException", sendError);
  process.on("unhandledRejection", sendError);
  // The window is gone, even if the app has timers left.
  process.on("disconnect", () => process.exit());
  process.on("message", (message: ToProgram) => {
    if (message.type === "start") {
      state = message.state;
      try {
        stop = app.start({
          window: {
            draw: (rectangles) => send({ type: "draw", rectangles }),
            setTitle: (title) => send({ type: "title", title }),
          },
          state,
        });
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
  new Worker(new URL("./watchdog.ts", import.meta.url).href);
}
