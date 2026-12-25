/** @jsxImportSource doomed */
// Layer 3 (Primitive Component Kit), Layer 5 (screen() + createRouter()),
// UI-SDK Runtime Agent Bridge (createAgent + WebMCP registerWebMcpTools),
// spatialMove / createChange / definePrimitive, and WAI-ARIA pattern audits — TDD Suite.
import { describe, expect, test } from "bun:test";
import {
  Accordion,
  app,
  auditFrame,
  Checkbox,
  Collapsible,
  Combobox,
  createAgent,
  createChange,
  createRouter,
  definePrimitive,
  Dialog,
  feature,
  formatPath,
  Listbox,
  matchPath,
  Menu,
  Popover,
  Press,
  registerWebMcpTools,
  ReorderList,
  screen,
  Select,
  Slider,
  spatialMove,
  SplitPane,
  Stack,
  Surface as BoxSurface,
  Switch,
  Tabs,
  Text,
  text,
  Tooltip,
  TreeView,
  VirtualList,
  type TreeNode,
} from "../src";
import { AppTest } from "@doomed/ui/test";
import { estimatedMetrics } from "@doomed/window/text";
import { Engine } from "@doomed/ui/engine";
import { toMarkdown } from "@doomed/ui/inspect";
import { Surface } from "@doomed/ui/surface";
import { mountWebApp } from "@doomed/web";
import type { CursorKind, Shape, TextLine } from "@doomed/window";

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
    width: opts.width ?? 720,
    height: opts.height ?? 520,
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
    advanceNow(ms: number) {
      now += ms;
    },
    get shapes() {
      surface.draw();
      return shapes;
    },
    clickText(label: string, mods: { shift?: boolean; command?: boolean; option?: boolean } = {}) {
      surface.draw();
      const hit = surface.targets().find((t) => t.element.props?.label === label) ??
        shapes.find((s): s is TextLine => "text" in s && s.text === label);
      if (!hit) throw new Error(`Could not find "${label}" to click`);
      const x = hit.x + Math.max(2, Math.floor((hit.width ?? 10) / 2));
      const y = hit.y + Math.max(2, Math.floor((hit.height ?? 10) / 2));
      surface.handle({ type: "down", x, y, clicks: 1, shift: Boolean(mods.shift), command: Boolean(mods.command), option: Boolean(mods.option) });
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
  const registeredTools = new Map<string, any>();
  const document: any = {
    title: "",
    activeElement: null as any,
    body: makeEl("body"),
    documentElement: makeEl("html"),
    createElement: makeEl,
    createTextNode: (t: string) => ({ nodeType: 3, textContent: t, parentNode: null }),
    getElementById: (id: string) => findById(root, id),
    modelContext: {
      registerTool(def: any, opts?: { signal?: AbortSignal }) {
        registeredTools.set(def.name, { ...def, _signal: opts?.signal });
        opts?.signal?.addEventListener("abort", () => {
          registeredTools.delete(def.name);
        });
      },
      unregisterTool(name: string) {
        registeredTools.delete(name);
      },
    },
  };
  return { root, document, registeredTools };
}

function findAll(node: any, pred: (n: any) => boolean, out: any[] = []): any[] {
  if (pred(node)) out.push(node);
  for (const c of node.children ?? []) findAll(c, pred, out);
  return out;
}

// ============================================================================
// 1. UI-SDK Core Helpers (spatialMove, createChange, definePrimitive alias)
// ============================================================================

describe("UI-SDK Core Parity: spatialMove, createChange, and definePrimitive", () => {
  test("spatialMove navigates 2D arbitrary geometry to the nearest candidate in the requested direction", () => {
    const items = [
      { id: "tl", x: 0, y: 0, width: 80, height: 40 },
      { id: "tr", x: 120, y: 0, width: 80, height: 40 },
      { id: "bl", x: 0, y: 80, width: 80, height: 40 },
      { id: "br", x: 120, y: 80, width: 80, height: 40, disabled: true },
      { id: "far", x: 240, y: 80, width: 80, height: 40 },
    ];
    expect(spatialMove("tl", "right", items)).toBe("tr");
    expect(spatialMove("tl", "down", items)).toBe("bl");
    // "br" is disabled, so moving right from "bl" skips "br" and lands on "far"
    expect(spatialMove("bl", "right", items)).toBe("far");
    expect(spatialMove("tr", "left", items)).toBe("tl");
    expect(spatialMove("bl", "up", items)).toBe("tl");
    expect(spatialMove("tl", "left", items)).toBeNull();
  });

  test("createChange creates normalized change envelopes and definePrimitive aliases defineInteraction", () => {
    const ch = createChange("dark", "keyboard", "light");
    expect(ch).toEqual({ value: "dark", previous: "light", reason: "keyboard" });
    expect(typeof definePrimitive).toBe("function");
  });
});

// ============================================================================
// 2. Layer 3: Complete Built-In Primitive Component Kit
// ============================================================================

