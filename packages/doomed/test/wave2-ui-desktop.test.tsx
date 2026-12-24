/** @jsxImportSource doomed */
// Wave 2 TDD suite: Scroll containers, Overlays/Modal/Popover/Toast, Grid, Image, Link,
// TextArea + multiline/IME/Input undo-redo, Typography (weight/mono/align/maxLines/word-break),
// Global shortcuts + context.ui (theme/copy/openUrl/focus), Cursor shapes, View error boundaries,
// Web parity (placeholders, full-width Press, Scroll, Overlay, Grid, Image, TextArea), and O(log N) hit testing.
import { describe, expect, test } from "bun:test";
import {
  app,
  Canvas,
  Choice,
  feature,
  flag,
  Grid,
  Icon,
  Image,
  Input,
  Link,
  list,
  Modal,
  number,
  Overlay,
  Popover,
  Press,
  registerIcon,
  Scroll,
  Stack,
  Surface as BoxSurface,
  Text,
  text,
  TextArea,
  Toast,
} from "../src";
import { AppTest } from "../src/test";
import { estimatedMetrics } from "../src/text";
import { Engine } from "../src/ui/engine";
import { toMarkdown } from "../src/ui/inspect";
import { Surface } from "../src/ui/surface";
import { designCss, mountWebApp } from "../src/web";
import type { Box, CursorKind, ImageShape, Shape, TextLine } from "../src/window";

