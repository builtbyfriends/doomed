// What an app is made of: features, and the elements that their views return.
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
      /** Milliseconds, or null to stop the timer. */
      every: (state: Infer<State>) => number | null;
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

export function feature<State extends Shape, Reads = {}, WriteInputs = {}, WriteResults = {}, Inputs = {}, Used = {}, Names extends PropertyKey = never>(
  name: string,
  definition: FeatureDefinition<State, Reads, WriteInputs, WriteResults, Inputs, Used, Names>,
): Feature<State, Reads, AllInputs<Inputs, Names>, WriteResults> {
  return Object.assign(() => drawnByDoomed(), { feature: name, definition: definition as FeatureDefinition<any, any, any, any, any, any, any> });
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
export interface Point {
  x: number;
  y: number;
}
/** What a `Canvas` shows. Positions are from its top left. */
export type Drawing =
  /** A line from point to point. Each x is followed by its y. With a fill, the area inside it has that color. */
  | { points: readonly number[]; stroke?: number; color?: Ink; fill?: Ink | null }
  | (Point & { text: string; size?: "sm" | "md" | "lg" | "xl"; color?: Ink });

const foundation = <Props>(name: string): ((props: Props) => Element) => Object.assign(() => drawnByDoomed(), { foundation: name });

export const Text = foundation<
  WithChildren & {
    size?: "sm" | "md" | "lg" | "xl";
    color?: "text" | "muted" | "danger" | "success";
    role?: "heading" | "status" | "alert";
  }
>("Text");
export const Stack = foundation<
  WithChildren & {
    gap?: Space;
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
