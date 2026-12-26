// What an app is made of: features, synced collections/mutators, and the elements that views return.
import type { MutationRejection } from "@doomed/protocol/sync";
import type {
  PresenceActionControls,
  SyncActionControls,
  SyncDbView,
  SyncMutateCalls,
  SyncPresenceStateOf,
  SyncSchema,
} from "@doomed/sync/schema";
import type { A11yRole, ChosenFile, CursorKind, FileChoice, ShadowSize } from "@doomed/window";
import type { DrawBackdrop } from "./backdrop";
import { getShmWriter, type ShmAllocation } from "@doomed/window/shm";
import type { TileSize } from "./bento";
import type { Field, Infer, Shape } from "@doomed/protocol/fields";
import type { DragAxis } from "./motion/gesture";
import type { IconName } from "./kit/icons";
import type { MotionPreset } from "./motion";
import type { Bold } from "@doomed/window/text";
import type { CodeColor, Colors, ColorToken, PaletteToken, RadiusName, Signal, SurfaceTone, TextSize } from "@doomed/protocol/tokens";

export interface Element {
  type: any;
  props: any;
  /** Stands for the component or view that made it. That keeps the element, so nothing else can take it over. */
  by?: object;
  /** What an agent changed in how it looks. */
  style?: Record<string, string>;
}
export type Node = Element | string | number | null | undefined | boolean | Node[];

export type MaybeSyncDb<S> = S extends SyncSchema<any, any, any> ? SyncDbView<S> : {};
export type MaybeSyncMutate<S> = S extends SyncSchema<any, any, any> ? SyncMutateCalls<S> : {};
export type MaybePresenceState<S> = S extends SyncSchema<any, any, any> ? SyncPresenceStateOf<S> : Record<string, never>;

export type EventsMap = Record<string, Shape>;

/** Typed, schema-validated synchronous event bus shared across features (zero circular `uses`). */
export interface EventSchema<Events extends EventsMap = EventsMap> {
  readonly events: Events;
}

/** Declares a typed event catalog shared by features via `events` / `on` / `context.emit`. */
export function defineEvents<Events extends EventsMap>(events: Events): EventSchema<Events> {
  return { events };
}

type Call<Input> = {} extends Input ? (input?: {}) => void : (input: Input) => void;
type Calls<Inputs> = { [Name in keyof Inputs]: Call<Infer<Inputs[Name]>> };

export type MaybeEventEmit<E> = E extends EventSchema<infer Events>
  ? { readonly [Name in keyof Events]: Call<Infer<Events[Name]>> }
  : {};

/** Other features, as a view, a check, a derived selector, or an action sees them. */
type Uses<Used> = {
  [As in keyof Used]: Used[As] extends Feature<infer State, any, infer Inputs, infer Derived, any>
    ? { state: Infer<State>; actions: Calls<Inputs>; derived: Readonly<Derived> }
    : never;
};

/**
 * What a view gets for one of the features that it `uses`, for the props of a component that it passes them to:
 * `const Page = ({ state, actions }: Used<typeof Inbox>) => ...` and `<Page {...uses.Inbox} />`.
 */
export type Used<F extends Feature> = Uses<{ it: F }>["it"];

/** Imperative, deterministic UI & OS helpers exposed on action contexts (`context.ui`). */
export interface UiControls {
  /** Copies plain text to the system or browser clipboard. */
  copy(text: string): void;
  /** Opens a safe external URL (`https:`, `http:`, `mailto:`) in the OS/browser default handler. */
  openUrl(url: string): void;
  /** Overrides the active appearance theme at runtime (`"system" | "light" | "dark"`). */
  setTheme(theme: "system" | "light" | "dark"): void;
  /** Current theme mode (`"system" | "light" | "dark"`). */
  readonly theme: "system" | "light" | "dark";
  /** Replaces a palette of the design until the app closes, or adds one, such as for an accent that a person picks. */
  setPalette(name: string | PaletteToken, colors: Colors): void;
  /** Programmatically moves keyboard focus to the first enabled control with this label. */
  focus(label: string): void;
}

export interface Context<
  S,
  Used,
  State extends Shape = Shape,
  Derived extends Record<string, any> = Record<string, any>,
  E = undefined,
> {
  /** The time of this action, in milliseconds. */
  now: number;
  /** A deterministic number from 0 to 1. */
  random(): number;
  /** A deterministic, sortable unique ID (identical across client replay and server execution). */
  uid(): string;
  /** For `scoped: true` features, this mounted instance's scope key (`props.id ?? props.key ?? "default"`). */
  scopeId?: string;
  /** Read-only view of synced collections, sync status, and real-time peer presence. */
  db: MaybeSyncDb<S>;
  /** Synchronously applies optimistic mutators and enqueues them in the durable local outbox (returns pending mutation ID). */
  mutate: MaybeSyncMutate<S>;
  /** Controls for sync lifecycle: pull, retry, dismiss rejections, mutation-bound rollback, auth, and sign-out. */
  sync: SyncActionControls<Infer<State>>;
  /** Controls for ephemeral real-time presence (selections, typing, custom cursor metadata). */
  presence: PresenceActionControls<MaybePresenceState<S>>;
  /** Lazily evaluated, memoized `derived` values of this feature (automatically fresh mid-action). */
  derived: Readonly<Derived>;
  /** Synchronously emits schema-validated typed events to all listening features in the same atomic transaction. */
  emit: MaybeEventEmit<E>;
  /** Runtime UI & OS helpers (theme toggle, clipboard copy, safe external links, programmatic focus). */
  ui: UiControls;
  /** Access to other features declared in `uses`. */
  uses: Uses<Used>;
}

