/** @jsxImportSource doomed */
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DevHost, startWebDevServer } from "@doomed/cli/dev";
import { loadProject } from "@doomed/cli/project";
import { shouldWatchPath, watchProject, type WatchChange } from "@doomed/cli/watch";
import { app, Canvas, feature, Input, number, Press, rects, Stack, Text, text } from "../src";
import { dataDirectory } from "@doomed/protocol/data-directory";
import { mountWebApp } from "@doomed/web";
import type { Shape, TextLine } from "@doomed/window";

const DOOMED_PKG = resolve(import.meta.dir, "..");

function createTempProject(prefix: string, initialAppSource: string, designHex = "0x2f5fd0") {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  const appId = `com.doomed.test.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
  mkdirSync(join(dir, "src"), { recursive: true });
  mkdirSync(join(dir, "node_modules"), { recursive: true });
  symlinkSync(DOOMED_PKG, join(dir, "node_modules", "doomed"));
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify(
      {
        compilerOptions: {
          jsx: "react-jsx",
          jsxImportSource: "doomed",
          moduleResolution: "bundler",
          target: "ESNext",
          module: "ESNext",
        },
      },
      null,
      2,
    ),
  );
  writeFileSync(
    join(dir, "doomed.config.ts"),
    `import { defineConfig } from "doomed";
export default defineConfig({
  id: ${JSON.stringify(appId)},
  name: "HMR Demo",
  version: "0.1.0",
  entry: "src/app.tsx",
  window: { width: 520, height: 360 },
  design: { color: { accent: { light: ${designHex}, dark: ${designHex} } } },
});
`,
  );
  writeFileSync(join(dir, "src", "app.tsx"), initialAppSource);
  return {
    dir,
    appId,
    cleanup() {
      rmSync(dir, { recursive: true, force: true });
      rmSync(dataDirectory(appId), { recursive: true, force: true });
    },
  };
}

function createMockDom() {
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
        const existingIdx = children.indexOf(c);
        if (existingIdx !== -1) children.splice(existingIdx, 1);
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
        for (const fn of listeners.get(type) ?? []) fn({ target: el, preventDefault() {}, ...event });
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
      getContext: () => ({
        save() {},
        restore() {},
        scale() {},
        clearRect() {},
        fillRect() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        arc() {},
        closePath() {},
        fill() {},
        stroke() {},
        fillText() {},
      }),
    };
    return el;
  };
  const root = makeEl("div");
  const document = {
    title: "",
    activeElement: null as any,
    body: makeEl("body"),
    createElement: makeEl,
    createTextNode: (t: string) => ({ nodeType: 3, textContent: t, parentNode: null }),
    getElementById: () => root,
  };
  return { root, document };
}

function findAll(el: any, pred: (n: any) => boolean, out: any[] = []): any[] {
  if (pred(el)) out.push(el);
  for (const child of el.children ?? []) findAll(child, pred, out);
  return out;
}

async function waitFor(pred: () => boolean, timeoutMs = 4_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (pred()) return;
    await Bun.sleep(15);
  }
  throw new Error("Timed out waiting for condition");
}

describe("watchProject & shouldWatchPath", () => {
  test("filters ignored directories, hidden files, and test files accurately", () => {
    expect(shouldWatchPath("src/app.tsx")).toBe(true);
    expect(shouldWatchPath("doomed.config.ts")).toBe(true);
    expect(shouldWatchPath("src/data.json")).toBe(true);
    expect(shouldWatchPath("dist/web-dev/app.js")).toBe(false);
    expect(shouldWatchPath("node_modules/doomed/src/index.ts")).toBe(false);
    expect(shouldWatchPath(".git/HEAD")).toBe(false);
    expect(shouldWatchPath("src/app.test.tsx")).toBe(false);
    expect(shouldWatchPath("src/app.spec.ts")).toBe(false);
    expect(shouldWatchPath("bun.lock")).toBe(false);
  });

  test("debounces rapid edits, ignores no-op writes, and detects doomed.config.ts edits", async () => {
    const tmp = createTempProject(
      "doomed-watch-",
      `export const x = 1;\n`,
    );
    const events: WatchChange[] = [];
    const stop = watchProject(tmp.dir, (ev) => events.push(ev), { debounceMs: 40 });
    try {
      // No-op rewrite of identical content must NOT fire an event.
      writeFileSync(join(tmp.dir, "src", "app.tsx"), `export const x = 1;\n`);
      // Writing inside ignored dist/ or a test file must NOT fire an event.
      mkdirSync(join(tmp.dir, "dist"), { recursive: true });
      writeFileSync(join(tmp.dir, "dist", "bundle.js"), "console.log(1);\n");
      writeFileSync(join(tmp.dir, "src", "app.test.ts"), "export {};\n");
      await Bun.sleep(120);
      expect(events).toHaveLength(0);

      // Rapid burst of writes debounces into one change notification.
      writeFileSync(join(tmp.dir, "src", "app.tsx"), `export const x = 2;\n`);
      writeFileSync(join(tmp.dir, "src", "app.tsx"), `export const x = 3;\n`);
      await waitFor(() => events.length >= 1);
      expect(events).toHaveLength(1);
      expect(events[0]!.files).toEqual(["src/app.tsx"]);
      expect(events[0]!.configChanged).toBe(false);

      // Editing doomed.config.ts marks configChanged: true.
      const cfgPath = join(tmp.dir, "doomed.config.ts");
      writeFileSync(cfgPath, `${await Bun.file(cfgPath).text()}\n// updated\n`);
      await waitFor(() => events.length >= 2);
      expect(events[1]!.configChanged).toBe(true);
      expect(events[1]!.files).toContain("doomed.config.ts");
    } finally {
      stop();
      tmp.cleanup();
    }
  });
});

