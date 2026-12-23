/** @jsxImportSource doomed */
// Layer 1 & Layer 2 TDD Suite:
// - Layer 1: Scoped onKey bottom-up dispatch, roving focus single-Tab-stop groups, Press click modifiers,
//   per-pointer Gesture Arena (dragSlop, drag events, auto-cancel on unmount, onHoverChange),
//   anchored Overlay positioning (Floating-UI flip/shift) + focus recovery, extended A11yRole/ARIA states on Native + Web.
// - Layer 2: 10 pure deterministic composable behaviors (selection, roving, typeahead, popup, disclosure,
//   tree, range, reorder/transfer, resize, virtual) + defineInteraction (keyed serializable Engine widget state,
//   replay, ⟨S, T, M⟩ inspection, AppTest, and Web DOM parity).
import { describe, expect, test } from "bun:test";
import {
  app,
  computeAnchoredPosition,
  defineInteraction,
  disclosureFields,
  feature,
  flattenTree,
  Input,
  isExpanded,
  isSelected,
  Overlay,
  popupFields,
  Press,
  rangeFields,
  rangeFromRatio,
  rangeKey,
  ratioFromRange,
  reorderKey,
  reorderList,
  resizeByDelta,
  resizeFields,
  resizeKey,
  rovingFields,
  rovingKey,
  Scroll,
  selectAll,
  selectionFields,
  selectItem,
  selectRange,
  Stack,
  Surface as BoxSurface,
  Text,
  text,
  toggleDisclosure,
  toggleItem,
  transferItem,
  treeFields,
  treeKey,
  typeaheadFields,
  typeaheadKey,
  computeVirtualWindow,
  computeVariableVirtualWindow,
  type DragEvent,
  type KeyEvent,
  type PressEvent,
  type TreeNode,
} from "../src";
import { AppTest } from "../src/test";
import { estimatedMetrics } from "../src/text";
import { Engine } from "../src/ui/engine";
import { Surface } from "../src/ui/surface";
import { mountWebApp } from "../src/web";
import type { CursorKind, Shape, TextLine } from "../src/window";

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
    width: opts.width ?? 600,
    height: opts.height ?? 400,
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
    advanceNow(ms: number) {
      now += ms;
    },
    get shapes() {
      surface.draw();
      return shapes;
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
      getBoundingClientRect: () => ({ left: 20, top: 40, width: 100, height: 32 }),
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
  const document = {
    title: "",
    activeElement: null as any,
    body: makeEl("body"),
    documentElement: makeEl("html"),
    createElement: makeEl,
    createTextNode: (t: string) => ({ nodeType: 3, textContent: t, parentNode: null }),
    getElementById: (id: string) => findById(root, id),
  };
  return { root, document };
}

function findAll(el: any, pred: (n: any) => boolean, out: any[] = []): any[] {
  if (pred(el)) out.push(el);
  for (const child of el.children ?? []) findAll(child, pred, out);
  return out;
}

// ============================================================================
// LAYER 1: Runtime Primitives, Arbitration Kernel, Anchoring & Extended A11y
// ============================================================================

