// A page without a browser, for tests of the web build.
export function createBrowserEnv(initialUrl = "/") {
  const makeEl = (tag: string): any => {
    const attrs = new Map<string, string>();
    const listeners = new Map<string, Array<(e: any) => void>>();
    const children: any[] = [];
    const el: any = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      className: "",
      style: { setProperty(name: string, value: string) { this[name] = value; }, removeProperty(name: string) { delete this[name]; } } as any,
      value: "",
      disabled: false,
      scrollTop: 0,
      scrollHeight: 0,
      parentNode: null,
      children,
      childNodes: children,
      get firstChild() {
        return children[0] ?? null;
      },
      _text: "",
      get textContent() {
        return children.length > 0 ? children.map((c) => c.textContent).join("") : this._text;
      },
      set textContent(v: string) {
        children.length = 0;
        this._text = String(v ?? "");
      },
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      removeAttribute: (k: string) => attrs.delete(k),
      getAttribute: (k: string) => attrs.get(k) ?? null,
      appendChild: (c: any) => {
        c.parentNode = el;
        children.push(c);
        return c;
      },
      insertBefore: (c: any, ref: any) => {
        c.parentNode = el;
        const idx = children.indexOf(ref);
        if (idx === -1) children.push(c);
        else children.splice(idx, 0, c);
        return c;
      },
      removeChild: (c: any) => {
        const idx = children.indexOf(c);
        if (idx !== -1) children.splice(idx, 1);
        c.parentNode = null;
        return c;
      },
      replaceChild: (next: any, prev: any) => {
        const idx = children.indexOf(prev);
        next.parentNode = el;
        if (idx !== -1) children[idx] = next;
        return prev;
      },
      addEventListener: (type: string, fn: (e: any) => void) => {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      },
      removeEventListener: (type: string, fn: (e: any) => void) => {
        const list = listeners.get(type);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      },
      dispatch: (type: string, event: any = {}) => {
        let stopped = false;
        const ev = {
          target: el,
          preventDefault() {},
          stopPropagation() {
            stopped = true;
          },
          ...event,
        };
        for (const fn of listeners.get(type) ?? []) fn(ev);
        if (!stopped && el.parentNode && type === "keydown") el.parentNode.dispatch?.(type, event);
      },
      focus() {
        document.activeElement = el;
      },
      getBoundingClientRect: () => ({ left: 20, top: 40, width: 140, height: 32 }),
    };
    return el;
  };

  const root = makeEl("div");
  const findById = (node: any, id: string): any => {
    if (node.getAttribute?.("id") === id) return node;
    for (const c of node.children ?? []) {
      const hit = findById(c, id);
      if (hit) return hit;
    }
    return null;
  };
  const document: any = {
    title: "",
    activeElement: null as any,
    body: makeEl("body"),
    documentElement: makeEl("html"),
    createElement: makeEl,
    createTextNode: (t: string) => ({ nodeType: 3, textContent: t, parentNode: null }),
    getElementById: (id: string) => findById(root, id),
  };

  const winListeners = new Map<string, Array<(e: any) => void>>();
  const parseUrl = (url: string) => {
    const q = url.indexOf("?");
    return q === -1 ? { pathname: url, search: "" } : { pathname: url.slice(0, q), search: url.slice(q) };
  };
  const location = parseUrl(initialUrl);
  const pushed: string[] = [];
  const replaced: string[] = [];
  const history = {
    pushState(_state: any, _title: string, url: string) {
      pushed.push(url);
      Object.assign(location, parseUrl(url));
    },
    replaceState(_state: any, _title: string, url: string) {
      replaced.push(url);
      Object.assign(location, parseUrl(url));
    },
  };

  const prev = {
    document: (globalThis as any).document,
    location: (globalThis as any).location,
    history: (globalThis as any).history,
    addEventListener: (globalThis as any).addEventListener,
    removeEventListener: (globalThis as any).removeEventListener,
    requestAnimationFrame: (globalThis as any).requestAnimationFrame,
    cancelAnimationFrame: (globalThis as any).cancelAnimationFrame,
  };

  (globalThis as any).document = document;
  (globalThis as any).location = location;
  (globalThis as any).history = history;
  (globalThis as any).addEventListener = (type: string, fn: (e: any) => void) => {
    const list = winListeners.get(type) ?? [];
    list.push(fn);
    winListeners.set(type, list);
  };
  (globalThis as any).removeEventListener = (type: string, fn: (e: any) => void) => {
    const list = winListeners.get(type);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
  };
  (globalThis as any).requestAnimationFrame = () => 1;
  (globalThis as any).cancelAnimationFrame = () => {};

  return {
    root,
    document,
    location,
    pushed,
    replaced,
    emitPopstate(url: string) {
      Object.assign(location, parseUrl(url));
      for (const fn of winListeners.get("popstate") ?? []) fn({});
    },
    emitWindowKey(key: string) {
      for (const fn of winListeners.get("keydown") ?? []) fn({ key, preventDefault() {} });
    },
    restore() {
      Object.assign(globalThis as any, prev);
    },
  };
}

export function findAll(node: any, pred: (n: any) => boolean, out: any[] = []): any[] {
  if (pred(node)) out.push(node);
  for (const c of node.children ?? []) findAll(c, pred, out);
  return out;
}
