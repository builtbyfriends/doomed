/** @jsxImportSource doomed */
import { describe, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadProject } from "@doomed/cli/project";
import { buildWeb, serveWeb } from "@doomed/cli/web";
import { app, Canvas, Choice, circles, collection, defineSync, Divider, feature, flag, Input, lines, list, number, Overlay, Press, rects, Stack, Surface, text, Text } from "../src";
import { createSyncServer, memorySyncBackend, reject } from "@doomed/sync/server";
import type { SyncStorage } from "@doomed/sync/storage";
import { Engine, deepEquals } from "@doomed/ui/engine";
import { lookOf } from "@doomed/protocol/tokens";
import { designCss, mountWebApp } from "@doomed/web";

const REPO = resolve(import.meta.dir, "..", "..", "..");

function createMockDom() {
  const canvasOps: string[] = [];
  const makeCtx = () => ({
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    font: "",
    textBaseline: "alphabetic",
    save: () => canvasOps.push("save"),
    restore: () => canvasOps.push("restore"),
    scale: (x: number, y: number) => canvasOps.push(`scale:${x},${y}`),
    clearRect: () => canvasOps.push("clearRect"),
    fillRect: (x: number, y: number, w: number, h: number) => canvasOps.push(`fillRect:${x},${y},${w},${h}`),
    beginPath: () => canvasOps.push("beginPath"),
    moveTo: () => {},
    lineTo: () => {},
    arc: () => canvasOps.push("arc"),
    closePath: () => {},
    fill: () => canvasOps.push("fill"),
    stroke: () => canvasOps.push("stroke"),
    translate: (x: number, y: number) => canvasOps.push(`translate:${x},${y}`),
    fillText: (t: string) => canvasOps.push(`fillText:${t}`),
  });

  const makeEl = (tag: string): any => {
    const attrs = new Map<string, string>();
    const listeners = new Map<string, Array<(e: any) => void>>();
    const children: any[] = [];
    const el: any = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      className: "",
      style: {},
      value: "",
      disabled: false,
      width: 0,
      height: 0,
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
      dispatch: (type: string, event: any = {}) => {
        for (const fn of listeners.get(type) ?? []) fn({ target: el, ...event });
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
      getContext: () => makeCtx(),
    };
    return el;
  };

  const root = makeEl("div");
  const document = {
    title: "",
    activeElement: null,
    createElement: makeEl,
    createTextNode: (t: string) => ({ nodeType: 3, textContent: t, parentNode: null }),
    getElementById: () => root,
  };
  return { root, document, canvasOps };
}

function findAll(el: any, pred: (n: any) => boolean, out: any[] = []): any[] {
  if (pred(el)) out.push(el);
  for (const child of el.children ?? []) findAll(child, pred, out);
  return out;
}