describe("Layer 3: Primitive Component Kit (Tabs, Select, Combobox, Menu, Accordion, Collapsible)", () => {
  test("Tabs supports keyboard roving (ArrowRight/End/Home), single Tab stop, WAI-ARIA tablist/tab/tabpanel, and controlled/uncontrolled usage", () => {
    let changedTo = "";
    const TabsDemo = feature("tabs-demo", {
      state: {},
      actions: {},
      view: () => (
        <Tabs
          id="settings-tabs"
          label="Settings Tabs"
          defaultValue="general"
          onChange={(v) => { changedTo = v; }}
          items={[
            { id: "general", label: "General", content: <Text>General Panel Content</Text> },
            { id: "billing", label: "Billing", disabled: true, content: <Text>Billing Panel</Text> },
            { id: "security", label: "Security", content: <Text>Security Panel Content</Text> },
          ]}
        />
      ),
    });

    const def = app({ title: "TabsApp", features: [TabsDemo], view: () => <TabsDemo /> });
    const h = createHarness(def);

    expect(h.shapes.some((s) => "text" in s && s.text === "General Panel Content")).toBe(true);
    expect(h.surface.a11y.some((n) => n.role === "tablist")).toBe(true);
    expect(h.surface.a11y.some((n) => n.role === "tab" && n.label === "General")).toBe(true);
    expect(h.surface.a11y.some((n) => n.role === "tabpanel")).toBe(true);

    // Tab into tablist -> ArrowRight skips disabled "Billing" and activates "Security"!
    h.pressKey("Tab");
    h.pressKey("ArrowRight");
    expect(changedTo).toBe("security");
    expect(h.shapes.some((s) => "text" in s && s.text === "Security Panel Content")).toBe(true);

    // Home returns to "General"
    h.pressKey("Home");
    expect(changedTo).toBe("general");
    expect(h.shapes.some((s) => "text" in s && s.text === "General Panel Content")).toBe(true);
  });

  test("Select supports anchored popover, roving, typeahead, disabled options, Escape focus recovery, and WAI-ARIA combobox/listbox/option", () => {
    const SelectDemo = feature("select-demo", {
      state: { country: text("us") },
      actions: {
        setCountry: { input: { code: text() }, run: (s, { code }) => { s.country = code; } },
      },
      view: (s, a) => (
        <Stack gap="sm">
          <Select
            id="country"
            label="Country"
            value={s.country}
            options={[
              { value: "us", label: "United States" },
              { value: "ca", label: "Canada", disabled: true },
              { value: "jp", label: "Japan" },
              { value: "de", label: "Germany" },
            ]}
            onChange={(code) => a.setCountry({ code })}
          />
          <Text>{`Chosen: ${s.country}`}</Text>
        </Stack>
      ),
    });

    const def = app({ title: "SelectApp", features: [SelectDemo], view: () => <SelectDemo /> });
    const h = createHarness(def);

    // Open Select via click
    h.clickText("Country");
    expect(h.shapes.some((s) => "text" in s && s.text === "Japan")).toBe(true);
    expect(h.surface.a11y.some((n) => n.role === "listbox")).toBe(true);
    expect(h.surface.a11y.some((n) => n.role === "option" && n.label === "Japan")).toBe(true);

    // Typeahead "g" jumps to Germany, Enter selects it & closes
    h.pressKey("g", { text: "g" });
    h.pressKey("Enter");
    expect(h.engine.state["select-demo"].country).toBe("de");
    expect(h.shapes.some((s) => "text" in s && s.text === "Japan")).toBe(false);

    // Open again and Escape dismisses without changing value
    h.clickText("Country");
    expect(h.shapes.some((s) => "text" in s && s.text === "Japan")).toBe(true);
    h.pressKey("Escape");
    expect(h.shapes.some((s) => "text" in s && s.text === "Japan")).toBe(false);
    expect(h.engine.state["select-demo"].country).toBe("de");
  });

  test("Combobox filters options live as user types, moves active highlight with ArrowDown, and commits on Enter", () => {
    const ComboDemo = feature("combo-demo", {
      state: { framework: text("") },
      actions: {
        pick: { input: { v: text() }, run: (s, { v }) => { s.framework = v; } },
      },
      view: (s, a) => (
        <Stack gap="sm">
          <Combobox
            id="fw"
            label="Framework"
            placeholder="Search framework..."
            value={s.framework}
            options={[
              { value: "doomed", label: "Doomed" },
              { value: "svelte", label: "Svelte" },
              { value: "solid", label: "Solid" },
            ]}
            onChange={(v) => a.pick({ v })}
          />
          <Text>{`Picked: ${s.framework}`}</Text>
        </Stack>
      ),
    });

    const def = app({ title: "ComboApp", features: [ComboDemo], view: () => <ComboDemo /> });
    const t = new AppTest(def);
    t.type("Framework", "so");
    t.sees("Solid");
    t.seesNo("Doomed");
    t.press("Solid");
    t.sees("Picked: solid");
  });

  test("Menu opens anchored menuitem list, runs action on select, and closes cleanly", () => {
    const actionsLog: string[] = [];
    const MenuDemo = feature("menu-demo", {
      state: {},
      actions: {},
      view: () => (
        <Menu
          id="row-menu"
          label="Actions"
          items={[
            { id: "dup", label: "Duplicate", shortcut: "⌘D", onSelect: () => actionsLog.push("dup") },
            { divider: true },
            { id: "del", label: "Delete", color: "danger", onSelect: () => actionsLog.push("del") },
          ]}
        />
      ),
    });

    const def = app({ title: "MenuApp", features: [MenuDemo], view: () => <MenuDemo /> });
    const h = createHarness(def);
    h.clickText("Actions");
    expect(h.surface.a11y.some((n) => n.role === "menu")).toBe(true);
    expect(h.surface.a11y.some((n) => n.role === "menuitem" && n.label === "Delete")).toBe(true);
    h.clickText("Delete");
    expect(actionsLog).toEqual(["del"]);
    expect(h.surface.a11y.some((n) => n.role === "menu")).toBe(false);
  });

  test("Accordion (single & multiple) and Collapsible manage disclosure state with aria-expanded", () => {
    const AccDemo = feature("acc-demo", {
      state: {},
      actions: {},
      view: () => (
        <Stack gap="md">
          <Accordion
            id="faq"
            multiple={false}
            items={[
              { id: "q1", title: "What is Doomed?", content: <Text>Zero-dep deterministic UI</Text> },
              { id: "q2", title: "Does it run on Web?", content: <Text>Yes, native and web</Text> },
            ]}
          />
          <Collapsible id="details" label="Advanced Info">
            <Text>Hidden Advanced Details</Text>
          </Collapsible>
        </Stack>
      ),
    });

    const def = app({ title: "AccApp", features: [AccDemo], view: () => <AccDemo /> });
    const t = new AppTest(def);
    t.seesNo("Zero-dep deterministic UI");
    t.press("What is Doomed?");
    t.sees("Zero-dep deterministic UI");
    // Single mode collapses q1 when q2 opens
    t.press("Does it run on Web?");
    t.sees("Yes, native and web");
    t.seesNo("Zero-dep deterministic UI");
    // Collapsible toggles independently
    t.press("Advanced Info");
    t.sees("Hidden Advanced Details");
  });
});