/** Props passed to a `scoped: true` multi-instance feature in JSX (`<Editor key={id} id={id} />`). */
export interface ScopedFeatureProps {
  id?: string | number;
  key?: string | number;
  [prop: string]: any;
}

/** TypeScript only finds the actions through their inputs if one of them has an input. `Names` always has them all. */
type AllInputs<Inputs, Names extends PropertyKey> = { [Name in Names]: Name extends keyof Inputs ? Inputs[Name] : unknown };

type EventListeners<
  E,
  State extends Shape,
  S extends SyncSchema<any, any, any> | undefined,
  Used,
  Derived extends Record<string, any>,
> = E extends EventSchema<infer Events>
  ? {
      [Name in keyof Events]?: (
        state: Infer<State>,
        payload: Infer<Events[Name]>,
        context: Context<S, Used, State, Derived, E>,
      ) => void;
    }
  : {};

export interface FeatureDefinition<
  State extends Shape,
  S extends SyncSchema<any, any, any> | undefined,
  Inputs,
  Used,
  Names extends PropertyKey,
  Derived extends Record<string, any> = {},
  E extends EventSchema<any> | undefined = undefined,
  Scoped extends boolean = false,
> {
  /** Shared sync schema (collections, mutators, presence) used by this feature. */
  sync?: S;
  /** Shared typed event catalog (`defineEvents(...)`) used for `context.emit` and `on` listeners. */
  events?: E;
  /**
   * When `true`, this feature can be mounted multiple times by key/id (`<Editor key={id} id={id} />`)
   * with isolated state, derived selectors, timers, checks, and automatic unmount garbage collection.
   */
  scoped?: Scoped;
  /** When `true` on a `scoped: true` feature, keeps unmounted instance state in memory instead of GCing on unmount. */
  keepAlive?: boolean;
  /** Other features whose state/derived values this one reads and whose actions it calls. */
  uses?: Used;
  /** The names that this feature had in earlier versions, so that it keeps their state. */
  was?: string | string[];
  state: State;
  /**
   * Incremental memoized derived selectors (Salsa-style DAG with fine-grained field/collection tracking
   * and `deepEquals` early-cutoff). Accessible in `view`, `checks`, `shortcuts`, `context.derived`, and `uses.<as>.derived`.
   */
  derived?: {
    [K in keyof Derived]: (
      state: Infer<NoInfer<State>>,
      db: MaybeSyncDb<NoInfer<S>>,
      uses: Uses<NoInfer<Used>>,
      derived: Readonly<Record<string, any>>,
    ) => Derived[K];
  };
  actions: {
    [Name in keyof Inputs]: {
      input?: Inputs[Name];
      run: (
        state: Infer<NoInfer<State>>,
        input: Infer<Inputs[Name]>,
        context: Context<NoInfer<S>, NoInfer<Used>, NoInfer<State>, NoInfer<Derived>, NoInfer<E>>,
      ) => void;
    };
  } & { [Name in Names]: unknown };
  /** Synchronous listeners for typed events declared in `events` (participate in the emitter's atomic rollback). */
  on?: EventListeners<NoInfer<E>, NoInfer<State>, NoInfer<S>, NoInfer<Used>, NoInfer<Derived>>;
  timers?: Record<
    string,
    {
      /** Milliseconds, `"frame"` for every refresh of the display, or null to stop the timer. */
      every: (state: Infer<NoInfer<State>>, db: MaybeSyncDb<NoInfer<S>>) => number | "frame" | null;
      run: (
        state: Infer<NoInfer<State>>,
        context: Context<NoInfer<S>, NoInfer<Used>, NoInfer<State>, NoInfer<Derived>, NoInfer<E>>,
      ) => void;
    }
  >;
  /** Global keyboard shortcuts (e.g. `"mod+k"`, `"mod+n"`, `"mod+shift+z"`). `"mod"` maps to Cmd on macOS and Ctrl elsewhere. */
  shortcuts?: Record<
    string,
    (
      state: Infer<NoInfer<State>>,
      actions: Calls<AllInputs<Inputs, Names>>,
      db: MaybeSyncDb<NoInfer<S>>,
      uses: Uses<NoInfer<Used>>,
      derived: Readonly<NoInfer<Derived>>,
    ) => void
  >;
  /** Optional hook called deterministically when the server permanently rejects a mutation. */
  onRejected?: (
    state: Infer<NoInfer<State>>,
    rejection: MutationRejection,
    context: Context<NoInfer<S>, NoInfer<Used>, NoInfer<State>, NoInfer<Derived>, NoInfer<E>>,
  ) => void;
  /** Invariants that must remain true after every step (including optimistic & offline states). */
  checks?: Record<
    string,
    (
      state: Infer<NoInfer<State>>,
      db: MaybeSyncDb<NoInfer<S>>,
      uses: Uses<NoInfer<Used>>,
      derived: Readonly<NoInfer<Derived>>,
    ) => boolean
  >;
  view: (
    state: Infer<NoInfer<State>>,
    actions: Calls<AllInputs<Inputs, Names>>,
    db: MaybeSyncDb<NoInfer<S>>,
    uses: Uses<NoInfer<Used>>,
    derived: Readonly<NoInfer<Derived>>,
    props: [NoInfer<Scoped>] extends [true] ? ScopedFeatureProps : {},
  ) => Node;
}

/** It is also an element: `<Inbox />` (or `<Editor id={docId} />` when `scoped: true`). */
export interface Feature<
  State = any,
  S = any,
  Inputs = any,
  Derived extends Record<string, any> = Record<string, any>,
  Scoped extends boolean = boolean,
> {
  (props: [Scoped] extends [true] ? ScopedFeatureProps : {}): Element;
  feature: string;
  definition: FeatureDefinition<any, any, any, any, any, any, any, any>;
  /** Only for the types of features that use this one. */
  types?: [State, S, Inputs, Derived, Scoped];
}

