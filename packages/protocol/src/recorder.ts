// Lets app code change plain state directly, and writes down each change so that it can be shown and undone.

const RAW = Symbol("raw");
/** More items than this are only counted. */
const SOME_ITEMS = 3;

type Change =
  | {
      kind: "prop";
      object: any;
      key: string | symbol;
      existed: boolean;
      old: any;
      path: string;
      root: string;
      field: string;
      listIndex?: number;
    }
  | {
      kind: "array";
      object: any[];
      old: any[];
      path: string;
      root: string;
      field: string;
    };

/** Plain data without the proxies that app code sees. */
export function unwrap(value: any): any {
  if (typeof value !== "object" || value === null) return value;
  const raw = value[RAW] ?? value;
  if (Array.isArray(raw)) return raw.map(unwrap);
  return Object.fromEntries(Object.entries(raw).map(([key, item]) => [key, unwrap(item)]));
}

const ARRAY_MUTATORS = new Set<string | symbol>(["push", "pop", "shift", "unshift", "splice", "reverse", "sort"]);

export class Recorder {
  private readonly changes: Change[] = [];
  private readonly proxies = new WeakMap<object, any>();
  /** What each object is in. */
  private readonly parents = new Map<object, object>();

  constructor(private readonly onWrite?: (root: string, field: string) => void) {}

  /** `path` is what the object is called when a change is described. */
  record(object: any, path: string, parent?: object, root = path, field?: string, listIndex?: number): any {
    const known = this.proxies.get(object);
    if (known) return known;
    if (parent) this.parents.set(object, parent);
    const write = (key: string | symbol) => {
      const f = field ?? String(key);
      this.changes.push({
        kind: "prop",
        object,
        key,
        existed: key in object,
        old: object[key],
        path: `${path}.${String(key)}`,
        root,
        field: f,
        ...(listIndex !== undefined && { listIndex }),
      });
      this.onWrite?.(root, f);
    };
    const proxy = new Proxy(object, {
      get: (_, key) => {
        if (key === RAW) return object;
        if (Array.isArray(object) && ARRAY_MUTATORS.has(key)) {
          return this.arrayMutator(object, path, key as string, root, field ?? "");
        }
        const value = object[key];
        if (typeof value !== "object" || value === null) return value;
        const isArr = Array.isArray(object);
        const nextField = field ?? String(key);
        let nextListIdx = listIndex;
        if (isArr && field !== undefined && listIndex === undefined && typeof key === "string") {
          const idxNum = Number(key);
          if (Number.isInteger(idxNum) && idxNum >= 0) nextListIdx = idxNum;
        }
        return this.record(
          value,
          isArr ? `${path}[${String(key)}]` : `${path}.${String(key)}`,
          object,
          root,
          nextField,
          nextListIdx,
        );
      },
      set: (_, key, value) => {
        const old = object[key];
        write(key);
        object[key] = this.isListOf(value, old) ? value.map((item) => this.move(item, old)) : unwrap(value);
        return true;
      },
      deleteProperty: (_, key) => {
        write(key);
        return delete object[key];
      },
    });
    this.proxies.set(object, proxy);
    return proxy;
  }

  /**
   * Intercepts in-place array mutators (`splice`, `unshift`, `shift`, `push`, `pop`, `reverse`, `sort`)
   * so existing elements keep exact object identity (`===`) instead of being deep-cloned by Proxy element shifts,
   * while still recording atomic undo snapshots and preventing cross-list or duplicate aliasing.
   */
  private arrayMutator(object: any[], path: string, method: string, root: string, field: string): (...args: any[]) => any {
    return (...args: any[]) => {
      this.changes.push({ kind: "array", object, old: [...object], path, root, field });
      this.onWrite?.(root, field);
      const prepareInserts = (items: any[]): any[] => {
        if (items.length === 0) return [];
        const present = new Set<object>();
        for (const el of object) if (typeof el === "object" && el !== null) present.add(el);
        return items.map((item) => {
          const raw = item?.[RAW];
          if (raw && typeof raw === "object" && this.parents.get(raw) === object && !present.has(raw)) {
            present.add(raw);
            this.proxies.delete(raw);
            return raw;
          }
          return unwrap(item);
        });
      };
      const wrapRemoved = (item: any, idx: number) =>
        typeof item === "object" && item !== null ? this.record(item, `${path}[${idx}]`, object, root, field, idx) : item;

      switch (method) {
        case "push":
          return object.push(...prepareInserts(args));
        case "unshift":
          return object.unshift(...prepareInserts(args));
        case "pop": {
          const idx = object.length - 1;
          return wrapRemoved(object.pop(), Math.max(0, idx));
        }
        case "shift":
          return wrapRemoved(object.shift(), 0);
        case "splice": {
          const [start, deleteCount, ...insertItems] = args;
          const removed =
            args.length === 1
              ? object.splice(start)
              : object.splice(start, deleteCount, ...prepareInserts(insertItems));
          return removed.map((item, i) => wrapRemoved(item, i));
        }
        case "reverse":
          object.reverse();
          return this.proxies.get(object) ?? object;
        case "sort": {
          const cmp = args[0];
          if (typeof cmp === "function") {
            const ro = new WeakMap<object, any>();
            object.sort((a, b) => cmp(readOnly(a, "State", ro), readOnly(b, "State", ro)));
          } else {
            object.sort();
          }
          return this.proxies.get(object) ?? object;
        }
        default:
          return (object as any)[method](...args);
      }
    };
  }

