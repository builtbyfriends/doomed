// Runs one version of the app's code, in a process of its own that an update replaces.
import type { App, AppContext, AppVersion } from ".";
import { Drawings } from "./drawings";
import { RUN_APP_CODE, type FromProgram, type ToProgram } from "./messages";
import { startApp, type AppOptions } from "./ui/start";

const send = (message: FromProgram) => process.send!(message);

const sendError = (error: unknown) =>
  send({ type: "error", error: error instanceof Error ? (error.stack ?? error.message) : String(error) });

/** The CLI generates the program that calls this. */
export function runProgram(entry: AppVersion | { default: App }, options: AppOptions): void {
  const start = "default" in entry ? (context: AppContext, onTrial: boolean) => startApp(entry.default, options, context, onTrial) : entry.start;
  // Otherwise programs that the app starts would inherit it. See `AppProcess`.
  delete process.env[RUN_APP_CODE];

  const drawings = new Drawings((shapes, page) => send({ type: "draw", shapes, page }));
  let state = {};
  let stop: (() => void) | void;
  let onEvent: Parameters<AppContext["window"]["onEvent"]>[0] = () => {};
  let onReply: Parameters<AppContext["requests"]["onReply"]>[0] = () => {};

  process.on("uncaughtException", sendError);
  process.on("unhandledRejection", sendError);
  // The window is gone, even if the app has timers left.
  process.on("disconnect", () => {
    try {
      stop?.();
    } finally {
      process.exit();
    }
  });
  process.on("message", (message: ToProgram) => {
    if (message.type === "event") return onEvent(message.event);
    if (message.type === "taken") return drawings.taken();
    if (message.type === "reply") return onReply(message.id, message.reply);
    if (message.type === "start") {
      state = message.state;
      try {
        stop = start({
          window: {
            ...message.size,
            draw: (shapes, page) => drawings.draw(shapes, page),
            setTitle: (title) => send({ type: "title", title }),
            copy: (text) => send({ type: "copy", text }),
            onEvent: (handler) => void (onEvent = handler),
          },
          requests: {
            send: (id, request) => send({ type: "request", id, request }),
            onReply: (handler) => void (onReply = handler),
          },
          state,
        }, message.onTrial);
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
  new Worker(new URL("./watchdog.ts", import.meta.url).href, { argv: [String(process.ppid)] });
}