function drawnByDoomed(): never {
  throw new Error("Doomed draws elements. Return them from a view, and don't call them");
}

declare const __DOOMED_STRIP_CHECKS__: boolean | undefined;

export function feature<
  State extends Shape,
  S extends SyncSchema<any, any, any> | undefined = undefined,
  Inputs = {},
  Used = {},
  Names extends PropertyKey = never,
  Derived extends Record<string, any> = {},
  E extends EventSchema<any> | undefined = undefined,
  Scoped extends boolean = false,
>(
  name: string,
  definition: FeatureDefinition<State, S, Inputs, Used, Names, Derived, E, Scoped>,
): Feature<State, S, AllInputs<Inputs, Names>, Derived, Scoped> {
  const stripped = typeof __DOOMED_STRIP_CHECKS__ !== "undefined" && __DOOMED_STRIP_CHECKS__ && definition.checks ? { ...definition, checks: undefined } : definition;
  return Object.assign(() => drawnByDoomed(), {
    feature: name,
    definition: stripped as FeatureDefinition<any, any, any, any, any, any, any, any>,
  });
}

export interface App<S extends SyncSchema<any, any, any> | undefined = SyncSchema<any, any, any> | undefined> {
  title: string;
  /** Shared sync schema for normalized collections, optimistic mutators, and live presence. */
  sync?: S;
  /** Optional shared typed event catalog (`defineEvents(...)`). */
  events?: EventSchema<any>;
  /**
   * Optional declarative sync scope derived from feature states (e.g. active workspace or filter window).
   * Returning `null` pauses sync (for example, while signed out).
   */
  scope?: (features: Record<string, { state: any }>) => Record<string, unknown> | null;
  /**
   * The theme and the palettes that the state asks for, such as an accent that a person picked. They show from the first
   * picture on, also after a restart, which what an action did with `ui.setTheme` doesn't.
   */
  look?: (features: Record<string, { state: any }>) => { theme?: "system" | "light" | "dark"; palettes?: Record<string, Colors> };
  features: Feature[];
  /** Saved state of earlier versions that nobody needs, such as "shop.query". `doomed publish` stops for anything else that is lost. */
  dropped?: string[];
  view: () => Node;
}

export const app = <S extends SyncSchema<any, any, any> | undefined = undefined>(definition: App<S>): App<S> => definition;

// The foundations. There are no other elements or styles.

export type Space = "xs" | "sm" | "md" | "lg" | "xl";
/** A token, or pixels where a design needs an exact size. */
export type Gap = "none" | Space | number;
/** The same all around, or `x` for the sides and `y` for the top and bottom. */
export type Padding = "none" | "xs" | "sm" | "md" | "lg" | number | { x: Gap; y: Gap };
/** The same as `Padding`, but only with tokens. */
export type TokenPadding = "none" | Space | { x: "none" | Space; y: "none" | Space };
/** The room at each side. `x` is for the left and right, and `y` for the top and bottom, unless one of them has its own. */
export type SidePadding = { x?: Gap; y?: Gap; top?: Gap; right?: Gap; bottom?: Gap; left?: Gap };
interface WithChildren {
  key?: string | number;
  children?: Node;
}

export type Ink = "text" | "muted" | Signal;
/** The fixed color tokens a `Canvas` can use, in the order their indices stand for. */
export const INKS: readonly Ink[] = ["text", "muted", "accent", "info", "warning", "danger", "success"];
const inkIndex = (color: Ink): number =>
  color === "text"
    ? 0
    : color === "muted"
      ? 1
      : color === "accent"
        ? 2
        : color === "info"
          ? 3
          : color === "warning"
            ? 4
            : color === "danger"
              ? 5
              : 6;
/** Packed binary layouts (4-byte word counts). */
export const RECT_STRIDE = 5;
export const RECT_BYTES = RECT_STRIDE * 4;
export const CIRCLE_STRIDE = 4;
export const CIRCLE_BYTES = CIRCLE_STRIDE * 4;
export const LINE_STRIDE = 6;
export const LINE_BYTES = LINE_STRIDE * 4;

const PACKED_BATCH_TAG = Symbol.for("doomed.packedBatch");

/** Base packed binary drawing batch backed by zero-copy shared memory when available, or a heap ArrayBuffer. */
class PackedBatch {
  readonly [PACKED_BATCH_TAG] = true;
  protected buffer: ArrayBuffer;
  protected byteOffset: number;
  protected capacityBytes: number;
  protected floats: Float32Array;
  protected uints: Uint32Array;
  private shm: ShmAllocation | undefined;
  count = 0;

  constructor(
    readonly kind: "rects" | "circles" | "lines",
    readonly stride: number,
    capacity = 64,
  ) {
    const byteLength = Math.max(1, capacity) * stride * 4;
    const allocated = getShmWriter()?.alloc(byteLength);
    if (allocated) {
      this.shm = allocated;
      this.buffer = allocated.buffer;
      this.byteOffset = allocated.byteOffset;
      this.capacityBytes = allocated.byteLength;
    } else {
      this.buffer = new ArrayBuffer(byteLength);
      this.byteOffset = 0;
      this.capacityBytes = byteLength;
    }
    this.floats = new Float32Array(this.buffer, this.byteOffset, this.capacityBytes >> 2);
    this.uints = new Uint32Array(this.buffer, this.byteOffset, this.capacityBytes >> 2);
  }

  /** Shared memory reference if this batch lives in zero-copy shared memory. */
  shmRef(): { offset: number; length: number; slot: number; gen: number } | undefined {
    if (!this.shm) return undefined;
    return { offset: this.shm.byteOffset, length: this.count * this.stride * 4, slot: this.shm.slot, gen: this.shm.gen };
  }

