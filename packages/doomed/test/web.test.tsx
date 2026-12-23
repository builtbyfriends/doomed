/** @jsxImportSource doomed */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadProject } from "../cli/project";
import { buildWeb, serveWeb } from "../cli/web";
import { app, Canvas, Choice, circles, Divider, feature, Input, lines, Press, rects, Stack, Surface, text, Text } from "../src";
import { deepEquals } from "../src/ui/engine";
import { designCss, mountWebApp } from "../src/web";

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

    const lightOnly = designCss({ theme: "light" });
    expect(lightOnly).toContain("color-scheme: light;");
    expect(lightOnly).not.toContain("@media (prefers-color-scheme: dark)");
  });

  test("deepEquals handles nested objects and arrays cleanly", () => {
    expect(deepEquals({ a: [1, { b: "x" }] }, { a: [1, { b: "x" }] })).toBe(true);
    expect(deepEquals({ a: [1, { b: "x" }] }, { a: [1, { b: "y" }] })).toBe(false);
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

  test("bundles examples/shop into a tiny browser app with zero Node/Bun imports and stripped checks", async () => {
    const temp = mkdtempSync(join(tmpdir(), "doomed-web-shop-"));
    try {
      const project = await loadProject(join(REPO, "examples/shop"));
      const built = await buildWeb(project, { outDir: temp, stripChecks: true });
      expect(built.files).toEqual(["index.html", "styles.css", "app.js"]);
      expect(built.totalBytes).toBeGreaterThan(2_000);
      expect(built.totalBytes).toBeLessThan(120_000);

      const js = readFileSync(join(temp, "app.js"), "utf8");
      const html = readFileSync(join(temp, "index.html"), "utf8");
      const css = readFileSync(join(temp, "styles.css"), "utf8");

      expect(html).toContain('<div id="app"></div>');
      expect(html).toContain('<script type="module" src="./app.js"></script>');
      expect(css).toContain(".dm-btn");
      expect(js).not.toContain("bun:ffi");
      expect(js).not.toContain("node:fs");
      expect(js).not.toContain("Buffer.compare");
      expect(js).not.toContain("each product has at most one cart line");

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
});
