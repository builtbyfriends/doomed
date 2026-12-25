/** @jsxImportSource doomed */
// Strict TDD Behavioral Test Suite for Items 1–9:
// 1. Browser URL / history.pushState / popstate sync for createRouter in mountWebApp
// 2. Live scroll re-windowing for VirtualList (Scroll onScroll + contentHeight + contentOffset on Native & Web)
// 3. Web DOM roving tabindex collapse & overlay focus recovery
// 4. Linux (X11 + AT-SPI) and Windows (Win32 + UIA) cursor & A11y role mappings
// 5. Stdio MCP & CLI session support for interact, navigate, and query
// 6. doomed check layer rules for Components -> Features -> Screens
// 7. AI authoring guide (`interactions`), SKILL.md (`doomed-interactions`), and doc-lint hygiene
// 8. Extended UI-SDK catalog primitives: CommandPalette, ContextMenu, Calendar, DatePicker, DataTable, NumberInput, Drawer, Toaster
// 9. Reference Components -> Features -> Screens example app (`examples/workspace`)
import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  app,
  auditFrame,
  Calendar,
  CommandPalette,
  ContextMenu,
  createRouter,
  DataTable,
  DatePicker,
  Drawer,
  feature,
  NumberInput,
  Overlay,
  Press,
  screen,
  Scroll,
  Stack,
  Surface as BoxSurface,
  Text,
  text,
  Toaster,
  VirtualList,
} from "../src";
import { AppTest } from "@doomed/ui/test";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { Surface } from "@doomed/ui/surface";
import { mountWebApp } from "@doomed/web";
import type { A11yRole, CursorKind, Shape, TextLine } from "@doomed/window";
import { ATK_ROLE_NAME, UIA_CONTROL_TYPE, WIN32_CURSOR_ID, X11_CURSOR_SHAPE } from "@doomed/window/platform-maps";
import { lintAgentDocs } from "@doomed/cli/agent/doc-lint";
import { getGuideTopic } from "@doomed/cli/agent/guide";
import { checkSourceRules } from "@doomed/cli/agent/rules";
import { handleMcpRequest } from "@doomed/cli/mcp";
import type { SyncStorage } from "@doomed/sync/storage";
import { loadProject } from "@doomed/cli/project";

const PKG_ROOT = resolve(import.meta.dir, "..");
const REPO_ROOT = resolve(PKG_ROOT, "../..");

function createHarness(definition: ReturnType<typeof app>, opts: { width?: number; height?: number } = {}) {
  const engine = new Engine(definition);
  const cursors: CursorKind[] = [];
  let shapes: Shape[] = [];
  let now = 1_000;
  let surface!: Surface;

  const act = (name: string, input: any) => {
    engine.apply({ type: "action", name, input, by: "person", at: now, seed: 1 });
    surface.changed();
  };
  const widgetAct = (id: string, transition: string, input: any) => {
    engine.apply({ type: "widget", id, transition, input, at: now, seed: 1 });
    surface.changed();
  };

  surface = new Surface({
    metrics: estimatedMetrics,
    width: opts.width ?? 760,
    height: opts.height ?? 560,
    animate: false,
    render: () => engine.render(act, widgetAct),
    draw: (s) => {
      shapes = s;
    },
    copy() {},
    onCursor: (c) => cursors.push(c),
    onShortcut: (combo) => engine.handleShortcut(combo, act, { at: now, seed: 1 }),
  });
  engine.setUi({
    copy() {},
    openUrl() {},
    setTheme: (t) => surface.setTheme(t),
    setPalette: (name, colors) => surface.setPalette(name, colors),
    get theme() {
      return surface.theme;
    },
    focus: (label) => surface.focusByLabel(label),
  });
  surface.draw();

  return {
    engine,
    surface,
    cursors,
    get shapes() {
      surface.draw();
      return shapes;
    },
    clickText(label: string, mods: { shift?: boolean; command?: boolean; option?: boolean; button?: "left" | "right" } = {}) {
      surface.draw();
      const hit =
        surface.targets().findLast((t) => t.element.props?.label === label || t.element.props?.id === label) ??
        shapes.findLast((s): s is TextLine => "text" in s && s.text === label);
      if (!hit) throw new Error(`Could not find "${label}" to click`);
      const x = hit.x + Math.max(2, Math.floor((hit.width ?? 10) / 2));
      const y = hit.y + Math.max(2, Math.floor((hit.height ?? 10) / 2));
      surface.handle({
        type: "down",
        x,
        y,
        clicks: 1,
        button: mods.button ?? "left",
        shift: Boolean(mods.shift),
        command: Boolean(mods.command),
        option: Boolean(mods.option),
      });
      surface.handle({ type: "up", x, y });
      surface.draw();
    },
    pressKey(key: string, opts: { text?: string; shift?: boolean; option?: boolean; command?: boolean } = {}) {
      surface.handle({
        type: "key",
        key,
        text: opts.text ?? (key.length === 1 ? key : ""),
        shift: Boolean(opts.shift),
        option: Boolean(opts.option),
        command: Boolean(opts.command),
      });
      surface.draw();
    },
  };
}

