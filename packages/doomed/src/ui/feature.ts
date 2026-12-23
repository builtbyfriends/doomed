// What an app is made of: features, and the elements that their views return.
import { getShmWriter, type ShmAllocation } from "../window/shm";
import type { Field, Infer, Shape } from "./fields";
import type { Signal } from "./tokens";

export interface Element {
  type: any;
  props: any;
  /** Stands for the component or view that made it. That keeps the element, so nothing else can take it over. */
  by?: object;
  /** What an agent changed in how it looks. */
  style?: Record<string, string>;
}
export type Node = Element | string | number | null | undefined | boolean | Node[];

/** A request, as data. Doomed sends it. */
export type GetRequest = { get: string; query?: Record<string, string | number | boolean> };
export type WriteRequest = { post: string; body?: unknown };

/** Fetched data. Check `ready` before you use `value`. `last` is the most recent value, also while another one loads. */
export type Data<T> =
  | { status: "idle" | "loading"; ready: false; value: undefined; error: undefined; refreshing: false; last: T | undefined }
  | { status: "failed"; ready: false; value: undefined; error: string; refreshing: false; last: T | undefined }
  | { status: "ready"; ready: true; value: T; error: undefined; refreshing: boolean; last: T };

/** A write. `error` and `result` are of its last reply, until it's tried again. */
export interface WriteStatus<Result = unknown> {
  /** From the call until the reply, also while it isn't sent yet. */
  running: boolean;
  /** On its way to the server. */
  sent: boolean;
  error: string | null;
  result: Result | null;
}

type AllData<Reads, WriteResults> = { [Name in keyof Reads]: Data<Reads[Name]> } & { [Name in keyof WriteResults]: WriteStatus<WriteResults[Name]> };
type Call<Input> = {} extends Input ? (input?: {}) => void : (input: Input) => void;
type StartWrite<Input> = {} extends Input ? (input?: {}, options?: { wait: number }) => void : (input: Input, options?: { wait: number }) => void;
type StartWrites<Inputs> = { [Name in keyof Inputs]: StartWrite<Infer<Inputs[Name]>> };
type Calls<Inputs> = { [Name in keyof Inputs]: Call<Infer<Inputs[Name]>> };

/** Other features, as a view, a check or a request sees them. */
type Uses<Used> = {
  [As in keyof Used]: Used[As] extends Feature<infer State, infer Reads, infer Inputs, infer WriteResults>
    ? { state: Infer<State>; data: AllData<Reads, WriteResults>; actions: Calls<Inputs> }
    : never;
};
/** In an action they can also be told to fetch again. */
type UsesInAction<Used> = {
  [As in keyof Used]: Used[As] extends Feature<any, infer Reads, any, any> ? Uses<Used>[As] & { refresh(read: keyof Reads & string): void } : never;
};

export interface Context<Reads, WriteInputs, WriteResults, Used> {
  /** The time of this action, in milliseconds. */
  now: number;
  /** A number from 0 to 1. */
  random(): number;
  /** Each starts a write. `{ wait: 0 }` as the second input sends it without its wait. */
  writes: StartWrites<WriteInputs>;
  data: AllData<Reads, WriteResults>;
  uses: UsesInAction<Used>;
  /** Fetches a read again. The old value stays until the new one arrives. */
  refresh(read: keyof Reads & string): void;
  /** Stops this write: what isn't sent yet never is, and neither `done` nor `failed` runs for the rest. Clears its status. */
  ignore(write: keyof WriteInputs & string): void;
}

/** TypeScript only finds the actions through their inputs if one of them has an input. `Names` always has them all. */
type AllInputs<Inputs, Names extends PropertyKey> = { [Name in Names]: Name extends keyof Inputs ? Inputs[Name] : unknown };

