// Zero-dependency browser runtime for Doomed apps.
// Maps Doomed's semantic UI primitives and design tokens to accessible HTML/ARIA + Retina HTML5 Canvas.
import { Engine, queryText, type Entry, type Outcome, type Pending, type Snapshot } from "../ui/engine";
import { INKS, isPackedBatch, type App, type Drawing, type Element, type Ink, type Point } from "../ui/feature";
import { toMarkdown } from "../ui/inspect";
import { optionsOf, textOf } from "../ui/screen";
import { lookOf, mix, type Design, type Look } from "../ui/tokens";

type EntryInput = Entry extends infer T ? (T extends Entry ? Omit<T, "at" | "seed"> : never) : never;

// Minimal structural DOM interfaces so this module typechecks cleanly under `"lib": ["esnext"]`
// without polluting global `Element` or `Node` types across the native runtime.
interface DomNode {
  nodeType: number;
  textContent: string | null;
  parentNode: DomNode | null;
}
interface DomEvent {
  target: any;
  key?: string;
  clientX?: number;
  clientY?: number;
  pointerId?: number;
  preventDefault?(): void;
}
interface DomStyle {
  [key: string]: string;
}
interface DomElement extends DomNode {
  tagName: string;
  className: string;
  style: DomStyle;
  disabled?: boolean;
  value?: string;
  type?: string;
  children: ArrayLike<DomElement>;
  childNodes: ArrayLike<DomNode>;
  firstChild: DomNode | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  getAttribute(name: string): string | null;
  appendChild(child: DomNode): DomNode;
  insertBefore(child: DomNode, ref: DomNode | null): DomNode;
  removeChild(child: DomNode): DomNode;
  replaceChild(next: DomNode, prev: DomNode): DomNode;
  addEventListener(type: string, listener: (event: DomEvent) => void): void;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
  setPointerCapture?(id: number): void;
  releasePointerCapture?(id: number): void;
  __dmHandlers?: Record<string, ((event: DomEvent) => void) | undefined>;
  __dmTag?: string;
  __dmKey?: string | number;
  __dmCtx?: DomCtx2D | null;
}
interface DomCanvas extends DomElement {
  width: number;
  height: number;
  getContext(kind: "2d"): DomCtx2D | null;
}
interface DomCtx2D {
  save(): void;
  restore(): void;
  scale(x: number, y: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, r: number, start: number, end: number): void;
  closePath(): void;
  fill(): void;
  stroke(): void;
  fillText(text: string, x: number, y: number): void;
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
  font: string;
  textBaseline: string;
}
interface DomDocument {
  title: string;
  activeElement: DomElement | null;
  createElement(tag: string): DomElement;
  createTextNode(text: string): DomNode;
  getElementById(id: string): DomElement | null;
}
interface DomWindow {
  document: DomDocument;
  devicePixelRatio?: number;
  matchMedia?(query: string): { matches: boolean; addEventListener?(type: string, fn: () => void): void; removeEventListener?(type: string, fn: () => void): void };
  localStorage?: { getItem(key: string): string | null; setItem(key: string, value: string): void };
  requestAnimationFrame(fn: () => void): number;
  cancelAnimationFrame(id: number): void;
  __doomed?: {
    map(): string;
    state(): Snapshot;
    engine: Engine;
  };
}

export interface WebMountOptions {
  root: DomElement;
  design?: Design;
  server?: string;
  storageKey?: string;
}

const hex = (rgb: number): string => `#${(rgb & 0xffffff).toString(16).padStart(6, "0")}`;