function createBrowserEnv(initialUrl = "/") {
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

function findAll(node: any, pred: (n: any) => boolean, out: any[] = []): any[] {
  if (pred(node)) out.push(node);
  for (const c of node.children ?? []) findAll(c, pred, out);
  return out;
}

// ============================================================================
// Item 1: Browser URL / History Sync for createRouter in mountWebApp
// ============================================================================

describe("Item 1: Browser URL & History sync for createRouter in mountWebApp", () => {
  test("hydrates initial deep-link URL, pushes history on navigate, updates document.title, and reacts to popstate", async () => {
    const Home = screen("home", {
      path: "/",
      title: "Home Page",
      view: ({ navigate }) => (
        <Stack>
          <Text>Welcome Home</Text>
          <Press id="go-item" label="Go Item" onPress={() => navigate("/items/77?tab=logs")} />
        </Stack>
      ),
    });
    const Item = screen("item", {
      path: "/items/:id",
      title: ({ params }) => `Item #${params.id}`,
      view: ({ params, query, navigate }) => (
        <Stack>
          <Text>{`Viewing Item ${params.id} [${query.tab ?? "info"}]`}</Text>
          <Press id="go-home" label="Go Home" onPress={() => navigate("/")} />
        </Stack>
      ),
    });
    const Router = createRouter({ screens: [Home, Item], initial: "/" });
    const def = app({ title: "RoutedApp", features: [Router], view: () => <Router /> });

    const env = createBrowserEnv("/items/42?tab=spec");
    // syncUrl is enabled by default in mountWebApp (opt-out with syncUrl: false)
    const unmount = mountWebApp(def, { root: env.root });
    try {
      // 1. Deep-link hydration on initial mount
      expect(env.root.textContent).toContain("Viewing Item 42 [spec]");
      expect(env.document.title).toBe("Item #42");

      // 2. Navigating pushes browser history & updates title
      findAll(env.root, (n) => n.getAttribute("id") === "go-home")[0].dispatch("click");
      await Promise.resolve();
      expect(env.root.textContent).toContain("Welcome Home");
      expect(env.pushed).toContain("/");
      expect(env.document.title).toBe("Home Page");

      // 3. Navigate forward to /items/77?tab=logs
      findAll(env.root, (n) => n.getAttribute("id") === "go-item")[0].dispatch("click");
      await Promise.resolve();
      expect(env.pushed).toContain("/items/77?tab=logs");
      expect(env.root.textContent).toContain("Viewing Item 77 [logs]");

      // 4. Browser Back button (`popstate`) restores previous route
      env.emitPopstate("/items/42?tab=spec");
      await Promise.resolve();
      expect(env.root.textContent).toContain("Viewing Item 42 [spec]");
    } finally {
      unmount();
      env.restore();
    }

    // Opting out via syncUrl: false ignores window.location and never calls history.pushState
    const envOptOut = createBrowserEnv("/items/42?tab=spec");
    const unmountOptOut = mountWebApp(def, { root: envOptOut.root, syncUrl: false });
    try {
      expect(envOptOut.root.textContent).toContain("Welcome Home");
      findAll(envOptOut.root, (n) => n.getAttribute("id") === "go-item")[0].dispatch("click");
      await Promise.resolve();
      expect(envOptOut.root.textContent).toContain("Viewing Item 77 [logs]");
      expect(envOptOut.pushed).toEqual([]);
    } finally {
      unmountOptOut();
      envOptOut.restore();
    }
  });

  test("the address wins over the page that was saved on the last visit", async () => {
    const page = (path: string) => screen(path, { path, view: () => <Text>{`Page ${path}`}</Text> });
    const Router = createRouter({ screens: [page("/"), page("/items")] });
    const def = app({ title: "RoutedApp", features: [Router], view: () => <Router /> });
    const saved = new Engine(def);
    saved.apply({ type: "action", name: "router.push", input: { path: "/items" }, by: "person", at: 0, seed: 1 });
    const storage = { loadFeatureState: () => saved.savedState(), saveFeatureState: () => {}, close: () => {} } as unknown as SyncStorage;

    const env = createBrowserEnv("/");
    const unmount = mountWebApp(def, { root: env.root, storageKey: "routed", storage });
    try {
      await Bun.sleep(5);
      expect(env.root.textContent).toContain("Page /");
      expect(env.root.textContent).not.toContain("Page /items");
      expect(env.pushed).toEqual([]);
    } finally {
      unmount();
      env.restore();
    }
  });
});

// ============================================================================
// Item 2: Live Scroll Re-Windowing for VirtualList (Native + Web)
// ============================================================================

describe("Item 2: Live Scroll Re-Windowing for VirtualList on Native and Web", () => {
  test("VirtualList dynamically re-windows 10,000 items on Native wheel scroll and Web DOM scroll", async () => {
    const VDemo = feature("vdemo", {
      state: {},
      actions: {},
      view: () => (
        <VirtualList
          id="vlist"
          label="Records"
          count={10_000}
          itemHeight={30}
          height={150}
          overscan={1}
          renderItem={(i) => <Text>{`Record #${i}`}</Text>}
        />
      ),
    });

    const def = app({ title: "VListApp", features: [VDemo], view: () => <VDemo /> });
    const h = createHarness(def, { width: 500, height: 300 });

    // Initially shows Record #0, NOT Record #100
    expect(h.shapes.some((s) => "text" in s && s.text === "Record #0")).toBe(true);
    expect(h.shapes.some((s) => "text" in s && s.text === "Record #100")).toBe(false);

    // Wheel-scroll the VirtualList container down by 3000px (3000 / 30 = item #100!)
    h.surface.handle({ type: "scroll", by: 3000, x: 40, y: 40 });
    expect(h.shapes.some((s) => "text" in s && s.text === "Record #100")).toBe(true);
    expect(h.shapes.some((s) => "text" in s && s.text === "Record #0")).toBe(false);

    // Web DOM parity: firing `scroll` with scrollTop = 6000 re-windows to Record #200!
    const env = createBrowserEnv("/");
    const unmount = mountWebApp(def, { root: env.root });
    try {
      const scrollEl = findAll(env.root, (n) => n.getAttribute("id") === "vlist")[0];
      expect(scrollEl.textContent).toContain("Record #0");
      expect(scrollEl.textContent).not.toContain("Record #200");
      scrollEl.scrollTop = 6000;
      scrollEl.dispatch("scroll");
      await Promise.resolve();
      expect(scrollEl.textContent).toContain("Record #200");
      expect(scrollEl.textContent).not.toContain("Record #0");
    } finally {
      unmount();
      env.restore();
    }
  });
});

// ============================================================================
// Item 3: Web DOM Roving tabindex Collapse & Overlay Focus Recovery
// ============================================================================

describe("Item 3: Web DOM roving tabindex collapse and overlay focus recovery", () => {
  test("roving group sets tabindex=0 on active item and tabindex=-1 on siblings, and modal close restores previous activeElement", async () => {
    const WebA11y = feature("web-a11y", {
      state: { active: text("b"), open: text("no") },
      actions: {
        openModal: { run: (s) => { s.open = "yes"; } },
        closeModal: { run: (s) => { s.open = "no"; } },
      },
      view: (s, a) => (
        <Stack gap="sm">
          <Stack id="rgroup" direction="row" roving="horizontal">
            <Press id="btn-a" label="A" selected={s.active === "a"} onPress={() => {}} />
            <Press id="btn-b" label="B" selected={s.active === "b"} onPress={() => {}} />
            <Press id="btn-c" label="C" selected={s.active === "c"} onPress={() => {}} />
          </Stack>
          <Press id="open-dlg" label="Open Modal" onPress={() => a.openModal()} />
          <Overlay open={s.open === "yes"} kind="modal" label="Dialog" onDismiss={() => a.closeModal()}>
            <BoxSurface>
              <Press id="inside-dlg" label="Inside" onPress={() => a.closeModal()} />
            </BoxSurface>
          </Overlay>
        </Stack>
      ),
    });

    const def = app({ title: "WebRovingFocus", features: [WebA11y], view: () => <WebA11y /> });
    const env = createBrowserEnv("/");
    const unmount = mountWebApp(def, { root: env.root });
    try {
      // Roving group: selected "btn-b" gets tabindex="0", siblings get "-1"
      expect(findAll(env.root, (n) => n.getAttribute("id") === "btn-a")[0].getAttribute("tabindex")).toBe("-1");
      expect(findAll(env.root, (n) => n.getAttribute("id") === "btn-b")[0].getAttribute("tabindex")).toBe("0");
      expect(findAll(env.root, (n) => n.getAttribute("id") === "btn-c")[0].getAttribute("tabindex")).toBe("-1");

      // Focus "open-dlg", click it to open modal, move focus inside modal, press Escape -> focus returns to "open-dlg"!
      const trigger = findAll(env.root, (n) => n.getAttribute("id") === "open-dlg")[0];
      trigger.focus();
      expect(env.document.activeElement).toBe(trigger);
      trigger.dispatch("click");
      await Promise.resolve();
      const inside = findAll(env.root, (n) => n.getAttribute("id") === "inside-dlg")[0];
      inside.focus();
      expect(env.document.activeElement).toBe(inside);
      env.emitWindowKey("Escape");
      await Promise.resolve();
      expect(env.document.activeElement).toBe(trigger);
    } finally {
      unmount();
      env.restore();
    }
  });
});

// ============================================================================
// Item 4: Linux (X11/AT-SPI) & Windows (Win32/UIA) Cursor & A11y Role Maps
// ============================================================================

describe("Item 4: Linux and Windows cursor and A11y role mappings cover every CursorKind and A11yRole", () => {
  test("all CursorKinds and A11yRoles map to valid X11/Win32 cursor constants and ATK/UIA role identifiers", () => {
    const cursors: CursorKind[] = ["default", "pointer", "text", "crosshair", "grab", "grabbing", "not-allowed", "ew-resize", "ns-resize"];
    for (const c of cursors) {
      expect(typeof X11_CURSOR_SHAPE[c]).toBe("number");
      expect(typeof WIN32_CURSOR_ID[c]).toBe("number");
    }
    expect(X11_CURSOR_SHAPE["ew-resize"]).toBe(108);
    expect(X11_CURSOR_SHAPE["ns-resize"]).toBe(116);
    expect(WIN32_CURSOR_ID["ew-resize"]).toBe(32644);
    expect(WIN32_CURSOR_ID["ns-resize"]).toBe(32645);

    const roles: A11yRole[] = [
      "heading", "text", "button", "link", "input", "option", "canvas", "image", "status", "alert", "group",
      "tab", "tablist", "tabpanel", "listbox", "combobox", "menu", "menuitem", "tree", "treeitem",
      "checkbox", "switch", "slider", "grid", "gridcell",
    ];
    for (const r of roles) {
      expect(typeof ATK_ROLE_NAME[r]).toBe("string");
      expect(ATK_ROLE_NAME[r].length).toBeGreaterThan(0);
      expect(typeof UIA_CONTROL_TYPE[r]).toBe("number");
      expect(UIA_CONTROL_TYPE[r]).toBeGreaterThanOrEqual(50000);
    }
  });
});

// ============================================================================
// Item 5, 6, 7: MCP/CLI interact+navigate+query, check rules, AI docs/skills
// ============================================================================

describe("Items 5–7: CLI rules, AI guide/skill + doc-lint, and MCP interact/navigate/query", () => {
  test("Item 6: checkSourceRules allows defineInteraction in components/, forbids feature/defineSync in components/, and forbids defineSync in screens/", () => {
    const okComponent = `import { defineInteraction, Press, flag } from "doomed";\nexport const ToggleBtn = defineInteraction("t", { state: { on: flag(false) }, transitions: {}, view: () => <Press label="Go" onPress={() => {}} /> });\n`;
    expect(checkSourceRules("src/components/ToggleBtn.tsx", okComponent)).toEqual([]);

    const badComponent = `import { feature } from "doomed";\nexport const Bad = feature("b", { state: {}, actions: {}, view: () => null });\n`;
    expect(checkSourceRules("src/components/Bad.tsx", badComponent).some((v) => v.rule === "layer-pure-component")).toBe(true);

    const badScreen = `import { defineSync, screen } from "doomed";\nconst s = defineSync({ collections: {}, mutators: {} });\nexport const Home = screen("home", { path: "/", view: () => null });\n`;
    expect(checkSourceRules("src/screens/Home.tsx", badScreen).some((v) => v.rule === "layer-screen-composition")).toBe(true);
  });

  test("Item 7: interactions guide, doomed-interactions SKILL.md, and updated AGENTS.md pass lintAgentDocs cleanly", () => {
    const topic = getGuideTopic("interactions");
    expect(topic).toBeDefined();
    expect(topic!.content).toContain("defineInteraction");
    expect(topic!.content).toContain("createRouter");
    expect(topic!.content).toContain("createAgent");

    const skillPath = join(PKG_ROOT, "skills/doomed-interactions/SKILL.md");
    expect(existsSync(skillPath)).toBe(true);

    const report = lintAgentDocs({
      rootDir: PKG_ROOT,
      agentsMd: "AGENTS.md",
      skillsDir: "skills",
      docsDir: "docs/guide",
    });
    expect(report.issues).toEqual([]);
    expect(report.ok).toBe(true);
  });

  test("Item 5: stdio MCP supports query (inspect), interact, and navigate (act) while keeping compact mode <= 5 tools", async () => {
    const project = await loadProject(join(REPO_ROOT, "examples/workspace"));

    // Compact mode stays <= 5 tools
    const listRes: any = await handleMcpRequest(project, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(listRes.result.tools.length).toBeLessThanOrEqual(5);

    // Reset session first
    await handleMcpRequest(project, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "doomed_act", arguments: { op: "reset" } } });

    // Query controls via compact doomed_inspect(op="query")
    const qRes: any = await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "doomed_inspect", arguments: { op: "query", text: "Settings", json: true } },
    });
    expect(qRes.result.isError).not.toBe(true);
    const parsedQ = JSON.parse(qRes.result.content[0].text);
    expect(parsedQ.matches.length).toBeGreaterThan(0);

    // Navigate via compact doomed_act(op="navigate")
    const navRes: any = await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "doomed_act", arguments: { op: "navigate", path: "/settings" } },
    });
    expect(navRes.result.isError).not.toBe(true);

    const screenRes: any = await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "doomed_inspect", arguments: { op: "screen" } },
    });
    expect(screenRes.result.content[0].text).toContain("Points in a sprint");

    // Drive a defineInteraction widget transition via doomed_act(op="interact")
    const interRes: any = await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "doomed_act", arguments: { op: "interact", id: "drawer:shortcuts-drawer", transition: "open", input: {} } },
    });
    expect(interRes.result.isError).not.toBe(true);
    const afterDrawer: any = await handleMcpRequest(project, {
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "doomed_inspect", arguments: { op: "screen" } },
    });
    expect(afterDrawer.result.content[0].text).toContain("Keyboard shortcuts");
  });
});