  /** A new list made from the one that it replaces, such as with `filter`. */
  private isListOf(value: any, old: any): value is any[] {
    return Array.isArray(value) && !(value as any)[RAW] && Array.isArray(old);
  }

  /** Objects that stay in a list aren't copied, so that the rest of Doomed can tell that they didn't change. */
  private move(item: any, from: object): any {
    const raw = item?.[RAW];
    if (!raw || this.parents.get(raw) !== from) return unwrap(item);
    // The second time it is another object, and when it is used again it has another path.
    this.parents.delete(raw);
    this.proxies.delete(raw);
    return raw;
  }

  mark(): number {
    return this.changes.length;
  }

  /** The names of the features (or scoped instance keys) that changed. */
  changedSince(mark: number): Set<string> {
    const out = new Set<string>();
    for (let i = mark; i < this.changes.length; i++) out.add(this.changes[i]!.root);
    return out;
  }

  /**
   * Dirty top-level state fields per feature/scoped instance since `mark`, along with narrowed list indices
   * when only individual elements of a list field were mutated in place (`null` means validate the whole field).
   */
  changedFieldsSince(mark: number): Map<string, Map<string, Set<number> | null>> {
    const out = new Map<string, Map<string, Set<number> | null>>();
    for (let i = mark; i < this.changes.length; i++) {
      const ch = this.changes[i]!;
      const { root, field } = ch;
      if (!field) continue;

      let featureMap = out.get(root);
      if (!featureMap) out.set(root, (featureMap = new Map()));

      if (ch.kind === "prop" && ch.listIndex !== undefined) {
        const existing = featureMap.get(field);
        if (existing === undefined) featureMap.set(field, new Set([ch.listIndex]));
        else if (existing !== null) existing.add(ch.listIndex);
        continue;
      }

      // Whole field replaced, array structural mutation (`push`/`splice`/etc.), or non-list subpath -> validate field.
      featureMap.set(field, null);
    }
    return out;
  }

  /** The objects that changed, and those that they are in. */
  changedObjects(): Set<object> {
    const objects = new Set<object>();
    for (const { object } of this.changes) {
      for (let next: object | undefined = object; next && !objects.has(next); next = this.parents.get(next)) objects.add(next);
    }
    return objects;
  }

  undoTo(mark: number): void {
    for (const change of this.changes.splice(mark).reverse()) {
      if (change.kind === "array") {
        change.object.length = 0;
        for (let i = 0; i < change.old.length; i++) change.object.push(change.old[i]);
      } else if (change.existed) {
        change.object[change.key] = change.old;
      } else {
        delete change.object[change.key];
      }
      this.onWrite?.(change.root, change.field);
    }
  }