  /** The packed bytes of the shapes added so far (used when not in shared memory). */
  bytes(): Uint8Array {
    const length = this.count * this.stride * 4;
    if (this.byteOffset === 0 && length === this.buffer.byteLength) return new Uint8Array(this.buffer);
    // IPC copies the backing ArrayBuffer, so trim when much capacity is unused.
    if (this.byteOffset === 0 && length >= this.buffer.byteLength * 0.75) return new Uint8Array(this.buffer, 0, length);
    return new Uint8Array(this.buffer.slice(this.byteOffset, this.byteOffset + length));
  }

  /** The packed bytes with all positions and sizes multiplied. The last number of each shape is its color. */
  scaledBytes(scale: number): Uint8Array {
    const bytes = this.bytes().slice();
    const floats = new Float32Array(bytes.buffer);
    for (let index = 0; index < floats.length; index++) {
      if (index % this.stride !== this.stride - 1) floats[index] = floats[index]! * scale;
    }
    return bytes;
  }

  /** Direct typed-array views over the packed shape records (for zero-copy rendering in browsers and tests). */
  view(): { floats: Float32Array; uints: Uint32Array; count: number; stride: number } {
    return { floats: this.floats, uints: this.uints, count: this.count, stride: this.stride };
  }

  equals(other: PackedBatch): boolean {
    if (this.kind !== other.kind || this.count !== other.count) return false;
    if (this.count === 0) return true;
    // Fast reject when the first item differs (common during animations).
    if (this.floats[0] !== other.floats[0] || this.floats[1] !== other.floats[1]) return false;
    const words = this.count * this.stride;
    const a = this.uints;
    const b = other.uints;
    for (let i = 0; i < words; i++) if (a[i] !== b[i]) return false;
    return true;
  }

  protected grow(): void {
    const used = this.count * this.stride * 4;
    const nextSize = this.capacityBytes * 2;
    const next = new ArrayBuffer(nextSize);
    new Uint8Array(next).set(new Uint8Array(this.buffer, this.byteOffset, used));
    this.shm = undefined;
    this.buffer = next;
    this.byteOffset = 0;
    this.capacityBytes = nextSize;
    this.floats = new Float32Array(next);
    this.uints = new Uint32Array(next);
  }
}

/** Many filled rectangles stored as plain numbers, so thousands can move at once. */
export class Rects extends PackedBatch {
  constructor(capacity = 64) {
    super("rects", RECT_STRIDE, capacity);
  }

  /** Adds a filled rectangle, from the top left of the canvas. */
  add(x: number, y: number, width: number, height: number, color: Ink = "text"): this {
    const count = this.count;
    const offset = count * RECT_STRIDE;
    if (offset + RECT_STRIDE > this.floats.length) this.grow();
    const floats = this.floats;
    floats[offset] = x;
    floats[offset + 1] = y;
    floats[offset + 2] = width;
    floats[offset + 3] = height;
    this.uints[offset + 4] = inkIndex(color);
    this.count = count + 1;
    return this;
  }
}

/** Many filled circles stored as plain numbers. */
export class Circles extends PackedBatch {
  constructor(capacity = 64) {
    super("circles", CIRCLE_STRIDE, capacity);
  }

  /** Adds a filled circle centered at `(x, y)` with `radius`. */
  add(x: number, y: number, radius: number, color: Ink = "text"): this {
    const count = this.count;
    const offset = count * CIRCLE_STRIDE;
    if (offset + CIRCLE_STRIDE > this.floats.length) this.grow();
    const floats = this.floats;
    floats[offset] = x;
    floats[offset + 1] = y;
    floats[offset + 2] = radius;
    this.uints[offset + 3] = inkIndex(color);
    this.count = count + 1;
    return this;
  }
}

/** Many line segments with round caps stored as plain numbers. */
export class Lines extends PackedBatch {
  constructor(capacity = 64) {
    super("lines", LINE_STRIDE, capacity);
  }

  /** Adds a line segment from `(x1, y1)` to `(x2, y2)` with thickness `stroke`. */
  add(x1: number, y1: number, x2: number, y2: number, stroke = 2, color: Ink = "text"): this {
    const count = this.count;
    const offset = count * LINE_STRIDE;
    if (offset + LINE_STRIDE > this.floats.length) this.grow();
    const floats = this.floats;
    floats[offset] = x1;
    floats[offset + 1] = y1;
    floats[offset + 2] = x2;
    floats[offset + 3] = y2;
    floats[offset + 4] = stroke;
    this.uints[offset + 5] = inkIndex(color);
    this.count = count + 1;
    return this;
  }
}

export const isPackedBatch = (value: unknown): value is PackedBatch =>
  value instanceof PackedBatch || (typeof value === "object" && value !== null && (value as Record<symbol, unknown>)[PACKED_BATCH_TAG] === true);

/** Creates a batch of filled rectangles for a `Canvas`. */
export const rects = (capacity?: number): Rects => new Rects(capacity);
/** Creates a batch of filled circles for a `Canvas`. */
export const circles = (capacity?: number): Circles => new Circles(capacity);
/** Creates a batch of line segments for a `Canvas`. */
export const lines = (capacity?: number): Lines => new Lines(capacity);

export interface Point {
  x: number;
  y: number;
}
/** Semantic token color or direct `0xRRGGBB` hex for rich vector `Canvas` drawings. */
export type CanvasColor =
  | Ink
  | SurfaceTone
  | "background"
  | "control"
  | "border"
  | "borderStrong"
  | "contrast"
  | "onAccent"
  | "onContrast"
  | ColorToken
  | number;

