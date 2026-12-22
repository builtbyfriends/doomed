// What an app imports from the framework.
import type { AppWindow } from "./window";

export type { Rectangle } from "./window";

export interface AppContext {
  window: Pick<AppWindow, "draw" | "setTitle">;
  /** Carried from each version to the next. It can hold anything that `structuredClone` can copy. */
  state: Record<string, unknown>;
}

/** What the app's entry module exports. */
export interface AppVersion {
  /** Starts this version. The function it returns runs before an update takes over. */
  start(context: AppContext): (() => void) | void;
}

export interface BurgerConfig {
  /** Identifies the app to the operating system, such as "com.example.notes". Never change it after a release. */
  id: string;
  /** The app's name, also used for its files and as the title of its window. */
  name: string;
  /** The version that the operating system shows. Updates have their own. */
  version: string;
  /** The module that updates replace. It exports a `start` function, described by `AppVersion`. */
  entry: string;
  window: {
    width: number;
    height: number;
    /** 0xRRGGBB */
    background: number;
  };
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

/** Lets the editor check and complete `burger.config.ts`. */
export const defineConfig = (config: BurgerConfig): BurgerConfig => config;
