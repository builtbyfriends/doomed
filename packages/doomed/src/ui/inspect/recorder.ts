// Lets app code change plain state directly, and writes down each change so that it can be shown and undone.

const RAW = Symbol("raw");
/** More items than this are only counted. */
const SOME_ITEMS = 3;

interface Change {
  object: any;
  key: string | symbol;
  existed: boolean;
  old: any;
  path: string;
}

/** Plain data without the proxies that app code sees. */
export function unwrap(value: any): any {
  if (typeof value !== "object" || value === null) return value;
  const raw = value[RAW] ?? value;
  if (Array.isArray(raw)) return raw.map(unwrap);
  return Object.fromEntries(Object.entries(raw).map(([key, item]) => [key, unwrap(item)]));
}

export class Recorder {
  private readonly changes: Change[] = [];
  private readonly proxies = new WeakMap<object, any>();
  /** What each object is in. */
  private readonly parents = new Map<object, object>();

  /** `path` is what the object is called when a change is described. */
  record(object: any, path: string, parent?: object): any {
    const known = this.proxies.get(object);
    if (known) return known;
    if (parent) this.parents.set(object, parent);
    const write = (key: string | symbol) =>
      this.changes.push({ object, key, existed: key in object, old: object[key], path: `${path}.${String(key)}` });
    const proxy = new Proxy(object, {
      get: (_, key) => {
        if (key === RAW) return object;
        const value = object[key];
        if (typeof value !== "object" || value === null) return value;
        return this.record(value, Array.isArray(object) ? `${path}[${String(key)}]` : `${path}.${String(key)}`, object);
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

  /** The names of the features that changed. */
  changedSince(mark: number): Set<string> {
    return new Set(this.changes.slice(mark).map(({ path }) => path.split(/[.[]/)[0]!));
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
    for (const { object, key, existed, old } of this.changes.splice(mark).reverse()) {
      if (existed) object[key] = old;
      else delete object[key];
    }
  }

  /** One line for each value that is different now, such as "shop.query: "" → "pen"". */
  describe(show: (value: any) => string): string[] {
    const firsts = new Map<string, Change>();
    for (const change of this.changes) if (!firsts.has(change.path)) firsts.set(change.path, change);
    const lists = new Map<object, [path: string, changes: Change[]]>();
    for (const [path, change] of firsts) {
      if (!Array.isArray(change.object)) continue;
      const known = lists.get(change.object);
      if (known) known[1].push(change);
      else lists.set(change.object, [path.slice(0, path.lastIndexOf(".")), [change]]);
    }
    const shown = new Map([...lists].map(([list, [path, changes]]) => [list, describeList(path, before(list as any[], changes), list as any[], show)]));
    return [...firsts].flatMap(([path, { object, key, old }]) => {
      const inList = shown.get(object);
      if (inList) return inList.splice(0);
      const now = object[key];
      const asList = Array.isArray(old) && Array.isArray(now) ? describeList(path, old, now, show) : undefined;
      if (asList) return asList;
      if (key === "length" || JSON.stringify(old) === JSON.stringify(object[key])) return [];
      return [`${path}: ${show(old)} → ${show(object[key])}`];
    });
  }
}

/** The list as it was before these changes. */
function before(list: any[], changes: Change[]): any[] {
  const old = [...list];
  for (const { key, existed, old: value } of changes) {
    if (key === "length") continue;
    if (existed) old[Number(key)] = value;
    else delete old[Number(key)];
  }
  // An item can be added before the length changes, so the length alone doesn't say it.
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