describe("Desktop HMR (DevHost)", () => {
  test("hot-swaps live app code in milliseconds while preserving state and surviving syntax & startup errors", async () => {
    const makeSource = (title: string, extraField = false) => `
import { app, feature, number, Press, Stack, Text${extraField ? ", text" : ""} } from "doomed";

const Counter = feature("counter", {
  state: { count: number(0)${extraField ? ', banner: text("Hello HMR")' : ""} },
  actions: {
    bump: { run: (s) => { s.count++; } },
  },
  view: (s, a) => (
    <Stack gap="sm">
      <Text role="heading" size="lg">${title}</Text>
      ${extraField ? "<Text>{s.banner}</Text>" : ""}
      <Text role="status">{\`Count: \${s.count}\`}</Text>
      <Press label="Bump" color="accent" onPress={() => a.bump()} />
    </Stack>
  ),
});

export default app({ title: "${title}", features: [Counter], view: () => <Counter /> });
`;

    const tmp = createTempProject("doomed-dev-desktop-", makeSource("Counter v1"));
    let shapes: Shape[] = [];
    let lastTitle = "";
    const host = new DevHost(
      await loadProject(tmp.dir),
      {
        size: () => ({ width: 520, height: 360 }),
        onDraw: (s) => {
          shapes = s;
        },
        onTitle: (t) => {
          lastTitle = t;
        },
        onCopy() {},
        onSync() {},
      },
      { quietStderr: true },
    );

    const texts = () => shapes.filter((s): s is TextLine => "text" in s).map((s) => s.text);
    const clickBump = async () => {
      const btn = shapes.find((s): s is TextLine => "text" in s && s.text === "Bump")!;
      expect(btn).toBeDefined();
      host.input({ type: "event", event: { type: "down", x: btn.x + 2, y: btn.y + 2, clicks: 1, shift: false } });
      host.input({ type: "event", event: { type: "up", x: btn.x + 2, y: btn.y + 2 } });
    };

    try {
      const boot = await host.start();
      expect(boot.ok).toBe(true);
      await waitFor(() => texts().includes("Counter v1") && texts().includes("Count: 0"));

      // Mutate state in v1 -> Count becomes 1.
      await clickBump();
      await waitFor(() => texts().includes("Count: 1"));

      // Edit source to v2 with a new view heading + new state field -> hot-swap MUST preserve Count: 1!
      writeFileSync(join(tmp.dir, "src", "app.tsx"), makeSource("Counter v2", true));
      const swap1 = await host.reload();
      expect(swap1.ok).toBe(true);
      expect(swap1.statePreserved).toBe(true);
      await waitFor(() => texts().includes("Counter v2") && texts().includes("Hello HMR") && texts().includes("Count: 1"));
      expect(lastTitle).toBe("Counter v2");

      // Write a syntax error -> reload fails gracefully while keeping v2 running and interactive!
      writeFileSync(join(tmp.dir, "src", "app.tsx"), `export default app({ title: "Broken", features: [`);
      const badSwap = await host.reload();
      expect(badSwap.ok).toBe(false);
      expect(badSwap.preservedPrevious).toBe(true);
      expect(lastTitle).toContain("Reload error");

      // v2 is still interactive while syntax error exists -> Count becomes 2!
      await clickBump();
      await waitFor(() => texts().includes("Count: 2"));

      // Fix syntax error with v3 -> hot-swaps cleanly with Count: 2 preserved!
      writeFileSync(join(tmp.dir, "src", "app.tsx"), makeSource("Counter v3", true));
      const swap2 = await host.reload();
      expect(swap2.ok).toBe(true);
      expect(swap2.statePreserved).toBe(true);
      await waitFor(() => texts().includes("Counter v3") && texts().includes("Count: 2"));

      // Runtime startup error (duplicate feature names) -> shows in-window error screen, preserves lastGoodState.
      writeFileSync(
        join(tmp.dir, "src", "app.tsx"),
        `import { app, feature, Text } from "doomed";
const Dup = feature("dup", { state: {}, actions: {}, view: () => <Text>x</Text> });
export default app({ title: "Crash", features: [Dup, Dup], view: () => <Dup /> });
`,
      );
      const crashSwap = await host.reload();
      expect(crashSwap.ok).toBe(false);
      expect(crashSwap.preservedPrevious).toBe(false);
      expect(texts().some((t) => t.includes("Doomed Dev — Reload Error"))).toBe(true);

      // Fix the startup error -> recovers immediately with Count: 2 restored from lastGoodState!
      writeFileSync(join(tmp.dir, "src", "app.tsx"), makeSource("Counter v4", true));
      const recoverSwap = await host.reload();
      expect(recoverSwap.ok).toBe(true);
      expect(recoverSwap.statePreserved).toBe(true);
      await waitFor(() => texts().includes("Counter v4") && texts().includes("Count: 2"));
    } finally {
      await host.close();
      tmp.cleanup();
    }
  });
});