export interface FeatureDefinition<State extends Shape, Reads, WriteInputs, WriteResults, Inputs, Used, Names extends PropertyKey> {
  /** Other features whose state and data this one reads, and whose actions it calls. */
  uses?: Used;
  /** The names that this feature had in earlier versions, so that it keeps their state. */
  was?: string | string[];
  state: State;
  /** Data to fetch. Doomed sends the request when it changes, and keeps each reply under its request. Null sends nothing. */
  reads?: {
    [Name in keyof Reads]: {
      value: Field<Reads[Name]>;
      request: (state: Infer<State>, uses: Uses<Used>) => GetRequest | null;
      /** Runs when the app gets a different value: a new reply, or the kept reply of an earlier request. */
      changed?: (state: Infer<State>, value: Reads[Name], context: Context<Reads, WriteInputs, WriteResults, Used>) => void;
    };
  };
  /** Changes outside the app. Actions start them with `writes.name(input)`. */
  writes?: {
    [Name in keyof WriteInputs]: {
      input?: WriteInputs[Name];
      request: (input: Infer<WriteInputs[Name]>) => WriteRequest;
    };
  } & {
    [Name in keyof WriteResults]: {
      result?: Field<WriteResults[Name]>;
      /** Only the reply to the newest request counts. For the others, neither `done` nor `failed` runs. */
      latest?: boolean;
      /** Writes of this feature with the same queue are sent one at a time, in the order of the calls. A failed one doesn't stop the others. */
      queue?: string;
      /** Milliseconds from the call until it's sent. Until then, another call replaces it. */
      wait?: number;
      done?: (state: Infer<State>, reply: { input: any; result: WriteResults[Name] }, context: Context<Reads, WriteInputs, WriteResults, Used>) => void;
      failed?: (state: Infer<State>, reply: { input: any; error: string }, context: Context<Reads, WriteInputs, WriteResults, Used>) => void;
      /** Reads of this feature to fetch again after the write succeeds. */
      refresh?: (keyof Reads & string)[];
    };
  };
  actions: {
    [Name in keyof Inputs]: {
      input?: Inputs[Name];
      run: (state: Infer<State>, input: Infer<Inputs[Name]>, context: Context<Reads, WriteInputs, WriteResults, Used>) => void;
    };
  } & { [Name in Names]: unknown };
  timers?: Record<
    string,
    {
      /** Milliseconds, `"frame"` for every refresh of the display, or null to stop the timer. */
      every: (state: Infer<State>) => number | "frame" | null;
      run: (state: Infer<State>, context: Context<Reads, WriteInputs, WriteResults, Used>) => void;
    }
  >;
  /** What must be true after every step. */
  checks?: Record<string, (state: Infer<State>, data: AllData<Reads, WriteResults>, uses: Uses<Used>) => boolean>;
  view: (state: Infer<State>, actions: Calls<AllInputs<Inputs, Names>>, data: AllData<Reads, WriteResults>, uses: Uses<Used>) => Node;
}

/** It is also an element: `<Contacts />`. */
export interface Feature<State = any, Reads = any, Inputs = any, WriteResults = any> {
  (props: {}): Element;
  feature: string;
  definition: FeatureDefinition<any, any, any, any, any, any, any>;
  /** Only for the types of features that use this one. */
  types?: [State, Reads, Inputs, WriteResults];
}

function drawnByDoomed(): never {
  throw new Error("Doomed draws elements. Return them from a view, and don't call them");
}

declare const __DOOMED_STRIP_CHECKS__: boolean | undefined;

export function feature<State extends Shape, Reads = {}, WriteInputs = {}, WriteResults = {}, Inputs = {}, Used = {}, Names extends PropertyKey = never>(
  name: string,
  definition: FeatureDefinition<State, Reads, WriteInputs, WriteResults, Inputs, Used, Names>,
): Feature<State, Reads, AllInputs<Inputs, Names>, WriteResults> {
  const stripped = typeof __DOOMED_STRIP_CHECKS__ !== "undefined" && __DOOMED_STRIP_CHECKS__ && definition.checks ? { ...definition, checks: undefined } : definition;
  return Object.assign(() => drawnByDoomed(), { feature: name, definition: stripped as FeatureDefinition<any, any, any, any, any, any, any> });
}

