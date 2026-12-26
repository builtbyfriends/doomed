// What the process with the window and the process with the app's code tell each other.
import type {
  AuthCredentials,
  CursorPoint,
  PeerPresence,
  PendingMutation,
  PullResponse,
  PushResponse,
  RbsrClientMessage,
  SyncCookie,
} from "@doomed/protocol/sync";
import type { Fonts } from "@doomed/protocol/tokens";
import type { AppWindow, CursorKind, FileChoice, InputEvent, Page, Shape, Size, SoundState } from ".";
import type { ShmInfo } from "./shm";

/** What an entry module without features works with. */
export interface AppContext {
  window: Pick<AppWindow, "draw" | "setTitle" | "copy"> & {
    /** The size when this version starts. After that, `resize` events have it. */
    width: number;
    height: number;
    onEvent(handler: (event: InputEvent) => void): void;
    /** Tells the window whether to notify this process on every display refresh. */
    animate?(active: boolean): void;
    onFrame?(handler: () => void): void;
    /** Enables or disables passive mouse hover tracking (`pointer` / `pointerLeave`) for live cursors. */
    trackPointer?(active: boolean): void;
    /** Updates the native OS pointer cursor shape. */
    setCursor?(cursor: CursorKind): void;
    /** Opens a safe external URL in the OS default browser/handler. */
    openUrl?(url: string): void;
    /** Opens the file dialog. What someone chooses comes as a `files` event. */
    chooseFiles?(choice: FileChoice): void;
    /** Whether files can be dropped where they are now. */
    takeFiles?(active: boolean): void;
    /** Gives the window the app's own fonts, as `data:` URLs. */
    setFonts?(fonts: Fonts): void;
    /** Plays these sounds, and no others. */
    setSounds?(sounds: SoundState[]): void;
  };
  sync: {
    /** Sends a sync/presence command to the long-lived window-process transport. */
    send(command: SyncCommand): void;
    onEvent(handler: (event: SyncEvent) => void): void;
  };
  /** Carried from each version to the next. It can hold anything that `structuredClone` can copy. */
  state: Record<string, unknown>;
}

/** What the app's entry module exports, if its default export isn't an `app`. */
export interface AppVersion {
  /** Starts this version. The function it returns runs before an update takes over. */
  start(context: AppContext): (() => void) | void;
}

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
      /** Other clients with mutations in the outbox, such as browser tabs that are closed now. */
      clientIds?: string[];
      cookie: SyncCookie;
      scopes: Record<string, unknown> | null;
      presence?: { cursor: CursorPoint | null; state: Record<string, any> };
      authRefreshPath?: string;
      hasPresence: boolean;
      reconcile?: RbsrClientMessage;
    }
  | { type: "push"; mutations: PendingMutation[]; cookie: SyncCookie; scopes: Record<string, unknown> | null }
  | { type: "pull"; cookie: SyncCookie; scopes: Record<string, unknown> | null; reconcile?: RbsrClientMessage }
  | { type: "scopes"; scopes: Record<string, unknown> | null; cookie: SyncCookie; reconcile?: RbsrClientMessage }
  | { type: "presence"; seq: number; cursor?: CursorPoint | null; state?: Record<string, any> }
  /** `null` signs out. The group is then a new one, so that nothing of the last person gets in. */
  | { type: "auth"; credentials: AuthCredentials | null; clientGroupId?: string }
  | { type: "retry" };

/** Events delivered from the window-process SyncTransport back to the app process. */
export type SyncEvent =
  /** `clientId` is the client whose mutations were pushed. */
  | { type: "pushed"; response: PushResponse; clientGroupId?: string; clientId?: string }
  /** `clientGroupId` is the group that asked. Someone can have signed out since then. */
  | { type: "pulled"; response: PullResponse; clientGroupId?: string }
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
  | { type: "sounds"; sounds: SoundState[] }
  | { type: "copy"; text: string }
  | { type: "cursor"; cursor: CursorKind }
  | { type: "openUrl"; url: string }
  | { type: "chooseFiles"; choice: FileChoice }
  | { type: "takeFiles"; active: boolean }
  | { type: "sync"; command: SyncCommand }
  | { type: "error"; error: string }
  /** Without a state if it couldn't be copied. */
  | { type: "stopped"; state?: AppContext["state"] };