/** From the `color` of a box or a circle to another one. */
export interface Gradient {
  to: CanvasColor;
  /** How much of the second color shows, from 0 to 1. With 0, the first one fades away. */
  toAlpha?: number;
  /** Where it goes, in degrees: 0 is up, 90 is right. Down without this. */
  angle?: number;
  /** From the middle to the edges, without an angle. */
  radial?: boolean;
}

/** What a `Canvas` shows. Positions are from its top left. */
export type Drawing =
  /** A line from point to point. Each x is followed by its y. With a fill, the area inside it has that color. */
  | { points: readonly number[]; stroke?: number; color?: CanvasColor; fill?: CanvasColor | null; alpha?: number }
  /** A rounded rectangle with optional border, opacity, and elevation shadow. */
  | {
      box: true;
      x: number;
      y: number;
      width: number;
      height: number;
      radius?: number;
      color?: CanvasColor;
      gradient?: Gradient;
      border?: CanvasColor;
      borderWidth?: number;
      alpha?: number;
      shadow?: ShadowSize;
    }
  /** A smooth anti-aliased circle or ring centered at `(x, y)` with `radius`. */
  | {
      circle: true;
      x: number;
      y: number;
      radius: number;
      color?: CanvasColor;
      gradient?: Gradient;
      border?: CanvasColor;
      borderWidth?: number;
      alpha?: number;
      shadow?: ShadowSize;
    }
  | (Point & { text: string; size?: TextSize; color?: CanvasColor; bold?: Bold; mono?: boolean; serif?: boolean; italic?: boolean; align?: Align; alpha?: number })
  | Rects
  | Circles
  | Lines;

const foundation = <Props>(name: string): ((props: Props) => Element) => Object.assign(() => drawnByDoomed(), { foundation: name });

export type TextWeight = "regular" | "medium" | "bold";

/**
 * Text. A `Text` inside another one is a part of its sentence with its own `color`, `weight`, `mono`, `serif`, `italic`, `mark` or `bar`:
 * `<Text mono><Text color="keyword">const</Text> rate = <Text color="number">0.2</Text></Text>`
 */
export const Text = foundation<
  WithChildren & {
    size?: TextSize;
    color?: "text" | "muted" | Signal | CodeColor | ColorToken;
    role?: "heading" | "status" | "alert";
    /** Explicit font weight without misusing `role="heading"`. */
    weight?: TextWeight;
    /** Uses a monospace system font for code, diffs, IDs, and tabular data. */
    mono?: boolean;
    /** Uses an editorial serif font (Georgia / New York) for display headings and literary copy. */
    serif?: boolean;
    /** Slanted, for stress, titles of works and foreign words. */
    italic?: boolean;
    /** Colors the room behind the text, such as behind words that are new. */
    mark?: Signal | ColorToken;
    /** A thin upright line before the text, as high as the row. It takes no room, so the text stays where it is. It shows where words are gone. */
    bar?: Signal | ColorToken;
    /** A line under the text or through it. */
    line?: "under" | "through";
    /** Horizontal text alignment within the available width. */
    align?: Align;
    /** Clamps wrapped output to at most `maxLines` lines, adding an ellipsis when truncated. */
    maxLines?: number;
    /** Convenience shorthand for `maxLines={1}`. */
    truncate?: boolean;
    /** How high each line is, in pixels, such as more room for text to read. Without it, the size decides. */
    lineHeight?: number;
    /** Caps line measure to a comfortable reading width (~65 characters) inside wide containers. */
    prose?: boolean;
  }
>("Text");
export type Align = "start" | "center" | "end";
export type WidthRole = "sidebar" | "fill";
export type HeightRole = "fill";
export type RovingOrientation = "horizontal" | "vertical" | "both";
export type Placement =
  | "bottom-start"
  | "bottom"
  | "bottom-end"
  | "top-start"
  | "top"
  | "top-end"
  | "right-start"
  | "right"
  | "left-start"
  | "left";

/** Keyboard event delivered to scoped `onKey` handlers (return `true` to consume and stop propagation). */
export interface KeyEvent {
  key: string;
  text: string;
  shift: boolean;
  /** `Cmd` on macOS, `Ctrl` on Windows/Linux. */
  mod: boolean;
  alt: boolean;
  control: boolean;
  repeat?: boolean;
}

/** Pointer modifier state passed to `Press.onPress(event)`. */
export interface PressEvent {
  shift: boolean;
  mod: boolean;
  alt: boolean;
}

/** Deterministic pointer drag coordinates & normalized `[0..1]` track ratios for sliders, splitters, and reorderables. */
export interface DragEvent {
  x: number;
  y: number;
  startX: number;
  startY: number;
  dx: number;
  dy: number;
  width: number;
  height: number;
  ratioX: number;
  ratioY: number;
  /** Pointer speed in pixels per millisecond. It's 0 if the pointer rested before the release. */
  vx: number;
  vy: number;
  /**
   * The elements with an `id` under the pointer, innermost first, without the one that is dragged.
   * The ratios say where in the element the pointer is: `ratioY > 0.5` is its lower half.
   */
  over: { id: string; ratioX: number; ratioY: number }[];
  shift: boolean;
  mod: boolean;
  alt: boolean;
}

/** Semantic WAI-ARIA / VoiceOver role and state metadata attached by composable behaviors. */
export interface A11yProps {
  role?: A11yRole;
  /** The name of a group that has no `label`, for screen readers. */
  label?: string;
  /** Screen readers skip it, because something else says the same. */
  hidden?: boolean;
  expanded?: boolean;
  checked?: boolean | "mixed";
  level?: number;
  valueMin?: number;
  valueMax?: number;
  valueNow?: number;
  activeDescendant?: string;
  controls?: string;
}

