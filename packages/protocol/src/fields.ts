// Field types. A field gives a value's type, its first value, and what an agent can see and try.
import { isRichTextDoc, mergeRichText, richTextFrom, sharedEdits, type RichTextDoc } from "./richtext";

export interface Field<T> {
  kind: "text" | "number" | "flag" | "choice" | "optional" | "list" | "map" | "record" | "richtext";
  first: T;
  /** The fields of a record, or the field of each value in a list, map or optional. */
  of?: any;
  options?: readonly string[];
  /** The names that it had in earlier versions. See `was`. */
  was?: readonly string[];
  convert?: (old: any) => T;
  /** Optional field-level CRDT merge function (populated by `richText()`, tree-shaken when unused). */
  merge?: (existing: T, incoming: T) => T;
  /** When true, values are masked in agent state views, diffs, logs, and recordings. */
  secure?: boolean;
}

export type Shape = Record<string, Field<any>>;
export type Infer<S> = S extends Shape ? { [K in keyof S]: S[K] extends Field<infer T> ? T : never } : {};

export const text = (first = ""): Field<string> => ({ kind: "text", first });
/** Sensitive text field (passwords, tokens, API keys): redacted in recordings, logs, and agent inspection. */
export const secret = (first = ""): Field<string> => ({ kind: "text", first, secure: true });
export const number = (first = 0): Field<number> => ({ kind: "number", first });
export const flag = (first = false): Field<boolean> => ({ kind: "flag", first });
export const choice = <const O extends readonly string[]>(options: O, first?: O[number]): Field<O[number]> => ({
  kind: "choice",
  options,
  first: first ?? options[0]!,
});
/** A value or null. A field that is missing from a reply is null too. */
export const optional = <T>(of: Field<T>): Field<T | null> => ({ kind: "optional", of, first: null });
export const list = <T>(of: Field<T>): Field<T[]> => ({ kind: "list", of, first: [] });
/** Values by text keys. */
export const map = <T>(of: Field<T>): Field<Record<string, T>> => ({ kind: "map", of, first: {} });
export const record = <S extends Shape>(of: S): Field<Infer<S>> => ({ kind: "record", of, first: firstValues(of) as Infer<S> });
/** Collaborative rich-text field backed by Eg-walker + FugueMax (merges concurrent edits without interleaving). */
export const richText = (first = ""): Field<RichTextDoc> => ({ kind: "richtext", first: richTextFrom(first), merge: mergeRichText });

/**
 * A field that had another name or type in an earlier version, so that saved state is kept. `convert` gets the old value
 * if that doesn't fit. Keep it for as long as someone can still have that version.
 */
export const was = <T>(names: string | readonly string[], field: Field<T>, convert?: (old: any) => T): Field<T> => ({ ...field, was: [names].flat(), convert });

const mapValues = (object: object, change: (value: any, key: string) => unknown): Record<string, any> =>
  Object.fromEntries(Object.entries(object).map(([key, value]) => [key, change(value, key)]));
const isObject = (value: unknown): value is Record<string, any> => typeof value === "object" && value !== null && !Array.isArray(value);

export const firstValues = (shape: Shape): Record<string, any> => mapValues(shape, (field) => structuredClone(field.first));

export function describe(field: Field<any>): string {
  switch (field.kind) {
    case "choice":
      return field.options!.map((option) => JSON.stringify(option)).join(" | ");
    case "optional":
      return `${describe(field.of)} | null`;
    case "list":
    case "map":
      return `${field.kind} of ${describe(field.of)}`;
    case "record":
      return `{ ${describeShape(field.of)} }`;
    default:
      return field.kind;
  }
}

export const describeShape = (shape: Shape = {}): string =>
  Object.entries(shape)
    .map(([name, field]) => `${name}: ${describe(field)}`)
    .join(", ");

/** Returns what is wrong with a value, or undefined. */
export function problem(field: Field<any>, value: any, path: string): string | undefined {
  const unless = (ok: boolean) => (ok ? undefined : `${path} must be ${describe(field)}, but it is ${JSON.stringify(value)}`);
  switch (field.kind) {
    case "text":
      return unless(typeof value === "string");
    case "number":
      return unless(Number.isFinite(value));
    case "flag":
      return unless(typeof value === "boolean");
    case "choice":
      return unless(field.options!.includes(value));
    case "optional":
      return value === null ? undefined : problem(field.of, value, path);
    case "list":
      if (!Array.isArray(value)) return unless(false);
      return firstOf(value.keys(), (index) => problem(field.of, value[index], `${path}[${index}]`));
    case "map":
      if (!isObject(value)) return unless(false);
      return firstOf(Object.keys(value), (key) => problem(field.of, value[key], `${path}.${key}`));
    case "record":
      return shapeProblem(field.of, value, path);
    case "richtext":
      return unless(isRichTextDoc(value));
  }
}