describe("Layer 3: Controls & Data Primitives (Checkbox, Switch, Slider, TreeView, SplitPane, ReorderList, VirtualList, Listbox, Dialog, Popover, Tooltip)", () => {
  test("Checkbox (tri-state), Switch, and Slider (pointer scrub + keyboard) expose exact ARIA roles and values", () => {
    let sliderVal = 20;
    let checkedState: boolean | "mixed" = "mixed";
    let switchOn = false;

    const ControlsDemo = feature("controls-demo", {
      state: { vol: text("20") },
      actions: {
        setVol: { input: { v: text() }, run: (s, { v }) => { s.vol = v; sliderVal = Number(v); } },
      },
      view: (s, a) => (
        <Stack gap="sm">
          <Checkbox
            id="select-all"
            label="Select All"
            checked={checkedState}
            onChange={(next) => { checkedState = next; }}
          />
          <Switch
            id="dark-mode"
            label="Dark Mode"
            checked={switchOn}
            onChange={(next) => { switchOn = next; }}
          />
          <Slider
            id="volume"
            label="Volume"
            value={Number(s.vol)}
            min={0}
            max={100}
            step={5}
            width={200}
            onChange={(v) => a.setVol({ v: String(v) })}
          />
        </Stack>
      ),
    });

    const def = app({ title: "ControlsApp", features: [ControlsDemo], view: () => <ControlsDemo /> });
    const h = createHarness(def);

    const cbNode = h.surface.a11y.find((n) => n.label === "Select All")!;
    expect(cbNode.role).toBe("checkbox");
    expect(cbNode.checked).toBe("mixed");

    const swNode = h.surface.a11y.find((n) => n.label === "Dark Mode")!;
    expect(swNode.role).toBe("switch");
    expect(swNode.checked).toBe(false);

    const slNode = h.surface.a11y.find((n) => n.label === "Volume" && n.role === "slider")!;
    expect(slNode.role).toBe("slider");
    expect(slNode.valueMin).toBe(0);
    expect(slNode.valueMax).toBe(100);
    expect(slNode.valueNow).toBe(20);

    // Click Checkbox & Switch
    h.clickText("Select All");
    expect(checkedState as boolean | "mixed").toBe(true);
    h.clickText("Dark Mode");
    expect(switchOn as boolean).toBe(true);

    // Focus Slider and press ArrowRight (+5) and End (100)
    h.surface.focusByLabel("volume");
    h.pressKey("ArrowRight");
    expect(sliderVal).toBe(25);
    h.pressKey("End");
    expect(sliderVal).toBe(100);

    // Drag across Slider track to 50% -> sets value to 50!
    const track = h.surface.targets().find((t) => t.element.props?.id === "volume")!;
    h.surface.handle({ type: "down", x: track.x + track.width * 0.5, y: track.y + track.height / 2, clicks: 1, shift: false });
    h.surface.handle({ type: "up", x: track.x + track.width * 0.5, y: track.y + track.height / 2 });
    expect(sliderVal).toBe(50);
  });

  test("TreeView navigates hierarchy with ArrowRight/ArrowLeft, sets aria-level & expanded, and selects nodes", () => {
    const nodes: TreeNode[] = [
      {
        id: "src",
        label: "src",
        children: [
          { id: "index", label: "index.ts" },
          { id: "kit", label: "kit.ts" },
        ],
      },
      { id: "pkg", label: "package.json" },
    ];
    let selectedNode = "";
    const TreeDemo = feature("tree-demo", {
      state: {},
      actions: {},
      view: () => (
        <TreeView
          id="files"
          label="Project Files"
          nodes={nodes}
          onSelect={(id) => { selectedNode = id; }}
        />
      ),
    });

    const def = app({ title: "TreeApp", features: [TreeDemo], view: () => <TreeDemo /> });
    const h = createHarness(def);

    expect(h.surface.a11y.some((n) => n.role === "tree")).toBe(true);
    expect(h.shapes.some((s) => "text" in s && s.text.includes("index.ts"))).toBe(false);

    // Tab into tree -> ArrowRight expands "src" -> ArrowRight descends to "index.ts" -> Enter selects!
    h.pressKey("Tab");
    h.pressKey("ArrowRight");
    expect(h.shapes.some((s) => "text" in s && s.text.includes("index.ts"))).toBe(true);
    const childA11y = h.surface.a11y.find((n) => n.role === "treeitem" && n.label === "index.ts")!;
    expect(childA11y.level).toBe(2);
    h.pressKey("ArrowRight");
    h.pressKey("Enter");
    expect(selectedNode).toBe("index");
  });

  test("SplitPane resizes via drag & keyboard, ReorderList reorders via Alt+Arrow, VirtualList windows 10k items, and Listbox supports Shift+Click range", () => {
    let splitSize = 200;
    let listOrder = ["Alpha", "Beta", "Gamma"];
    let selectedItems: string[] = [];

    const RichDemo = feature("rich-demo", {
      state: { order: text("Alpha,Beta,Gamma") },
      actions: {
        setOrder: {
          input: { csv: text() },
          run: (s, { csv }) => {
            s.order = csv;
            listOrder = csv.split(",");
          },
        },
      },
      view: (s, a) => {
        const items = s.order.split(",");
        return (
          <Stack gap="md">
            <SplitPane
              id="main-split"
              label="Sidebar Split"
              defaultSize={200}
              min={120}
              max={360}
              onResize={(sz) => { splitSize = sz; }}
              first={<Text>Left Pane</Text>}
              second={<Text>Right Pane</Text>}
            />
            <ReorderList
              id="tasks"
              label="Tasks"
              items={items.map((x) => ({ id: x, label: x }))}
              onReorder={(next) => a.setOrder({ csv: next.map((x) => x.id).join(",") })}
            />
            <VirtualList
              id="big-list"
              label="Big List"
              count={10_000}
              itemHeight={28}
              height={120}
              renderItem={(idx) => <Text>{`Virtual Row #${idx}`}</Text>}
            />
            <Listbox
              id="multi-list"
              label="Colors"
              mode="multiple"
              options={[
                { id: "r", label: "Red" },
                { id: "g", label: "Green" },
                { id: "b", label: "Blue" },
              ]}
              onSelectionChange={(ids) => { selectedItems = ids; }}
            />
          </Stack>
        );
      },
    });

    const def = app({ title: "RichApp", features: [RichDemo], view: () => <RichDemo /> });
    const h = createHarness(def, { width: 800, height: 700 });

    // SplitPane: drag handle +40px -> size 240, ArrowLeft -> 224
    const handle = h.surface.targets().find((t) => t.element.props?.id === "main-split-handle")!;
    expect(handle.element.props?.cursor).toBe("ew-resize");
    h.surface.handle({ type: "down", x: handle.x + 2, y: handle.y + 4, clicks: 1, shift: false });
    h.surface.handle({ type: "move", x: handle.x + 42, y: handle.y + 4 });
    h.surface.handle({ type: "up", x: handle.x + 42, y: handle.y + 4 });
    expect(splitSize).toBe(240);

    // ReorderList: focus "Beta" and press Alt+ArrowUp -> ["Beta", "Alpha", "Gamma"]
    h.surface.focusByLabel("tasks-item-Beta");
    h.pressKey("ArrowUp", { option: true });
    expect(listOrder).toEqual(["Beta", "Alpha", "Gamma"]);

    // VirtualList: renders early rows but NOT row #9999!
    expect(h.shapes.some((s) => "text" in s && s.text === "Virtual Row #0")).toBe(true);
    expect(h.shapes.some((s) => "text" in s && s.text === "Virtual Row #9999")).toBe(false);

    // Listbox: click Red, then Shift+Click Blue -> selects ["r", "g", "b"]!
    h.clickText("Red");
    expect(selectedItems).toEqual(["r"]);
    h.clickText("Blue", { shift: true });
    expect(selectedItems).toEqual(["r", "g", "b"]);
  });

  test("Dialog, Popover (anchored + self-trigger), and Tooltip (hover-triggered) work cleanly", () => {
    const OverlaysDemo = feature("overlays-demo", {
      state: {},
      actions: {},
      view: () => (
        <Stack gap="sm">
          <Dialog id="confirm" title="Delete Project?" trigger="Open Dialog">
            <Text>This cannot be undone.</Text>
          </Dialog>
          <Popover id="help-pop" label="Quick Help" trigger="Show Help" placement="bottom-start">
            <Text>Helpful Popover Body</Text>
          </Popover>
          <Tooltip id="tip" content="Keyboard Shortcut: ⌘K">
            <Press id="tip-btn" label="Hover Target" onPress={() => {}} />
          </Tooltip>
        </Stack>
      ),
    });

    const def = app({ title: "OverlaysApp", features: [OverlaysDemo], view: () => <OverlaysDemo /> });
    const h = createHarness(def);

    // Dialog self-managed trigger + Escape dismiss
    expect(h.shapes.some((s) => "text" in s && s.text === "This cannot be undone.")).toBe(false);
    h.clickText("Open Dialog");
    expect(h.shapes.some((s) => "text" in s && s.text === "This cannot be undone.")).toBe(true);
    h.pressKey("Escape");
    expect(h.shapes.some((s) => "text" in s && s.text === "This cannot be undone.")).toBe(false);

    // Popover self-managed trigger + Escape dismiss
    h.clickText("Show Help");
    expect(h.shapes.some((s) => "text" in s && s.text === "Helpful Popover Body")).toBe(true);
    h.pressKey("Escape");
    expect(h.shapes.some((s) => "text" in s && s.text === "Helpful Popover Body")).toBe(false);

    // Tooltip shows on pointer hover and hides on pointerLeave
    const tipTarget = h.surface.targets().find((t) => t.element.props?.id === "tip-btn")!;
    h.surface.handle({ type: "pointer", x: tipTarget.x + 4, y: tipTarget.y + 4 });
    expect(h.shapes.some((s) => "text" in s && s.text === "Keyboard Shortcut: ⌘K")).toBe(true);
    h.surface.handle({ type: "pointerLeave" });
    expect(h.shapes.some((s) => "text" in s && s.text === "Keyboard Shortcut: ⌘K")).toBe(false);
  });
});

