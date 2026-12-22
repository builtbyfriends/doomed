// What the process with the window and the process with the app's code tell each other.
import type { AppContext } from ".";
import type { Rectangle } from "./window";

/** The environment variable that makes the app's executable run the app's code instead of opening the window. */
export const RUN_APP_CODE = "DOOMED_RUN_APP_CODE";

export type ToProgram = { type: "start"; state: AppContext["state"] } | { type: "stop" };

export type FromProgram =
  | { type: "ready" }
  | { type: "started" }
  | { type: "draw"; rectangles: Rectangle[] }
  | { type: "title"; title: string }
  | { type: "error"; error: string }
  /** Without a state if it couldn't be copied. */
  | { type: "stopped"; state?: AppContext["state"] };
