import type { Bold } from "./text";
import type { Fonts } from "@doomed/protocol/tokens";
import type { ShmHost } from "./shm";

export interface WindowOptions {
  title: string;
  width: number;
  height: number;
  /** Until the app draws a page. That can have another one. */
  background: { light: number; dark: number };
  /** Some surfaces show what is behind the window. */
  glass?: boolean;
}

export interface Size {
  width: number;
  height: number;
}

export interface Area extends Size {
  x: number;
  y: number;
}

/** An area that cuts off shapes. */
export interface Clip extends Area {
  /** A box with round corners that cuts them off too. */
  round?: Area & { radius: number };
}

/** What all shapes can have. */
interface Drawn {
  /** Only the part in this area shows. */
  clip?: Clip;
  /** It's decoration behind the content, so nothing checks if it can be read. */
  backdrop?: true;
}

export type ShadowSize = "sm" | "md" | "lg";

/** From the color of a box to another one, across it. */
export interface BoxGradient {
  to: number;
  /** How much of the second color shows, from 0 to 1. */
  toAlpha?: number;
  /** In degrees: 0 is up, 90 is right, 180 is down. That is also what happens without this. */
  angle?: number;
  /** From the middle to the edges. */
  radial?: boolean;
}

export interface Box extends Area, Drawn {
  color: number;
  gradient?: BoxGradient;
  /** Rounds the corners. */
  radius?: number;
  /** The color of a line along the inside of the edge. */
  border?: number;
  borderWidth?: number;
  /** Soft ambient elevation shadow. */
  shadow?: ShadowSize;
  /** Opacity in `[0, 1]` (defaults to `1`, composited with premultiplied alpha). */
  alpha?: number;
  /** Its opacity where the window can show what is behind it. It's solid in other windows, and over other shapes. */
  glass?: number;
  /** Takes away what is there, so that what is behind the window shows. */
  cuts?: boolean;
}

/** One line of text. `x` and `y` are its top left. */
export interface TextLine extends Drawn {
  x: number;
  y: number;
  text: string;
  size: number;
  bold: Bold;
  /** Uses a monospace system font when true. */
  mono?: boolean;
  /** Uses an editorial serif font when true. */
  serif?: boolean;
  /** Slanted. */
  italic?: boolean;
  color: number;
  /** Opacity in `[0, 1]` (defaults to `1`). */
  alpha?: number;
  /** The room that it takes. With this, a change to it only draws that part of the window again. */
  width?: number;
  height?: number;
}

/** Lines from point to point, with round ends. They can enclose a filled area. */
export interface Line extends Area, Drawn {
  /** Each x is followed by its y. They start from the top left of the area, which has all of the line in it. */
  points: number[];
  /** How thick it is. */
  stroke: number;
  color: number;
  fill?: number;
  /** Opacity in `[0, 1]` (defaults to `1`). */
  alpha?: number;
}

/** A zero-copy slice inside the shared memory region mapped by both processes. */
export interface ShmRef {
  offset: number;
  length: number;
  slot: number;
  gen: number;
}

/** Many filled rectangles, circles, or line segments stored as packed binary numbers. */
export interface BatchShape extends Area, Drawn {
  batch: "rects" | "circles" | "lines";
  /** Inline bytes (tests, screenshots, non-shm fallback) or zero-copy shared memory slice (`shm`). */
  data?: Uint8Array;
  shm?: ShmRef;
  count: number;
  /** 0xRRGGBB colors indexed by each shape's color index. */
  palette: readonly number[];
}

/** A bitmap image rendered from a file path, `data:` URI, or URL. */
export interface ImageShape extends Area, Drawn {
  image: string;
  fit: "cover" | "contain";
  radius?: number;
  alpha?: number;
}

export type Shape = Box | TextLine | Line | BatchShape | ImageShape;

export const isBox = (shape: Shape): shape is Box =>
  !("text" in shape) && !("points" in shape) && !("batch" in shape) && !("image" in shape);

export type A11yRole =
  | "heading"
  | "text"
  | "status"
  | "alert"
  | "button"
  | "input"
  | "choice"
  | "option"
  | "canvas"
  | "image"
  | "link"
  | "dialog"
  | "group"
  | "tab"
  | "tablist"
  | "tabpanel"
  | "listbox"
  | "combobox"
  | "menu"
  | "menuitem"
  | "tree"
  | "treeitem"
  | "checkbox"
  | "switch"
  | "slider"
  | "grid"
  | "gridcell"
  | "radiogroup"
  | "radio"
  | "toolbar"
  | "menubar"
  | "meter"
  | "alertdialog"
  | "navigation"
  | "progressbar"
  | "spinbutton";

export type CursorKind =
  | "default"
  | "pointer"
  | "text"
  | "crosshair"
  | "grab"
  | "grabbing"
  | "ew-resize"
  | "ns-resize"
  | "not-allowed";

/** One accessible element derived from the semantic UI tree, positioned in page coordinates. */
export interface A11yNode extends Area {
  id?: string;
  role: A11yRole;
  label: string;
  value?: string;
  group?: string;
  selected?: boolean;
  disabled?: boolean;
  focused?: boolean;
  expanded?: boolean;
  checked?: boolean | "mixed";
  level?: number;
  valueMin?: number;
  valueMax?: number;
  valueNow?: number;
  activeDescendant?: string;
  controls?: string;
}

/** Content that can be taller than the window. Its shapes are where they are when nothing is scrolled. */
export interface WheelArea extends Area {
  /** Only takes what goes sideways. */
  isStrip?: boolean;
}

