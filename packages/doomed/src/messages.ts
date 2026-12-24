// What the process with the window and the process with the app's code tell each other.
import type { AppContext } from ".";
import type {
  AuthCredentials,
  CursorPoint,
  PeerPresence,
  PullResponse,
  PushResponse,
  RbsrClientMessage,
  SyncCookie,
  WireMutation,
} from "./sync/protocol";
import type { Fonts } from "./ui/tokens";
import type { CursorKind, FileChoice, InputEvent, Page, Shape, Size } from "./window";
import type { ShmInfo } from "./window/shm";

/** The environment variable that makes the app's executable run the app's code instead of opening the window. */
export const RUN_APP_CODE = "DOOMED_RUN_APP_CODE";

/** The environment variable that lets agents on this computer use the running app. `doomed start` sets it. */
export const DRIVE = "DOOMED_DRIVE";

/** Commands from the app process to the long-lived SyncTransport in the window process. */
export type SyncCommand =
  | {
      type: "configure";
      url: string;
      schemaHash: string;
      clientGroupId: string;
      clientId: string;
      cookie: SyncCookie;
      scopes: Record<string, unknown> | null;
      presence?: { cursor: CursorPoint | null; state: Record<string, any> };
      authRefreshPath?: string;
      hasPresence: boolean;
      reconcile?: RbsrClientMessage;
    }
  | { type: "push"; mutations: WireMutation[]; cookie: SyncCookie; scopes: Record<string, unknown> | null }
  | { type: "pull"; cookie: SyncCookie; scopes: Record<string, unknown> | null; reconcile?: RbsrClientMessage }
  | { type: "scopes"; scopes: Record<string, unknown> | null; cookie: SyncCookie; reconcile?: RbsrClientMessage }
  | { type: "presence"; seq: number; cursor?: CursorPoint | null; state?: Record<string, any> }
  | { type: "auth"; credentials: AuthCredentials | null }
  | { type: "retry" };

/** Events delivered from the window-process SyncTransport back to the app process. */
export type SyncEvent =
  | { type: "pushed"; response: PushResponse }
  | { type: "pulled"; response: PullResponse }
  | { type: "status"; online?: boolean; syncing?: boolean; authRequired?: boolean; error?: string | null }
  | { type: "presence:snapshot"; peers: PeerPresence[] }
  | { type: "presence:update"; clientId: string; seq: number; cursor?: CursorPoint | null; state?: Record<string, any>; updatedAt: number }
  | { type: "presence:leave"; clientId: string };

/** What the app's code gets while it runs. */
export type Input = { type: "event"; event: InputEvent } | { type: "sync"; event: SyncEvent };

/** `taken` is the answer to each `draw`. See `Drawings`. `frame` ticks on each display refresh while animating. */
export type ToProgram =
  // The process with the window decides on `driving`, so that agents keep the app through an update.
  | { type: "start"; state: AppContext["state"]; size: Size; onTrial: boolean; driving: boolean; shm?: ShmInfo }
  | { type: "stop" }
  | { type: "taken" }
  | { type: "frame" }
  | Input;

export type FromProgram =
  | { type: "ready" }
  | { type: "started" }
  | { type: "draw"; shapes: Shape[]; page?: Page }
  | { type: "animate"; active: boolean }
  | { type: "trackPointer"; active: boolean }
  | { type: "title"; title: string }
  | { type: "fonts"; fonts: Fonts }
  | { type: "copy"; text: string }
  | { type: "cursor"; cursor: CursorKind }
  | { type: "openUrl"; url: string }
  | { type: "chooseFiles"; choice: FileChoice }
  | { type: "takeFiles"; active: boolean }
  | { type: "sync"; command: SyncCommand }
  | { type: "error"; error: string }
  /** Without a state if it couldn't be copied. */
  | { type: "stopped"; state?: AppContext["state"] };