export function shapeProblem(shape: Shape, value: any, path: string): string | undefined {
  if (!isObject(value)) return `${path} must be an object`;
  const extra = Object.keys(value).find((key) => !(key in shape));
  if (extra !== undefined) return `${path}.${extra} isn't declared. Declared: ${Object.keys(shape).join(", ") || "nothing"}`;
  return firstOf(Object.keys(shape), (key) => problem(shape[key]!, value[key], `${path}.${key}`));
}

function firstOf<T>(items: Iterable<T>, find: (item: T) => string | undefined): string | undefined {
  for (const item of items) {
    const found = find(item);
    if (found) return found;
  }
}

/** A reply as the app declared it: without other fields, and with null for optional ones that are missing. */
export function normalize(field: Field<any>, value: any): any {
  if (field.kind === "optional") return value === undefined || value === null ? null : normalize(field.of, value);
  if (field.kind === "list" && Array.isArray(value)) return value.map((item) => normalize(field.of, item));
  if (field.kind === "map" && isObject(value)) return mapValues(value, (item) => normalize(field.of, item));
  if (field.kind === "record" && isObject(value)) return mapValues(field.of, (of, key) => normalize(of, value[key]));
  return value;
}

/** Moves a value from another version of the app to this one. What doesn't fit gets its first value. */
function carry(field: Field<any>, value: any, path: string): any {
  if (field.convert && problem(field, value, "")) return convert(field, value, path);
  if (field.kind === "richtext" && typeof value === "string") return richTextFrom(value);
  if (field.kind === "record" && isObject(value)) return carryShape(field.of, value, path);
  if (field.kind === "map" && isObject(value)) return mapValues(value, (item, key) => carry(field.of, item, `${path}.${key}`));
  if (field.kind === "list" && Array.isArray(value)) return value.map((item, index) => carry(field.of, item, `${path}[${index}]`));
  if (field.kind === "optional" && value !== null && value !== undefined) return carry(field.of, value, path);
  return problem(field, value, "") ? structuredClone(field.first) : value;
}

/** Throws if a conversion fails, because the version before this one can still use the old value. */
function convert(field: Field<any>, value: any, path: string): any {
  let converted: unknown;
  try {
    converted = field.convert!(structuredClone(value));
  } catch (error) {
    throw new Error(`${path} can't be converted: ${error instanceof Error ? error.message : error}`);
  }
  const wrong = problem(field, converted, path);
  if (wrong) throw new Error(wrong);
  return converted;
}

export const carryShape = (shape: Shape, saved: any, path = ""): Record<string, any> =>
  mapValues(shape, (field, key) => {
    const at = path ? `${path}.${key}` : key;
    const name = isObject(saved) ? [key, ...(field.was ?? [])].find((name) => name in saved) : undefined;
    if (name === undefined) return structuredClone(field.first);
    if (field.convert && problem(field, saved[name], "")) return convert(field, saved[name], at);
    return carry(field, saved[name], at);
  });

function deepEqualFallback(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqualFallback(a[i], b[i])) return false;
    return true;
  }
  const keysA = Object.keys(a as Record<string, unknown>);
  const keysB = Object.keys(b as Record<string, unknown>);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    if (!deepEqualFallback((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])) return false;
  }
  return true;
}

/** Returns true if a shape contains any `richText()` field (including nested inside records/maps/optionals). */
export function shapeHasRichText(shape: Shape): boolean {
  const checkField = (field: Field<any>): boolean => {
    if (field.kind === "richtext") return true;
    if (field.kind === "optional" || field.kind === "map" || field.kind === "list") return checkField(field.of);
    if (field.kind === "record") return shapeHasRichText(field.of);
    return false;
  };
  for (const field of Object.values(shape)) if (checkField(field)) return true;
  return false;
}

/** How much history the rich texts in two list items share. Two versions of one item share some, and different items share none. */
function sharedHistory(field: Field<any>, a: any, b: any): number {
  if (field.kind === "richtext") return isRichTextDoc(a) && isRichTextDoc(b) ? sharedEdits(a, b) : 0;
  if (field.kind === "optional") return sharedHistory(field.of, a, b);
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return 0;
  if (field.kind === "record") return Object.entries<Field<any>>(field.of).reduce((sum, [key, of]) => sum + sharedHistory(of, a[key], b[key]), 0);
  if (field.kind === "list" || field.kind === "map") return Object.keys(a).reduce((sum, key) => sum + sharedHistory(field.of, a[key], b[key]), 0);
  return 0;
}