describe("web bundle target", () => {
  test("designCss maps design tokens to CSS custom properties for system, light, and dark themes", () => {
    const system = designCss();
    expect(system).toContain("--bg:");
    expect(system).toContain("--accent:");
    expect(system).toContain("--motion-fast: 150ms;");
    expect(system).toContain("@media (prefers-color-scheme: dark)");

    const darkOnly = designCss({ theme: "dark", color: { accent: { light: 0x2f5fd0, dark: 0xff5500 } } });
    expect(darkOnly).toContain("color-scheme: dark;");
    expect(darkOnly).not.toContain("@media (prefers-color-scheme: dark)");

    // Text keeps its line breaks and indentation, as in the desktop window. A truncated one still has one line.
    expect(system).toContain(".dm-text { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap; }");
    expect(system.indexOf(".dm-truncate {")).toBeGreaterThan(system.indexOf(".dm-text {"));

    const lightOnly = designCss({ theme: "light" });
    expect(lightOnly).toContain("color-scheme: light;");
    expect(lightOnly).not.toContain("@media (prefers-color-scheme: dark)");
  });

  test("deepEquals handles nested objects and arrays cleanly", () => {
    expect(deepEquals({ a: [1, { b: "x" }] }, { a: [1, { b: "x" }] })).toBe(true);
    expect(deepEquals({ a: [1, { b: "x" }] }, { a: [1, { b: "y" }] })).toBe(false);
  });

  test("a popover is placed by its real size the first time that it opens, which it only has in the document", async () => {
    const dom = createMockDom();
    const { createElement } = dom.document;
    const isShown = (node: any): boolean => node === dom.root || (node.parentNode !== null && isShown(node.parentNode));
    dom.document.createElement = (tag: string) => {
      const node = createElement(tag);
      node.getBoundingClientRect = () => ({ left: 0, top: 0, width: isShown(node) ? 300 : 0, height: isShown(node) ? 50 : 0 });
      return node;
    };
    dom.document.getElementById = (() => ({ getBoundingClientRect: () => ({ left: 700, top: 10, width: 40, height: 20 }) })) as any;
    const before = (globalThis as any).document;
    (globalThis as any).document = dom.document;
    const Demo = feature("demo", {
      state: { open: flag(false) },
      actions: { open: { run: (s) => { s.open = true; } } },
      view: (s, a) => (
        <Stack>
          <Press id="menu" label="Open" onPress={() => a.open()} />
          {s.open && <Stack><Overlay kind="popover" open label="Menu" anchor="menu" placement="bottom-end"><Text>Hi</Text></Overlay></Stack>}
        </Stack>
      ),
    });
    const unmount = mountWebApp(app({ title: "Demo", features: [Demo], view: () => <Demo /> }), { root: dom.root });
    try {
      findAll(dom.root, (n) => n.tagName === "BUTTON")[0].dispatch("click");
      await Promise.resolve();
      const popover = findAll(dom.root, (n) => n.className.includes("dm-popover"))[0];
      expect(popover.style.left).toBe("440px");
      expect(popover.style.top).toBe("36px");
    } finally {
      unmount();
      (globalThis as any).document = before;
    }
  });

  test("a menu opens in the top layer, below a toast that already shows", async () => {
    const dom = createMockDom();
    const { createElement } = dom.document as any;
    const top: any[] = [];
    (dom.document as any).createElement = (tag: string) => {
      const node = createElement(tag);
      node.showPopover = () => void top.push(node);
      node.hidePopover = () => void top.splice(top.indexOf(node), 1);
      node.matches = (selector: string) => selector === ":popover-open" && top.includes(node);
      return node;
    };
    (dom.document as any).querySelectorAll = () => top.filter((node) => node.className.includes("dm-toast"));
    const before = (globalThis as any).document;
    (globalThis as any).document = dom.document;
    const Demo = feature("demo", {
      state: { open: flag(false) },
      actions: { open: { run: (s) => { s.open = true; } } },
      view: (s, a) => (
        <Surface glass color="surfaceLow">
          <Press label="Open" onPress={() => a.open()} />
          <Overlay kind="toast" open label="Saved"><Text>Saved</Text></Overlay>
          {s.open && <Overlay key="menu" kind="popover" open label="Menu"><Text>Hi</Text></Overlay>}
        </Surface>
      ),
    });
    const unmount = mountWebApp(app({ title: "Demo", features: [Demo], view: () => <Demo /> }), { root: dom.root });
    const names = () => top.map((node) => node.getAttribute("aria-label"));
    try {
      expect(names()).toEqual(["Saved"]);
      findAll(dom.root, (n) => n.tagName === "BUTTON")[0].dispatch("click");
      await Promise.resolve();
      expect(names()).toEqual(["Menu", "Saved"]);
    } finally {
      unmount();
      (globalThis as any).document = before;
    }
  });

  test("a popover is as wide as `maxWidth` lets it be", () => {
    const dom = createMockDom();
    const before = (globalThis as any).document;
    (globalThis as any).document = dom.document;
    const unmount = mountWebApp(app({ title: "Demo", features: [], view: () => <Stack><Overlay kind="popover" open label="Code" maxWidth={600}><Text>Hi</Text></Overlay></Stack> }), { root: dom.root });
    try {
      expect(findAll(dom.root, (n) => n.className.includes("dm-popover"))[0].style.maxWidth).toBe("min(600px, calc(100vw - 32px))");
    } finally {
      unmount();
      (globalThis as any).document = before;
    }
  });

  test("a drawing has a box, and a plain one doesn't", () => {
    const dom = createMockDom();
    const before = (globalThis as any).document;
    (globalThis as any).document = dom.document;
    const unmount = mountWebApp(app({ title: "Demo", features: [], view: () => <Stack><Canvas label="Box" width={10} height={10} shapes={[]} /><Canvas plain label="Plain" width={10} height={10} shapes={[]} /></Stack> }), { root: dom.root });
    try {
      expect(findAll(dom.root, (n) => n.tagName === "CANVAS").map((n) => n.className.split(" ").includes("dm-box"))).toEqual([true, false]);
      expect(designCss()).toContain(".dm-box { background: var(--surface); outline: 1px solid var(--border);");
    } finally {
      unmount();
      (globalThis as any).document = before;
    }
  });

  test("options, the focus ring in a scroll area and a wide message box look as on the desktop", () => {
    const css = designCss();
    const rule = (start: string) => css.slice(css.indexOf(start)).split("}")[0];
    expect(rule(".dm-option {")).toContain("font: inherit");
    expect(rule(".dm-scroll :focus-visible")).toContain("outline-offset: -2px");
    expect(css).toContain(".dm-surface.dm-pad-xs.dm-rad-full:not(:has(> .dm-stack > .dm-w-fill)) { align-self: flex-start;");
  });

  test("a disabled button doesn't keep the color of an enabled one", () => {
    const dom = createMockDom();
    const before = (globalThis as any).document;
    (globalThis as any).document = dom.document;
    const buttons = () => <Stack>{[false, true].map((disabled) => <Press key={String(disabled)} label="Add" color="accent" disabled={disabled} onPress={() => {}} />)}</Stack>;
    const unmount = mountWebApp(app({ title: "Demo", features: [], view: buttons }), { root: dom.root });
    try {
      expect(findAll(dom.root, (n) => n.tagName === "BUTTON").map((n) => n.className.includes("dm-color-accent"))).toEqual([true, false]);
    } finally {
      unmount();
      (globalThis as any).document = before;
    }
  });

  test("a clipboard that refuses isn't an error", async () => {
    const dom = createMockDom();
    const globals = globalThis as any;
    const before = globals.document;
    const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    const refused = Promise.reject(new Error("Document is not focused"));
    const caught = spyOn(refused, "catch");
    globals.document = dom.document;
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => refused } });
    const Demo = feature("demo", { state: {}, actions: { copy: { run: (_s, _i, { ui }) => ui.copy("text") } }, view: (_s, a) => <Press label="Copy" onPress={() => a.copy()} /> });
    const unmount = mountWebApp(app({ title: "Demo", features: [Demo], view: () => <Demo /> }), { root: dom.root });
    try {
      findAll(dom.root, (n) => n.tagName === "BUTTON")[0].dispatch("click");
      expect(caught).toHaveBeenCalled();
    } finally {
      unmount();
      globals.document = before;
      if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
      else delete globals.navigator.clipboard;
      refused.catch(() => {});
    }
  });

  test("a part with a mark and a bar has their classes", () => {
    const dom = createMockDom();
    const before = (globalThis as any).document;
    (globalThis as any).document = dom.document;
    const unmount = mountWebApp(app({ title: "Demo", features: [], view: () => <Text>a <Text mark="success" bar="danger">b</Text></Text> }), { root: dom.root });
    try {
      const text = findAll(dom.root, (n) => n.className.split(" ").includes("dm-text")).at(-1);
      expect(text.children.map((part: any) => [part.className, part.textContent])).toEqual([["", "a "], ["dm-mark dm-bar", "b"]]);
    } finally {
      unmount();
      (globalThis as any).document = before;
    }
  });

  test("a Text with parts has one element for each, and goes back to plain text", async () => {
    const dom = createMockDom();
    const before = (globalThis as any).document;
    (globalThis as any).document = dom.document;
    const Demo = feature("demo", {
      state: { step: number() },
      actions: { next: { run: (s) => { s.step++; } } },
      view: (s, a) => (
        <Stack>
          <Press label="Next" onPress={() => a.next()} />
          {s.step === 0 ? <Text>a b</Text> : s.step === 1 ? <Text mono>a <Text color="keyword" weight="bold">b</Text></Text> : <Text>a b</Text>}
        </Stack>
      ),
    });
    const unmount = mountWebApp(app({ title: "Demo", features: [Demo], view: () => <Demo /> }), { root: dom.root });
    const shown = () => findAll(dom.root, (n) => n.className.split(" ").includes("dm-text")).at(-1);
    const next = async () => {
      findAll(dom.root, (n) => n.tagName === "BUTTON")[0].dispatch("click");
      await Promise.resolve();
    };
    try {
      expect(shown().children.length).toBe(0);
      await next();
      expect(shown().children.map((part: any) => [part.tagName, part.className, part.textContent])).toEqual([
        ["SPAN", "dm-mono", "a "],
        ["SPAN", "dm-color-keyword dm-bold dm-mono", "b"],
      ]);
      await next();
      expect(shown().children.length).toBe(0);
      expect(shown().textContent).toBe("a b");
    } finally {
      unmount();
      (globalThis as any).document = before;
    }
  });

  test("glass gives an element only the colors that it needs now", async () => {
    const dom = createMockDom();
    const before = (globalThis as any).document;
    const { createElement } = dom.document as any;
    (dom.document as any).createElement = (tag: string) => {
      const el = createElement(tag);
      el.style.setProperty = (name: string, value: string) => (value === "" ? delete el.style[name] : (el.style[name] = value));
      return el;
    };
    (globalThis as any).document = dom.document;
    const looks = [
      { theme: "dark", glass: true, color: "surface" },
      { theme: "dark", color: "surface" },
      { glass: true, color: "surface" },
      { glass: true, color: "surfaceLow" },
      {},
    ] as const;
    const Demo = feature("demo", {
      state: { step: number() },
      actions: { next: { run: (s) => { s.step++; } } },
      view: (s, a) => (
        <Stack>
          <Press label="Next" onPress={() => a.next()} />
          <Surface label="Pane" {...looks[s.step]}>
            <Surface label="Inside" glass color="surfaceHigh" />
            <Overlay open kind="toast" label="Toast"><Surface label="Floats" glass color="surface" /></Overlay>
          </Surface>
        </Stack>
      ),
    });
    const design = { theme: "light" as const, glass: { surface: { opacity: 1, blur: 9 }, surfaceLow: { opacity: 0.5, blur: 9 }, surfaceHigh: { opacity: 1, blur: 9 } } };
    const unmount = mountWebApp(app({ title: "Demo", features: [Demo], view: () => <Demo /> }), { root: dom.root, design });
    const named = (name: string) => findAll(dom.root, (n) => n.getAttribute("aria-label") === name)[0];
    const own = () => Object.keys(named("Pane").style).filter((name) => name.startsWith("--"));
    const next = async () => {
      findAll(dom.root, (n) => n.tagName === "BUTTON")[0].dispatch("click");
      await Promise.resolve();
    };
    try {
      const dark = lookOf({ ...design, theme: "dark" }, true).color;
      const hex = (color: number) => `#${color.toString(16).padStart(6, "0")}`;
      // Two that are both solid cover everything.
      expect(named("Inside").style["--glass"]).toBe("100%");
      // What floats isn't on the pane that it's written in.
      expect(named("Floats").className).not.toContain("dm-glass-clear");
      expect(named("Pane").style["--border"]).not.toBe(hex(dark.border));
      await next();
      expect(named("Pane").style["--border"]).toBe(hex(dark.border));
      expect(named("Pane").style["--control"]).toBe(hex(dark.control));
      await next();
      expect(own()).toContain("--surface-low");
      await next();
      expect(own()).toContain("--border");
      expect(own()).not.toContain("--surface-low");
      await next();
      expect(own()).toEqual([]);
    } finally {
      unmount();
      (globalThis as any).document = before;
    }
  });

  test("a sidebar can have its own width", async () => {
    const dom = createMockDom();
    const before = (globalThis as any).document;
    const { createElement } = dom.document as any;
    (dom.document as any).createElement = (tag: string) => {
      const el = createElement(tag);
      el.style.setProperty = (name: string, value: string) => (value === "" ? delete el.style[name] : (el.style[name] = value));
      return el;
    };
    (globalThis as any).document = dom.document;
    const Demo = feature("demo", {
      state: {},
      actions: {},
      view: () => (
        <Stack direction="row">
          <Surface label="Pages" width="sidebar" maxWidth={300}><Text>Mail</Text></Surface>
          <Surface label="Page" width="fill" maxWidth={700}><Text>Home</Text></Surface>
        </Stack>
      ),
    });
    const unmount = mountWebApp(app({ title: "Demo", features: [Demo], view: () => <Demo /> }), { root: dom.root });
    const widthOf = (label: string) => findAll(dom.root, (n) => n.getAttribute("aria-label") === label)[0].style["--sidebar-width"];
    try {
      expect([widthOf("Pages"), widthOf("Page")]).toEqual(["300px", undefined]);
    } finally {
      unmount();
      (globalThis as any).document = before;
    }
  });

  test("a new theme changes the colors of the page", async () => {
    const dom = createMockDom();
    const before = (globalThis as any).document;
    (globalThis as any).document = dom.document;
    const colors = new Map<string, string>();
    (dom.document as any).documentElement = { style: { setProperty: (name: string, value: string) => colors.set(name, value) } };
    const Demo = feature("demo", {
      state: {},
      actions: { light: { run: (_s, _, { ui }) => ui.setTheme("light") } },
      view: (_s, a) => <Press label="Light" onPress={() => a.light()} />,
    });
    const design = { theme: "dark" as const, color: { background: { light: 0xfafafa, dark: 0x111111 } }, glass: { surfaceLow: { opacity: { light: 0.6, dark: 0.5 }, blur: 9 } } };
    const unmount = mountWebApp(app({ title: "Demo", features: [Demo], view: () => <Demo /> }), { root: dom.root, design });
    try {
      findAll(dom.root, (n) => n.tagName === "BUTTON")[0].dispatch("click");
      await Promise.resolve();
      expect(colors.get("--bg")).toBe("#fafafa");
      expect(colors.get("color-scheme")).toBe("light");
      expect(colors.get("--glass-surfaceLow")).toBe("60%");
    } finally {
      unmount();
      (globalThis as any).document = before;
    }
  });

  test("a palette can change while the page is open", async () => {
    const dom = createMockDom();
    const before = (globalThis as any).document;
    (globalThis as any).document = dom.document;
    const Demo = feature("demo", {
      state: {},
      actions: { pick: { run: (_s, _, { ui }) => ui.setPalette("mine", { accent: { light: 0x005588, dark: 0x88ddff } }) } },
      view: (_s, a) => (
        <Stack>
          <Press label="Pick" onPress={() => a.pick()} />
          <Surface label="Mine" palette="mine"><Text>Mine</Text></Surface>
          <Surface label="Tint" palette="mine" color="accent"><Text>Tint</Text></Surface>
          <Surface label="Sea" palette="sea"><Text>Sea</Text></Surface>
        </Stack>
      ),
    });
    const palettes = { mine: { accent: { light: 0x884400, dark: 0xffbb88 } }, sea: { accent: { light: 0x006666, dark: 0x88eeee } } };
    const unmount = mountWebApp(app({ title: "Demo", features: [Demo], view: () => <Demo /> }), { root: dom.root, design: { theme: "light", palettes } });
    const accentOf = (label: string) => findAll(dom.root, (n) => n.getAttribute("aria-label") === label)[0].__dmVars?.get("--accent");
    try {
      expect(accentOf("Mine")).not.toBe("#005588");
      findAll(dom.root, (n) => n.tagName === "BUTTON")[0].dispatch("click");
      await Promise.resolve();
      expect(accentOf("Mine")).toBe("#005588");
      // Text on a tint keeps the color of the tint.
      const named = (label: string) => findAll(dom.root, (n) => n.getAttribute("aria-label") === label)[0];
      expect([named("Mine").style.color, named("Tint").style.color]).toEqual(["var(--text)", ""]);
      expect(accentOf("Sea")).not.toBe("#005588");
    } finally {
      unmount();
      (globalThis as any).document = before;
    }
  });

  test("a Stack in the place of a Surface doesn't keep its padding", async () => {
    const dom = createMockDom();
    const before = (globalThis as any).document;
    (globalThis as any).document = dom.document;
    const Demo = feature("demo", {
      state: { step: number() },
      actions: { next: { run: (s) => { s.step++; } } },
      view: (s, a) => (
        <Stack>
          <Press label="Next" onPress={() => a.next()} />
          {s.step === 0 ? <Surface padding={{ x: "lg", y: "sm" }}><Text>In a box</Text></Surface> : <Stack><Text>No box</Text></Stack>}
        </Stack>
      ),
    });
    const unmount = mountWebApp(app({ title: "Demo", features: [Demo], view: () => <Demo /> }), { root: dom.root });
    const around = (text: string) => findAll(dom.root, (n) => n.children.some((child: any) => child.className.includes("dm-text") && child.textContent === text)).at(-1);
    try {
      expect(around("In a box").style.padding).toBe("var(--space-sm) var(--space-lg)");
      findAll(dom.root, (n) => n.tagName === "BUTTON")[0].dispatch("click");
      await Promise.resolve();
      expect(around("No box").style.padding ?? "").toBe("");
    } finally {
      unmount();
      (globalThis as any).document = before;
    }
  });

  test("a Text with the color text keeps it on a tinted Surface", () => {
    const dom = createMockDom();
    const before = (globalThis as any).document;
    (globalThis as any).document = dom.document;
    const unmount = mountWebApp(app({ title: "Demo", features: [], view: () => <Surface color="success"><Text color="text">a</Text></Surface> }), { root: dom.root });
    try {
      expect(findAll(dom.root, (n) => n.className.split(" ").includes("dm-text"))[0].className).toContain("dm-color-text");
    } finally {
      unmount();
      (globalThis as any).document = before;
    }
  });

  test("mountWebApp renders semantic ARIA HTML, preserves input nodes, paints Canvas batches, and exposes __doomed.map()", async () => {
    const dom = createMockDom();
    const prevDoc = (globalThis as any).document;
    const prevRaf = (globalThis as any).requestAnimationFrame;
    const prevCancelRaf = (globalThis as any).cancelAnimationFrame;
    (globalThis as any).document = dom.document;
    (globalThis as any).requestAnimationFrame = () => 1;
    (globalThis as any).cancelAnimationFrame = () => {};

    const Demo = feature("demo", {
      state: { query: text(""), filter: text("all"), clicks: text("0") },
      actions: {
        setQuery: { input: { value: text() }, run: (s, { value }) => { s.query = value; } },
        setFilter: { input: { value: text() }, run: (s, { value }) => { s.filter = value; } },
        bump: { run: (s) => { s.clicks = String(Number(s.clicks) + 1); } },
      },
      view: (s, a) => {
        const rb = rects(1).add(4, 6, 12, 12, "accent");
        const cb = circles(1).add(30, 30, 8, "success");
        const lb = lines(1).add(0, 0, 50, 50, 2, "danger");
        return (
          <Stack label="Workspace">
            <Text role="heading" size="lg">Web Demo</Text>
            <Divider />
            <Surface label="Controls">
              <Input label="Search" value={s.query} onChange={(value) => a.setQuery({ value })} />
              <Choice label="Filter" value={s.filter} options={["all", "open"]} onChange={(value) => a.setFilter({ value })} />
              <Press label="Increment" onPress={() => a.bump()} />
              <Text role="status">Clicks: {s.clicks}</Text>
            </Surface>
            <Canvas label="Sketch" width={120} height={80} shapes={[rb, cb, lb, { x: 2, y: 2, text: "Hi" }]} />
          </Stack>
        );
      },
    });

    const unmount = mountWebApp(app({ title: "Web Demo", features: [Demo], view: () => <Demo /> }), { root: dom.root });
    try {
      expect(dom.document.title).toBe("Web Demo");

      const heading = findAll(dom.root, (n) => n.tagName === "H1")[0];
      expect(heading?.textContent).toBe("Web Demo");

      const input = findAll(dom.root, (n) => n.tagName === "INPUT")[0];
      expect(input.getAttribute("aria-label")).toBe("Search");

      const radios = findAll(dom.root, (n) => n.getAttribute("role") === "radio");
      expect(radios).toHaveLength(2);
      expect(radios[0].getAttribute("aria-checked")).toBe("true");
      expect(radios[1].getAttribute("aria-checked")).toBe("false");

      // Typing updates state and preserves the exact same <input> DOM node (no focus loss!).
      input.value = "mug";
      input.dispatch("input");
      await Promise.resolve();
      const inputAfter = findAll(dom.root, (n) => n.tagName === "INPUT")[0];
      expect(inputAfter).toBe(input);
      expect(inputAfter.value).toBe("mug");

      // Clicking button & choice option updates state and re-renders.
      const btn = findAll(dom.root, (n) => n.tagName === "BUTTON" && n.getAttribute("aria-label") === "Increment")[0];
      btn.dispatch("click");
      radios[1].dispatch("click");
      await Promise.resolve();

      const status = findAll(dom.root, (n) => n.getAttribute("role") === "status")[0];
      expect(status.textContent).toBe("Clicks: 1");
      expect(radios[1].getAttribute("aria-checked")).toBe("true");

      // Canvas painted packed rects, circles, lines, and text.
      expect(dom.canvasOps).toContain("fillRect:4,6,12,12");
      expect(dom.canvasOps).toContain("arc");
      expect(dom.canvasOps).toContain("stroke");
      expect(dom.canvasOps).toContain("fillText:Hi");

      // Browser devtools/agents can read the semantic Markdown map live!
      const md = (globalThis as any).__doomed.map();
      expect(md).toContain("# Web Demo");
      expect(md).toContain("Clicks: 1");
    } finally {
      unmount();
      (globalThis as any).document = prevDoc;
      (globalThis as any).requestAnimationFrame = prevRaf;
      (globalThis as any).cancelAnimationFrame = prevCancelRaf;
    }
  });

  test("a backdrop is only drawn again when it shows something else", async () => {
    const dom = createMockDom();
    const before = (globalThis as any).document;
    (globalThis as any).document = dom.document;
    const Demo = feature("demo", {
      state: { x: number(0), title: text("Hello") },
      actions: { move: { run: (s) => void s.x++ }, rename: { run: (s) => void (s.title = "Bye") } },
      view: (s, a) => (
        <Stack>
          <Surface label="Card" backdrop={() => [{ circle: true, x: s.x, y: 5, radius: 5 }]}>
            <Text>{s.title}</Text>
          </Surface>
          <Press label="Move" onPress={() => a.move()} />
          <Press label="Rename" onPress={() => a.rename()} />
        </Stack>
      ),
    });
    const unmount = mountWebApp(app({ title: "Demo", features: [Demo], view: () => <Demo /> }), { root: dom.root });
    try {
      const [move, rename] = findAll(dom.root, (n) => n.tagName === "BUTTON");
      dom.canvasOps.length = 0;
      rename.dispatch("click");
      await Promise.resolve();
      expect(findAll(dom.root, (n) => n.textContent === "Bye").length).toBeGreaterThan(0);
      expect(dom.canvasOps).toEqual([]);
      move.dispatch("click");
      await Promise.resolve();
      expect(dom.canvasOps).toContain("arc");
    } finally {
      unmount();
      (globalThis as any).document = before;
    }
  });

  test("a backdrop is a hidden canvas after the children, and moves without a change to them", async () => {
    const dom = createMockDom();
    const before = (globalThis as any).document;
    (globalThis as any).document = dom.document;
    const Demo = feature("demo", {
      state: { x: number(0), title: text("Hello") },
      actions: { move: { run: (s) => void s.x++ }, rename: { run: (s) => void (s.title = "Bye") } },
      view: (s, a) => (
        <Stack>
          <Surface label="Card" backdrop={({ width }) => [rects(1).add(s.x, width / 2, 5, 5, "accent")]}>
            <Text>{s.title}</Text>
          </Surface>
          <Press label="Move" onPress={() => a.move()} />
          <Press label="Rename" onPress={() => a.rename()} />
        </Stack>
      ),
    });
    const unmount = mountWebApp(app({ title: "Demo", features: [Demo], view: () => <Demo /> }), { root: dom.root });
    try {
      const canvas = findAll(dom.root, (n) => n.className === "dm-backdrop")[0];
      const card = canvas.parentNode;
      expect(card.children.indexOf(canvas)).toBe(1);
      expect(canvas.getAttribute("aria-hidden")).toBe("true");
      const [paragraph] = card.children;
      const [move, rename] = findAll(dom.root, (n) => n.tagName === "BUTTON");
      dom.canvasOps.length = 0;
      move.dispatch("click");
      await Promise.resolve();
      expect(dom.canvasOps).toContain("fillRect:1,50,5,5");
      rename.dispatch("click");
      await Promise.resolve();
      expect(card.children).toEqual([paragraph, canvas]);
      expect(paragraph.textContent).toBe("Bye");
      expect(findAll(dom.root, (n) => n.className === "dm-backdrop")).toHaveLength(1);
    } finally {
      unmount();
      (globalThis as any).document = before;
    }
  });

  test("bundles examples/shop into a tiny browser app with zero Node/Bun imports and stripped checks", async () => {
    const temp = mkdtempSync(join(tmpdir(), "doomed-web-shop-"));
    try {
      const project = await loadProject(join(REPO, "examples/shop"));
      const built = await buildWeb(project, { outDir: temp, stripChecks: true });
      expect(built.files).toEqual(["index.html", "styles.css", "app.js"]);
      expect(built.totalBytes).toBeGreaterThan(2_000);
      expect(built.totalBytes).toBeLessThan(242_000);

      const js = readFileSync(join(temp, "app.js"), "utf8");
      const html = readFileSync(join(temp, "index.html"), "utf8");
      const css = readFileSync(join(temp, "styles.css"), "utf8");

      expect(html).toContain('<div id="app"></div>');
      expect(html).toContain('<script type="module" src="./app.js"></script>');
      expect(css).toContain(".dm-btn");
      expect(js).not.toContain("bun:ffi");
      expect(js).not.toContain("node:fs");
      expect(js).not.toContain("Buffer.compare");
      expect(js).not.toContain("auditDesign");
      expect(js).not.toContain("calcAPCA");
      expect(js).not.toContain("each product has at most one cart line");
      // WebMCP is opt-out (enabled by default in doomed web bundles).
      expect(js).toContain("doomed_snapshot");
      expect(js).toContain("doomed_act");

      // Opting out via config.webMcp: false strips the WebMCP agent bridge from the bundle.
      const optOutDir = join(temp, "no-mcp");
      const optOutBuilt = await buildWeb({ ...project, config: { ...project.config, webMcp: false } }, { outDir: optOutDir, stripChecks: true });
      const optOutJs = readFileSync(join(optOutDir, "app.js"), "utf8");
      expect(optOutBuilt.totalBytes).toBeLessThan(229_000);
      expect(optOutBuilt.totalBytes).toBeLessThan(built.totalBytes);
      expect(optOutJs).not.toContain("doomed_snapshot");
      expect(optOutJs).not.toContain("doomed_act");

      const server = serveWeb(temp, 0);
      try {
        const resHtml = await fetch(server.url);
        expect(resHtml.status).toBe(200);
        expect(resHtml.headers.get("content-type")).toContain("text/html");

        const resJs = await fetch(`${server.url}app.js`);
        expect(resJs.status).toBe(200);
        expect(resJs.headers.get("content-type")).toContain("text/javascript");

        const resCss = await fetch(`${server.url}styles.css`);
        expect(resCss.status).toBe(200);
        expect(resCss.headers.get("content-type")).toContain("text/css");
      } finally {
        server.stop();
      }
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  test("bundles bench/apps/doomed (including packed Canvas rects + frame timers)", async () => {
    const temp = mkdtempSync(join(tmpdir(), "doomed-web-bench-"));
    try {
      const project = await loadProject(join(REPO, "bench/apps/doomed"));
      const built = await buildWeb(project, { outDir: temp });
      expect(built.totalBytes).toBeGreaterThan(2_000);
      const js = readFileSync(join(temp, "app.js"), "utf8");
      expect(js).not.toContain("bun:ffi");
      expect(js).not.toContain("node:fs");
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  test("serveWeb blocks sibling-directory traversal, symlink escapes, and directory reads", async () => {
    const base = mkdtempSync(join(tmpdir(), "doomed-web-sec-"));
    const outDir = join(base, "web");
    const siblingDir = join(base, "web-secrets");
    try {
      mkdirSync(join(outDir, "subdir"), { recursive: true });
      mkdirSync(siblingDir, { recursive: true });
      writeFileSync(join(outDir, "index.html"), "<h1>ok</h1>");
      writeFileSync(join(siblingDir, "secret.txt"), "TOP_SECRET");
      symlinkSync(join(siblingDir, "secret.txt"), join(outDir, "escape.txt"));

      const server = serveWeb(outDir, 0);
      try {
        const resEncoded = await fetch(`${server.url}..%2fweb-secrets/secret.txt`);
        expect(resEncoded.status).toBe(404);

        // Requesting a symlink pointing outside outDir must be blocked
        const resSymlink = await fetch(`${server.url}escape.txt`);
        expect(resSymlink.status).toBe(404);
        expect(await resSymlink.text()).not.toContain("TOP_SECRET");

        // Requesting a directory must return 404 (not 200/500)
        const resDir = await fetch(`${server.url}subdir`);
        expect(resDir.status).toBe(404);
      } finally {
        server.stop();
      }
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test("web Canvas continues receiving onMove after onStart mutates state and triggers re-render", async () => {
    const dom = createMockDom();
    const prevDoc = (globalThis as any).document;
    const prevRaf = (globalThis as any).requestAnimationFrame;
    const prevCancelRaf = (globalThis as any).cancelAnimationFrame;
    (globalThis as any).document = dom.document;
    (globalThis as any).requestAnimationFrame = () => 1;
    (globalThis as any).cancelAnimationFrame = () => {};

    const Sketch = feature("sketch", {
      state: { points: list(number()) },
      actions: {
        start: { input: { x: number(), y: number() }, run: (s, { x, y }) => { s.points = [x, y]; } },
        move: { input: { x: number(), y: number() }, run: (s, { x, y }) => { s.points.push(x, y); } },
      },
      view: (s, a) => (
        <Canvas
          label="Board"
          width={200}
          height={100}
          shapes={[{ points: s.points, color: "accent" }]}
          onStart={(pt) => a.start(pt)}
          onMove={(pt) => a.move(pt)}
        />
      ),
    });

    const unmount = mountWebApp(app({ title: "Sketch", features: [Sketch], view: () => <Sketch /> }), { root: dom.root });
    try {
      const canvas = findAll(dom.root, (n) => n.tagName === "CANVAS")[0];
      canvas.dispatch("pointerdown", { clientX: 10, clientY: 20, pointerId: 1 });
      await Promise.resolve(); // flushes microtask re-render triggered by onStart
      canvas.dispatch("pointermove", { clientX: 40, clientY: 60, pointerId: 1 });
      await Promise.resolve();
      canvas.dispatch("pointerup", { clientX: 40, clientY: 60, pointerId: 1 });

      const state = (globalThis as any).__doomed.state().state.sketch;
      // The page shows it at half its width, so each number is doubled. The last one ends at the edge.
      expect(state.points).toEqual([20, 40, 80, 100]);
    } finally {
      unmount();
      (globalThis as any).document = prevDoc;
      (globalThis as any).requestAnimationFrame = prevRaf;
      (globalThis as any).cancelAnimationFrame = prevCancelRaf;
    }
  });

  test("web column Stack end slot uses dm-end-col (not dm-end-first) for Surface and row Stack children", () => {
    const dom = createMockDom();
    const prevDoc = (globalThis as any).document;
    const prevRaf = (globalThis as any).requestAnimationFrame;
    const prevCancelRaf = (globalThis as any).cancelAnimationFrame;
    (globalThis as any).document = dom.document;
    (globalThis as any).requestAnimationFrame = () => 1;
    (globalThis as any).cancelAnimationFrame = () => {};

    const Shell = feature("shell", {
      state: {},
      actions: {},
      view: () => (
        <Stack direction="row" height="fill">
          <Stack
            height="fill"
            end={
              <Stack direction="row" label="AccountFooter">
                <Text>Zack</Text>
              </Stack>
            }
          >
            <Text>Nav</Text>
          </Stack>
          <Stack
            height="fill"
            end={
              <Surface label="ComposerFooter">
                <Text>Compose</Text>
              </Surface>
            }
          >
            <Text>Messages</Text>
          </Stack>
        </Stack>
      ),
    });

    const unmount = mountWebApp(app({ title: "Shell", features: [Shell], view: () => <Shell /> }), { root: dom.root });
    try {
      const account = findAll(dom.root, (n) => n.getAttribute("aria-label") === "AccountFooter")[0];
      const composer = findAll(dom.root, (n) => n.getAttribute("aria-label") === "ComposerFooter")[0];
      expect(account.className.split(" ")).toContain("dm-end-col");
      expect(account.className.split(" ")).not.toContain("dm-end-first");
      expect(composer.className.split(" ")).toContain("dm-end-col");
      expect(composer.className.split(" ")).not.toContain("dm-end-first");
    } finally {
      unmount();
      (globalThis as any).document = prevDoc;
      (globalThis as any).requestAnimationFrame = prevRaf;
      (globalThis as any).cancelAnimationFrame = prevCancelRaf;
    }
  });

  test("web async storage hydration does not discard early user actions before IndexedDB resolves", async () => {
    const dom = createMockDom();
    const prevDoc = (globalThis as any).document;
    const prevRaf = (globalThis as any).requestAnimationFrame;
    const prevCancelRaf = (globalThis as any).cancelAnimationFrame;
    (globalThis as any).document = dom.document;
    (globalThis as any).requestAnimationFrame = () => 1;
    (globalThis as any).cancelAnimationFrame = () => {};

    const releaseLoad = Promise.withResolvers<void>();
    const fakeStorage: SyncStorage = {
      async load() {
        await releaseLoad.promise;
        return {
          clientGroupId: "cg_1",
          clientId: "cl_1",
          nextMutationId: 1,
          cookie: null,
          scopesHash: null,
          schemaHash: null,
          lastSyncedAt: null,
          records: {},
          outbox: [],
          rejections: [],
        };
      },
      enqueueMutation() {},
      replaceMutation() {},
      commitPull() {},
      recordRejections() {},
      dismissRejection() {},
      saveFeatureState() {},
      async loadFeatureState() {
        await releaseLoad.promise;
        return { counter: { count: 10 } };
      },
      clearSyncData() {},
      close() {},
    };

    const Counter = feature("counter", {
      state: { count: number(0) },
      actions: { inc: { run: (s) => { s.count++; } } },
      view: (s, a) => (
        <Stack>
          <Text role="status">{`Count: ${s.count}`}</Text>
          <Press label="Add" onPress={() => a.inc()} />
        </Stack>
      ),
    });

    const unmount = mountWebApp(app({ title: "Hydrate", features: [Counter], view: () => <Counter /> }), {
      root: dom.root,
      storageKey: "hydrate-test",
      storage: fakeStorage,
    });
    try {
      // User clicks before async IndexedDB hydration finishes
      const btn = findAll(dom.root, (n) => n.tagName === "BUTTON")[0];
      btn.dispatch("click");
      await Promise.resolve();
      expect((globalThis as any).__doomed.state().state.counter.count).toBe(1);

      // Now hydration finishes — early user click must be preserved/replayed rather than silently wiped!
      releaseLoad.resolve();
      await Bun.sleep(20);
      expect((globalThis as any).__doomed.state().state.counter.count).toBe(11);
    } finally {
      unmount();
      (globalThis as any).document = prevDoc;
      (globalThis as any).requestAnimationFrame = prevRaf;
      (globalThis as any).cancelAnimationFrame = prevCancelRaf;
    }
  });

  test("web multi-tab leader pushes follower-enqueued mutations and persists rejections to storage", async () => {
    const domLeader = createMockDom();
    const domFollower = createMockDom();
    const prevDoc = (globalThis as any).document;
    const prevRaf = (globalThis as any).requestAnimationFrame;
    const prevCancelRaf = (globalThis as any).cancelAnimationFrame;
    const prevBc = (globalThis as any).BroadcastChannel;
    const prevLs = (globalThis as any).localStorage;
    const lsMap = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => lsMap.get(k) ?? null,
      setItem: (k: string, v: string) => void lsMap.set(k, v),
      removeItem: (k: string) => void lsMap.delete(k),
    };

    const channels = new Map<string, Set<any>>();
    class FakeBroadcastChannel {
      onmessage: ((e: { data: any }) => void) | null = null;
      constructor(readonly name: string) {
        let set = channels.get(name);
        if (!set) channels.set(name, (set = new Set()));
        set.add(this);
      }
      postMessage(data: any) {
        for (const peer of channels.get(this.name) ?? []) {
          if (peer !== this) queueMicrotask(() => peer.onmessage?.({ data: structuredClone(data) }));
        }
      }
      close() {
        channels.get(this.name)?.delete(this);
      }
    }

    (globalThis as any).BroadcastChannel = FakeBroadcastChannel;
    (globalThis as any).requestAnimationFrame = () => 1;
    (globalThis as any).cancelAnimationFrame = () => {};

    const sync = defineSync({
      collections: { items: collection("items", { name: text() }) },
      mutators: {
        add: { input: { id: text(), name: text() }, run: (tx, row) => tx.items.put(row) },
        deny: { input: { id: text() }, run: () => {} },
      },
    });
    const server = createSyncServer(sync, {
      backend: memorySyncBackend(),
      inlinePullOnPush: false,
      mutators: {
        deny: () => {
          throw reject("forbidden", "Denied");
        },
      },
    });
    const http = Bun.serve({ port: 0, fetch: (req, srv) => server.fetch(req, srv), websocket: server.websocket });

    // Shared backing storage across both tabs (just like browser IndexedDB)
    const persisted = {
      clientGroupId: "cg_shared",
      clientId: "cl_shared",
      nextMutationId: 1,
      cookie: null as any,
      scopesHash: null as string | null,
      schemaHash: null as string | null,
      lastSyncedAt: null as number | null,
      records: {} as Record<string, any[]>,
      outbox: [] as any[],
      rejections: [] as any[],
    };
    const recordedRejections: any[] = [];
    const makeStorage = (): SyncStorage => ({
      async load() {
        return structuredClone(persisted);
      },
      enqueueMutation(m, nextId) {
        persisted.outbox.push(structuredClone(m));
        persisted.nextMutationId = Math.max(persisted.nextMutationId, nextId);
      },
      replaceMutation(m) {
        const i = persisted.outbox.findIndex((x) => x.id === m.id);
        if (i >= 0) persisted.outbox[i] = structuredClone(m);
      },
      commitPull(c) {
        persisted.cookie = c.cookie;
        persisted.outbox = persisted.outbox.filter((m) => !c.prunedMutationIds.includes(m.id));
      },
      recordRejections(rejs, pruned) {
        recordedRejections.push(...rejs);
        persisted.rejections.push(...rejs);
        persisted.outbox = persisted.outbox.filter((m) => !pruned.includes(m.id));
      },
      dismissRejection() {},
      saveFeatureState() {},
      async loadFeatureState() {
        return undefined;
      },
      clearSyncData() {},
      close() {},
    });

    const Demo = feature("demo", {
      sync,
      state: {},
      actions: {
        addItem: { input: { id: text(), name: text() }, run: (_s, input, { mutate }) => mutate.add(input) },
        triggerDeny: { run: (_s, _i, { mutate }) => mutate.deny({ id: "x" }) },
      },
      view: (_s, a) => (
        <Stack>
          <Press label="AddFromTab" onPress={() => a.addItem({ id: "i1", name: "FromFollower" })} />
          <Press label="DenyMe" onPress={() => a.triggerDeny()} />
        </Stack>
      ),
    });
    const appDef = app({ title: "MultiTab", sync, features: [Demo], view: () => <Demo /> });

    let unmountLeader: (() => void) | undefined;
    let unmountFollower: (() => void) | undefined;
    try {
      (globalThis as any).document = domLeader.document;
      unmountLeader = mountWebApp(appDef, {
        root: domLeader.root,
        server: http.url.toString(),
        storageKey: "multitab-test",
        storage: makeStorage(),
      });
      await Bun.sleep(40);

      (globalThis as any).document = domFollower.document;
      unmountFollower = mountWebApp(appDef, {
        root: domFollower.root,
        server: http.url.toString(),
        storageKey: "multitab-test",
        storage: makeStorage(),
      });
      await Bun.sleep(40);

      // Follower enqueues a mutation -> leader must push it to the server!
      const followerBtn = findAll(domFollower.root, (n) => n.getAttribute("aria-label") === "AddFromTab")[0];
      followerBtn.dispatch("click");
      await Bun.sleep(120);
      expect(server.data.items?.some((r: any) => r.id === "i1" && r.name === "FromFollower")).toBe(true);

      // Leader triggers a rejected mutation -> rejection must be persisted to storage.recordRejections()!
      const leaderDeny = findAll(domLeader.root, (n) => n.getAttribute("aria-label") === "DenyMe")[0];
      leaderDeny.dispatch("click");
      await Bun.sleep(120);
      expect(recordedRejections.length).toBeGreaterThan(0);

      // WebMCP / runtime agent.act() also forwards sync mutations through storage + server push!
      const webAgent = (globalThis as any).__doomed.agent;
      expect(webAgent).toBeDefined();
      const agentRes = webAgent.act({ type: "action", name: "demo.addItem", input: { id: "i_agent", name: "FromWebMcp" } });
      expect(agentRes[0].ok).toBe(true);
      await Bun.sleep(120);
      expect(server.data.items?.some((r: any) => r.id === "i_agent" && r.name === "FromWebMcp")).toBe(true);

      // Demoting the leader (a peer with lexicographically smaller tabId claims leadership) must close its transport!
      let pushesAfterDemote = 0;
      const origFetch = globalThis.fetch;
      const spyFetch = (async (input: any, init?: any) => {
        if (String(input).includes("/sync/push")) pushesAfterDemote++;
        return origFetch(input, init);
      }) as typeof fetch;
      globalThis.fetch = spyFetch;
      try {
        const peer = new FakeBroadcastChannel("doomed-sync:multitab-test");
        peer.postMessage({ type: "__leader_hb", tabId: "0000_new_leader", expiresAt: Date.now() + 30_000 });
        await Bun.sleep(30);
        const leaderAdd = findAll(domLeader.root, (n) => n.getAttribute("aria-label") === "AddFromTab")[0];
        leaderAdd.dispatch("click");
        await Bun.sleep(80);
        peer.close();
        expect(pushesAfterDemote).toBe(0);
      } finally {
        globalThis.fetch = origFetch;
      }
    } finally {
      unmountFollower?.();
      unmountLeader?.();
      http.stop(true);
      server.stop();
      (globalThis as any).document = prevDoc;
      (globalThis as any).requestAnimationFrame = prevRaf;
      (globalThis as any).cancelAnimationFrame = prevCancelRaf;
      (globalThis as any).BroadcastChannel = prevBc;
      (globalThis as any).localStorage = prevLs;
    }
  });
});