  /**
   * One line for each value that is different now, such as "shop.query: "" → "pen"". A field that `hides` says yes to
   * only gets its path.
   */
  describe(show: (value: any) => string, hides: (root: string, field: string) => boolean = () => false): string[] {
    const firsts = new Map<string, Change>();
    for (const change of this.changes) if (!firsts.has(change.path)) firsts.set(change.path, change);

    const lists = new Map<object, [path: string, old: any[]]>();
    for (const [path, change] of firsts) {
      if (change.kind === "array") {
        if (!lists.has(change.object)) lists.set(change.object, [path, change.old]);
        continue;
      }
      if (!Array.isArray(change.object)) continue;
      if (!lists.has(change.object)) {
        const arrayPath = path.slice(0, path.lastIndexOf("."));
        const propChanges = [...firsts.values()].filter(
          (c): c is Extract<Change, { kind: "prop" }> => c.kind === "prop" && c.object === change.object,
        );
        lists.set(change.object, [arrayPath, before(change.object as any[], propChanges)]);
      }
    }

    const shown = new Map(
      [...lists].map(([list, [path, old]]) => [list, describeList(path, old, list as any[], show)]),
    );

    const linesOf = ([path, change]: [string, Change]): string[] => {
      const inList = shown.get(change.object);
      if (inList) return inList.splice(0);
      if (change.kind === "array") {
        if (JSON.stringify(change.old) === JSON.stringify(change.object)) return [];
        return [`${path}: ${show(change.old)} → ${show(change.object)}`];
      }
      const { object, key, old } = change;
      const now = object[key];
      const asList = Array.isArray(old) && Array.isArray(now) ? describeList(path, old, now, show) : undefined;
      if (asList) return asList;
      if (key === "length" || JSON.stringify(old) === JSON.stringify(object[key])) return [];
      return [`${path}: ${show(old)} → ${show(object[key])}`];
    };
    return [...firsts].flatMap(([path, change]) => {
      const lines = linesOf([path, change]);
      return lines[0] && hides(change.root, change.field) ? [`${lists.get(change.object)?.[0] ?? path}: [redacted]`] : lines;
    });
  }
}

/** The list as it was before these changes. */
function before(list: any[], changes: Array<Extract<Change, { kind: "prop" }>>): any[] {
  const old = [...list];
  for (const { key, existed, old: value } of changes) {
    if (key === "length") continue;
    if (existed) old[Number(key)] = value;
    else old[Number(key)] = undefined;
  }
  const added = changes.filter(({ key, existed }) => key !== "length" && !existed).map(({ key }) => Number(key));
  old.length = Math.min(changes.find(({ key }) => key === "length")?.old ?? old.length, ...added);
  return old;
}

/** What was added to a list of records, removed from it or moved in it. Undefined if it's something else. */
function describeList(path: string, old: any[], now: any[], show: (value: any) => string): string[] | undefined {
  const isRecord = (item: any) => typeof item === "object" && item !== null;
  if (!old.every(isRecord) || !now.every(isRecord)) return undefined;
  const [was, is] = [old.map((item) => JSON.stringify(item)), now.map((item) => JSON.stringify(item))];
  let start = 0;
  while (start < was.length && start < is.length && was[start] === is[start]) start++;
  let [oldEnd, end] = [was.length, is.length];
  while (oldEnd > start && end > start && was[oldEnd - 1] === is[end - 1]) [oldEnd, end] = [oldEnd - 1, end - 1];
  if (start === oldEnd && start === end) return [];
  const line = (what: string, from: any[], to: number) =>
    to - start > SOME_ITEMS ? [`${path}: ${what} ${to - start} items at [${start}]`] : from.slice(start, to).map((item, index) => `${path}: ${what} [${start + index}] ${show(item)}`);
  if (start === oldEnd) return line("added", now, end);
  if (start === end) return line("removed", old, oldEnd);
  if (oldEnd !== end) return undefined;
  const last = end - 1;
  const isSame = (from: number, to: number) => was[from] === is[to] && was.slice(start, end).toSpliced(from - start, 1).toSpliced(to - start, 0, was[from]!).every((item, index) => item === is[start + index]);
  if (isSame(last, start)) return [`${path}: moved [${last}] to [${start}] ${show(now[start])}`];
  if (isSame(start, last)) return [`${path}: moved [${start}] to [${last}] ${show(now[last])}`];
  return undefined;
}

/** Whether this is part of the state or of fetched data, as views get it. */
export const isReadOnly = (value: any): boolean => value[RAW] !== undefined;

/** The same data, but changing it is an error. */
export function readOnly(value: any, what: string, proxies = new WeakMap<object, any>()): any {
  if (typeof value !== "object" || value === null) return value;
  const known = proxies.get(value);
  if (known) return known;
  const stop = (_: any, key: string | symbol): never => {
    throw new Error(`${what} can't change here ("${String(key)}"). Change state in an action, and only in its own feature.`);
  };
  const proxy = new Proxy(value, {
    get: (_, key) => (key === RAW ? value : readOnly(value[key], what, proxies)),
    set: stop,
    deleteProperty: stop,
  });
  proxies.set(value, proxy);
  return proxy;
}