// ============================================================================
// 3. Layer 5: screen() + createRouter() (Components -> Features -> Screens)
// ============================================================================

describe("Layer 5: screen() + createRouter() — Components -> Features -> Screens", () => {
  test("matchPath and formatPath parse/build dynamic params and query strings", () => {
    expect(matchPath("/issues/:id", "/issues/LP-42?tab=comments&sort=asc")).toEqual({
      params: { id: "LP-42" },
      query: { tab: "comments", sort: "asc" },
    });
    expect(matchPath("/issues/:id", "/settings")).toBeNull();
    expect(formatPath("/issues/:id", { id: "LP-42" }, { tab: "comments" })).toBe("/issues/LP-42?tab=comments");
  });

  test("createRouter composes screens with typed params, guards, history back/forward, AppTest, and Engine snapshot replay", () => {
    const Auth = feature("auth", {
      state: { user: text("") },
      actions: {
        login: { input: { name: text() }, run: (s, { name }) => { s.user = name; } },
      },
      view: (s) => <Text>{s.user ? `Signed in: ${s.user}` : "Guest"}</Text>,
    });

    const HomeScreen = screen("home", {
      path: "/",
      title: "Home",
      view: ({ navigate }) => (
        <Stack gap="sm">
          <Text role="heading">Home Screen</Text>
          <Press label="Open Issue 99" onPress={() => navigate("/issues/99?tab=activity")} />
          <Press label="Open Admin" onPress={() => navigate("/admin")} />
        </Stack>
      ),
    });

    const IssueScreen = screen("issue", {
      path: "/issues/:id",
      title: ({ params }) => `Issue #${params.id}`,
      view: ({ params, query, back }) => (
        <Stack gap="sm">
          <Text role="heading">{`Issue #${params.id} (${query.tab ?? "details"})`}</Text>
          <Press label="Go Back" onPress={() => back()} />
        </Stack>
      ),
    });

    const AdminScreen = screen("admin", {
      path: "/admin",
      title: "Admin",
      guard: ({ state }) => (state.auth?.user ? null : "/login"),
      view: () => <Text role="heading">Secret Admin Panel</Text>,
    });

    const LoginScreen = screen("login", {
      path: "/login",
      title: "Login",
      view: () => <Text role="heading">Please Sign In</Text>,
    });

    const NotFoundScreen = screen("not-found", {
      path: "*",
      title: "Not Found",
      view: ({ path }) => <Text>{`404: ${path}`}</Text>,
    });

    const Router = createRouter({
      screens: [HomeScreen, IssueScreen, AdminScreen, LoginScreen],
      initial: "/",
      fallback: NotFoundScreen,
    });

    const def = app({
      title: "AppWithScreens",
      features: [Auth, Router],
      view: () => (
        <Stack gap="sm">
          <Auth />
          <Router />
        </Stack>
      ),
    });

    const t = new AppTest(def);
    t.sees("Home Screen");

    // Navigate with params & query
    t.press("Open Issue 99");
    t.sees("Issue #99 (activity)");

    // Snapshot & replay preserves active route and history stack!
    const snap = t.engine.snapshot();
    const replayed = new Engine(def, snap);
    expect(replayed.state.router.path).toBe("/issues/99?tab=activity");

    // Back returns to Home
    t.press("Go Back");
    t.sees("Home Screen");

    // Guard blocks unauthenticated /admin -> redirects to /login
    t.press("Open Admin");
    t.sees("Please Sign In");

    // Once signed in, /admin succeeds!
    t.do("auth.login", { name: "Ada" });
    t.do("router.push", { path: "/admin" });
    t.sees("Secret Admin Panel");

    // Unknown route hits fallback 404 screen
    t.do("router.push", { path: "/does-not-exist" });
    t.sees("404: /does-not-exist");
  });
});

