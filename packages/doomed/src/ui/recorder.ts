// Lets app code change plain state directly, and writes down each change so that it can be shown and undone.

const RAW = Symbol("raw");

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

  /** `path` is what the object is called when a change is described. */
  record(object: any, path: string): any {
    const known = this.proxies.get(object);
    if (known) return known;
    const write = (key: string | symbol) =>
      this.changes.push({ object, key, existed: key in object, old: object[key], path: `${path}.${String(key)}` });
    const proxy = new Proxy(object, {
      get: (_, key) => {
        if (key === RAW) return object;
        const value = object[key];
        if (typeof value !== "object" || value === null) return value;
        return this.record(value, Array.isArray(object) ? `${path}[${String(key)}]` : `${path}.${String(key)}`);
      },
      set: (_, key, value) => {
        write(key);
        object[key] = unwrap(value);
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

  mark(): number {
    return this.changes.length;
  }

  /** The names of the features that changed. */
  changedSince(mark: number): Set<string> {
    return new Set(this.changes.slice(mark).map(({ path }) => path.split(/[.[]/)[0]!));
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
    return [...firsts].flatMap(([path, { object, key, old }]) => {
      if (key === "length" || JSON.stringify(old) === JSON.stringify(object[key])) return [];
      return [`${path}: ${show(old)} → ${show(object[key])}`];
    });
  }
}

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