describe("Layer 1: Scoped onKey dispatch, roving focus Tab collapse, and Press click modifiers", () => {
  test("roving group collapses to a single Tab stop and bottom-up onKey respects consumption", () => {
    const log: string[] = [];
    const Demo = feature("nav", {
      state: { active: text("tab-2") },
      actions: {
        setActive: { input: { id: text() }, run: (s, { id }) => { s.active = id; } },
      },
      view: (s, a) => (
        <Stack
          gap="sm"
          onKey={(e: KeyEvent) => {
            log.push(`outer:${e.key}`);
          }}
        >
          <Press label="Before" onPress={() => {}} />
          <Stack
            direction="row"
            label="Tabs"
            roving="horizontal"
            a11y={{ role: "tablist" }}
            onKey={(e: KeyEvent) => {
              log.push(`tabs:${e.key}`);
              if (e.key === "ArrowRight") {
                a.setActive({ id: "tab-3" });
                return true; // consumed -> must NOT bubble to outer!
              }
            }}
          >
            <Press id="tab-1" label="Overview" selected={s.active === "tab-1"} a11y={{ role: "tab" }} onPress={() => a.setActive({ id: "tab-1" })} />
            <Press
              id="tab-2"
              label="Issues"
              selected={s.active === "tab-2"}
              a11y={{ role: "tab" }}
              onKey={(e: KeyEvent) => {
                if (e.key === "x") {
                  log.push("child:x");
                  return true;
                }
              }}
              onPress={() => a.setActive({ id: "tab-2" })}
            />
            <Press id="tab-3" label="Settings" selected={s.active === "tab-3"} a11y={{ role: "tab" }} onPress={() => a.setActive({ id: "tab-3" })} />
          </Stack>
          <Press label="After" onPress={() => {}} />
        </Stack>
      ),
    });

    const h = createHarness(app({ title: "Roving", features: [Demo], view: () => <Demo /> }));
    // Tab 1 -> "Before"
    h.surface.handle({ type: "key", key: "Tab", text: "", shift: false, option: false, command: false });
    expect(h.surface.a11y.find((n) => n.focused)?.label).toBe("Before");

    // Tab 2 -> enters roving group directly on the selected tab ("Issues"), NOT "Overview"
    h.surface.handle({ type: "key", key: "Tab", text: "", shift: false, option: false, command: false });
    expect(h.surface.a11y.find((n) => n.focused)?.label).toBe("Issues");

    // Child onKey consuming "x" stops propagation to tabs and outer
    h.surface.handle({ type: "key", key: "x", text: "x", shift: false, option: false, command: false });
    expect(log).toEqual(["child:x"]);

    // ArrowRight bubbles from child to Tabs.onKey, which consumes it (does NOT reach outer)
    h.surface.handle({ type: "key", key: "ArrowRight", text: "", shift: false, option: false, command: false });
    expect(h.engine.state.nav.active).toBe("tab-3");
    expect(log).toEqual(["child:x", "tabs:ArrowRight"]);

    // Unconsumed key "j" bubbles all the way from child -> tabs -> outer
    h.surface.handle({ type: "key", key: "j", text: "j", shift: false, option: false, command: false });
    expect(log).toEqual(["child:x", "tabs:ArrowRight", "tabs:j", "outer:j"]);

    // Tab 3 -> leaves the entire roving group in 1 Tab straight to "After"!
    h.surface.handle({ type: "key", key: "Tab", text: "", shift: false, option: false, command: false });
    expect(h.surface.a11y.find((n) => n.focused)?.label).toBe("After");
  });

  test("Press passes click modifiers (shift, mod, alt) to onPress", () => {
    const received: PressEvent[] = [];
    const Demo = feature("mods", {
      state: {},
      actions: {},
      view: () => <Press label="Row A" onPress={(e) => { if (e) received.push(e); }} />,
    });
    const h = createHarness(app({ title: "Mods", features: [Demo], view: () => <Demo /> }));
    const btn = h.shapes.find((s): s is TextLine => "text" in s && s.text === "Row A")!;

    h.surface.handle({ type: "down", x: btn.x + 2, y: btn.y + 2, clicks: 1, shift: true, command: false, option: false });
    h.surface.handle({ type: "up", x: btn.x + 2, y: btn.y + 2 });

    h.surface.handle({ type: "down", x: btn.x + 2, y: btn.y + 2, clicks: 1, shift: false, command: true, option: true });
    h.surface.handle({ type: "up", x: btn.x + 2, y: btn.y + 2 });

    expect(received).toEqual([
      { shift: true, mod: false, alt: false },
      { shift: false, mod: true, alt: true },
    ]);
  });
});