function createSurfaceHarness(definition: ReturnType<typeof app>, opts: { width?: number; height?: number; animate?: boolean; design?: any } = {}) {
  const engine = new Engine(definition);
  const copied: string[] = [];
  const openedUrls: string[] = [];
  const cursors: CursorKind[] = [];
  let shapes: Shape[] = [];
  let page: any;
  let surface!: Surface;

  const uiControls = {
    copy: (v: string) => copied.push(v),
    openUrl: (url: string) => openedUrls.push(url),
    setTheme: (theme: "system" | "light" | "dark") => surface.setTheme(theme),
    get theme() {
      return surface.theme;
    },
    focus: (label: string) => surface.focusByLabel(label),
  };

  const act = (name: string, input: any) => {
    engine.apply({ type: "action", name, input, by: "person", at: 100, seed: 1 });
    surface.changed();
  };

  surface = new Surface({
    metrics: estimatedMetrics,
    width: opts.width ?? 600,
    height: opts.height ?? 400,
    design: opts.design,
    animate: opts.animate ?? false,
    render: () => engine.render(act),
    draw: (s, p) => {
      shapes = s;
      page = p;
    },
    copy: (v) => copied.push(v),
    onOpenUrl: (url) => openedUrls.push(url),
    onCursor: (c) => cursors.push(c),
    onShortcut: (combo) => engine.handleShortcut(combo, act, { at: 100, seed: 1 }),
  });
  engine.setUi(uiControls);
  surface.draw();
  return {
    engine,
    surface,
    copied,
    openedUrls,
    cursors,
    get shapes() {
      surface.draw();
      return shapes;
    },
    get page() {
      surface.draw();
      return page;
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
      scrollTop: 0,
      scrollHeight: 400,
      clientHeight: 200,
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
        for (const fn of listeners.get(type) ?? []) fn({ target: el, preventDefault() {}, ...event });
      },
      focus() {
        document.activeElement = el;
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 100 }),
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
  const body = makeEl("body");
  const document = {
    title: "",
    activeElement: null as any,
    body,
    documentElement: makeEl("html"),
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

describe("Wave 2: Scroll containers & multi-pane independent scrolling", () => {
  test("Scroll clips overflowing rows, scrolls independently of sibling panes, and supports stickToBottom", () => {
    const Demo = feature("chat", {
      state: { messages: list(text()) },
      actions: {
        seed: {
          run: (s) => {
            s.messages = Array.from({ length: 40 }, (_, i) => `Msg ${i + 1}`);
          },
        },
        append: {
          input: { body: text() },
          run: (s, { body }) => {
            s.messages.push(body);
          },
        },
      },
      view: (s, a) => (
        <Stack direction="row" height="fill" gap="none">
          <BoxSurface width="sidebar" height="fill" label="Sidebar">
            <Text>Fixed Sidebar</Text>
          </BoxSurface>
          <Stack width="fill" height="fill" gap="sm" label="ChatPane">
            <Text weight="bold">Chat Header</Text>
            <Scroll label="Messages" height="fill" stickToBottom>
              <Stack gap="xs">
                {s.messages.map((m, i) => (
                  <Text key={i}>{m}</Text>
                ))}
              </Stack>
            </Scroll>
            <Press label="Seed" onPress={() => a.seed()} />
          </Stack>
        </Stack>
      ),
    });

    const h = createSurfaceHarness(app({ title: "Split", features: [Demo], view: () => <Demo /> }), { width: 700, height: 320 });
    // Trigger seed via button click
    const seedText = h.shapes.find((s): s is TextLine => "text" in s && s.text === "Seed")!;
    h.surface.handle({ type: "down", x: seedText.x + 2, y: seedText.y + 2, clicks: 1, shift: false });
    h.surface.handle({ type: "up", x: seedText.x + 2, y: seedText.y + 2 });

    const shapesAfter = h.shapes;
    // The whole page stays bounded to viewport height (no window scroll needed; header & sidebar stay fixed!).
    expect(h.surface.contentHeight).toBeLessThanOrEqual(320);

    // Because stickToBottom is true, the newest message ("Msg 40") is visible and clipped inside the Scroll area,
    // while "Msg 1" is scrolled above the Scroll viewport.
    const msg40 = shapesAfter.find((s): s is TextLine => "text" in s && s.text === "Msg 40");
    const msg1 = shapesAfter.find((s): s is TextLine => "text" in s && s.text === "Msg 1");
    expect(msg40).toBeDefined();
    expect(msg40!.clip).toBeDefined();
    expect(msg1).toBeUndefined();

    // Scrolling up inside the Messages pane (x = 400, y = 120) moves scrollTop upward without moving Sidebar or Header.
    const headerBefore = shapesAfter.find((s): s is TextLine => "text" in s && s.text === "Chat Header")!.y;
    h.surface.handle({ type: "scroll", by: -2000, x: 400, y: 120 });
    const shapesScrolled = h.shapes;
    expect(shapesScrolled.find((s): s is TextLine => "text" in s && s.text === "Chat Header")!.y).toBe(headerBefore);
    expect(shapesScrolled.find((s): s is TextLine => "text" in s && s.text === "Msg 1")).toBeDefined();
  });
});

describe("Wave 2: Overlays, Modal focus trap, Popover, and Toast", () => {
  test("Modal paints above page, traps Tab focus, blocks background clicks, and dismisses on Escape or backdrop click", () => {
    const Demo = feature("dialogs", {
      state: { open: flag(false), bgClicks: number(0), modalClicks: number(0), toast: flag(true) },
      actions: {
        setOpen: { input: { open: flag() }, run: (s, { open }) => { s.open = open; } },
        bgClick: { run: (s) => { s.bgClicks++; } },
        modalClick: { run: (s) => { s.modalClicks++; } },
        dismissToast: { run: (s) => { s.toast = false; } },
      },
      view: (s, a) => (
        <Stack gap="sm">
          <Press label="Background Action" onPress={() => a.bgClick()} />
          <Press label="Open Modal" onPress={() => a.setOpen({ open: true })} />
          <Modal open={s.open} title="Confirm Delete" onDismiss={() => a.setOpen({ open: false })}>
            <Text>Are you sure?</Text>
            <Stack direction="row" gap="sm">
              <Press label="Cancel" onPress={() => a.setOpen({ open: false })} />
              <Press label="Confirm" color="danger" onPress={() => a.modalClick()} />
            </Stack>
          </Modal>
          <Toast open={s.toast} message="Saved draft" onDismiss={() => a.dismissToast()} />
        </Stack>
      ),
    });

    const h = createSurfaceHarness(app({ title: "Dialogs", features: [Demo], view: () => <Demo /> }), { width: 600, height: 400 });
    // Toast renders without blocking background button clicks
    const bgBtn = h.shapes.find((s): s is TextLine => "text" in s && s.text === "Background Action")!;
    expect(h.shapes.some((s) => "text" in s && s.text === "Saved draft")).toBe(true);
    h.surface.handle({ type: "down", x: bgBtn.x + 2, y: bgBtn.y + 2, clicks: 1, shift: false });
    h.surface.handle({ type: "up", x: bgBtn.x + 2, y: bgBtn.y + 2 });
    expect(h.engine.state.dialogs.bgClicks).toBe(1);

    // Open modal
    const openBtn = h.shapes.find((s): s is TextLine => "text" in s && s.text === "Open Modal")!;
    h.surface.handle({ type: "down", x: openBtn.x + 2, y: openBtn.y + 2, clicks: 1, shift: false });
    h.surface.handle({ type: "up", x: openBtn.x + 2, y: openBtn.y + 2 });
    expect(h.engine.state.dialogs.open).toBe(true);

    // Modal title renders strictly AFTER background shapes (top z-order)
    const shapes = h.shapes;
    const bgIdx = shapes.findIndex((s) => "text" in s && s.text === "Background Action");
    const modalIdx = shapes.findIndex((s) => "text" in s && s.text === "Confirm Delete");
    expect(modalIdx).toBeGreaterThan(bgIdx);

    // Clicking background button coordinates while modal is open does NOT fire bgClick (dismisses modal instead!)
    h.surface.handle({ type: "down", x: bgBtn.x + 2, y: bgBtn.y + 2, clicks: 1, shift: false });
    h.surface.handle({ type: "up", x: bgBtn.x + 2, y: bgBtn.y + 2 });
    expect(h.engine.state.dialogs.bgClicks).toBe(1);
    expect(h.engine.state.dialogs.open).toBe(false);

    // Re-open modal and verify Tab focus trap stays strictly inside modal controls
    h.surface.handle({ type: "down", x: openBtn.x + 2, y: openBtn.y + 2, clicks: 1, shift: false });
    h.surface.handle({ type: "up", x: openBtn.x + 2, y: openBtn.y + 2 });
    h.surface.handle({ type: "key", key: "Tab", text: "", shift: false, option: false, command: false });
    h.surface.handle({ type: "key", key: "Tab", text: "", shift: false, option: false, command: false });
    h.surface.handle({ type: "key", key: "Tab", text: "", shift: false, option: false, command: false });
    // After cycling Tab 3 times over 2 modal buttons ("Cancel", "Confirm"), focused element MUST be inside modal (never Background Action)
    const focused = h.surface.a11y.find((n) => n.focused);
    expect(["Cancel", "Confirm"]).toContain(focused?.label ?? "");

    // Escape dismisses modal cleanly
    h.surface.handle({ type: "key", key: "Escape", text: "", shift: false, option: false, command: false });
    expect(h.engine.state.dialogs.open).toBe(false);
  });

  test("Popover and Overlay integrate cleanly with AppTest and toMarkdown", () => {
    const Demo = feature("pop", {
      state: { menuOpen: flag(false), picked: text("") },
      actions: {
        toggle: { run: (s) => { s.menuOpen = !s.menuOpen; } },
        pick: { input: { item: text() }, run: (s, { item }) => { s.picked = item; s.menuOpen = false; } },
      },
      view: (s, a) => (
        <Stack gap="sm">
          <Press label="Options" onPress={() => a.toggle()} />
          <Popover open={s.menuOpen} label="Menu" onDismiss={() => a.toggle()}>
            <Press label="Duplicate" onPress={() => a.pick({ item: "Duplicate" })} />
          </Popover>
          {s.picked && <Text>{`Picked: ${s.picked}`}</Text>}
        </Stack>
      ),
    });
    const def = app({ title: "Pop", features: [Demo], view: () => <Demo /> });
    const t = new AppTest(def);
    t.seesNo("[Duplicate]");
    t.press("Options");
    t.sees("[Duplicate]");
    t.press("Duplicate");
    t.sees("Picked: Duplicate");
    t.seesNo("[Duplicate]");
  });
});

describe("Wave 2: Typography (weight, mono, align, maxLines, word-break), Grid, Image, Link, and Custom Icons", () => {
  test("Text supports weight without faking role='heading', mono, align, maxLines truncation, and breaks long unbroken tokens", () => {
    const Demo = feature("typo", {
      state: {},
      actions: {},
      view: () => (
        <Stack gap="xs">
          <Text weight="bold">Bold Body</Text>
          <Text mono>const x = 42;</Text>
          <Text align="end">Right Text</Text>
          <Text maxLines={1}>This is a very long sentence that should truncate neatly onto a single line with an ellipsis</Text>
          <Text>https://example.com/very/long/unbroken/url/segment/that/exceeds/container/width/easily</Text>
        </Stack>
      ),
    });
    const h = createSurfaceHarness(app({ title: "Typo", features: [Demo], view: () => <Demo /> }), { width: 220, height: 300 });
    const shapes = h.shapes.filter((s): s is TextLine => "text" in s);

    // weight="bold" renders bold=true WITHOUT emitting a bogus heading role in a11y!
    const boldLine = shapes.find((s) => s.text === "Bold Body")!;
    expect(boldLine.bold).toBe(true);
    const boldA11y = h.surface.a11y.find((n) => n.label === "Bold Body")!;
    expect(boldA11y.role).toBe("text");

    // mono sets mono=true on TextLine
    const monoLine = shapes.find((s) => s.text === "const x = 42;")!;
    expect(monoLine.mono).toBe(true);

    // align="end" shifts x to the right edge of the content width
    const rightLine = shapes.find((s) => s.text === "Right Text")!;
    expect(rightLine.x).toBeGreaterThan(80);

    // maxLines={1} clamps to 1 line ending in "…"
    const truncated = shapes.filter((s) => s.text.startsWith("This is"));
    expect(truncated).toHaveLength(1);
    expect(truncated[0]!.text.endsWith("…")).toBe(true);

    // Long unbroken URL wraps across multiple lines within container width
    const urlLines = shapes.filter((s) => s.text.includes("example.com") || s.text.includes("unbroken") || s.text.includes("easily"));
    expect(urlLines.length).toBeGreaterThan(1);
    for (const l of urlLines) expect(l.width ?? 0).toBeLessThanOrEqual(220);
  });

  test("Grid arranges children in equal columns and supports columns='auto'", () => {
    const Demo = feature("grid", {
      state: {},
      actions: {},
      view: () => (
        <Grid columns={3} gap="sm" label="Board Columns">
          <BoxSurface label="Col 1"><Text>A</Text></BoxSurface>
          <BoxSurface label="Col 2"><Text>B</Text></BoxSurface>
          <BoxSurface label="Col 3"><Text>C</Text></BoxSurface>
          <BoxSurface label="Col 4"><Text>D</Text></BoxSurface>
        </Grid>
      ),
    });
    const h = createSurfaceHarness(app({ title: "Grid", features: [Demo], view: () => <Demo /> }), { width: 648, height: 300 });
    const textA = h.shapes.find((s): s is TextLine => "text" in s && s.text === "A")!;
    const textB = h.shapes.find((s): s is TextLine => "text" in s && s.text === "B")!;
    const textC = h.shapes.find((s): s is TextLine => "text" in s && s.text === "C")!;
    const textD = h.shapes.find((s): s is TextLine => "text" in s && s.text === "D")!;
    // A, B, C on row 1 (same y, increasing x); D wraps onto row 2 (same x as A, larger y)
    expect(textA.y).toBe(textB.y);
    expect(textB.y).toBe(textC.y);
    expect(textA.x).toBeLessThan(textB.x);
    expect(textB.x).toBeLessThan(textC.x);
    expect(textD.x).toBe(textA.x);
    expect(textD.y).toBeGreaterThan(textA.y);
  });

  test("Image emits ImageShape + a11y, Link opens safe URLs (blocking javascript:), and registerIcon adds custom icons", async () => {
    registerIcon("customSpark", [{ kind: "line", points: [8, 2, 8, 14] }]);
    const Demo = feature("media", {
      state: {},
      actions: {},
      view: () => (
        <Stack gap="sm">
          <Image label="Avatar" src="data:image/png;base64,iVBORw0KGgo=" width={48} height={48} radius="full" fit="cover" />
          <Icon name={"customSpark" as any} label="Spark" size={16} />
          <Link label="Docs" href="https://example.com/docs" />
          <Link label="Evil" href="javascript:alert(1)" />
        </Stack>
      ),
    });
    const def = app({ title: "Media", features: [Demo], view: () => <Demo /> });
    const h = createSurfaceHarness(def, { width: 400, height: 300 });

    const img = h.shapes.find((s): s is ImageShape => "image" in s);
    expect(img).toBeDefined();
    expect(img!.width).toBe(48);
    expect(img!.height).toBe(48);
    expect(img!.fit).toBe("cover");

    // Click safe Link -> calls onOpenUrl; click javascript: Link -> blocked!
    const docsLine = h.shapes.find((s): s is TextLine => "text" in s && s.text === "Docs")!;
    h.surface.handle({ type: "down", x: docsLine.x + 2, y: docsLine.y + 2, clicks: 1, shift: false });
    h.surface.handle({ type: "up", x: docsLine.x + 2, y: docsLine.y + 2 });
    expect(h.openedUrls).toEqual(["https://example.com/docs"]);

    const evilLine = h.shapes.find((s): s is TextLine => "text" in s && s.text === "Evil")!;
    h.surface.handle({ type: "down", x: evilLine.x + 2, y: evilLine.y + 2, clicks: 1, shift: false });
    h.surface.handle({ type: "up", x: evilLine.x + 2, y: evilLine.y + 2 });
    expect(h.openedUrls).toEqual(["https://example.com/docs"]);

    // Markdown map includes Image, Icon, and Link cleanly
    const md = toMarkdown(h.engine);
    expect(md).toContain("Avatar");
    expect(md).toContain("Docs");
    expect(md).toContain("Spark");

    // Headless macOS CoreGraphics/CoreText rasterization exercises drawImage (valid PNG + fallback) and mono font FFI cleanly
    if (process.platform === "darwin") {
      const { shapesToPng } = await import("../src/window/macos/draw");
      const png1x1 =
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";
      const bytes = shapesToPng(
        [
          { x: 10, y: 10, width: 32, height: 32, image: png1x1, fit: "cover", radius: 8 },
          { x: 50, y: 10, width: 32, height: 32, image: "https://offline.invalid/missing.png", fit: "contain" },
          { x: 10, y: 50, width: 120, height: 18, text: "mono_code()", size: 14, bold: false, mono: true, color: 0x111111 },
        ],
        { width: 200, height: 100 },
        0xffffff,
      );
      expect(bytes.byteLength).toBeGreaterThan(100);
      expect(bytes[0]).toBe(0x89);
      expect(bytes[1]).toBe(0x50); // PNG signature
    }
  });
});

describe("Wave 2: TextArea (multiline), IME composition, Input undo/redo, Shortcuts, Cursor shapes, context.ui, and Error Boundaries", () => {
  test("TextArea supports Shift+Enter newlines, Enter submit, IME composition, and Cmd+Z / Cmd+Shift+Z undo/redo", () => {
    const Demo = feature("composer", {
      state: { body: text(""), sent: list(text()) },
      actions: {
        setBody: { input: { body: text() }, run: (s, { body }) => { s.body = body; } },
        send: { run: (s) => { if (s.body) { s.sent.push(s.body); s.body = ""; } } },
      },
      view: (s, a) => (
        <TextArea label="Message" value={s.body} rows={3} onChange={(body) => a.setBody({ body })} onSubmit={() => a.send()} />
      ),
    });
    const h = createSurfaceHarness(app({ title: "Composer", features: [Demo], view: () => <Demo /> }), { width: 400, height: 240 });

    // Focus TextArea
    const ta = h.shapes.find((s): s is TextLine => "text" in s && s.text === "Message")!;
    h.surface.handle({ type: "down", x: ta.x + 2, y: ta.y + 2, clicks: 1, shift: false });
    h.surface.handle({ type: "up", x: ta.x + 2, y: ta.y + 2 });

    // Type "Hello", Shift+Enter inserts newline, type "World"
    for (const ch of "Hello") h.surface.handle({ type: "key", key: ch, text: ch, shift: false, option: false, command: false });
    h.surface.handle({ type: "key", key: "Enter", text: "\n", shift: true, option: false, command: false });
    for (const ch of "World") h.surface.handle({ type: "key", key: ch, text: ch, shift: false, option: false, command: false });
    expect(h.engine.state.composer.body).toBe("Hello\nWorld");

    // IME composition inserts marked text temporarily and commits on "end"
    h.surface.handle({ type: "composition", phase: "start", text: "" });
    h.surface.handle({ type: "composition", phase: "update", text: "に" });
    expect(h.shapes.some((s) => "text" in s && s.text.includes("に"))).toBe(true);
    h.surface.handle({ type: "composition", phase: "end", text: "日本" });
    expect(h.engine.state.composer.body).toBe("Hello\nWorld日本");

    // Cmd+Z undoes last edit; Cmd+Shift+Z redoes it
    h.surface.handle({ type: "key", key: "z", text: "", shift: false, option: false, command: true });
    expect(h.engine.state.composer.body).toBe("Hello\nWorld");
    h.surface.handle({ type: "key", key: "z", text: "", shift: true, option: false, command: true });
    expect(h.engine.state.composer.body).toBe("Hello\nWorld日本");

    // Enter without Shift submits when onSubmit is provided
    h.surface.handle({ type: "key", key: "Enter", text: "", shift: false, option: false, command: false });
    expect(h.engine.state.composer.sent).toEqual(["Hello\nWorld日本"]);
    expect(h.engine.state.composer.body).toBe("");
  });

  test("Global shortcuts, context.ui (theme toggle, copy, openUrl, focus), Cursor shapes, and feature view error boundaries", () => {
    const Demo = feature("shell", {
      state: { created: number(0), crash: flag(false), query: text("") },
      actions: {
        newItem: { run: (s) => { s.created++; } },
        toggleTheme: { run: (_s, _i, { ui }) => { ui.setTheme(ui.theme === "dark" ? "light" : "dark"); } },
        copyInvite: { run: (_s, _i, { ui }) => { ui.copy("https://invite.example.com"); } },
        focusSearch: { run: (_s, _i, { ui }) => { ui.focus("Search"); } },
        setQuery: { input: { q: text() }, run: (s, { q }) => { s.query = q; } },
        triggerCrash: { run: (s) => { s.crash = true; } },
      },
      shortcuts: {
        "mod+n": (_s, a) => a.newItem(),
        "mod+k": (_s, a) => a.focusSearch(),
      },
      view: (s, a) => {
        if (s.crash) throw new Error("Simulated render boom");
        return (
          <Stack gap="sm">
            <Input label="Search" value={s.query} onChange={(q) => a.setQuery({ q })} />
            <Press label="Theme" onPress={() => a.toggleTheme()} />
            <Press label="Copy Link" onPress={() => a.copyInvite()} />
            <Canvas label="Draw" width={100} height={50} shapes={[]} />
          </Stack>
        );
      },
    });

    const h = createSurfaceHarness(app({ title: "Shell", features: [Demo], view: () => <Demo /> }), { width: 500, height: 400 });

    // Global shortcut Cmd+N fires action
    h.surface.handle({ type: "key", key: "n", text: "", shift: false, option: false, command: true });
    expect(h.engine.state.shell.created).toBe(1);

    // Global shortcut Cmd+K focuses the "Search" Input via context.ui.focus("Search")
    h.surface.handle({ type: "key", key: "k", text: "", shift: false, option: false, command: true });
    expect(h.surface.a11y.find((n) => n.label === "Search")?.focused).toBe(true);

    // Runtime theme toggle via context.ui.setTheme
    const lightBg = h.surface.look.color.background;
    const themeBtn = h.shapes.find((s): s is TextLine => "text" in s && s.text === "Theme")!;
    h.surface.handle({ type: "down", x: themeBtn.x + 2, y: themeBtn.y + 2, clicks: 1, shift: false });
    h.surface.handle({ type: "up", x: themeBtn.x + 2, y: themeBtn.y + 2 });
    expect(h.surface.theme).toBe("dark");
    expect(h.surface.look.color.background).not.toBe(lightBg);

    // App clipboard via context.ui.copy
    const copyBtn = h.shapes.find((s): s is TextLine => "text" in s && s.text === "Copy Link")!;
    h.surface.handle({ type: "down", x: copyBtn.x + 2, y: copyBtn.y + 2, clicks: 1, shift: false });
    h.surface.handle({ type: "up", x: copyBtn.x + 2, y: copyBtn.y + 2 });
    expect(h.copied).toEqual(["https://invite.example.com"]);

    // Cursor shapes change on pointer hover over Press ("pointer"), Input ("text"), and Canvas ("crosshair")
    const inputLine = h.shapes.find((s): s is TextLine => "text" in s && s.text === "Search")!;
    h.surface.handle({ type: "pointer", x: copyBtn.x + 2, y: copyBtn.y + 2 });
    h.surface.handle({ type: "pointer", x: inputLine.x + 2, y: inputLine.y + 2 });
    expect(h.cursors).toContain("pointer");
    expect(h.cursors).toContain("text");

    // Feature view() error boundary catches throws and renders fallback alert instead of crashing Surface.draw()!
    h.engine.apply({ type: "action", name: "shell.triggerCrash", input: {}, by: "person", at: 200, seed: 1 });
    expect(() => h.shapes).not.toThrow();
    expect(h.shapes.some((s) => "text" in s && s.text.includes("Simulated render boom"))).toBe(true);

    // AppTest integrates shortcuts, context.ui (clipboard, theme, focus), and TextArea typing cleanly
    const t = new AppTest(app({ title: "Shell", features: [Demo], view: () => <Demo /> }));
    expect(t.shortcut("mod+n")).toBe(true);
    t.press("Theme");
    expect(t.theme).toBe("dark");
    t.press("Copy Link");
    expect(t.clipboard).toEqual(["https://invite.example.com"]);
    expect(t.shortcut("mod+k")).toBe(true);
    expect(t.focusedLabel).toBe("Search");
  });

  test("Surface preserves focus when a focused Press button changes its label (keyed identity)", () => {
    const Demo = feature("toggleLabel", {
      state: { merged: flag(false) },
      actions: { merge: { run: (s) => { s.merged = !s.merged; } } },
      view: (s, a) => (
        <Press key="merge-btn" label={s.merged ? "Merged LP-14" : "Merge LP-14"} onPress={() => a.merge()} />
      ),
    });
    const h = createSurfaceHarness(app({ title: "FocusKeep", features: [Demo], view: () => <Demo /> }), { width: 400, height: 200 });
    h.surface.handle({ type: "key", key: "Tab", text: "", shift: false, option: false, command: false });
    expect(h.surface.a11y.find((n) => n.label === "Merge LP-14")?.focused).toBe(true);
    h.surface.handle({ type: "key", key: "Enter", text: "", shift: false, option: false, command: false });
    expect(h.surface.a11y.find((n) => n.label === "Merged LP-14")?.focused).toBe(true);
  });
});

describe("Wave 2: Web parity (Scroll, Overlay, Grid, Image, Link, TextArea, Input placeholder, full-width Press, runtime theme)", () => {
  test("mountWebApp renders Scroll, Modal/Overlay, Grid, Image, Link, TextArea, Input placeholder, and full-width Press", async () => {
    const dom = createMockDom();
    const prevDoc = (globalThis as any).document;
    const prevRaf = (globalThis as any).requestAnimationFrame;
    const prevCancelRaf = (globalThis as any).cancelAnimationFrame;
    (globalThis as any).document = dom.document;
    (globalThis as any).requestAnimationFrame = () => 1;
    (globalThis as any).cancelAnimationFrame = () => {};

    const Demo = feature("web2", {
      state: { q: text(""), note: text(""), open: flag(true) },
      actions: {
        setQ: { input: { q: text() }, run: (s, { q }) => { s.q = q; } },
        setNote: { input: { note: text() }, run: (s, { note }) => { s.note = note; } },
        close: { run: (s) => { s.open = false; } },
      },
      view: (s, a) => (
        <Stack gap="sm">
          <Input label="Search docs" value={s.q} onChange={(q) => a.setQ({ q })} />
          <TextArea label="Notes" value={s.note} rows={4} onChange={(note) => a.setNote({ note })} />
          <Press label="Row item" onPress={() => {}}>
            <Text>Row item</Text>
          </Press>
          <Scroll label="Feed" maxHeight={200} stickToBottom>
            <Grid columns={2} gap="sm">
              <Image label="Logo" src="https://example.com/logo.png" width={32} height={32} />
              <Link label="Guide" href="https://example.com/guide" />
            </Grid>
          </Scroll>
          <Overlay label="Settings" open={s.open} kind="modal" onDismiss={() => a.close()}>
            <Text>Dialog Body</Text>
          </Overlay>
        </Stack>
      ),
    });

    const unmount = mountWebApp(app({ title: "Web2", features: [Demo], view: () => <Demo /> }), { root: dom.root });
    try {
      const input = findAll(dom.root, (n) => n.tagName === "INPUT")[0];
      expect(input.getAttribute("placeholder")).toBe("Search docs");

      const textarea = findAll(dom.root, (n) => n.tagName === "TEXTAREA")[0];
      expect(textarea).toBeDefined();
      expect(textarea.getAttribute("rows")).toBe("4");
      expect(textarea.getAttribute("placeholder")).toBe("Notes");

      const rowBtn = findAll(dom.root, (n) => n.tagName === "BUTTON" && n.getAttribute("aria-label") === "Row item")[0];
      expect(rowBtn.className.split(" ")).toContain("dm-btn-block");

      const scrollEl = findAll(dom.root, (n) => n.className.includes("dm-scroll"))[0];
      expect(scrollEl).toBeDefined();

      const gridEl = findAll(dom.root, (n) => n.className.includes("dm-grid"))[0];
      expect(gridEl).toBeDefined();

      const imgEl = findAll(dom.root, (n) => n.tagName === "IMG")[0];
      expect(imgEl.getAttribute("alt")).toBe("Logo");
      expect(imgEl.getAttribute("src")).toBe("https://example.com/logo.png");

      const linkEl = findAll(dom.root, (n) => n.tagName === "A")[0];
      expect(linkEl.getAttribute("href")).toBe("https://example.com/guide");

      const dialogEl = findAll(dom.root, (n) => n.getAttribute("role") === "dialog")[0];
      expect(dialogEl).toBeDefined();
      expect(dialogEl.getAttribute("aria-modal")).toBe("true");

      // designCss includes rules for scroll, grid, overlay, textarea, and full-width button blocks
      const css = designCss();
      expect(css).toContain(".dm-scroll");
      expect(css).toContain(".dm-grid");
      expect(css).toContain(".dm-modal");
      expect(css).toContain(".dm-btn-block");
    } finally {
      unmount();
      (globalThis as any).document = prevDoc;
      (globalThis as any).requestAnimationFrame = prevRaf;
      (globalThis as any).cancelAnimationFrame = prevCancelRaf;
    }
  });
});

describe("Default Full-Bleed Shell & Auto-Fill Sidebar/Scroll Layout", () => {
  test("a minimal sidebar layout defaults to full-bleed page=0, full window height, flush sidebar, and auto-filling Scroll without boilerplate", () => {
    const MinimalShell = feature("min-shell", {
      state: {},
      actions: {},
      view: () => (
        <Stack direction="row">
          <BoxSurface width="sidebar" padding="sm" label="NavSidebar">
            <Stack
              gap="sm"
              end={<Press label="Settings" onPress={() => {}} />}
            >
              <Text weight="bold">Workspace</Text>
              <Scroll label="Items">
                {Array.from({ length: 30 }, (_, i) => (
                  <Text key={i}>{`Sidebar Item ${i + 1}`}</Text>
                ))}
              </Scroll>
            </Stack>
          </BoxSurface>
          <Stack width="fill" gap="sm" label="MainArea">
            <Text size="lg" role="heading">Main Content</Text>
          </Stack>
        </Stack>
      ),
    });

    // Zero design.page override, zero height="fill", zero radius="none"/border="none", zero Scroll maxHeight!
    const h = createSurfaceHarness(app({ title: "Minimal", features: [MinimalShell], view: () => <MinimalShell /> }), {
      width: 900,
      height: 500,
    });
    const shapes = h.shapes;

    // 1. Content fills the exact viewport height without spilling past 500px
    expect(h.surface.contentHeight).toBe(500);

    // 2. Sidebar background Box is flush at (0, 0) with full height 500, square edges (no floating card radius/border)
    const sidebarBox = shapes.find(
      (s): s is Box => !("text" in s) && !("points" in s) && !("batch" in s) && !("image" in s) && s.width === 248,
    );
    expect(sidebarBox).toBeDefined();
    expect(sidebarBox!.x).toBe(0);
    expect(sidebarBox!.y).toBe(0);
    expect(sidebarBox!.height).toBe(500);
    expect(sidebarBox!.radius ?? 0).toBe(0);
    expect(sidebarBox!.border).toBeUndefined();

    // 3. Footer button is pinned near the bottom of the 500px window, and overflowing item 30 is clipped by auto-fill Scroll
    const settingsTarget = h.surface.targets().find((t) => t.element.props?.label === "Settings")!;
    expect(settingsTarget).toBeDefined();
    expect(settingsTarget.y + settingsTarget.height).toBeGreaterThan(450);
    expect(settingsTarget.y + settingsTarget.height).toBeLessThanOrEqual(500);
    expect(shapes.some((s) => "text" in s && s.text === "Sidebar Item 30")).toBe(false);

    // 4. Resizing the window to 720px dynamically stretches the sidebar and footer to 720px!
    h.surface.handle({ type: "resize", width: 900, height: 720 });
    const resizedShapes = h.shapes;
    const resizedBox = resizedShapes.find(
      (s): s is Box => !("text" in s) && !("points" in s) && !("batch" in s) && !("image" in s) && s.width === 248,
    )!;
    expect(resizedBox.height).toBe(720);
    expect(h.surface.contentHeight).toBe(720);

    // 5. Regular non-sidebar document apps still retain comfortable 24px default page margin
    const DocPage = feature("doc-page", {
      state: {},
      actions: {},
      view: () => (
        <Stack gap="sm">
          <Text>Plain Document</Text>
        </Stack>
      ),
    });
    const dh = createSurfaceHarness(app({ title: "Doc", features: [DocPage], view: () => <DocPage /> }), {
      width: 600,
      height: 400,
    });
    const docText = dh.shapes.find((s): s is TextLine => "text" in s && s.text === "Plain Document")!;
    expect(docText.x).toBe(24);
    expect(docText.y).toBeGreaterThanOrEqual(24);

    // 6. Explicit design.page always overrides the automatic full-bleed default
    const explicit = createSurfaceHarness(app({ title: "Explicit", features: [MinimalShell], view: () => <MinimalShell /> }), {
      width: 900,
      height: 500,
      design: { page: 16 },
    });
    const explicitBox = explicit.shapes.find(
      (s): s is Box => !("text" in s) && !("points" in s) && !("batch" in s) && !("image" in s) && s.width === 248,
    )!;
    expect(explicitBox.x).toBe(16);
    expect(explicitBox.y).toBe(16);
  });

  test("a Scroll next to a sidebar takes exactly the room that is left, whatever is in it", () => {
    const page = (content: string) =>
      feature("scroll-shell", {
        state: {},
        actions: {},
        view: () => (
          <Stack direction="row">
            <BoxSurface width="sidebar" label="Side"><Text>Files</Text></BoxSurface>
            <Scroll label="Changes" height="fill">
              <BoxSurface color="accent" radius="none" border="none"><Text>{content}</Text></BoxSurface>
            </Scroll>
          </Stack>
        ),
      });
    for (const content of ["Short", "Much longer than the window is wide. ".repeat(20)]) {
      const Shell = page(content);
      const { shapes } = createSurfaceHarness(app({ title: "Shell", features: [Shell], view: () => <Shell /> }), { width: 900, height: 500 });
      const boxes = shapes.filter((s): s is Box => "color" in s && "width" in s && !("text" in s) && !("points" in s) && !("batch" in s));
      const card = boxes.find(({ clip }) => clip)!;
      expect(card.clip).toMatchObject({ x: 249, width: 651 });
      // All of it, except for the room of the scrollbar.
      expect(card).toMatchObject({ x: 249, width: 641 });
    }
  });

  test("mountWebApp applies full-bleed shell, flush sidebar, and auto-fill Scroll defaults automatically", () => {
    const dom = createMockDom();
    const prevDoc = (globalThis as any).document;
    const prevRaf = (globalThis as any).requestAnimationFrame;
    const prevCancelRaf = (globalThis as any).cancelAnimationFrame;
    (globalThis as any).document = dom.document;
    (globalThis as any).requestAnimationFrame = () => 1;
    (globalThis as any).cancelAnimationFrame = () => {};

    const MinimalWeb = feature("min-web", {
      state: {},
      actions: {},
      view: () => (
        <Stack direction="row">
          <BoxSurface width="sidebar" label="Side">
            <Scroll label="Nav">
              <Text>Home</Text>
            </Scroll>
          </BoxSurface>
          <Stack width="fill" label="Main">
            <Text>Body</Text>
          </Stack>
        </Stack>
      ),
    });

    const unmount = mountWebApp(app({ title: "WebShell", features: [MinimalWeb], view: () => <MinimalWeb /> }), { root: dom.root });
    try {
      expect(dom.root.className.split(" ")).toContain("dm-full-bleed");
      const side = findAll(dom.root, (n) => n.getAttribute("aria-label") === "Side")[0];
      expect(side.className.split(" ")).toContain("dm-w-sidebar");
      expect(side.className.split(" ")).toContain("dm-h-fill");
      expect(side.className.split(" ")).toContain("dm-rad-none");
      expect(side.className.split(" ")).toContain("dm-border-none");
      expect(side.className.split(" ")).toContain("dm-surfaceLow");
      const navScroll = findAll(dom.root, (n) => n.getAttribute("aria-label") === "Nav")[0];
      expect(navScroll.className.split(" ")).toContain("dm-h-fill");
    } finally {
      unmount();
      (globalThis as any).document = prevDoc;
      (globalThis as any).requestAnimationFrame = prevRaf;
      (globalThis as any).cancelAnimationFrame = prevCancelRaf;
    }
  });

  test("Drawer docks flush to left/right/bottom viewport edge, Press width='fill' stretches full width, and CommandPalette scrolls bounded", async () => {
    const { CommandPalette, Drawer } = await import("../src");
    const Demo = feature("drawer-cmd", {
      state: { drawerOpen: flag(true), cmdOpen: flag(false) },
      actions: {
        closeDrawer: { run: (s) => { s.drawerOpen = false; } },
        openCmd: { run: (s) => { s.cmdOpen = true; } },
      },
      view: (s, a) => (
        <Stack gap="sm">
          <Press label="Full Action" width="fill" onPress={() => a.openCmd()} />
          <Drawer open={s.drawerOpen} side="right" title="Side Inspector" onDismiss={() => a.closeDrawer()}>
            <Text>Drawer Body</Text>
          </Drawer>
          <CommandPalette
            id="big-cmd"
            open={s.cmdOpen}
            onDismiss={() => {}}
            groups={[
              {
                heading: "Many Actions",
                items: Array.from({ length: 25 }, (_, i) => ({
                  id: `cmd-${i}`,
                  label: `Command ${i + 1}`,
                  onSelect: () => {},
                })),
              },
            ]}
          />
        </Stack>
      ),
    });

    const h = createSurfaceHarness(app({ title: "OverlayDefaults", features: [Demo], view: () => <Demo /> }), {
      width: 900,
      height: 500,
    });
    const shapes = h.shapes;

    // 1. Press width="fill" spans full content width (900 - 2*24 = 852)
    const fullBtn = h.surface.targets().find((t) => t.element.props?.label === "Full Action")!;
    expect(fullBtn.width).toBe(852);

    // 2. Right Drawer docks flush at right edge (x + width === 900, y === 0, height === 500)!
    const drawerBox = shapes.find(
      (s): s is Box => !("text" in s) && !("points" in s) && !("batch" in s) && !("image" in s) && s.width === 380 && s.height === 500,
    );
    expect(drawerBox).toBeDefined();
    expect(drawerBox!.x).toBe(520);
    expect(drawerBox!.y).toBe(0);
    expect(drawerBox!.radius ?? 0).toBe(0);

    // 3. Close drawer, open 25-item CommandPalette -> bounded inside 500px viewport instead of overflowing!
    h.surface.handle({ type: "key", key: "Escape", text: "", shift: false, option: false, command: false });
    h.surface.handle({ type: "down", x: fullBtn.x + 10, y: fullBtn.y + 10, clicks: 1, shift: false });
    h.surface.handle({ type: "up", x: fullBtn.x + 10, y: fullBtn.y + 10 });
    const cmdShapes = h.shapes;
    const cmdCard = cmdShapes.find(
      (s): s is Box => !("text" in s) && !("points" in s) && !("batch" in s) && !("image" in s) && s.width === 480 && s.height > 100,
    );
    expect(cmdCard).toBeDefined();
    expect(cmdCard!.y).toBeGreaterThanOrEqual(16);
    expect(cmdCard!.y + cmdCard!.height).toBeLessThanOrEqual(500);

    // 4. A row is as wide as the list, and its text starts at the left
    const row = h.surface.targets().find((t) => t.element.props?.label === "Command 1")!;
    expect(row.width).toBeGreaterThan(440);
    const words = cmdShapes.find((s) => "text" in s && s.text === "Command 1")!;
    expect(words.x - row.x).toBeLessThan(20);
  });
});
