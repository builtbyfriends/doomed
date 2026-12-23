/// <reference types="bun" />
// What an app imports from the framework.
import type { SyncCommand, SyncEvent } from "./messages";
import type { Design } from "./ui/tokens";
import type { AppWindow, CursorKind, InputEvent } from "./window";

export { choice, flag, list, map, number, optional, record, richText, secret, text, was } from "./ui/fields";
export {
  app,
  Canvas,
  Choice,
  Circles,
  circles,
  Divider,
  feature,
  Grid,
  Icon,
  Image,
  Input,
  Lines,
  lines,
  Link,
  Overlay,
  Press,
  Rects,
  rects,
  Scroll,
  Stack,
  Surface,
  Text,
  TextArea,
} from "./ui/feature";
export { registerIcon } from "./ui/icons";
export { auditEngine, auditFrame, auditMotion, formatAudit } from "./ui/audit";
export {
  buildMotionGallery,
  captureMotionTrace,
  composeMotionXRayShapes,
  computeDirectionalMetrics,
  computeSmoothnessLdlj,
  formatMotionReport,
  inspectTransition,
} from "./ui/motion-inspect";
export { formatPerf, PerfTracker } from "./ui/perf";
export { Badge, Banner, Card, EmptyState, FieldRow, Modal, Popover, Progress, Section, Toast, Toggle } from "./ui/kit";
export { clamp, ease, lerp, lerpColor, spring, stepSpring, tween } from "./ui/motion";
export { evalCubicBezier, fittsDurationMs, minimumJerk, planPointerPath, retargetPointerPath } from "./ui/pointer";
export type { PlannedPointerPath } from "./ui/pointer";
export { MOTION_PERSONALITIES, oklch, oklchOver } from "./ui/tokens";
export { collection, defineSync, deterministicUid } from "./sync/schema";
export {
  compactRichText,
  isRichTextDoc,
  mergeRichText,
  richTextDelete,
  richTextDiff,
  richTextFrom,
  richTextInsert,
  richTextSplice,
} from "./sync/richtext";
export type { RichTextDoc, RichTextId, RichTextOp } from "./sync/richtext";
export { OpfsSqliteSyncStorage, requestPersistentStorage } from "./sync/storage-idb";
export type { WebSqlExecutor } from "./sync/storage-idb";
export type { Align, App, Drawing, Element, Feature, HeightRole, Ink, Node, Point, TextWeight, UiControls, WidthRole } from "./ui/feature";
export type { AuditFinding, AuditOptions, AuditRule, AuditSeverity, MotionAuditOptions } from "./ui/audit";
export type {
  CapturedMotionFrame,
  CrossingPoint,
  GalleryVariantReport,
  MotionCaptureOptions,
  MotionCaptureResult,
  MotionReport,
  MoverKind,
  MoverReport,
  SceneMotionSummary,
} from "./ui/motion-inspect";
export type { FrameSample, PerfReport, PerfThresholds, PerfWarning, PerfWarningKind } from "./ui/perf";
export type { IconName, IconPart } from "./ui/icons";
export type { Field, Infer } from "./ui/fields";
export type { Easing, MotionPreset, SpringStep } from "./ui/motion";
export type { Color, Design, MotionName, MotionPersonality, RadiusName, Signal, SpringToken, SurfaceTone, TextSize } from "./ui/tokens";
export type { CursorKind, ImageShape, InputEvent, Shape } from "./window";
export type {
  AuthCredentials,
  CursorAnchor,
  CursorPoint,
  MutationRejection,
  OutboxMutation,
  PatchOp,
  PeerPresence,
  PullResponse,
  PushResponse,
  SyncCookie,
  SyncStatus,
  SyncStatusKind,
} from "./sync/protocol";
export type {
  CollectionSchema,
  CollectionTx,
  CollectionView,
  InverseMutation,
  MutatorContext,
  MutatorDef,
  PresenceActionControls,
  PresenceDefinition,
  PresenceView,
  RowOf,
  SyncActionControls,
  SyncDbView,
  SyncMutateCalls,
  SyncReadTx,
  SyncSchema,
  SyncTx,
} from "./sync/schema";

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

export interface SyncConfig {
  /** Base URL of the sync server endpoints (`/push`, `/pull`, `/live`, `/stream`, `/presence`). Defaults to `${server}/sync`. */
  url?: string;
  auth?: {
    /** Relative or absolute POST path that accepts `{ refreshToken }` and returns `{ token, refreshToken? }`. */
    refreshPath?: string;
  };
}

export interface DoomedConfig {
  /** Identifies the app to the operating system, such as "com.example.notes". Never change it after a release. */
  id: string;
  /** The app's name, also used for its files and as the title of its window. */
  name: string;
  /** The version that the operating system shows. Updates have their own. */
  version: string;
  /** The module that updates replace. Its default export is an `app`. */
  entry: string;
  /** Base API/sync server URL, such as "https://api.example.com". */
  server?: string;
  /** Optional sync transport overrides (custom sync path, token refresh endpoint). */
  sync?: SyncConfig;
  window: {
    width: number;
    height: number;
    /** 0xRRGGBB. Only for an entry module that draws its own shapes. The background of an `app` is a color of its design. */
    background?: number;
  };
  /** The app's own values for colors, spacing and sizes. */
  design?: Design;
  /** Leave this out for an app that never updates itself. */
  updates?: {
    /** Where installed apps listen for updates. It becomes part of the app when it is built. */
    server: string;
    /**
     * Shows each step of an update in the title bar, and slows it down enough to read.
     * Without this, updates apply as soon as they arrive and nothing announces them.
     */
    showSteps?: boolean;
  };
}

/** Lets the editor check and complete `doomed.config.ts`. */
export const defineConfig = (config: DoomedConfig): DoomedConfig => config;