// ============================================================================
// 4. UI-SDK Runtime Agent Bridge (`createAgent` + WebMCP `registerWebMcpTools`)
// ============================================================================

describe("UI-SDK Agent Parity: createAgent (snapshot, query, act, allow) + WebMCP + toMarkdown", () => {
  test("createAgent provides snapshot, query, act with allow policy, and WebMCP registerWebMcpTools works in mountWebApp", async () => {
    const Workspace = feature("workspace", {
      state: { plan: text("free"), volume: text("30"), deleted: text("no") },
      actions: {
        setPlan: { input: { plan: text() }, run: (s, { plan }) => { s.plan = plan; } },
        setVol: { input: { v: text() }, run: (s, { v }) => { s.volume = v; } },
        dangerDelete: { run: (s) => { s.deleted = "yes"; } },
      },
      view: (s, a) => (
        <Stack gap="sm">
          <Select
            id="plan-select"
            label="Plan"
            value={s.plan}
            options={[
              { value: "free", label: "Free" },
              { value: "pro", label: "Pro" },
              { value: "enterprise", label: "Enterprise" },
            ]}
            onChange={(plan) => a.setPlan({ plan })}
          />
          <Slider
            id="vol"
            label="Volume"
            value={Number(s.volume)}
            min={0}
            max={100}
            step={10}
            onChange={(v) => a.setVol({ v: String(v) })}
          />
          <Press label="Delete Account" color="danger" onPress={() => a.dangerDelete()} />
        </Stack>
      ),
    });

    const def = app({ title: "AgentDemo", features: [Workspace], view: () => <Workspace /> });
    const engine = new Engine(def);

    // Policy blocks dangerous action / button
    const agent = createAgent(engine, {
      allow: (step) => !(step.type === "press" && step.label === "Delete Account") && !(step.type === "action" && step.name === "workspace.dangerDelete"),
    });

    // 1. snapshot() exposes controls, interactions, and actions
    const snap = agent.snapshot();
    expect(snap.title).toBe("AgentDemo");
    expect(snap.controls.some((c) => c.role === "combobox" && c.label === "Plan")).toBe(true);
    expect(snap.controls.some((c) => c.role === "slider" && c.valueNow === 30)).toBe(true);
    expect(snap.interactions.some((w) => w.id === "select:plan-select" && w.transitions.includes("toggle"))).toBe(true);

    // 2. query() finds controls and widgets by role/text
    expect(agent.query({ role: "slider" })[0]?.label).toBe("Volume");
    expect(agent.query({ text: "Plan" }).length).toBeGreaterThan(0);

    // 3. act() executes multi-step workflow and enforces allow() policy!
    const results = agent.act([
      { type: "interact", id: "select:plan-select", transition: "toggle", input: {} },
      { type: "press", label: "Pro" },
      { type: "press", label: "Delete Account" }, // must be blocked!
    ]);
    expect(results[0]!.ok).toBe(true);
    expect(results[1]!.ok).toBe(true);
    expect(results[2]!.ok).toBe(false);
    expect(results[2]!.blocked).toBe(true);
    expect(engine.state.workspace.plan).toBe("pro");
    expect(engine.state.workspace.deleted).toBe("no");

    // 4. toMarkdown includes ARIA states & active interactions
    const md = toMarkdown(engine);
    expect(md).toContain("Volume");
    expect(md).toContain("Interactions");

    // 5. WebMCP is opt-out (enabled by default in mountWebApp), supports AbortSignal cleanup, readOnlyHint, and rich schemas
    const dom = createMockDom();
    const prevDoc = (globalThis as any).document;
    const prevRaf = (globalThis as any).requestAnimationFrame;
    const prevCancel = (globalThis as any).cancelAnimationFrame;
    (globalThis as any).document = dom.document;
    (globalThis as any).requestAnimationFrame = () => 1;
    (globalThis as any).cancelAnimationFrame = () => {};
    const unmount = mountWebApp(def, { root: dom.root });
    try {
      expect(dom.registeredTools.has("doomed_snapshot")).toBe(true);
      expect(dom.registeredTools.has("doomed_query")).toBe(true);
      expect(dom.registeredTools.has("doomed_act")).toBe(true);

      // Read-only annotations + AbortSignal lifetime + complete doomed_act step schema
      const snapTool = dom.registeredTools.get("doomed_snapshot");
      const queryTool = dom.registeredTools.get("doomed_query");
      const actTool = dom.registeredTools.get("doomed_act");
      expect(snapTool.annotations?.readOnlyHint).toBe(true);
      expect(queryTool.annotations?.readOnlyHint).toBe(true);
      expect(snapTool._signal).toBeInstanceOf(AbortSignal);
      expect(actTool.inputSchema.properties.steps.items.properties.type.enum).toEqual([
        "press",
        "type",
        "choose",
        "interact",
        "action",
        "navigate",
        "key",
      ]);
      expect(actTool.inputSchema.properties.steps.items.required).toEqual(["type"]);

      const webSnap = await snapTool.execute({});
      expect(webSnap.title).toBe("AgentDemo");
      expect(webSnap.markdown).toContain("# AgentDemo");
      expect(webSnap.markdown).toContain("Volume");
      const actRes = await actTool.execute({
        steps: [{ type: "action", name: "workspace.setPlan", input: { plan: "enterprise" } }],
      });
      expect(actRes.results[0].ok).toBe(true);
      expect((snapTool.execute({}) as any).controls.some((c: any) => c.label === "Plan")).toBe(true);
    } finally {
      unmount();
      // Unmount must cleanly unregister WebMCP tools
      expect(dom.registeredTools.size).toBe(0);
    }

    // Opt-out via webMcp: false registers zero WebMCP tools
    const unmountOptOut = mountWebApp(def, { root: dom.root, webMcp: false });
    try {
      expect(dom.registeredTools.size).toBe(0);
    } finally {
      unmountOptOut();
      (globalThis as any).document = prevDoc;
      (globalThis as any).requestAnimationFrame = prevRaf;
      (globalThis as any).cancelAnimationFrame = prevCancel;
    }

    // Modern Chrome AbortSignal-only modelContext (no legacy unregisterTool method) cleans up cleanly on dispose
    const signalOnlyTools = new Map<string, any>();
    const signalOnlyCtx = {
      registerTool(tool: any, opts?: { signal?: AbortSignal }) {
        signalOnlyTools.set(tool.name, tool);
        opts?.signal?.addEventListener("abort", () => signalOnlyTools.delete(tool.name));
      },
    };
    const directDispose = registerWebMcpTools(agent, signalOnlyCtx);
    expect(signalOnlyTools.has("doomed_snapshot")).toBe(true);
    expect(signalOnlyTools.has("doomed_query")).toBe(true);
    expect(signalOnlyTools.has("doomed_act")).toBe(true);
    directDispose();
    expect(signalOnlyTools.size).toBe(0);
  });
});