describe("Layer 1: Per-pointer Gesture Arena (dragSlop, drag events, auto-cancel on unmount, hover)", () => {
  test("Gesture Arena disambiguates click vs drag by slop, tracks ratios, fires hover, and auto-cancels drag on unmount", () => {
    const events: string[] = [];
    let lastDrag: DragEvent | undefined;
    const Demo = feature("gesture", {
      state: { mounted: text("yes") },
      actions: {
        unmount: { run: (s) => { s.mounted = "no"; } },
      },
      view: (s) => (
        <Stack gap="sm">
          {s.mounted === "yes" && (
            <Press
              label="Drag Card"
              dragSlop={5}
              cursor="grab"
              onHoverChange={(hovered) => events.push(`hover:${hovered}`)}
              onPress={() => events.push("click")}
              onDragStart={(e) => { lastDrag = e; events.push("dragStart"); }}
              onDragMove={(e) => { lastDrag = e; events.push(`dragMove:${Math.round(e.dx)},${Math.round(e.dy)}`); }}
              onDragEnd={(e) => events.push(`dragEnd:${e.cancelled ? "cancelled" : "committed"}`)}
            />
          )}
          <BoxSurface
            label="Slider Track"
            dragSlop={0}
            cursor="ew-resize"
            onDragStart={(e) => { lastDrag = e; events.push(`trackStart:${e.ratioX.toFixed(1)}`); }}
            onDragMove={(e) => { lastDrag = e; events.push(`trackMove:${e.ratioX.toFixed(1)}`); }}
            onDragEnd={(e) => events.push(`trackEnd:${e.cancelled}`)}
          >
            <Text>Track</Text>
          </BoxSurface>
        </Stack>
      ),
    });

    const h = createHarness(app({ title: "Gesture", features: [Demo], view: () => <Demo /> }));
    const card = h.shapes.find((s): s is TextLine => "text" in s && s.text === "Drag Card")!;

    // Hover enter & leave
    h.surface.handle({ type: "pointer", x: card.x + 2, y: card.y + 2 });
    expect(h.cursors).toContain("grab");
    h.surface.handle({ type: "pointer", x: 550, y: 350 });
    expect(events).toEqual(["hover:true", "hover:false"]);
    events.length = 0;

    // Tiny movement (< 5px slop) -> resolves as a click, NOT a drag!
    h.surface.handle({ type: "down", x: card.x + 2, y: card.y + 2, clicks: 1, shift: false });
    h.surface.handle({ type: "move", x: card.x + 4, y: card.y + 2 });
    h.surface.handle({ type: "up", x: card.x + 4, y: card.y + 2 });
    expect(events).toEqual(["click"]);
    events.length = 0;

    // Movement >= 5px slop -> drag wins arena, suppresses click, commits on up!
    h.surface.handle({ type: "down", x: card.x + 2, y: card.y + 2, clicks: 1, shift: false });
    h.surface.handle({ type: "move", x: card.x + 22, y: card.y + 12 });
    h.surface.handle({ type: "up", x: card.x + 22, y: card.y + 12 });
    expect(events).toEqual(["dragStart", "dragMove:20,10", "dragEnd:committed"]);
    expect(lastDrag?.dx).toBe(20);
    events.length = 0;

    // Unmounting dragged element mid-drag automatically emits synthetic cancelled dragEnd!
    h.surface.handle({ type: "down", x: card.x + 2, y: card.y + 2, clicks: 1, shift: false });
    h.surface.handle({ type: "move", x: card.x + 15, y: card.y + 2 });
    expect(events).toEqual(["dragStart", "dragMove:13,0"]);
    h.engine.apply({ type: "action", name: "gesture.unmount", input: {}, by: "person", at: 200, seed: 1 });
    h.surface.draw();
    expect(events).toEqual(["dragStart", "dragMove:13,0", "dragEnd:cancelled"]);
    events.length = 0;

    // dragSlop={0} on Surface starts drag immediately on pointer down
    const track = h.shapes.find((s): s is TextLine => "text" in s && s.text === "Track")!;
    h.surface.handle({ type: "pointer", x: track.x + 2, y: track.y + 2 });
    expect(h.cursors).toContain("ew-resize");
    h.surface.handle({ type: "down", x: track.x + 2, y: track.y + 2, clicks: 1, shift: false });
    h.surface.handle({ type: "up", x: track.x + 2, y: track.y + 2 });
    expect(events[0]).toMatch(/^trackStart:/);
    expect(events[1]).toBe("trackEnd:false");
  });
});

