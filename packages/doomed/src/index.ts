/// <reference types="bun" />
// What an app imports from the framework.
import type { Design } from "./ui/tokens";
import type { HttpRequest, Reply } from "./requests";
import type { AppWindow, InputEvent } from "./window";

export { choice, flag, list, map, number, optional, record, text, was } from "./ui/fields";
export { app, Canvas, Choice, Circles, circles, Divider, feature, Input, Lines, lines, Press, Rects, rects, Stack, Surface, Text } from "./ui/feature";
export { Badge, Banner, Card, EmptyState, FieldRow, Progress, Section, Toggle } from "./ui/kit";
export { clamp, ease, lerp, spring, tween } from "./ui/motion";
export type { Align, App, Data, Drawing, Element, Feature, Ink, Node, Point, WriteStatus } from "./ui/feature";
export type { Field, Infer } from "./ui/fields";
export type { Easing } from "./ui/motion";
export type { Color, Design, MotionName } from "./ui/tokens";
export type { InputEvent, Shape } from "./window";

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
  };
  requests: {
    /** The process with the window sends it, so an update doesn't lose the reply. */
    send(id: number, request: HttpRequest): void;
    onReply(handler: (id: number, reply: Reply) => void): void;
  };
  /** Carried from each version to the next. It can hold anything that `structuredClone` can copy. */
  state: Record<string, unknown>;
}

/** What the app's entry module exports, if its default export isn't an `app`. */
export interface AppVersion {
  /** Starts this version. The function it returns runs before an update takes over. */
  start(context: AppContext): (() => void) | void;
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
  /** Where the app's reads and writes go, such as "https://api.example.com". */
  server?: string;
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
