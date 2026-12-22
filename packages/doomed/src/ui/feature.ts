// What an app is made of: features, and the elements that their views return.
import type { Field, Infer, Shape } from "./fields";

export interface Element {
  type: any;
  props: any;
  /** Stands for the component or view that made it. That keeps the element, so nothing else can take it over. */
  by?: object;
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

type AllData<Reads> = { [Name in keyof Reads]: Data<Reads[Name]> };
type Call<Input> = {} extends Input ? (input?: {}) => void : (input: Input) => void;
type Calls<Inputs> = { [Name in keyof Inputs]: Call<Infer<Inputs[Name]>> };

/** Other features, as a view, a check or a request sees them. */
type Uses<Used> = {
  [As in keyof Used]: Used[As] extends Feature<infer State, infer Reads, infer Inputs>
    ? { state: Infer<State>; data: AllData<Reads>; actions: Calls<Inputs> }
    : never;
};
/** In an action they can also be told to fetch again. */
type UsesInAction<Used> = {
  [As in keyof Used]: Used[As] extends Feature<any, infer Reads, any> ? Uses<Used>[As] & { refresh(read: keyof Reads & string): void } : never;
};

export interface Context<Reads, WriteInputs, Used> {
  /** The time of this action, in milliseconds. */
  now: number;
  /** A number from 0 to 1. */
  random(): number;
  writes: Calls<WriteInputs>;
  data: AllData<Reads>;
  uses: UsesInAction<Used>;
  /** Fetches a read again. The old value stays until the new one arrives. */
  refresh(read: keyof Reads & string): void;
  /** Replies that are still on their way to this write no longer count: neither `done` nor `failed` runs. */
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
      changed?: (state: Infer<State>, value: Reads[Name], context: Context<Reads, WriteInputs, Used>) => void;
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
      done?: (state: Infer<State>, reply: { input: any; result: WriteResults[Name] }, context: Context<Reads, WriteInputs, Used>) => void;
      failed?: (state: Infer<State>, reply: { input: any; error: string }, context: Context<Reads, WriteInputs, Used>) => void;
      /** Reads of this feature to fetch again after the write succeeds. */
      refresh?: (keyof Reads & string)[];
    };
  };
  actions: {
    [Name in keyof Inputs]: {
      input?: Inputs[Name];
      run: (state: Infer<State>, input: Infer<Inputs[Name]>, context: Context<Reads, WriteInputs, Used>) => void;
    };
  } & { [Name in Names]: unknown };
  timers?: Record<
    string,
    {
      /** Milliseconds, or null to stop the timer. */
      every: (state: Infer<State>) => number | null;
      run: (state: Infer<State>, context: Context<Reads, WriteInputs, Used>) => void;
    }
  >;
  /** What must be true after every step. */
  checks?: Record<string, (state: Infer<State>, data: AllData<Reads>, uses: Uses<Used>) => boolean>;
  view: (state: Infer<State>, actions: Calls<AllInputs<Inputs, Names>>, data: AllData<Reads>, uses: Uses<Used>) => Node;
}

/** It is also an element: `<Contacts />`. */
export interface Feature<State = any, Reads = any, Inputs = any> {
  (props: {}): Element;
  feature: string;
  definition: FeatureDefinition<any, any, any, any, any, any, any>;
  /** Only for the types of features that use this one. */
  types?: [State, Reads, Inputs];
}

function drawnByDoomed(): never {
  throw new Error("Doomed draws elements. Return them from a view, and don't call them");
}

export function feature<State extends Shape, Reads = {}, WriteInputs = {}, WriteResults = {}, Inputs = {}, Used = {}, Names extends PropertyKey = never>(
  name: string,
  definition: FeatureDefinition<State, Reads, WriteInputs, WriteResults, Inputs, Used, Names>,
): Feature<State, Reads, AllInputs<Inputs, Names>> {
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
    direction?: "column" | "row";
    gap?: Space;
    /** Names the group for agents and screen readers. */
    label?: string;
  }
>("Stack");
export const Surface = foundation<WithChildren & { color?: "surface" | "accent"; label?: string }>("Surface");
export const Press = foundation<WithChildren & { label: string; onPress: () => void; disabled?: boolean; selected?: boolean }>("Press");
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