/** Where a part of a drawing is, as ratios of the drawing's size: `x: 0.5` is the middle. */
export interface PartPlace {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Where parts overlap, a press is for the highest one. The order of the parts is the order for Tab. */
  layer?: number;
}

/** From 0 to 1, from the element's top left. */
export interface HoverPoint {
  ratioX: number;
  ratioY: number;
}

export interface WheelMove extends HoverPoint {
  /** How far to move what is shown, in pixels. */
  dx: number;
  dy: number;
  /** What to multiply the zoom with. 1 is no zoom. */
  zoom: number;
}

interface InteractiveProps {
  /** Stable semantic ID used by anchored overlays (`anchor`), focus recovery, and ARIA references. */
  id?: string;
  /** Semantic WAI-ARIA / native accessibility metadata. */
  a11y?: A11yProps;
  /** Scoped keydown handler dispatched bottom-up from the focused element; return `true` to consume. */
  onKey?: (event: KeyEvent) => boolean | void;
  /** Fires on pointer hover enter (`true`) and leave (`false`). */
  onHoverChange?: (hovered: boolean) => void;
  /** Where the pointer is while no button is down, and `null` when it leaves. */
  onHoverMove?: (at: HoverPoint | null) => void;
  /** A pinch, or the wheel with Command or Control. While this has the focus, also the wheel alone. The page then doesn't scroll. */
  onWheel?: (event: WheelMove) => void;
  /** It got the focus. After a click, don't move what is under the pointer. */
  onFocus?: (from: "key" | "pointer") => void;
  /** The focus went to something else, such as to write a number in the usual way when someone is done with it. */
  onBlur?: () => void;
  /** Gets the files that someone dropped on this, or chose after a press with `chooseFiles`. */
  onFiles?: (files: ChosenFile[]) => void;
  /** Someone holds files over this (`true`), or no longer (`false`). */
  onFilesOver?: (over: boolean) => void;
  /** Optional cursor shape override when hovered. */
  cursor?: CursorKind;
  /** Drag threshold in pixels before claiming the pointer gesture arena (default 4; set `0` for immediate tracks like sliders). */
  dragSlop?: number;
  /**
   * The element follows the pointer along this axis while it's dragged. After the release, it springs to where the layout has it.
   * Elements with `drag` also glide when their order changes, so give them a `key`.
   */
  drag?: DragAxis;
  /** The `id` of an element inside this one that the ratios, `width` and `height` of `DragEvent` are measured on, such as a slider's track. */
  dragTrack?: string;
  /** With `roving`: the `id` of the member that is the Tab stop. When it changes while the group has the focus, the focus moves there, also when the focused one goes away. */
  active?: string | null;
  onDragStart?: (event: DragEvent) => void;
  onDragMove?: (event: DragEvent) => void;
  onDragEnd?: (event: DragEvent & { cancelled: boolean }) => void;
}

interface BackdropProps {
  /**
   * What is drawn behind the children, such as moving shapes. It gets the size of the element and gives the shapes of a
   * `Canvas`, from the top left. It's only decoration: it never changes the layout, takes clicks, or is read to someone.
   * It stands still for people who turned on reduced motion.
   */
  backdrop?: DrawBackdrop;
}

export const Icon = foundation<{
  key?: string | number;
  name: IconName | (string & {});
  size?: 12 | 16 | 20;
  color?: Ink | ColorToken;
  /** Optional accessible label when the icon stands alone. */
  label?: string;
}>("Icon");

export const Stack = foundation<
  WithChildren &
    InteractiveProps &
    BackdropProps & {
    gap?: Gap;
    /** Space inside: one token or number of pixels all around, or for some sides, such as `{ x: "md", bottom: 6 }`. */
    padding?: Gap | SidePadding;
    /** Cross-axis alignment: horizontal in a column, vertical in a row. */
    align?: Align;
    /** Semantic width inside a horizontal row (`sidebar` = token sidebar width, `fill` = share remaining space). */
    width?: WidthRole;
    /** Maximum content width in logical pixels (centers/clamps wide prose columns). */
    maxWidth?: number;
    /** The least height in pixels. A row keeps its children in the middle of it, or where `align` puts them. */
    minHeight?: number;
    /** Stretches the stack to fill available vertical height (pins `end` slot to bottom). */
    height?: HeightRole;
    /** Where the children of a column go when it's taller than they are. */
    justify?: Align;
    /** How much of a `bento` grid it takes. */
    tile?: TileSize;
    /** Left indentation token for nested tree items (`sm` = 16px, `md` = 28px). */
    indent?: "sm" | "md";
    /** Draws a subtle 1px vertical tree connector along the left of an indented column. */
    guide?: boolean;
    /** Collapses descendant controls into a single `Tab` stop for roving arrow-key navigation. */
    roving?: RovingOrientation;
    /** Token-locked spring animation preset for layout moves, enter, and exit transitions. */
    motion?: MotionPreset;
    /** Content pinned to the start of the stack (left in a row, top in a column). */
    start?: Node;
    /** Content pinned to the end of the stack (right in a row, bottom in a column). */
    end?: Node;
    /** Stays at the bottom of a column, over what the `Scroll` before it shows. That can scroll until its end is above this. */
    dock?: Node;
    /** Optional secondary-click (right-click) handler. */
    onContextMenu?: () => void;
    /** Gets the size of the stack in pixels when it's first shown and each time it changes, such as for a `Canvas` as large as its room. */
    onSize?: (size: { width: number; height: number }) => void;
    /** Names the group for agents and screen readers. */
    label?: string;
  } & (
      | {
          direction?: "column";
          /** A thin line between the children, as in a list. */
          divided?: boolean;
        }
      | {
          direction: "row";
          /** A thin vertical hairline between panes in a split row. */
          divided?: boolean;
          /** The first child is at the start of the row, and the others are at its end. */
          spread?: boolean;
        }
    )
