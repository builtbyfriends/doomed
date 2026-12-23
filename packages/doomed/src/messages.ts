// What the process with the window and the process with the app's code tell each other.
import type { AppContext } from ".";
import type { HttpRequest, Reply } from "./requests";
import type { InputEvent, Page, Shape, Size } from "./window";
import type { ShmInfo } from "./window/shm";

/** The environment variable that makes the app's executable run the app's code instead of opening the window. */
export const RUN_APP_CODE = "DOOMED_RUN_APP_CODE";

/** The environment variable that lets agents on this computer use the running app. `doomed start` sets it. */
export const DRIVE = "DOOMED_DRIVE";

/** What the app's code gets while it runs. */
export type Input = { type: "event"; event: InputEvent } | { type: "reply"; id: number; reply: Reply };

/** `taken` is the answer to each `draw`. See `Drawings`. `frame` ticks on each display refresh while animating. */
export type ToProgram = { type: "start"; state: AppContext["state"]; size: Size; onTrial: boolean; shm?: ShmInfo } | { type: "stop" } | { type: "taken" } | { type: "frame" } | Input;

export type FromProgram =
  | { type: "ready" }
  | { type: "started" }
  | { type: "draw"; shapes: Shape[]; page?: Page }
  | { type: "animate"; active: boolean }
  | { type: "title"; title: string }
  | { type: "copy"; text: string }
  | { type: "request"; id: number; request: HttpRequest }
  | { type: "error"; error: string }
  /** Without a state if it couldn't be copied. */
  | { type: "stopped"; state?: AppContext["state"] };