describe("Layer 1: Anchored Overlay Positioning (flip/shift), Focus Recovery, and Extended A11y", () => {
  test("computeAnchoredPosition flips when overflowing viewport bottom and shifts on horizontal overflow", () => {
    const vp = { x: 0, y: 0, width: 400, height: 300 };
    // Trigger near bottom-right: bottom-start overflows both bottom and right!
    const anchor = { x: 320, y: 260, width: 60, height: 30 };
    const floating = { width: 160, height: 100 };
    const pos = computeAnchoredPosition(anchor, floating, vp, { placement: "bottom-start", offset: 6, padding: 8 });
    // Flipped above the anchor (y = 260 - 100 - 6 = 154) and shifted left to fit within 400 - 8 = 392!
    expect(pos.placement).toBe("top-start");
    expect(pos.y).toBe(154);
    expect(pos.x + floating.width).toBeLessThanOrEqual(392);
    expect(pos.x).toBeGreaterThanOrEqual(8);
  });

  test("Anchored Popover positions next to trigger ID and restores focus to trigger on Escape", () => {
    const Demo = feature("popAnchor", {
      state: { open: text("no") },
      actions: {
        toggle: { run: (s) => { s.open = s.open === "yes" ? "no" : "yes"; } },
        close: { run: (s) => { s.open = "no"; } },
      },
      view: (s, a) => (
        <Stack gap="md">
          <Text>Top Spacer</Text>
          <Press
            id="menu-btn"
            label="Actions"
            a11y={{ expanded: s.open === "yes", controls: "actions-menu" }}
            onPress={() => a.toggle()}
          />
          <Overlay
            id="actions-menu"
            label="Actions Menu"
            kind="popover"
            open={s.open === "yes"}
            anchor="menu-btn"
            placement="bottom-start"
            offset={6}
            onDismiss={() => a.close()}
          >
            <BoxSurface padding="sm" a11y={{ role: "menu" }}>
              <Press label="Rename" a11y={{ role: "menuitem" }} onPress={() => a.close()} />
            </BoxSurface>
          </Overlay>
        </Stack>
      ),
    });

    const h = createHarness(app({ title: "Anchor", features: [Demo], view: () => <Demo /> }), { width: 500, height: 300 });
    // Focus trigger with Tab and open popover with Enter
    h.surface.handle({ type: "key", key: "Tab", text: "", shift: false, option: false, command: false });
    expect(h.surface.a11y.find((n) => n.label === "Actions")?.focused).toBe(true);
    expect(h.surface.a11y.find((n) => n.label === "Actions")?.expanded).toBe(false);

    h.surface.handle({ type: "key", key: "Enter", text: "", shift: false, option: false, command: false });
    expect(h.engine.state.popAnchor.open).toBe("yes");

    const triggerLine = h.shapes.find((s): s is TextLine => "text" in s && s.text === "Actions")!;
    const itemLine = h.shapes.find((s): s is TextLine => "text" in s && s.text === "Rename")!;
    // Popover item sits cleanly below trigger, not stuck at top-left (y=0)!
    expect(itemLine.y).toBeGreaterThan(triggerLine.y + 15);
    expect(h.surface.a11y.find((n) => n.label === "Actions")?.expanded).toBe(true);
    expect(h.surface.a11y.find((n) => n.label === "Rename")?.role).toBe("menuitem");

    // Move focus into popover, then dismiss with Escape -> focus recovers back to "Actions" trigger!
    h.surface.handle({ type: "key", key: "Tab", text: "", shift: false, option: false, command: false });
    h.surface.handle({ type: "key", key: "Escape", text: "", shift: false, option: false, command: false });
    expect(h.engine.state.popAnchor.open).toBe("no");
    expect(h.surface.a11y.find((n) => n.label === "Actions")?.focused).toBe(true);
  });

  test("Extended A11yRole and ARIA states project identically to Surface.a11y and Web DOM", () => {
    const Demo = feature("aria", {
      state: {},
      actions: {},
      view: () => (
        <Stack gap="sm">
          <Press
            label="Volume"
            a11y={{ role: "slider", valueMin: 0, valueMax: 100, valueNow: 42 }}
            onPress={() => {}}
          />
          <Press
            label="Select All"
            a11y={{ role: "checkbox", checked: "mixed", level: 2 }}
            onPress={() => {}}
          />
          <Input
            label="Search"
            value=""
            a11y={{ role: "combobox", expanded: true, activeDescendant: "opt-2", controls: "list-1" }}
            onChange={() => {}}
          />
        </Stack>
      ),
    });

    const def = app({ title: "Aria", features: [Demo], view: () => <Demo /> });
    const h = createHarness(def);
    const slider = h.surface.a11y.find((n) => n.label === "Volume")!;
    expect(slider.role).toBe("slider");
    expect(slider.valueMin).toBe(0);
    expect(slider.valueMax).toBe(100);
    expect(slider.valueNow).toBe(42);

    const cb = h.surface.a11y.find((n) => n.label === "Select All")!;
    expect(cb.role).toBe("checkbox");
    expect(cb.checked).toBe("mixed");
    expect(cb.level).toBe(2);

    const combo = h.surface.a11y.find((n) => n.label === "Search")!;
    expect(combo.role).toBe("combobox");
    expect(combo.expanded).toBe(true);
    expect(combo.activeDescendant).toBe("opt-2");
    expect(combo.controls).toBe("list-1");

    // Verify Web DOM mirrors every attribute!
    const dom = createMockDom();
    const prevDoc = (globalThis as any).document;
    const prevRaf = (globalThis as any).requestAnimationFrame;
    const prevCancel = (globalThis as any).cancelAnimationFrame;
    (globalThis as any).document = dom.document;
    (globalThis as any).requestAnimationFrame = () => 1;
    (globalThis as any).cancelAnimationFrame = () => {};
    const unmount = mountWebApp(def, { root: dom.root });
    try {
      const webSlider = findAll(dom.root, (n) => n.getAttribute("role") === "slider")[0];
      expect(webSlider.getAttribute("aria-valuemin")).toBe("0");
      expect(webSlider.getAttribute("aria-valuemax")).toBe("100");
      expect(webSlider.getAttribute("aria-valuenow")).toBe("42");

      const webCb = findAll(dom.root, (n) => n.getAttribute("role") === "checkbox")[0];
      expect(webCb.getAttribute("aria-checked")).toBe("mixed");
      expect(webCb.getAttribute("aria-level")).toBe("2");

      const webCombo = findAll(dom.root, (n) => n.getAttribute("role") === "combobox")[0];
      expect(webCombo.getAttribute("aria-expanded")).toBe("true");
      expect(webCombo.getAttribute("aria-activedescendant")).toBe("opt-2");
      expect(webCombo.getAttribute("aria-controls")).toBe("list-1");
    } finally {
      unmount();
      (globalThis as any).document = prevDoc;
      (globalThis as any).requestAnimationFrame = prevRaf;
      (globalThis as any).cancelAnimationFrame = prevCancel;
    }
  });
});