export interface App {
  title: string;
  features: Feature[];
  /** Saved state of earlier versions that nobody needs, such as "shop.query". `doomed publish` stops for anything else that is lost. */
  dropped?: string[];
  view: () => Node;
}

export const app = (definition: App): App => definition;

// The foundations. There are no other elements or styles.

export type Space = "xs" | "sm" | "md" | "lg" | "xl";
interface WithChildren {
  key?: string | number;
  children?: Node;
}

export type Ink = "text" | "muted" | Signal;
/** The fixed color tokens a `Canvas` can use, in the order their indices stand for. */
export const INKS: readonly Ink[] = ["text", "muted", "accent", "danger", "success"];
const inkIndex = (color: Ink): number =>
  color === "text" ? 0 : color === "muted" ? 1 : color === "accent" ? 2 : color === "danger" ? 3 : 4;
/** Packed binary layouts (4-byte word counts). */
export const RECT_STRIDE = 5;
export const RECT_BYTES = RECT_STRIDE * 4;
export const CIRCLE_STRIDE = 4;
export const CIRCLE_BYTES = CIRCLE_STRIDE * 4;
export const LINE_STRIDE = 6;
export const LINE_BYTES = LINE_STRIDE * 4;

/** Base packed binary drawing batch backed by zero-copy shared memory when available, or a heap ArrayBuffer. */
class PackedBatch {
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

export const isPackedBatch = (value: unknown): value is PackedBatch => value instanceof PackedBatch;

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
/** What a `Canvas` shows. Positions are from its top left. */
export type Drawing =
  /** A line from point to point. Each x is followed by its y. With a fill, the area inside it has that color. */
  | { points: readonly number[]; stroke?: number; color?: Ink; fill?: Ink | null }
  | (Point & { text: string; size?: "sm" | "md" | "lg" | "xl"; color?: Ink })
  | Rects
  | Circles
  | Lines;

const foundation = <Props>(name: string): ((props: Props) => Element) => Object.assign(() => drawnByDoomed(), { foundation: name });

export const Text = foundation<
  WithChildren & {
    size?: "sm" | "md" | "lg" | "xl";
    color?: "text" | "muted" | "danger" | "success";
    role?: "heading" | "status" | "alert";
  }
>("Text");
export type Align = "start" | "center" | "end";

export const Stack = foundation<
  WithChildren & {
    gap?: Space;
    /** Cross-axis alignment: horizontal in a column, vertical in a row. */
    align?: Align;
    /** Content pinned to the start of the stack (left in a row, top in a column). */
    start?: Node;
    /** Content pinned to the end of the stack (right in a row, bottom in a column). */
    end?: Node;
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
          /** The first child is at the start of the row, and the others are at its end. */
          spread?: boolean;
        }
    )
>("Stack");
export const Divider = foundation<{ key?: string | number }>("Divider");
export const Surface = foundation<WithChildren & { color?: "surface" | "accent" | "danger" | "success"; label?: string }>("Surface");
export const Press = foundation<
  WithChildren & {
    /** Names it for agents and screen readers. It's also what it says, unless it has children. */
    label: string;
    onPress: () => void;
    disabled?: boolean;
    selected?: boolean;
    /** `accent` is for the main action of a screen. */
    color?: Signal;
  }
>("Press");
export const Input = foundation<{
  key?: string | number;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  disabled?: boolean;
}>("Input");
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
  label: string;
  width: number;
  height: number;
  shapes: readonly Drawing[];
  onStart?: (point: Point) => void;
  onMove?: (point: Point) => void;
  disabled?: boolean;
}>("Canvas");