export interface Page {
  height: number;
  /** The shapes are all that is between these two. That is more than the window shows, so that it can scroll on its own. */
  from: number;
  to: number;
  /** Where the app thinks that the window is. */
  position: number;
  /** The window has to go to that position. */
  jump: boolean;
  /** The color behind the shapes. */
  background?: number;
  /** Where the wheel is for something in the page, such as a list, and not for the page. In the page, as the shapes are. */
  wheels?: WheelArea[];
  /** Accessible elements in `[from, to]`. Omitted when unchanged from the previous frame. */
  a11y?: A11yNode[];
}

/** A file that a person chose or dropped. */
export interface ChosenFile {
  name: string;
  /** In bytes. */
  size: number;
  /** Such as "image/png", or empty if the computer doesn't know it. */
  type: string;
}
/** What the file dialog offers. */
export interface FileChoice {
  /** Such as `[".pdf", "image/*"]`. Without it, all files. */
  accept?: readonly string[];
  multiple?: boolean;
}

export type InputEvent =
  /** `clicks` is 2 for the second press of a double click. */
  | { type: "down"; x: number; y: number; clicks: number; shift: boolean; button?: "left" | "right" | "middle"; command?: boolean; option?: boolean }
  /** Only while the mouse button is down. */
  | { type: "move"; x: number; y: number }
  /** Passive pointer hover movement (emitted when `trackPointer(true)` is active for live cursors). */
  | { type: "pointer"; x: number; y: number }
  /** Emitted when the pointer leaves the window content area while `trackPointer(true)` is active. */
  | { type: "pointerLeave" }
  | { type: "up"; x: number; y: number }
  /**
   * `by` is how far the content moves up. Optional `(x, y)` identifies a nested `<Scroll>` container under the pointer.
   * `isSideways` is about the whole swipe. Without it, this event alone decides.
   */
  | { type: "scroll"; by: number; byX?: number; isSideways?: boolean; x?: number; y?: number; /** From a pinch, or the wheel with Command. More than 1 is closer. */ zoom?: number }
  /** The window scrolled to this position of a `Page`. */
  | { type: "scrolled"; to: number }
  | {
      type: "key";
      /** The character, or a name such as "Enter" or "ArrowLeft". The names are those of the web. */
      key: string;
      /** What the key types, if it types something. */
      text: string;
      shift: boolean;
      option: boolean;
      command: boolean;
      control?: boolean;
      repeat?: boolean;
    }
  | { type: "composition"; phase: "start" | "update" | "end"; text: string }
  | { type: "paste"; text: string }
  /** Files that were dropped at a place, or without one, chosen in the dialog of `chooseFiles`. */
  | { type: "files"; files: ChosenFile[]; x?: number; y?: number }
  /** Someone holds files over the window, or without a place, no longer. The answer is `takeFiles`. */
  | { type: "filesOver"; x?: number; y?: number }
  /** Someone changed the computer to its light or dark theme. */
  | { type: "theme"; isDark: boolean }
  /** Someone toggled the OS Reduce Motion accessibility preference. */
  | { type: "reducedMotion"; enabled: boolean }
  | ({ type: "resize" } & Size);

/** What a `Sound` element says. */
export interface SoundState {
  /** Stays the same while the element does. */
  id: string;
  /** A web address, a `data:` URL, or a file of the app. */
  src: string;
  playing: boolean;
  /** In seconds. */
  at?: number;
  rate?: number;
  volume?: number;
  /** What is in the file of the app. It only comes with the first message about it. */
  data?: Uint8Array;
}

export interface AppWindow {
  /** Replaces everything in the window with these shapes. Later ones cover earlier ones. With a page, the window scrolls it. */
  draw(shapes: Shape[], page?: Page): void;
  /** Turns display-refresh frame notifications on or off. */
  animate(active: boolean): void;
  /** Enables or disables passive hover pointer tracking (`pointer` / `pointerLeave`) for live multiplayer cursors. */
  trackPointer?(active: boolean): void;
  /** Updates the OS pointer cursor shape. */
  setCursor?(cursor: CursorKind): void;
  /** Opens a safe external URL (`https:`, `http:`, `mailto:`) in the OS default handler. */
  openUrl?(url: string): void;
  /** Opens the file dialog. What someone chooses comes as a `files` event. */
  chooseFiles?(choice: FileChoice): void;
  /** Whether files can be dropped where they are now. */
  takeFiles?(active: boolean): void;
  setTitle(title: string): void;
  /** Draws text with the app's own fonts, as `data:` URLs, from the next picture on. */
  setFonts?(fonts: Fonts): void;
  /** Plays these sounds, and no others. */
  setSounds?(sounds: SoundState[]): void;
  size(): Size;
  /** Puts text on the clipboard. */
  copy(text: string): void;
  /** Acts as if a person did this. */
  post(event: InputEvent): void;
  /** Handles window events until the window closes. JavaScript timers and I/O keep running. */
  run(): Promise<void>;
}

async function loadPlatform(): Promise<{ openWindow(options: WindowOptions, onEvent: (event: InputEvent) => void, onFrame?: () => void, shm?: ShmHost): AppWindow }> {
  switch (process.platform) {
    case "darwin":
      return import("./macos");
    case "linux":
      return import("./linux");
    case "win32":
      return import("./windows");
    default:
      throw new Error(`Windows can't be opened on ${process.platform}`);
  }
}

/** Whether the computer uses its dark theme now. */
export async function systemIsDark(): Promise<boolean> {
  return process.platform === "darwin" && (await import("./appearance")).macosIsDark();
}

/** Opens the window. */
export async function openWindow(options: WindowOptions, onEvent: (event: InputEvent) => void, onFrame?: () => void, shm?: ShmHost): Promise<AppWindow> {
  const platform = await loadPlatform();
  return platform.openWindow(options, onEvent, onFrame, shm);
}