>("Stack");
export const Divider = foundation<{ key?: string | number }>("Divider");
export const Surface = foundation<
  WithChildren &
    InteractiveProps &
    BackdropProps & {
    color?: SurfaceTone | Signal | "control" | "contrast" | ColorToken;
    /** Gives the color tokens other values in this surface and everything in it: a palette name or `PaletteToken`. */
    palette?: string | PaletteToken;
    /** Light or dark for this surface and everything in it, whatever the app has. `system` follows the computer. */
    theme?: "system" | "light" | "dark";
    /** Semantic width inside a horizontal row (`sidebar` = token sidebar width, `fill` = share remaining space). */
    width?: WidthRole;
    /** Maximum content width in logical pixels. A `sidebar` is this wide, instead of `design.layout.sidebar`. */
    maxWidth?: number;
    /** The least height in pixels, with its padding. */
    minHeight?: number;
    /** Stretches the surface to fill available vertical height. */
    height?: HeightRole;
    /** How much of a `bento` grid it takes. */
    tile?: TileSize;
    /** Space inside (defaults to `md`): one token or number of pixels all around, or `{ x, y }` with one for the sides and one for the top and bottom. */
    padding?: Padding;
    /** Corner radius token (defaults to `md`; use `none` for full-bleed panes or `full` for pills). */
    radius?: "none" | RadiusName;
    /** Border style (`none` for flat bubbles/panes, `strong` for elevated composer pills). */
    border?: "default" | "strong" | "none";
    /**
     * What is behind it shows through, blurred, as `design.glass` says for its color. Glass on glass covers as much as one.
     * It has no scrolling of its own, so what is long goes in a `Scroll`.
     */
    glass?: boolean;
    /** Soft ambient elevation shadow (`sm` for cards/pills, `md` for raised wells, `lg` for overlays). */
    shadow?: ShadowSize;
    /** Collapses descendant controls into a single `Tab` stop for roving arrow-key navigation. */
    roving?: RovingOrientation;
    /** Token-locked spring animation preset for layout moves, size morphs, enter, and exit transitions. */
    motion?: MotionPreset;
    /** Optional secondary-click (right-click) handler. */
    onContextMenu?: () => void;
    label?: string;
  }
>("Surface");
export const Press = foundation<
  WithChildren &
    InteractiveProps & {
    /** Names it for agents and screen readers. It's also what it says, unless it has children. */
    label: string;
    onPress: (event?: PressEvent) => void;
    /** A press opens the file dialog. `onFiles` gets what someone chooses, and nothing if they cancel. */
    chooseFiles?: FileChoice;
    /** Optional secondary-click (right-click) handler. */
    onContextMenu?: () => void;
    disabled?: boolean;
    selected?: boolean;
    /** `ghost` = borderless, `solid` = high-contrast fill, `outline` = surface + strong border, `line` = only a thin border, solid when selected. */
    variant?: "default" | "ghost" | "solid" | "outline" | "line";
    /** Corner radius token (`full` for capsule buttons and circular icon buttons). */
    radius?: "none" | RadiusName;
    /** Tighter inner padding for sidebar rows, top-bar tabs, and compact icon buttons. */
    compact?: boolean;
    /** Space inside, in place of what `compact` or the usual button has: one token all around, or `{ x, y }`. */
    padding?: TokenPadding;
    /** No inner padding, for a part of a dense row, such as the number of a line of code. */
    flush?: boolean;
    /**
     * Makes it a part of the drawing that is the first child of the same `Stack`: it has no look except the focus ring, and
     * the pointer goes through it to the drawing. `Pad` has `parts` for this.
     */
    at?: PartPlace;
    /** The focus stays where it is, such as in the field above a list of results. Tab doesn't stop here. */
    keepFocus?: boolean;
    /** The Tab key doesn't stop here, for a drawing whose parts get the focus. */
    skipTab?: boolean;
    /** Semantic width role (`fill` stretches button to full container width). */
    width?: WidthRole;
    /** Token-locked spring animation preset (`effects` hover/selection is automatic by default; pass `spatial` for shared-element glides). */
    motion?: MotionPreset;
    /** `accent` is for the main action of a screen; accepts built-in signals or typed `ColorToken`s. */
    color?: Signal | ColorToken;
    /** Soft ambient elevation shadow (e.g. `"sm"` for raised segmented pills). */
    shadow?: ShadowSize;
  }
>("Press");
export const Input = foundation<
  InteractiveProps & {
    key?: string | number;
    label: string;
    value: string;
    /** Optional visible placeholder text (defaults to `label`). */
    placeholder?: string;
    width?: WidthRole;
    /** `plain` removes the inner box/border so the field sits seamlessly inside a pill composer. */
    variant?: "default" | "plain";
    /** Masks typed characters on screen, in VoiceOver, on web (`type="password"`), and in agent outputs. */
    secure?: boolean;
    /** Agents get `[redacted]` instead of the value, and the person still sees it. On for labels such as "Card number", "CVC" and "Password". */
    hideFromAgents?: boolean;
    /** Enables multi-line wrapped input (`Shift+Enter` inserts newline when `onSubmit` is set). */
    multiline?: boolean;
    /** Visible line count when `multiline` is true (default 3). */
    rows?: number;
    onChange: (value: string) => void;
    onSubmit?: () => void;
    disabled?: boolean;
  }