describe("Web HMR (mountWebApp.update + startWebDevServer)", () => {
  test("mountWebApp().update() hot-swaps app definition & design in place while preserving state and DOM input node", async () => {
    const dom = createMockDom();
    const prevDoc = (globalThis as any).document;
    const prevRaf = (globalThis as any).requestAnimationFrame;
    const prevCancelRaf = (globalThis as any).cancelAnimationFrame;
    (globalThis as any).document = dom.document;
    (globalThis as any).requestAnimationFrame = () => 1;
    (globalThis as any).cancelAnimationFrame = () => {};

    const makeApp = (heading: string, extra = false) => {
      const Demo = feature("demo", {
        state: { count: number(0), draft: text(""), ...(extra && { tag: text("HMR-OK") }) },
        actions: {
          bump: { run: (s) => { s.count++; } },
          setDraft: { input: { v: text() }, run: (s, { v }) => { s.draft = v; } },
        },
        view: (s, a) => (
          <Stack>
            <Text role="heading" size="lg">{heading}</Text>
            {extra && <Text>{(s as any).tag}</Text>}
            <Input label="Notes" value={s.draft} onChange={(v) => a.setDraft({ v })} />
            <Press label="Bump" onPress={() => a.bump()} />
            <Text role="status">{`Count: ${s.count}`}</Text>
            <Canvas label="Plot" width={40} height={20} shapes={[rects(1).add(1, 1, 10, 10, "accent")]} />
          </Stack>
        ),
      });
      return app({ title: heading, features: [Demo], view: () => <Demo /> });
    };

    const handle = mountWebApp(makeApp("Web v1"), { root: dom.root });
    try {
      const inputBefore = findAll(dom.root, (n) => n.tagName === "INPUT")[0];
      const btn = findAll(dom.root, (n) => n.tagName === "BUTTON")[0];
      inputBefore.value = "keep me";
      inputBefore.dispatch("input");
      btn.dispatch("click");
      await Promise.resolve();
      expect(handle.state().state.demo).toEqual({ count: 1, draft: "keep me" });

      // Hot-swap to v2 with a new field & updated design tokens.
      handle.update(makeApp("Web v2", true), { theme: "dark" });

      const inputAfter = findAll(dom.root, (n) => n.tagName === "INPUT")[0];
      expect(inputAfter).toBe(inputBefore); // Same DOM node -> focus & caret preserved!
      expect(inputAfter.value).toBe("keep me");
      expect(dom.document.title).toBe("Web v2");
      expect(handle.state().state.demo).toEqual({ count: 1, draft: "keep me", tag: "HMR-OK" });
      expect((globalThis as any).__doomed.map()).toContain("HMR-OK");

      // Passing a broken definition throws without destroying the running v2 engine!
      const Dup = feature("dup", { state: {}, actions: {}, view: () => <Text>x</Text> });
      expect(() => handle.update(app({ title: "Broken", features: [Dup, Dup], view: () => <Dup /> }))).toThrow();
      expect(handle.state().state.demo.count).toBe(1);
    } finally {
      handle();
      (globalThis as any).document = prevDoc;
      (globalThis as any).requestAnimationFrame = prevRaf;
      (globalThis as any).cancelAnimationFrame = prevCancelRaf;
    }
  });

  test("startWebDevServer serves importmap-split runtime, rebuilds app.js on save, and streams SSE update/build-error events", async () => {
    const makeWebSrc = (label: string) => `
import { app, feature, Press, Stack, Text, number } from "doomed";
const Page = feature("page", {
  state: { n: number(0) },
  actions: { inc: { run: (s) => { s.n++; } } },
  view: (s, a) => (
    <Stack>
      <Text role="heading">${label}</Text>
      <Press label="Inc" onPress={() => a.inc()} />
    </Stack>
  ),
});
export default app({ title: "${label}", features: [Page], view: () => <Page /> });
`;

    const tmp = createTempProject("doomed-dev-web-", makeWebSrc("WebDev v1"), "0x2f5fd0");
    const srv = await startWebDevServer(await loadProject(tmp.dir), { port: 0, debounceMs: 30 });

    const sseAbort = new AbortController();
    const sseEvents: Array<{ event: string; data: any }> = [];
    const sseTask = (async () => {
      const res = await fetch(`${srv.url}__doomed_hmr`, { signal: sseAbort.signal });
      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      let buf = "";
      let eventName = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop()!;
        for (const raw of lines) {
          const line = raw.replace(/\r$/, "");
          if (line.startsWith("event: ")) eventName = line.slice(7);
          else if (line.startsWith("data: ")) {
            sseEvents.push({ event: eventName, data: JSON.parse(line.slice(6)) });
          }
        }
      }
    })().catch(() => {});

    try {
      // Initial endpoints & importmap split verification.
      const html = await (await fetch(srv.url)).text();
      expect(html).toContain('<script type="importmap">');
      expect(html).toContain('"doomed": "./doomed-runtime.js"');
      expect(html).toContain("/__doomed_hmr");
      // WebMCP and URL sync are enabled by default in doomed dev --web boot config.
      expect(html).toContain('"webMcp":true');
      expect(html).toContain('"syncUrl":true');

      const runtimeRes = await fetch(`${srv.url}doomed-runtime.js`);
      expect(runtimeRes.status).toBe(200);
      expect(runtimeRes.headers.get("cache-control")).toBe("no-store");
      const runtimeJs = await runtimeRes.text();
      expect(runtimeJs).not.toContain("bun:ffi");
      expect(runtimeJs).not.toContain("node:fs");

      const appJsV1 = await (await fetch(`${srv.url}app.js`)).text();
      expect(appJsV1).toContain("WebDev v1");
      expect(appJsV1).toContain('from "doomed"');

      await waitFor(() => sseEvents.some((e) => e.event === "ready"));

      // Edit source file -> watcher rebuilds fast & emits SSE `update`.
      writeFileSync(join(tmp.dir, "src", "app.tsx"), makeWebSrc("WebDev v2"));
      await waitFor(() => sseEvents.some((e) => e.event === "update" && e.data.version >= 2));
      const appJsV2 = await (await fetch(`${srv.url}app.js?v=${srv.version}`)).text();
      expect(appJsV2).toContain("WebDev v2");

      // Introduce syntax error -> emits SSE `build-error` without crashing the dev server.
      writeFileSync(join(tmp.dir, "src", "app.tsx"), `export default app({ title: "Oops"`);
      await waitFor(() => sseEvents.some((e) => e.event === "build-error"));

      // Fix source file -> recovers cleanly with a fresh `update` event.
      writeFileSync(join(tmp.dir, "src", "app.tsx"), makeWebSrc("WebDev v3"));
      const prevUpdates = sseEvents.filter((e) => e.event === "update").length;
      await waitFor(() => sseEvents.filter((e) => e.event === "update").length > prevUpdates);
      expect(await (await fetch(`${srv.url}app.js?v=${srv.version}`)).text()).toContain("WebDev v3");

      // Edit doomed.config.ts accent color + webMcp opt-out -> rebuilds styles.css, updates index.html, and marks cssChanged: true.
      const cfg = (await Bun.file(join(tmp.dir, "doomed.config.ts")).text())
        .replace(/0x2f5fd0/g, "0xff5500")
        .replace(/entry: "src\/app\.tsx",/, 'entry: "src/app.tsx",\n  webMcp: false,');
      writeFileSync(join(tmp.dir, "doomed.config.ts"), cfg);
      await waitFor(() => sseEvents.some((e) => e.event === "update" && e.data.cssChanged === true));
      const css = await (await fetch(`${srv.url}styles.css`)).text();
      expect(css).toContain("#ff5500");
      const htmlOptOut = await (await fetch(srv.url)).text();
      expect(htmlOptOut).toContain('"webMcp":false');
    } finally {
      sseAbort.abort();
      await sseTask;
      srv.stop();
      tmp.cleanup();
    }
  });
});