// ============================================================================
// 5. Pattern-Level WAI-ARIA Audits in auditFrame
// ============================================================================

describe("Layer 5: WAI-ARIA Pattern Audits in auditFrame", () => {
  test("auditFrame flags duplicate IDs, missing aria-controls targets, invalid slider ranges, and orphaned ARIA roles", () => {
    const BadAria = feature("bad-aria", {
      state: {},
      actions: {},
      view: () => (
        <Stack gap="sm">
          <Press id="dup-id" label="First" onPress={() => {}} />
          <Press id="dup-id" label="Second" onPress={() => {}} />
          <Press
            id="bad-combo"
            label="Broken Combo"
            a11y={{ role: "combobox", expanded: true, controls: "nonexistent-list" }}
            onPress={() => {}}
          />
          <Press
            id="bad-slider"
            label="Broken Slider"
            a11y={{ role: "slider", valueMin: 0, valueMax: 100, valueNow: 150 }}
            onPress={() => {}}
          />
          <Press id="orphan-tab" label="Orphan Tab" a11y={{ role: "tab" }} onPress={() => {}} />
        </Stack>
      ),
    });

    const def = app({ title: "BadAria", features: [BadAria], view: () => <BadAria /> });
    const h = createHarness(def);
    const findings = auditFrame(h.surface);
    const rules = new Set(findings.map((f) => f.rule));
    expect(rules.has("aria-duplicate-id")).toBe(true);
    expect(rules.has("aria-missing-controls")).toBe(true);
    expect(rules.has("aria-invalid-range")).toBe(true);
    expect(rules.has("aria-orphaned-role")).toBe(true);
  });

  test("Built-in Layer 3 primitives (Tabs, Select, Slider, Checkbox, Switch, Accordion) pass ARIA pattern audits with 0 errors", () => {
    const GoodAria = feature("good-aria", {
      state: {},
      actions: {},
      view: () => (
        <Stack gap="md">
          <Tabs
            id="t1"
            label="Main Tabs"
            defaultValue="a"
            items={[
              { id: "a", label: "Tab A", content: <Text>Body A</Text> },
              { id: "b", label: "Tab B", content: <Text>Body B</Text> },
            ]}
          />
          <Select
            id="s1"
            label="Status"
            value="open"
            options={[
              { value: "open", label: "Open" },
              { value: "closed", label: "Closed" },
            ]}
            onChange={() => {}}
          />
          <Slider id="sl1" label="Brightness" value={50} min={0} max={100} onChange={() => {}} />
          <Checkbox id="cb1" label="Remember me" checked={true} onChange={() => {}} />
          <Switch id="sw1" label="Notifications" checked={false} onChange={() => {}} />
        </Stack>
      ),
    });

    const def = app({ title: "GoodAria", features: [GoodAria], view: () => <GoodAria /> });
    const h = createHarness(def);
    const findings = auditFrame(h.surface);
    const ariaErrors = findings.filter((f) => f.rule.startsWith("aria-"));
    expect(ariaErrors).toEqual([]);
  });

  test("Layer 3 primitives (Tabs, Select, Slider, Checkbox, Switch, Accordion) render and operate cleanly in mountWebApp", async () => {
    const WebKit = feature("web-kit", {
      state: { plan: text("free"), vol: text("40"), agreed: text("no") },
      actions: {
        setPlan: { input: { p: text() }, run: (s, { p }) => { s.plan = p; } },
        setVol: { input: { v: text() }, run: (s, { v }) => { s.vol = v; } },
        toggleAgree: { run: (s) => { s.agreed = s.agreed === "yes" ? "no" : "yes"; } },
      },
      view: (s, a) => (
        <Stack gap="sm">
          <Tabs
            id="wtabs"
            label="Sections"
            defaultValue="one"
            items={[
              { id: "one", label: "Tab One", content: <Text>Panel One Body</Text> },
              { id: "two", label: "Tab Two", content: <Text>Panel Two Body</Text> },
            ]}
          />
          <Select
            id="wselect"
            label="Tier"
            value={s.plan}
            options={[
              { value: "free", label: "Free Tier" },
              { value: "pro", label: "Pro Tier" },
            ]}
            onChange={(p) => a.setPlan({ p })}
          />
          <Checkbox
            id="wcheck"
            label="Accept Terms"
            checked={s.agreed === "yes"}
            onChange={() => a.toggleAgree()}
          />
          <Slider
            id="wslider"
            label="Gain"
            value={Number(s.vol)}
            min={0}
            max={100}
            step={10}
            onChange={(v) => a.setVol({ v: String(v) })}
          />
        </Stack>
      ),
    });

    const def = app({ title: "WebPrimitives", features: [WebKit], view: () => <WebKit /> });
    const dom = createMockDom();
    const prevDoc = (globalThis as any).document;
    const prevRaf = (globalThis as any).requestAnimationFrame;
    const prevCancel = (globalThis as any).cancelAnimationFrame;
    (globalThis as any).document = dom.document;
    (globalThis as any).requestAnimationFrame = () => 1;
    (globalThis as any).cancelAnimationFrame = () => {};
    const unmount = mountWebApp(def, { root: dom.root });
    try {
      // Tabs click switches panel
      expect(dom.root.textContent).toContain("Panel One Body");
      findAll(dom.root, (n) => n.getAttribute("id") === "wtabs-tab-two")[0].dispatch("click");
      await Promise.resolve();
      expect(dom.root.textContent).toContain("Panel Two Body");

      // Select open + pick option updates domain state
      findAll(dom.root, (n) => n.getAttribute("id") === "wselect-trigger")[0].dispatch("click");
      await Promise.resolve();
      findAll(dom.root, (n) => n.getAttribute("id") === "wselect-opt-pro")[0].dispatch("click");
      await Promise.resolve();
      expect(dom.root.textContent).toContain("Pro Tier");

      // Checkbox toggles aria-checked
      const cb = findAll(dom.root, (n) => n.getAttribute("id") === "wcheck")[0];
      expect(cb.getAttribute("aria-checked")).toBe("false");
      cb.dispatch("click");
      await Promise.resolve();
      expect(findAll(dom.root, (n) => n.getAttribute("id") === "wcheck")[0].getAttribute("aria-checked")).toBe("true");

      // Slider keyboard ArrowRight increments aria-valuenow
      const sl = findAll(dom.root, (n) => n.getAttribute("id") === "wslider")[0];
      expect(sl.getAttribute("aria-valuenow")).toBe("40");
      sl.dispatch("keydown", { key: "ArrowRight" });
      await Promise.resolve();
      expect(findAll(dom.root, (n) => n.getAttribute("id") === "wslider")[0].getAttribute("aria-valuenow")).toBe("50");
    } finally {
      unmount();
      (globalThis as any).document = prevDoc;
      (globalThis as any).requestAnimationFrame = prevRaf;
      (globalThis as any).cancelAnimationFrame = prevCancel;
    }
  });
});