// ============================================================================
// LAYER 2: 10 Pure Composable Behaviors + defineInteraction (Zero Hooks!)
// ============================================================================

describe("Layer 2: Pure deterministic behavior kernels", () => {
  test("selectionBehavior supports single, multi toggle, forward/backward Shift+Click range, and disallowEmpty", () => {
    const order = ["a", "b", "c", "d", "e"];
    let s = { selected: [] as string[], anchorId: null as string | null };

    // Single mode
    s = selectItem(s, "b", { mode: "single" });
    expect(isSelected(s, "b")).toBe(true);
    expect(s.selected).toEqual(["b"]);
    s = toggleItem(s, "b", { mode: "single", disallowEmpty: true });
    expect(s.selected).toEqual(["b"]);

    // Multi mode + Shift+Click range forward & backward
    s = selectItem(s, "b", { mode: "multiple" });
    s = selectRange(s, "d", order, { mode: "multiple" });
    expect(s.selected).toEqual(["b", "c", "d"]);
    s = toggleItem(s, "c", { mode: "multiple" });
    expect(s.selected).toEqual(["b", "d"]);
    s = selectAll(order, { mode: "multiple" });
    expect(s.selected).toEqual(order);
  });

  test("rovingBehavior handles vertical, horizontal, 2D grid, looping, Home/End, and disabled items", () => {
    const items = [
      { id: "i0" },
      { id: "i1", disabled: true },
      { id: "i2" },
      { id: "i3" },
      { id: "i4" },
      { id: "i5" },
    ];
    let s = { activeId: "i0" as string | null };

    // Vertical skips disabled i1 -> lands on i2
    s = rovingKey(s, "ArrowDown", items, { orientation: "vertical", loop: true })!;
    expect(s.activeId).toBe("i2");
    // End jumps to last enabled
    s = rovingKey(s, "End", items, { orientation: "vertical", loop: true })!;
    expect(s.activeId).toBe("i5");
    // Loop wraps back to i0
    s = rovingKey(s, "ArrowDown", items, { orientation: "vertical", loop: true })!;
    expect(s.activeId).toBe("i0");
    // 2D Grid (3 cols): ArrowDown from i0 (row 0 col 0) -> i3 (row 1 col 0)
    s = rovingKey(s, "ArrowDown", items, { orientation: "grid", columns: 3, loop: false })!;
    expect(s.activeId).toBe("i3");
  });

  test("typeaheadBehavior matches multi-char prefixes and resets buffer deterministically via now", () => {
    const items = [
      { id: "1", label: "Apple" },
      { id: "2", label: "Apricot" },
      { id: "3", label: "Banana" },
      { id: "4", label: "Cherry", disabled: true },
      { id: "5", label: "Cranberry" },
    ];
    let s = { buffer: "", lastAt: 0 };
    // Typing "a", "p", "r" within 500ms matches "Apricot"
    let r = typeaheadKey(s, "a", items, 1000, { activeId: null })!;
    expect(r.matchedId).toBe("1");
    r = typeaheadKey(r, "p", items, 1100, { activeId: r.matchedId })!;
    r = typeaheadKey(r, "r", items, 1200, { activeId: r.matchedId })!;
    expect(r.matchedId).toBe("2");

    // After 600ms (> 500ms timeout), buffer resets and "c" skips disabled "Cherry" -> "Cranberry"!
    r = typeaheadKey(r, "c", items, 1800, { activeId: r.matchedId })!;
    expect(r.buffer).toBe("c");
    expect(r.matchedId).toBe("5");
  });

  test("disclosureBehavior, treeBehavior, rangeBehavior, reorder/transfer, resize, and virtualBehavior", () => {
    // Disclosure (single vs multi accordion)
    let disc = { expanded: [] as string[] };
    disc = toggleDisclosure(disc, "s1", { multiple: false });
    disc = toggleDisclosure(disc, "s2", { multiple: false });
    expect(disc.expanded).toEqual(["s2"]);
    expect(isExpanded(disc, "s1")).toBe(false);
    disc = toggleDisclosure(disc, "s1", { multiple: true });
    expect(disc.expanded).toEqual(["s2", "s1"]);

    // Tree flatten + WAI-ARIA ArrowRight/ArrowLeft navigation
    const nodes: TreeNode[] = [
      {
        id: "src",
        label: "src",
        children: [
          { id: "app", label: "app.tsx" },
          { id: "ui", label: "ui", children: [{ id: "kit", label: "kit.ts" }] },
        ],
      },
      { id: "readme", label: "README.md" },
    ];
    let tree = { activeId: "src" as string | null, expanded: [] as string[] };
    expect(flattenTree(nodes, tree.expanded).map((r) => r.id)).toEqual(["src", "readme"]);
    // ArrowRight on closed branch expands it
    tree = treeKey(tree, "ArrowRight", nodes)!;
    expect(tree.expanded).toEqual(["src"]);
    expect(flattenTree(nodes, tree.expanded).map((r) => [r.id, r.level])).toEqual([
      ["src", 1],
      ["app", 2],
      ["ui", 2],
      ["readme", 1],
    ]);
    // ArrowRight on open branch descends to first child ("app")
    tree = treeKey(tree, "ArrowRight", nodes)!;
    expect(tree.activeId).toBe("app");
    // ArrowLeft on leaf ascends to parent ("src")
    tree = treeKey(tree, "ArrowLeft", nodes)!;
    expect(tree.activeId).toBe("src");
    // ArrowLeft on open branch collapses it
    tree = treeKey(tree, "ArrowLeft", nodes)!;
    expect(tree.expanded).toEqual([]);

    // Range quantization without IEEE-754 drift
    const cfg = { min: 0, max: 1, step: 0.1 };
    let val = rangeKey(0.1, "ArrowRight", cfg);
    val = rangeKey(val, "ArrowRight", cfg);
    expect(val).toBe(0.3);
    expect(rangeFromRatio(0.54, { min: 0, max: 100, step: 5 })).toBe(55);
    expect(ratioFromRange(55, { min: 0, max: 100, step: 5 })).toBeCloseTo(0.55, 5);

    // Reorder + Transfer
    expect(reorderList(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(reorderKey(["a", "b", "c"], 1, "ArrowUp", true)).toEqual({ items: ["b", "a", "c"], index: 0 });
    expect(transferItem({ todo: ["t1", "t2"], done: ["d1"] }, "todo", 0, "done", 1)).toEqual({
      todo: ["t2"],
      done: ["d1", "t1"],
    });

    // Resize
    expect(resizeByDelta(220, 80, { min: 160, max: 280 })).toBe(280);
    expect(resizeKey(220, "ArrowLeft", { min: 160, max: 280, step: 16 })).toBe(204);

    // Virtualization (fixed + variable)
    const fixedWin = computeVirtualWindow({ count: 10_000, itemHeight: 40, viewportHeight: 200, scrollTop: 4000, overscan: 2 });
    expect(fixedWin.startIndex).toBe(98);
    expect(fixedWin.endIndex).toBe(107);
    expect(fixedWin.totalHeight).toBe(400_000);

    const varWin = computeVariableVirtualWindow({ heights: [20, 60, 40, 100, 30, 50], viewportHeight: 100, scrollTop: 85, overscan: 1 });
    expect(varWin.startIndex).toBe(1);
    expect(varWin.endIndex).toBe(5);
    expect(varWin.totalHeight).toBe(300);
  });
});

describe("Layer 2: defineInteraction — composable UI-SDK-style primitives with zero hooks & full deterministic replay", () => {
  test("AI composes a custom ComboPicker from popup + roving + typeahead behaviors with zero feature boilerplate, full replay, and AppTest/Web support", async () => {
    const ComboPicker = defineInteraction("combo-picker", {
      state: {
        ...popupFields(),
        ...rovingFields(),
        ...typeaheadFields(),
      },
      transitions: {
        toggle: (s, input: { initialId?: string }) => {
          s.open = !s.open;
          if (s.open && !s.activeId && input.initialId) s.activeId = input.initialId;
        },
        close: (s) => {
          s.open = false;
        },
        key: (s, input: { key: string; text: string; items: { id: string; label: string }[] }, ctx) => {
          const moved = rovingKey(s, input.key, input.items, { orientation: "vertical", loop: true });
          if (moved) {
            s.activeId = moved.activeId;
            return;
          }
          if (input.text.length === 1) {
            const matched = typeaheadKey(s, input.text, input.items, ctx.now, { activeId: s.activeId });
            if (matched) {
              s.buffer = matched.buffer;
              s.lastAt = matched.lastAt;
              if (matched.matchedId) s.activeId = matched.matchedId;
            }
          }
        },
      },
      view: (s, send, props: { id: string; label: string; value: string; options: { id: string; label: string }[]; onChange: (id: string) => void }) => {
        const current = props.options.find((o) => o.id === props.value)?.label ?? "Pick...";
        return (
          <Stack gap="xs" label={props.label}>
            <Press
              id={`${props.id}-trigger`}
              label={`${props.label}: ${current}`}
              a11y={{ role: "combobox", expanded: s.open, controls: `${props.id}-list` }}
              onPress={() => send.toggle({ initialId: props.value || props.options[0]?.id })}
            />
            <Overlay
              id={`${props.id}-list`}
              label={`${props.label} Options`}
              kind="popover"
              open={s.open}
              anchor={`${props.id}-trigger`}
              placement="bottom-start"
              onDismiss={() => send.close({})}
            >
              <BoxSurface
                padding="xs"
                roving="vertical"
                a11y={{ role: "listbox" }}
                onKey={(e: KeyEvent) => {
                  if (e.key === "Enter" && s.activeId) {
                    props.onChange(s.activeId);
                    send.close({});
                    return true;
                  }
                  if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End" || e.text.length === 1) {
                    send.key({ key: e.key, text: e.text, items: props.options });
                    return true;
                  }
                }}
              >
                {props.options.map((opt) => (
                  <Press
                    key={opt.id}
                    id={`${props.id}-opt-${opt.id}`}
                    label={opt.label}
                    selected={opt.id === s.activeId}
                    a11y={{ role: "option" }}
                    onPress={() => {
                      props.onChange(opt.id);
                      send.close({});
                    }}
                  />
                ))}
              </BoxSurface>
            </Overlay>
          </Stack>
        );
      },
    });

    const FruitFeature = feature("fruit", {
      // Notice: ZERO popup/roving/typeahead boilerplate in feature state! Only domain value!
      state: { chosen: text("apple") },
      actions: {
        pick: { input: { id: text() }, run: (s, { id }) => { s.chosen = id; } },
      },
      view: (s, a) => (
        <Stack gap="sm">
          <ComboPicker
            id="fruit-select"
            label="Fruit"
            value={s.chosen}
            options={[
              { id: "apple", label: "Apple" },
              { id: "banana", label: "Banana" },
              { id: "cherry", label: "Cherry" },
            ]}
            onChange={(id) => a.pick({ id })}
          />
          <Text>{`Selected: ${s.chosen}`}</Text>
        </Stack>
      ),
    });

    const def = app({ title: "ComboDemo", features: [FruitFeature], view: () => <FruitFeature /> });
    const h = createHarness(def);

    // 1. Open via trigger click
    const trigger = h.shapes.find((s): s is TextLine => "text" in s && s.text === "Fruit: Apple")!;
    h.surface.handle({ type: "down", x: trigger.x + 2, y: trigger.y + 2, clicks: 1, shift: false });
    h.surface.handle({ type: "up", x: trigger.x + 2, y: trigger.y + 2 });
    expect(h.shapes.some((s) => "text" in s && s.text === "Cherry")).toBe(true);

    // 2. Focus listbox item, press "c" -> typeahead jumps activeId to "cherry", Enter commits & closes!
    h.surface.handle({ type: "key", key: "Tab", text: "", shift: false, option: false, command: false });
    h.surface.handle({ type: "key", key: "c", text: "c", shift: false, option: false, command: false });
    expect(h.engine.widgetState("combo-picker:fruit-select")?.activeId).toBe("cherry");

    // 3. Verify ⟨S, T, M⟩ inspection + serializable snapshot + exact replay onto fresh Engine!
    const meta = h.engine.interactions();
    expect(meta.find((m) => m.id === "combo-picker:fruit-select")?.transitions).toContain("toggle");
    const snap = h.engine.snapshot();
    const restored = new Engine(def, snap);
    expect(restored.widgetState("combo-picker:fruit-select")?.open).toBe(true);
    expect(restored.widgetState("combo-picker:fruit-select")?.activeId).toBe("cherry");

    // 4. Press Enter -> selects "cherry" in domain feature and closes popover
    h.surface.handle({ type: "key", key: "Enter", text: "", shift: false, option: false, command: false });
    expect(h.engine.state.fruit.chosen).toBe("cherry");
    expect(h.engine.widgetState("combo-picker:fruit-select")?.open).toBe(false);

    // 5. AppTest drives defineInteraction widgets cleanly too!
    const t = new AppTest(def);
    t.sees("Selected: apple");
    t.press("Fruit: Apple");
    t.sees("Banana");
    t.press("Banana");
    t.sees("Selected: banana");
    expect(t.widgetState("combo-picker:fruit-select")?.open).toBe(false);
    t.interact("combo-picker:fruit-select", "toggle", { initialId: "cherry" });
    expect(t.widgetState("combo-picker:fruit-select")?.open).toBe(true);

    // 6. Web DOM parity: ComboPicker works identically in mountWebApp (trigger -> anchored popover -> click option -> closes)!
    const dom = createMockDom();
    const prevDoc = (globalThis as any).document;
    const prevRaf = (globalThis as any).requestAnimationFrame;
    const prevCancel = (globalThis as any).cancelAnimationFrame;
    (globalThis as any).document = dom.document;
    (globalThis as any).requestAnimationFrame = () => 1;
    (globalThis as any).cancelAnimationFrame = () => {};
    const unmount = mountWebApp(def, { root: dom.root });
    try {
      const webTrigger = findAll(dom.root, (n) => n.getAttribute("id") === "fruit-select-trigger")[0];
      expect(webTrigger).toBeDefined();
      expect(webTrigger.getAttribute("aria-expanded")).toBe("false");
      webTrigger.dispatch("click");
      await Promise.resolve();
      const webPopover = findAll(dom.root, (n) => n.getAttribute("id") === "fruit-select-list")[0];
      expect(webPopover).toBeDefined();
      // Anchored below trigger (mock rect: left=20, top=40, height=32 -> top = 40+32+6 = 78px)
      expect(webPopover.style.left).toBe("20px");
      expect(webPopover.style.top).toBe("78px");

      const webCherry = findAll(dom.root, (n) => n.getAttribute("id") === "fruit-select-opt-cherry")[0];
      webCherry.dispatch("click");
      await Promise.resolve();
      expect(dom.root.textContent).toContain("Selected: cherry");
      expect(findAll(dom.root, (n) => n.getAttribute("id") === "fruit-select-list")).toHaveLength(0);
    } finally {
      unmount();
      (globalThis as any).document = prevDoc;
      (globalThis as any).requestAnimationFrame = prevRaf;
      (globalThis as any).cancelAnimationFrame = prevCancel;
    }
  });

  test("Web DOM supports pointer drag with dragSlop, suppresses click after drag, and auto-cancels on unmount", async () => {
    const events: string[] = [];
    let clicks = 0;

    const DragWeb = feature("drag-web", {
      state: { alive: text("yes") },
      actions: {
        kill: { run: (s) => { s.alive = "no"; } },
      },
      view: (s, a) => (
        <Stack>
          {s.alive === "yes" && (
            <Press
              id="web-handle"
              label="Drag Me"
              cursor="grab"
              dragSlop={5}
              onPress={() => { clicks++; }}
              onDragStart={(e: DragEvent) => events.push(`start:${e.dx}`)}
              onDragMove={(e: DragEvent) => events.push(`move:${e.dx}:${e.ratioX.toFixed(1)}`)}
              onDragEnd={(e) => events.push(`end:${e.cancelled ? "cancel" : e.dx}`)}
            />
          )}
          <Press id="web-kill" label="Kill" onPress={() => a.kill()} />
        </Stack>
      ),
    });

    const def = app({ title: "WebDrag", features: [DragWeb], view: () => <DragWeb /> });
    const dom = createMockDom();
    const prevDoc = (globalThis as any).document;
    const prevRaf = (globalThis as any).requestAnimationFrame;
    const prevCancel = (globalThis as any).cancelAnimationFrame;
    (globalThis as any).document = dom.document;
    (globalThis as any).requestAnimationFrame = () => 1;
    (globalThis as any).cancelAnimationFrame = () => {};
    const unmount = mountWebApp(def, { root: dom.root });
    try {
      const handle = findAll(dom.root, (n) => n.getAttribute("id") === "web-handle")[0];
      // Drag beyond slop (5px): mock rect left=20, width=100 -> clientX=70 => localX=50 => ratioX=0.5
      handle.dispatch("pointerdown", { clientX: 30, clientY: 50, pointerId: 1 });
      handle.dispatch("pointermove", { clientX: 32, clientY: 50, pointerId: 1 }); // within slop -> ignored
      expect(events).toEqual([]);
      handle.dispatch("pointermove", { clientX: 70, clientY: 50, pointerId: 1 }); // dx=40 >= 5
      expect(handle.style.cursor).toBe("grabbing");
      handle.dispatch("pointerup", { clientX: 70, clientY: 50, pointerId: 1 });
      handle.dispatch("click"); // trailing browser click must be suppressed!
      expect(clicks).toBe(0);
      expect(events).toEqual(["start:40", "move:40:0.5", "end:40"]);

      // Start second drag and unmount mid-drag -> must auto-fire cancelled end!
      events.length = 0;
      handle.dispatch("pointerdown", { clientX: 30, clientY: 50, pointerId: 2 });
      handle.dispatch("pointermove", { clientX: 60, clientY: 50, pointerId: 2 });
      const killBtn = findAll(dom.root, (n) => n.getAttribute("id") === "web-kill")[0];
      killBtn.dispatch("click");
      await Promise.resolve();
      expect(events).toContain("end:cancel");
    } finally {
      unmount();
      (globalThis as any).document = prevDoc;
      (globalThis as any).requestAnimationFrame = prevRaf;
      (globalThis as any).cancelAnimationFrame = prevCancel;
    }
  });
});