function tokenVars(look: Look): string {
  return [
    `  --bg: ${hex(look.color.background)};`,
    `  --surface: ${hex(look.color.surface)};`,
    `  --control: ${hex(look.color.control)};`,
    `  --border: ${hex(look.color.border)};`,
    `  --text: ${hex(look.color.text)};`,
    `  --muted: ${hex(look.color.muted)};`,
    `  --accent: ${hex(look.color.accent)};`,
    `  --on-accent: ${hex(look.color.onAccent)};`,
    `  --danger: ${hex(look.color.danger)};`,
    `  --success: ${hex(look.color.success)};`,
    `  --tint-accent: ${hex(mix(look.color.surface, look.color.accent, 0.12))};`,
    `  --tint-danger: ${hex(mix(look.color.surface, look.color.danger, 0.12))};`,
    `  --tint-success: ${hex(mix(look.color.surface, look.color.success, 0.12))};`,
    `  --space-xs: ${look.space.xs}px;`,
    `  --space-sm: ${look.space.sm}px;`,
    `  --space-md: ${look.space.md}px;`,
    `  --space-lg: ${look.space.lg}px;`,
    `  --page: ${look.page}px;`,
    `  --text-sm: ${look.textSize.sm}px;`,
    `  --text-md: ${look.textSize.md}px;`,
    `  --text-lg: ${look.textSize.lg}px;`,
    `  --text-xl: ${look.textSize.xl}px;`,
    `  --radius-sm: ${look.radius.sm}px;`,
    `  --radius-md: ${look.radius.md}px;`,
    `  --motion-fast: ${look.motion.fast}ms;`,
    `  --motion-slow: ${look.motion.slow}ms;`,
  ].join("\n");
}

/** Generates the standalone token-only stylesheet for a Doomed web build. */
export function designCss(design?: Design): string {
  const light = lookOf(design, false);
  const dark = lookOf(design, true);
  const mode = design?.theme ?? "system";
  const vars =
    mode === "dark"
      ? `:root {\n  color-scheme: dark;\n${tokenVars(dark)}\n}`
      : mode === "light"
        ? `:root {\n  color-scheme: light;\n${tokenVars(light)}\n}`
        : `:root {\n  color-scheme: light dark;\n${tokenVars(light)}\n}\n@media (prefers-color-scheme: dark) {\n  :root {\n${tokenVars(dark)}\n  }\n}`;

  return `${vars}

*, *::before, *::after { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: var(--bg);
  color: var(--text);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  font-size: var(--text-md);
  line-height: 1.45;
  -webkit-font-smoothing: antialiased;
}
#app {
  padding: var(--page);
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  min-height: 100vh;
}
.dm-stack { display: flex; flex-direction: column; min-width: 0; }
.dm-stack.dm-row { flex-direction: row; flex-wrap: wrap; align-items: center; }
.dm-gap-xs { gap: var(--space-xs); }
.dm-gap-sm { gap: var(--space-sm); }
.dm-gap-md { gap: var(--space-md); }
.dm-gap-lg { gap: var(--space-lg); }
.dm-align-start { align-items: flex-start; }
.dm-align-center { align-items: center; }
.dm-align-end { align-items: flex-end; }
.dm-divided > * + * { border-top: 1px solid var(--border); padding-top: var(--space-sm); }
.dm-end-first { margin-left: auto; }
.dm-surface {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  padding: var(--space-md);
  border-radius: var(--radius-md);
  background: var(--surface);
  border: 1px solid var(--border);
}
.dm-surface.dm-accent { background: var(--tint-accent); border-color: var(--accent); }
.dm-surface.dm-danger { background: var(--tint-danger); border-color: var(--danger); }
.dm-surface.dm-success { background: var(--tint-success); border-color: var(--success); }
.dm-divider { width: 100%; height: 1px; border: 0; margin: 0; background: var(--border); }
.dm-text { margin: 0; overflow-wrap: anywhere; }
.dm-size-sm { font-size: var(--text-sm); }
.dm-size-md { font-size: var(--text-md); }
.dm-size-lg { font-size: var(--text-lg); line-height: 1.25; }
.dm-size-xl { font-size: var(--text-xl); line-height: 1.25; }
.dm-heading { font-weight: 700; }
.dm-color-muted { color: var(--muted); }
.dm-color-danger { color: var(--danger); }
.dm-color-success { color: var(--success); }
.dm-btn {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-xs);
  align-self: flex-start;
  padding: 7px 13px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--control);
  color: var(--text);
  font: inherit;
  cursor: pointer;
  transition: opacity var(--motion-fast) ease, background var(--motion-fast) ease, border-color var(--motion-fast) ease;
}
.dm-btn:hover:not(:disabled) { filter: brightness(0.96); }
.dm-btn:active:not(:disabled) { filter: brightness(0.92); }
.dm-btn:focus-visible, .dm-input:focus-visible, .dm-option:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.dm-btn.dm-selected { background: var(--tint-accent); border-color: var(--accent); color: var(--accent); }
.dm-btn.dm-color-accent { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
.dm-btn.dm-color-danger { background: var(--tint-danger); border-color: var(--danger); color: var(--danger); }
.dm-btn.dm-color-success { background: var(--tint-success); border-color: var(--success); color: var(--success); }
.dm-btn:disabled, .dm-input:disabled, .dm-option:disabled { opacity: 0.45; cursor: not-allowed; }
.dm-input {
  width: 220px;
  max-width: 100%;
  padding: 7px 13px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--control);
  color: var(--text);
  font: inherit;
}
.dm-choice {
  display: inline-flex;
  flex-wrap: wrap;
  align-self: flex-start;
  padding: 2px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--control);
  gap: 2px;
}
.dm-option {
  padding: 5px 11px;
  border-radius: calc(var(--radius-sm) - 1px);
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  cursor: pointer;
}
.dm-option[aria-checked="true"] { background: var(--surface); color: var(--accent); font-weight: 600; box-shadow: 0 0 0 1px var(--border); }
.dm-canvas { display: block; border-radius: var(--radius-sm); touch-action: none; }
`;
}

