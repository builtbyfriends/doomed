// What the process with the window and the process with the app's code tell each other.
import type { AppContext } from ".";
import type { Rectangle } from "./window";

export type ToProgram = { type: "start"; state: AppContext["state"] } | { type: "stop" };

export type FromProgram =
  | { type: "ready" }
  | { type: "started" }
  | { type: "draw"; rectangles: Rectangle[] }
  | { type: "title"; title: string }
  | { type: "error"; error: string }
  /** Without a state if it couldn't be copied. */
  | { type: "stopped"; state?: AppContext["state"] };