/**
 * For each incoming list item, what it was before. Records with an `id` match by it. Others match by the history of their
 * rich text, because an item changes its position when one before it goes away.
 */
function itemsBefore(of: Field<any>, existing: readonly any[], incoming: readonly any[]): any[] {
  const item = of.kind === "optional" ? of.of : of;
  if (item.kind === "record" && item.of.id?.kind === "text") {
    const byId = new Map(existing.map((value) => [value?.id, value]));
    return incoming.map((value) => byId.get(value?.id));
  }
  const before: any[] = new Array(incoming.length).fill(undefined);
  const isTaken = new Array(existing.length).fill(false);
  const isFound = incoming.map((value, index) => index < existing.length && deepEquals(value, existing[index]));
  const take = (to: number, from: number) => {
    before[to] = existing[from];
    isFound[to] = isTaken[from] = true;
  };
  for (let index = 0; index < incoming.length; index++) if (isFound[index]) take(index, index);
  const pairs: { to: number; from: number; shared: number }[] = [];
  for (let to = 0; to < incoming.length; to++) {
    if (isFound[to]) continue;
    for (let from = 0; from < existing.length; from++) {
      const shared = isTaken[from] ? 0 : sharedHistory(of, existing[from], incoming[to]);
      if (shared > 0) pairs.push({ to, from, shared });
    }
  }
  pairs.sort((x, y) => y.shared - x.shared || Math.abs(x.to - x.from) - Math.abs(y.to - y.from));
  for (const { to, from } of pairs) if (!isFound[to] && !isTaken[from]) take(to, from);
  // Two people can start to type in the same empty item, which gives texts that share no history.
  if (existing.length === incoming.length) for (let index = 0; index < incoming.length; index++) if (!isFound[index] && !isTaken[index]) take(index, index);
  return before;
}

function mergeRichTextField(field: Field<any>, existing: any, incoming: any): any {
  if (existing === undefined || existing === null) return incoming;
  if (field.merge) {
    return isRichTextDoc(existing) && isRichTextDoc(incoming) ? field.merge(existing, incoming) : incoming;
  }
  if (field.kind === "optional") {
    return incoming === null || incoming === undefined ? incoming : mergeRichTextField(field.of, existing, incoming);
  }
  if (field.kind === "record" && isObject(existing) && isObject(incoming)) {
    return mergeRichTextShape(field.of, existing, incoming);
  }
  if (field.kind === "list" && Array.isArray(existing) && Array.isArray(incoming) && shapeHasRichText({ item: field.of })) {
    const before = itemsBefore(field.of, existing, incoming);
    let changed = false;
    const out = incoming.map((item, index) => {
      const merged = mergeRichTextField(field.of, before[index], item);
      if (merged !== item) changed = true;
      return merged;
    });
    return changed ? out : incoming;
  }
  if (field.kind === "map" && isObject(existing) && isObject(incoming)) {
    let changed = false;
    const out: Record<string, any> = { ...incoming };
    for (const key of Object.keys(incoming)) {
      if (key in existing) {
        const merged = mergeRichTextField(field.of, existing[key], incoming[key]);
        if (merged !== incoming[key]) {
          out[key] = merged;
          changed = true;
        }
      }
    }
    return changed ? out : incoming;
  }
  return incoming;
}

/** Merges any `richText()` fields in `incoming` with their prior values in `existing` via Eg-walker + FugueMax. */
export function mergeRichTextShape(
  shape: Shape,
  existing: Record<string, any> | undefined,
  incoming: Record<string, any>,
): Record<string, any> {
  if (!existing) return incoming;
  let changed = false;
  const out: Record<string, any> = { ...incoming };
  for (const [key, field] of Object.entries(shape)) {
    if (!(key in incoming) || !(key in existing)) continue;
    const merged = mergeRichTextField(field, existing[key], incoming[key]);
    if (merged !== incoming[key]) {
      out[key] = merged;
      changed = true;
    }
  }
  return changed ? out : incoming;
}

/** Structural deep equality that uses Bun's fast native implementation on desktop and a pure JS fallback on web. */
export function deepEquals(a: unknown, b: unknown): boolean {
  return typeof Bun !== "undefined" ? Bun.deepEquals(a, b) : deepEqualFallback(a, b);
}