function inkHex(look: Look, ink: Ink | undefined): string {
  return hex(look.color[ink ?? "text"]);
}

function paintCanvas(canvas: DomCanvas, element: Element, look: Look, dpr: number): void {
  const { width, height, shapes } = element.props as { width: number; height: number; shapes: readonly Drawing[] };
  const targetW = Math.max(1, Math.round(width * dpr));
  const targetH = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const ctx = (canvas.__dmCtx ??= canvas.getContext("2d"));
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, width, height);
  const palette = INKS.map((name) => hex(look.color[name]));

  for (const drawing of shapes) {
    if (isPackedBatch(drawing)) {
      const { floats, uints, count, stride } = drawing.view();
      if (drawing.kind === "rects") {
        let lastColor = -1;
        for (let i = 0; i < count; i++) {
          const o = i * stride;
          const colorIdx = uints[o + 4]!;
          if (colorIdx !== lastColor) {
            ctx.fillStyle = palette[colorIdx] ?? palette[0]!;
            lastColor = colorIdx;
          }
          ctx.fillRect(floats[o]!, floats[o + 1]!, floats[o + 2]!, floats[o + 3]!);
        }
      } else if (drawing.kind === "circles") {
        let lastColor = -1;
        for (let i = 0; i < count; i++) {
          const o = i * stride;
          const colorIdx = uints[o + 3]!;
          if (colorIdx !== lastColor) {
            ctx.fillStyle = palette[colorIdx] ?? palette[0]!;
            lastColor = colorIdx;
          }
          ctx.beginPath();
          ctx.arc(floats[o]!, floats[o + 1]!, floats[o + 2]!, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.lineCap = "round";
        for (let i = 0; i < count; i++) {
          const o = i * stride;
          ctx.strokeStyle = palette[uints[o + 5]!] ?? palette[0]!;
          ctx.lineWidth = floats[o + 4]!;
          ctx.beginPath();
          ctx.moveTo(floats[o]!, floats[o + 1]!);
          ctx.lineTo(floats[o + 2]!, floats[o + 3]!);
          ctx.stroke();
        }
      }
      continue;
    }
    if ("text" in drawing) {
      const size = look.textSize[drawing.size ?? "md"];
      ctx.fillStyle = inkHex(look, drawing.color);
      ctx.font = `${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
      ctx.textBaseline = "top";
      ctx.fillText(drawing.text, drawing.x, drawing.y);
      continue;
    }
    const { points, stroke = 2, color, fill } = drawing;
    if (points.length < 2) continue;
    ctx.beginPath();
    ctx.moveTo(points[0]!, points[1]!);
    for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i]!, points[i + 1]!);
    if (fill) {
      ctx.closePath();
      ctx.fillStyle = inkHex(look, fill);
      ctx.fill();
    }
    if (stroke > 0) {
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = stroke;
      ctx.strokeStyle = inkHex(look, color);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function setHandler(el: DomElement, event: string, fn: ((e: DomEvent) => void) | undefined): void {
  if (!el.__dmHandlers) el.__dmHandlers = {};
  if (!(event in el.__dmHandlers)) {
    el.addEventListener(event, (e) => el.__dmHandlers?.[event]?.(e));
  }
  el.__dmHandlers[event] = fn;
}

function tagFor(element: Element): string {
  switch (element.type) {
    case "text":
      return "span";
    case "Text":
      if (element.props.role === "heading") return element.props.size === "sm" || element.props.size === "md" ? "h2" : "h1";
      return "p";
    case "Divider":
      return "hr";
    case "Press":
      return "button";
    case "Input":
      return "input";
    case "Choice":
      return "div";
    case "Canvas":
      return "canvas";
    case "Surface":
      return element.props.label ? "section" : "div";
    default:
      return element.props.label ? "section" : "div";
  }
}

function syncElement(doc: DomDocument, node: DomElement, element: Element, look: Look, dpr: number, pushEnd: boolean): void {
  const { type, props } = element;
  switch (type) {
    case "text":
      node.className = pushEnd ? "dm-end-first" : "";
      if (node.textContent !== props.value) node.textContent = props.value;
      return;
    case "Divider":
      node.className = "dm-divider";
      node.setAttribute("aria-hidden", "true");
      return;
    case "Text": {
      const classes = ["dm-text", `dm-size-${props.size ?? "md"}`];
      if (props.role === "heading") classes.push("dm-heading");
      if (props.color && props.color !== "text") classes.push(`dm-color-${props.color}`);
      if (pushEnd) classes.push("dm-end-first");
      node.className = classes.join(" ");
      if (props.role === "status") {
        node.setAttribute("role", "status");
        node.setAttribute("aria-live", "polite");
      } else if (props.role === "alert") {
        node.setAttribute("role", "alert");
        node.setAttribute("aria-live", "assertive");
      } else {
        node.removeAttribute("role");
        node.removeAttribute("aria-live");
      }
      const content = textOf(element);
      if (node.textContent !== content) node.textContent = content;
      return;
    }
    case "Press": {
      const classes = ["dm-btn"];
      if (props.selected) classes.push("dm-selected");
      if (props.color) classes.push(`dm-color-${props.color}`);
      if (pushEnd) classes.push("dm-end-first");
      node.className = classes.join(" ");
      node.setAttribute("type", "button");
      node.setAttribute("aria-label", props.label);
      if (props.selected !== undefined) node.setAttribute("aria-pressed", String(Boolean(props.selected)));
      else node.removeAttribute("aria-pressed");
      node.disabled = Boolean(props.disabled);
      setHandler(node, "click", () => {
        if (!props.disabled) props.onPress();
      });
      if (props.children.length === 0) {
        if (node.childNodes.length !== 1 || node.firstChild?.nodeType !== 3 || node.textContent !== props.label) {
          node.textContent = props.label;
        }
      } else {
        patchChildren(doc, node, props.children, look, dpr, -1);
      }
      return;
    }
    case "Input": {
      node.className = pushEnd ? "dm-input dm-end-first" : "dm-input";
      node.setAttribute("type", "text");
      node.setAttribute("aria-label", props.label);
      node.disabled = Boolean(props.disabled);
      const nextVal = String(props.value ?? "");
      if (node.value !== nextVal) node.value = nextVal;
      setHandler(node, "input", (e) => props.onChange(String(e.target?.value ?? "")));
      setHandler(node, "keydown", (e) => {
        if (e.key === "Enter") props.onSubmit?.();
      });
      return;
    }
    case "Choice": {
      node.className = pushEnd ? "dm-choice dm-end-first" : "dm-choice";
      node.setAttribute("role", "radiogroup");
      node.setAttribute("aria-label", props.label);
      const opts = optionsOf(element);
      while (node.children.length > opts.length) node.removeChild(node.children[node.children.length - 1]!);
      for (let i = 0; i < opts.length; i++) {
        const opt = opts[i]!;
        let btn = node.children[i];
        if (!btn) {
          btn = doc.createElement("button");
          node.appendChild(btn);
        }
        btn.className = "dm-option";
        btn.setAttribute("type", "button");
        btn.setAttribute("role", "radio");
        btn.setAttribute("aria-checked", String(opt.value === props.value));
        btn.disabled = Boolean(props.disabled);
        if (btn.textContent !== opt.label) btn.textContent = opt.label;
        setHandler(btn, "click", () => {
          if (!props.disabled && opt.value !== props.value) props.onChange(opt.value);
        });
      }
      return;
    }
    case "Canvas": {
      node.className = pushEnd ? "dm-canvas dm-end-first" : "dm-canvas";
      node.setAttribute("role", "img");
      node.setAttribute("aria-label", props.label);
      let drawing = false;
      const pointOf = (e: DomEvent): Point => {
        const rect = node.getBoundingClientRect();
        return {
          x: Math.max(0, Math.min(props.width, (e.clientX ?? 0) - rect.left)),
          y: Math.max(0, Math.min(props.height, (e.clientY ?? 0) - rect.top)),
        };
      };
      setHandler(node, "pointerdown", (e) => {
        if (props.disabled) return;
        drawing = true;
        if (e.pointerId !== undefined) node.setPointerCapture?.(e.pointerId);
        props.onStart?.(pointOf(e));
      });
      setHandler(node, "pointermove", (e) => {
        if (!drawing || props.disabled) return;
        props.onMove?.(pointOf(e));
      });
      setHandler(node, "pointerup", (e) => {
        drawing = false;
        if (e.pointerId !== undefined) node.releasePointerCapture?.(e.pointerId);
      });
      paintCanvas(node as DomCanvas, element, look, dpr);
      return;
    }
    case "Surface": {
      const classes = ["dm-surface"];
      if (props.color && props.color !== "surface") classes.push(`dm-${props.color}`);
      if (pushEnd) classes.push("dm-end-first");
      node.className = classes.join(" ");
      if (props.label) node.setAttribute("aria-label", props.label);
      else node.removeAttribute("aria-label");
      patchChildren(doc, node, props.children, look, dpr, -1);
      return;
    }
    default: {
      const isRow = props.direction === "row";
      const classes = ["dm-stack", `dm-gap-${props.gap ?? "sm"}`];
      if (isRow) classes.push("dm-row");
      if (props.align) classes.push(`dm-align-${props.align}`);
      if (!isRow && props.divided) classes.push("dm-divided");
      if (pushEnd) classes.push("dm-end-first");
      node.className = classes.join(" ");
      if (props.label) node.setAttribute("aria-label", props.label);
      else node.removeAttribute("aria-label");
      const endStart = isRow
        ? props.endCount > 0
          ? props.children.length - props.endCount
          : props.spread && props.children.length > 1
            ? 1
            : -1
        : -1;
      patchChildren(doc, node, props.children, look, dpr, endStart);
    }
  }
}

function patchChildren(doc: DomDocument, parent: DomElement, elements: Element[], look: Look, dpr: number, endStart: number): void {
  const existing = parent.children;
  for (let i = 0; i < elements.length; i++) {
    const element = elements[i]!;
    const tag = tagFor(element);
    let child = existing[i];
    if (!child || child.__dmTag !== tag) {
      const fresh = doc.createElement(tag);
      fresh.__dmTag = tag;
      if (child) parent.replaceChild(fresh, child);
      else parent.appendChild(fresh);
      child = fresh;
    }
    syncElement(doc, child, element, look, dpr, i === endStart);
  }
  while (parent.children.length > elements.length) {
    parent.removeChild(parent.children[parent.children.length - 1]!);
  }
}

/** Mounts a declarative Doomed `app(...)` into a browser DOM root element. */
export function mountWebApp(definition: App, options: WebMountOptions): () => void {
  const win = globalThis as unknown as DomWindow;
  const doc = win.document;
  const storageKey = options.storageKey ? `doomed:${options.storageKey}` : undefined;

  let restored: Snapshot | undefined;
  if (storageKey && win.localStorage) {
    try {
      const raw = win.localStorage.getItem(storageKey);
      if (raw) restored = JSON.parse(raw) as Snapshot;
    } catch {
      // Ignore corrupt or unavailable browser storage.
    }
  }

  const engine = new Engine(definition, restored, false, false);
  const media = win.matchMedia?.("(prefers-color-scheme: dark)");
  let look = lookOf(options.design, Boolean(media?.matches));
  let elements: Element[] = [];
  let renderQueued = false;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let rafId: number | undefined;
  const intervals = new Map<string, { every: number; timer: ReturnType<typeof setInterval> }>();
  let frameTimers: string[] = [];
  let disposed = false;

  const act = (name: string, input: any) => void apply({ type: "action", name, input, by: "person" });

  function scheduleSave(): void {
    if (!storageKey || !win.localStorage || saveTimer !== undefined) return;
    saveTimer = setTimeout(() => {
      saveTimer = undefined;
      try {
        win.localStorage?.setItem(storageKey, JSON.stringify(engine.saved()));
      } catch {
        // Ignore storage quota errors.
      }
    }, 150);
  }

  function renderNow(): void {
    renderQueued = false;
    if (disposed) return;
    elements = engine.render(act);
    const dpr = Math.max(1, win.devicePixelRatio ?? 1);
    patchChildren(doc, options.root, elements, look, dpr, -1);
    doc.title = definition.title;
  }

  function scheduleRender(): void {
    if (renderQueued || disposed) return;
    renderQueued = true;
    queueMicrotask(renderNow);
  }

  async function send(pending: Pending): Promise<void> {
    const base = options.server ?? "";
    const req = pending.request;
    try {
      const isPost = "post" in req;
      const url = isPost ? `${base}${req.post}` : `${base}${req.get}${queryText(req)}`;
      const response = await fetch(url, {
        method: isPost ? "POST" : "GET",
        headers: isPost ? { "content-type": "application/json" } : undefined,
        body: isPost && req.body !== undefined ? JSON.stringify(req.body) : undefined,
      });
      if (!response.ok) {
        apply({ type: "reply", id: pending.id, ok: false, error: `HTTP ${response.status} ${response.statusText}` });
        return;
      }
      const text = await response.text();
      const value = text ? JSON.parse(text) : null;
      apply({ type: "reply", id: pending.id, ok: true, value });
    } catch (error) {
      apply({ type: "reply", id: pending.id, ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  }

  function stepFrame(): void {
    rafId = undefined;
    if (disposed || frameTimers.length === 0) return;
    for (const name of [...frameTimers]) apply({ type: "timer", name });
    renderNow();
    if (frameTimers.length > 0 && !disposed) rafId = win.requestAnimationFrame(stepFrame);
  }

  function updateTimers(): void {
    const all = engine.timers();
    const nextIntervals = new Map<string, { name: string; every: number }>();
    const frames: string[] = [];
    for (const timer of all) {
      if (timer.every === "frame") frames.push(timer.name);
      else nextIntervals.set(timer.key, { name: timer.name, every: timer.every });
    }
    for (const [key, { every, timer }] of intervals) {
      if (nextIntervals.get(key)?.every === every) continue;
      clearInterval(timer);
      intervals.delete(key);
    }
    for (const [key, { name, every }] of nextIntervals) {
      if (!intervals.has(key)) intervals.set(key, { every, timer: setInterval(() => apply({ type: "timer", name }), every) });
    }
    frameTimers = frames;
    if (frames.length > 0 && rafId === undefined) rafId = win.requestAnimationFrame(stepFrame);
    if (frames.length === 0 && rafId !== undefined) {
      win.cancelAnimationFrame(rafId);
      rafId = undefined;
    }
  }

  function apply(entry: EntryInput): Outcome {
    const complete: Entry = { ...entry, at: Date.now(), seed: Math.floor(Math.random() * 2 ** 31) } as Entry;
    const outcome = engine.apply(complete);
    for (const check of outcome.failedChecks) console.error(`Check failed after ${outcome.label}: ${check}`);
    if (outcome.error) console.error(`${outcome.label}: ${outcome.error}`);
    for (const started of outcome.started) void send(started);
    updateTimers();
    scheduleRender();
    scheduleSave();
    return outcome;
  }

  const onTheme = () => {
    look = lookOf(options.design, Boolean(media?.matches));
    scheduleRender();
  };
  media?.addEventListener?.("change", onTheme);

  win.__doomed = {
    map: () => toMarkdown(engine, elements),
    state: () => engine.snapshot(),
    engine,
  };

  renderNow();
  engine.unanswered.forEach(apply);
  for (const pending of engine.pending) void send(pending);
  updateTimers();

  return () => {
    disposed = true;
    media?.removeEventListener?.("change", onTheme);
    if (rafId !== undefined) win.cancelAnimationFrame(rafId);
    if (saveTimer !== undefined) clearTimeout(saveTimer);
    for (const { timer } of intervals.values()) clearInterval(timer);
    intervals.clear();
  };
}