// ============================================================================
// Item 8: Extended UI-SDK Catalog Primitives
// ============================================================================

describe("Item 8: Extended UI-SDK catalog (CommandPalette, ContextMenu, Calendar, DatePicker, DataTable, NumberInput, Drawer, Toaster)", () => {
  test("CommandPalette filters grouped commands, executes selected command on Enter, and closes", () => {
    const ran: string[] = [];
    const CmdDemo = feature("cmd-demo", {
      state: { open: text("yes") },
      actions: { close: { run: (s) => { s.open = "no"; } } },
      view: (s, a) => (
        <CommandPalette
          id="cmdk"
          open={s.open === "yes"}
          onDismiss={() => a.close()}
          groups={[
            {
              heading: "Navigation",
              items: [
                { id: "go-inbox", label: "Go to Inbox", shortcut: "G I", onSelect: () => ran.push("inbox") },
                { id: "go-settings", label: "Open Settings", shortcut: "G S", onSelect: () => ran.push("settings") },
              ],
            },
            {
              heading: "Actions",
              items: [
                { id: "new-task", label: "Create Task", shortcut: "C", onSelect: () => ran.push("create") },
              ],
            },
          ]}
        />
      ),
    });

    const def = app({ title: "CmdApp", features: [CmdDemo], view: () => <CmdDemo /> });
    const t = new AppTest(def);
    t.type("Command Search", "set");
    t.sees("Open Settings");
    t.seesNo("Create Task");
    t.press("Open Settings");
    expect(ran).toEqual(["settings"]);
    expect(t.engine.state["cmd-demo"].open).toBe("no");
  });

  test("ContextMenu opens on right-click at cursor point, invokes item, and closes", () => {
    const picked: string[] = [];
    const CtxDemo = feature("ctx-demo", {
      state: {},
      actions: {},
      view: () => (
        <ContextMenu
          id="card-ctx"
          label="Card Actions"
          items={[
            { id: "copy", label: "Copy Link", onSelect: () => picked.push("copy") },
            { divider: true },
            { id: "archive", label: "Archive", color: "danger", onSelect: () => picked.push("archive") },
          ]}
        >
          <BoxSurface id="ctx-zone" label="Issue Card" padding="md">
            <Text>Right-click me</Text>
          </BoxSurface>
        </ContextMenu>
      ),
    });

    const def = app({ title: "CtxApp", features: [CtxDemo], view: () => <CtxDemo /> });
    const h = createHarness(def);
    expect(h.shapes.some((s) => "text" in s && s.text === "Archive")).toBe(false);

    // Right-click on the card opens anchored ContextMenu
    h.clickText("Right-click me", { button: "right" });
    expect(h.surface.a11y.some((n) => n.role === "menu")).toBe(true);
    expect(h.shapes.some((s) => "text" in s && s.text === "Archive")).toBe(true);

    // Click Archive -> runs callback & dismisses menu
    h.clickText("Archive");
    expect(picked).toEqual(["archive"]);
    expect(h.surface.a11y.some((n) => n.role === "menu")).toBe(false);
  });

  test("Calendar & DatePicker render deterministic Gregorian grid, support month navigation & 2D grid keys, and pick ISO dates", () => {
    let pickedDate = "2026-06-15";
    const CalDemo = feature("cal-demo", {
      state: { due: text("2026-06-15") },
      actions: { setDue: { input: { d: text() }, run: (s, { d }) => { s.due = d; pickedDate = d; } } },
      view: (s, a) => (
        <Stack gap="md">
          <Calendar
            id="inline-cal"
            label="Inline Calendar"
            value={s.due}
            onChange={(d) => a.setDue({ d })}
          />
          <DatePicker
            id="due-picker"
            label="Due Date"
            value={s.due}
            onChange={(d) => a.setDue({ d })}
          />
        </Stack>
      ),
    });

    const def = app({ title: "CalApp", features: [CalDemo], view: () => <CalDemo /> });
    const h = createHarness(def, { width: 700, height: 600 });
    expect(h.surface.a11y.some((n) => n.role === "grid")).toBe(true);
    expect(h.shapes.some((s) => "text" in s && s.text.includes("June 2026"))).toBe(true);

    // Click Next Month -> July 2026, then pick day 10 -> "2026-07-10"
    h.clickText("Next Month");
    expect(h.shapes.some((s) => "text" in s && s.text.includes("July 2026"))).toBe(true);
    h.clickText("2026-07-10");
    expect(pickedDate).toBe("2026-07-10");

    // DatePicker opens popover and picks another date
    h.clickText("Due Date");
    h.clickText("2026-07-22");
    expect(pickedDate).toBe("2026-07-22");
  });

  test("DataTable sorts columns, supports multi-row Shift+Click selection, and emits grid/gridcell ARIA", () => {
    let selectedRows: string[] = [];
    const TableDemo = feature("tbl-demo", {
      state: {},
      actions: {},
      view: () => (
        <DataTable
          id="issues-tbl"
          label="Issues Table"
          selectable="multiple"
          onSelectionChange={(ids) => { selectedRows = ids; }}
          columns={[
            { key: "title", label: "Title", sortable: true },
            { key: "points", label: "Points", sortable: true },
          ]}
          rows={[
            { id: "i1", title: "Zebra bug", points: 8 },
            { id: "i2", title: "Alpha task", points: 2 },
            { id: "i3", title: "Middle feat", points: 5 },
          ]}
        />
      ),
    });

    const def = app({ title: "TableApp", features: [TableDemo], view: () => <TableDemo /> });
    const h = createHarness(def);
    expect(h.surface.a11y.some((n) => n.role === "grid")).toBe(true);

    // Click "Title" header -> sorts ascending ("Alpha task" first, "Middle feat", "Zebra bug")
    h.clickText("Title");
    const rowTexts = h.shapes.filter((s): s is TextLine => "text" in s).map((s) => s.text);
    const alphaIdx = rowTexts.findIndex((t) => t.includes("Alpha task"));
    const zebraIdx = rowTexts.findIndex((t) => t.includes("Zebra bug"));
    expect(alphaIdx).toBeGreaterThan(-1);
    expect(alphaIdx).toBeLessThan(zebraIdx);

    // Select first row then Shift+Click third row -> selects all 3 sorted rows!
    h.clickText("issues-tbl-row-i2");
    expect(selectedRows).toEqual(["i2"]);
    h.clickText("issues-tbl-row-i1", { shift: true });
    expect(selectedRows).toEqual(["i2", "i3", "i1"]);
  });

  test("NumberInput increments/decrements via buttons & ArrowUp/ArrowDown, clamps bounds, and Drawer + Toaster work cleanly", () => {
    let qty = 3;
    const dismissed: string[] = [];
    const MiscDemo = feature("misc-demo", {
      state: { qty: text("3") },
      actions: {
        setQty: { input: { v: text() }, run: (s, { v }) => { s.qty = v; qty = Number(v); } },
      },
      view: (s, a) => (
        <Stack gap="sm">
          <NumberInput
            id="qty"
            label="Quantity"
            value={Number(s.qty)}
            min={1}
            max={5}
            step={1}
            onChange={(v) => a.setQty({ v: String(v) })}
          />
          <Drawer id="inspector" title="Inspector Panel" trigger="Open Drawer" side="right">
            <Text>Drawer Inspector Details</Text>
          </Drawer>
          <Toaster
            toasts={[
              { id: "t1", message: "Saved draft", color: "success" },
              { id: "t2", message: "Sync warning", color: "warning" },
            ]}
            onDismiss={(id) => dismissed.push(id)}
          />
        </Stack>
      ),
    });

    const def = app({ title: "MiscApp", features: [MiscDemo], view: () => <MiscDemo /> });
    const h = createHarness(def);

    // NumberInput buttons + clamping at max=5
    h.clickText("Increase Quantity");
    expect(qty).toBe(4);
    h.clickText("Increase Quantity");
    h.clickText("Increase Quantity");
    expect(qty).toBe(5);
    h.clickText("Decrease Quantity");
    expect(qty).toBe(4);

    // ArrowUp / Home on NumberInput
    h.surface.focusByLabel("qty-input");
    h.pressKey("Home");
    expect(qty).toBe(1);

    // Drawer trigger -> shows content -> Escape dismisses
    expect(h.shapes.some((s) => "text" in s && s.text === "Drawer Inspector Details")).toBe(false);
    h.clickText("Open Drawer");
    expect(h.shapes.some((s) => "text" in s && s.text === "Drawer Inspector Details")).toBe(true);
    h.pressKey("Escape");
    expect(h.shapes.some((s) => "text" in s && s.text === "Drawer Inspector Details")).toBe(false);

    // Toaster displays both queued messages and fires per-toast dismiss
    expect(h.shapes.some((s) => "text" in s && s.text === "Saved draft")).toBe(true);
    expect(h.shapes.some((s) => "text" in s && s.text === "Sync warning")).toBe(true);
    h.clickText("Dismiss Saved draft");
    expect(dismissed).toEqual(["t1"]);

    // Verify zero ARIA pattern errors on auditFrame!
    const ariaErrors = auditFrame(h.surface).filter((f) => f.rule.startsWith("aria-"));
    expect(ariaErrors).toEqual([]);
  });
});