>("Input");
/** Multi-line text field supporting wrapped lines, Shift+Enter newlines, IME composition, and Cmd+Z undo/redo. */
export const TextArea = foundation<
  InteractiveProps & {
    key?: string | number;
    label: string;
    value: string;
    placeholder?: string;
    /** Agents get `[redacted]` instead of the value, and the person still sees it. */
    hideFromAgents?: boolean;
    rows?: number;
    width?: WidthRole;
    variant?: "default" | "plain";
    onChange: (value: string) => void;
    onSubmit?: () => void;
    disabled?: boolean;
  }
>("TextArea");
/** Independent scrollable container with strict overflow clipping and optional `stickToBottom` for feeds/chats. */
export const Scroll = foundation<
  WithChildren &
    InteractiveProps & {
      label?: string;
      /**
       * `row` is one line that moves sideways, such as a strip of tags or pictures. It fades out where there is more.
       * With `height="fill"` it takes the height that is left, as for the columns of a board. A child with `height="fill"`
       * is as high as the row, and one with `width="fill"` is as wide as its `maxWidth`, or as the row if that is less.
       */
      direction?: "column" | "row";
      gap?: Gap;
      width?: WidthRole;
      height?: HeightRole;
      maxHeight?: number;
      roving?: RovingOrientation;
      /** Automatically keeps the scroll container pinned to the bottom as new content arrives. */
      stickToBottom?: boolean;
      /** Optional virtual scrollable content height in px (used by `VirtualList`). */
      contentHeight?: number;
      /** Optional vertical offset in px applied to children inside a virtualized scroll area. */
      contentOffset?: number;
      /** Scrolls to this offset in px when the value changes. Give back what `onScroll` said to keep both in step. */
      scrollTop?: number;
      /** Fires when the scroll container's vertical offset changes. */
      /** Where it is in px, and if that is the end of it. */
      onScroll?: (scrollTop: number, atEnd: boolean) => void;
    }
>("Scroll");
/**
 * Equal-track multi-column grid layout (fixed column count or responsive `"auto"`). With `layout="bento"`, children
 * take the size in their `tile`, fill all gaps, and get fewer columns in a narrow window. `Bento` has the usual settings.
 */
export const Grid = foundation<
  WithChildren &
    InteractiveProps & {
      columns?: number | "auto";
      layout?: "rows" | "bento";
      /** Minimum track width in logical pixels when `columns="auto"` (default 220) or `layout="bento"` (default 240). */
      minColumnWidth?: number;
      gap?: Gap;
      width?: WidthRole;
      roving?: RovingOrientation;
      label?: string;
    }
>("Grid");
/** Floating z-layer for modals (backdrop + focus trap), anchored popovers, and non-blocking toasts. */
export const Overlay = foundation<
  WithChildren &
    InteractiveProps & {
      label: string;
      open: boolean;
      kind?: "modal" | "popover" | "toast";
      /** Element `id` to anchor a popover next to with automatic viewport flip/shift. */
      anchor?: string;
      /** Explicit viewport-relative point to anchor a popover or context menu at. */
      anchorPoint?: Point;
      /** Preferred popover placement relative to `anchor` (defaults to `"bottom-start"`). */
      placement?: Placement;
      /** For a submenu: the popover that has the anchor stays usable, and a press there doesn't dismiss this one. */
      attached?: boolean;
      /** Pixel gap between anchor edge and floating overlay (defaults to `6`). */
      offset?: number;
      /** How wide a popover can get (defaults to `320`). It never gets wider than the window. */
      maxWidth?: number;
      /** Set `false` for AlertDialog so clicking outside the backdrop does not dismiss. */
      dismissOnOutsidePress?: boolean;
      /** Set `false` to prevent Escape from dismissing the overlay (defaults to `true`). */
      dismissOnEscape?: boolean;
      /** Edge docking for modal Drawer sheets (`left` / `right` full-height, `bottom` full-width). */
      side?: "left" | "right" | "bottom";
      onDismiss?: () => void;
    }
>("Overlay");
/** Bitmap image rendered from a file path, `data:` URI, or URL. */
export const Image = foundation<{
  key?: string | number;
  label: string;
  src: string;
  width: number;
  height: number;
  fit?: "cover" | "contain";
  radius?: "none" | RadiusName;
}>("Image");
/** Plays a sound file in browsers and macOS windows. It has no size. */
export const Sound = foundation<{
  key?: string | number;
  /** A URL, such as the one from `import url from "./hello.mp3"`. */
  src: string;
  playing: boolean;
  /** Seconds from the start. The sound follows it, so keep it in state and add to it with a timer. Without it, the sound plays once. */
  at?: number;
  /** 2 is twice as fast. */
  rate?: number;
  /** From 0 to 1. */
  volume?: number;
}>("Sound");
/** Interactive external link opening safe `https:` / `http:` / `mailto:` URLs. */
export const Link = foundation<
  WithChildren & {
    label: string;
    href: string;
    onOpen?: (href: string) => void;
    disabled?: boolean;
  }
>("Link");
export const Choice = foundation<{
  key?: string | number;
  label: string;
  value: string;
  options: readonly (string | { value: string; label: string })[];
  onChange: (value: string) => void;
  disabled?: boolean;
}>("Choice");
/** Free drawing. `onStart` and `onMove` get the points of each line that someone draws in it. */
export const Canvas = foundation<{
  key?: string | number;
  /** Stable ID, for `dragTrack` and `DragEvent.over`. */
  id?: string;
  label: string;
  width: number;
  height: number;
  shapes: readonly Drawing[];
  /** Transparent, borderless decorative canvas that skips hit-testing unless `onStart`/`onMove` is provided. */
  plain?: boolean;
  onStart?: (point: Point) => void;
  onMove?: (point: Point) => void;
  /** The end of a line. */
  onEnd?: () => void;
  disabled?: boolean;
}>("Canvas");
