// Zero-dependency browser runtime for Doomed apps.
// Maps Doomed's semantic UI primitives & design tokens to accessible HTML/ARIA + Retina HTML5 Canvas,
// with IndexedDB durable sync, BroadcastChannel multi-tab leadership, WS/SSE SyncTransport,
// and GPU-composited 120 FPS live multiplayer cursors.
import type { SyncConfig } from "@doomed/protocol/config";
import type { SyncEvent } from "@doomed/window/messages";
import type { CursorPoint } from "@doomed/protocol/sync";
import type { SyncStorage } from "@doomed/sync/storage";
import { IdbSyncStorage, WebAuthStorage, WebTabCoordinator, type TabMessage } from "@doomed/sync/storage/idb";
import { SyncTransport } from "@doomed/sync/transport";
import { createAgent, registerWebMcpTools, type AgentStep, type DoomedAgent } from "@doomed/ui/inspect/agent-bridge";
import { BENTO_COLUMNS, BENTO_MIN_COLUMN, columnsThatFit, packBento } from "@doomed/ui/bento";
import { CursorOverlay } from "@doomed/ui/motion/cursors";
import { Engine, normalizeShortcut, type Entry, type Outcome, type Snapshot } from "@doomed/ui/engine";
import { Backdrop } from "@doomed/ui/backdrop";
import { INKS, isPackedBatch, type App, type CanvasColor, type DragEvent, type Drawing, type Element, type Gap, type Gradient, type Ink, type Padding, type Point, type SidePadding } from "@doomed/ui/feature";
import { sameValue } from "@doomed/ui/reuse";
import { SidebarFold } from "@doomed/ui/fold";
import { ICON_DATA, type IconName } from "@doomed/ui/kit/icons";
import { toMarkdown } from "@doomed/ui/inspect";
import { canvasScale, computeAnchoredPosition } from "@doomed/ui/kit/positioning";
import type { RouterFeature } from "@doomed/ui/router";
import { findControl, optionsOf, runsOf, type TextRun, textOf } from "@doomed/ui/screen";
import { choosesOnArrow, moveInGroup, overlayFocus, overlayKey } from "@doomed/ui/focus";
import { isPart, partAt, placeOf } from "@doomed/ui/parts";
import type { ChosenFile, FileChoice } from "@doomed/window";
import { zoomOf } from "@doomed/window/scroll";
import { alongAxis, createVelocityTracker, type VelocityTracker } from "@doomed/ui/motion/gesture";
import { isSafeUrl } from "@doomed/ui/surface";
import { createGlide, type Glide } from "./glide";
import { type AudioNode, followSound, pauseWhenHidden, type SoundProps } from "./sound";
import { codeColorNames, colorOf, isColorToken, isOwnColor, isPaletteToken, lookOf, ownColorNames, ownColorOf, paletteNameOf, scopedLook, type Colors, type ColorToken, type Design, type GlassTone, type Look, type PaletteToken, unmix } from "@doomed/protocol/tokens";

type EntryInput = Entry extends infer T ? (T extends Entry ? Omit<T, "at" | "seed"> : never) : never;

// Minimal structural DOM interfaces so this module typechecks cleanly under `"lib": ["esnext"]`
// without polluting global `Element` or `Node` types across the native runtime.
interface DomNode {
  nodeType: number;
  textContent: string | null;
  parentNode: DomNode | null;
}
/** What someone drags over the page. */
interface DataFiles {
  types: readonly string[];
  dropEffect: string;
  files: ArrayLike<ChosenFile>;
  items?: ArrayLike<{ webkitGetAsEntry?(): { isDirectory: boolean } | null }>;
}
interface DomEvent {
  target: any;
  relatedTarget?: any;
  dataTransfer?: DataFiles | null;
  key?: string;
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  repeat?: boolean;
  clientX?: number;
  clientY?: number;
  buttons?: number;
  deltaX?: number;
  deltaY?: number;
  deltaMode?: number;
  pointerId?: number;
  button?: number;
  /** An element takes the files that are held over it. */
  __dmTakesFiles?: boolean;
  /** The dragged element's own listener had it already. */
  __dmSeen?: boolean;
  preventDefault?(): void;
  stopPropagation?(): void;
}
type DomStyle = { [key: string]: string } & { setProperty?(name: string, value: string): void };
interface DragState {
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  slop: number;
  active: boolean;
  pointerId?: number;
  shift: boolean;
  mod: boolean;
  alt: boolean;
  velocity: VelocityTracker;
  /** Where the page had the element when the drag started. */
  from?: { x: number; y: number };
  stopListening?(): void;
}
interface DomElement extends DomNode {
  tagName: string;
  className: string;
  style: DomStyle;
  disabled?: boolean;
  value?: string;
  type?: string;
  scrollTop?: number;
  scrollLeft?: number;
  scrollWidth?: number;
  scrollHeight?: number;
  clientWidth?: number;
  clientHeight?: number;
  /** How wide the left border is. */
  clientLeft?: number;
  isConnected?: boolean;
  focus?(options?: { preventScroll?: boolean }): void;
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
  matches?(selector: string): boolean;
  showPopover?(): void;
  hidePopover?(): void;
  addEventListener(type: string, listener: (event: DomEvent) => void): void;
  removeEventListener?(type: string, listener: (event: DomEvent) => void): void;
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
  setPointerCapture?(id: number): void;
  releasePointerCapture?(id: number): void;
  contains?(other: DomElement | null): boolean;
  click?(): void;
  /** What someone chose, for an input of files. */
  files?: ArrayLike<ChosenFile> | null;
  __dmFilesOver?: boolean;
  __dmHandlers?: Record<string, ((event: DomEvent) => void) | undefined>;
  __dmKind?: string;
  __dmKey?: string | number;
  __dmDrawing?: boolean;
  __dmDrag?: DragState;
  __dmCancelDrag?(): void;
  /** Puts what is dragged under the pointer again after the page changed. */
  __dmFollow?(): void;
  __dmGlides?: boolean;
  /** What the app shows with this. */
  __dmElement?: Element;
  __dmIsPart?: boolean;
  /** The size that `onSize` got last. */
  __dmRoom?: { width: number; height: number };
  /** The `active` of a `roving` group. */
  __dmActive?: string | null;
  /** What had the focus when a group chose its Tab stop. */
  __dmStop?: DomElement | null;
  /** Set for a `stickToBottom` list once someone scrolled it. */
  __dmUp?: boolean;
  /** Paints a canvas again, with what it shows now. */
  __dmPaint?: () => void;
  /** The CSS variables that a surface with its own theme, or with glass, has on itself. */
  __dmVars?: Map<string, string>;
  /** Its height is known to what it's docked over. */
  __dmIsDock?: boolean;
  __dmScroll?: { value?: number; told: number[] };
  __dmDragEnd?: (event: DragEvent & { cancelled: boolean }) => void;
  __dmSuppressClick?: boolean;
  /** What the page last showed here. */
  __dmShown?: { element: Element; look: Look; dpr: number; endClass: "" | "dm-end-first" | "dm-end-col"; pageWidth: number | undefined };
  __dmBento?: { observer?: DomResizeObserver; place(): void };
  __dmBackdrop?: DomBackdrop;
}
interface DomBackdrop {
  canvas: DomCanvas;
  isVisible: boolean;
  observers: { disconnect(): void }[];
  /** The size it was drawn for. */
  width?: number;
  height?: number;
  /** What it shows. */
  drawn?: { drawings: readonly Drawing[]; look: Look; scale: number };
  /** Draws it with what the last render gave. */
  paint?(onlyResized?: boolean): void;
}
interface DomResizeObserver {
  observe(node: DomElement): void;
  disconnect(): void;
}
declare const IntersectionObserver:
  | { new (seen: (entries: { isIntersecting: boolean }[]) => void): { observe(node: DomElement): void; disconnect(): void } }
  | undefined;
declare const getComputedStyle: (node: DomElement) => { paddingBottom: string };
declare const ResizeObserver: { new (changed: (entries: { target: DomElement }[]) => void): DomResizeObserver } | undefined;
interface DomCanvas extends DomElement {
  width: number;
  height: number;
  getContext?(kind: "2d"): DomCtx2D | null;
}
interface DomGradient {
  addColorStop(at: number, color: string): void;
}
interface DomCtx2D {
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): DomGradient;
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): DomGradient;
  save(): void;
  restore(): void;
  scale(x: number, y: number): void;
  translate(x: number, y: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, r: number, start: number, end: number): void;
  arcTo(x1: number, y1: number, x2: number, y2: number, r: number): void;
  closePath(): void;
  fill(): void;
  stroke(): void;
  fillText(text: string, x: number, y: number): void;
  fillStyle: string | DomGradient;
  strokeStyle: string;
  lineWidth: number;
  lineCap: string;
  lineJoin: string;
  font: string;
  measureText?(text: string): { fontBoundingBoxAscent?: number };
  textAlign: string;
  globalAlpha: number;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetY: number;
}
interface DomDocument {
  documentElement?: DomElement;
  title: string;
  activeElement: DomElement | null;
  body?: DomElement | null;
  fonts?: { addEventListener(type: string, handler: () => void): void; removeEventListener(type: string, handler: () => void): void };
  createElement(tag: string): DomElement;
  createTextNode(text: string): DomNode;
  getElementById(id: string): DomElement | null;
  elementsFromPoint?(x: number, y: number): DomElement[];
  querySelectorAll?(selector: string): Iterable<DomElement>;
  /** All apps in a page share it. */
  __dmGlide?: Glide;
  __dmDragged?: DomElement;
}
interface DomWindow {
  document: DomDocument;
  location?: { pathname: string; search: string };
  history?: { pushState(state: any, title: string, url: string): void; replaceState(state: any, title: string, url: string): void };
  devicePixelRatio?: number;
  innerWidth?: number;
  innerHeight?: number;
  scrollX?: number;
  scrollY?: number;
  matchMedia?(query: string): { matches: boolean; addEventListener?(type: string, fn: () => void): void; removeEventListener?(type: string, fn: () => void): void };
  localStorage?: { getItem(key: string): string | null; setItem(key: string, value: string): void };
  addEventListener?(type: string, fn: (e?: any) => void, capture?: boolean): void;
  removeEventListener?(type: string, fn: (e?: any) => void, capture?: boolean): void;
  requestAnimationFrame(fn: () => void): number;
  cancelAnimationFrame(id: number): void;
  __doomed?: {
    map(): string;
    state(): Snapshot;
    hotSwap(nextDefinition: App<any>, nextDesign?: Design): void;
    engine: Engine;
    agent?: DoomedAgent;
  };
}

export interface WebAppHandle {
  (): void;
  /** Replaces the mounted app definition (and optional design tokens) while preserving state, sync store, and DOM focus. */
  update(nextDefinition: App<any>, nextDesign?: Design): void;
  /** Returns a plain snapshot of current feature and sync state. */
  state(): Snapshot;
}

export interface WebMountOptions {
  root: DomElement;
  design?: Design;
  server?: string;
  sync?: SyncConfig;
  storageKey?: string;
  /** Optional custom `SyncStorage` (e.g., `new OpfsSqliteSyncStorage(executor)` for >50k-row web apps); defaults to IndexedDB. */
  storage?: SyncStorage;
  /**
   * Registers coarse WebMCP tools (`doomed_snapshot`, `doomed_query`, `doomed_act`) on `document.modelContext` /
   * `navigator.modelContext` when available. Enabled by default (`true`); pass `false` to opt out.
   */
  webMcp?: boolean;
  /** Optional safety policy gate for WebMCP / runtime `agent.act()` calls. */
  agentAllow?: (step: AgentStep) => boolean;
  /**
   * Syncs a mounted `createRouter()` feature with `window.location` and `history.pushState`/`popstate`.
   * Enabled by default (`true`); pass `false` to opt out.
   */
  syncUrl?: boolean;
}

const hex = (rgb: number): string => `#${(rgb & 0xffffff).toString(16).padStart(6, "0")}`;

function tokenVars(look: Look, colorsOnly = false): string {
  const colors = [
    `  --bg: ${hex(look.color.background)};`,
    `  --surface-low: ${hex(look.color.surfaceLow)};`,
    `  --surface: ${hex(look.color.surface)};`,
    `  --surface-high: ${hex(look.color.surfaceHigh)};`,
    `  --control: ${hex(look.color.control)};`,
    `  --border: ${hex(look.color.border)};`,
    `  --border-strong: ${hex(look.color.borderStrong)};`,
    `  --focus-ring: ${hex(look.color.focusRing)};`,
    `  --text: ${hex(look.color.text)};`,
    `  --muted: ${hex(look.color.muted)};`,
    `  --accent: ${hex(look.color.accent)};`,
    `  --on-accent: ${hex(look.color.onAccent)};`,
    `  --info: ${hex(look.color.info)};`,
    `  --warning: ${hex(look.color.warning)};`,
    `  --danger: ${hex(look.color.danger)};`,
    `  --success: ${hex(look.color.success)};`,
    `  --tint-accent: ${hex(look.tint.accent.fill)};`,
    `  --tint-accent-border: ${hex(look.tint.accent.border)};`,
    `  --tint-accent-ink: ${hex(look.tint.accent.ink)};`,
    `  --tint-info: ${hex(look.tint.info.fill)};`,
    `  --tint-info-border: ${hex(look.tint.info.border)};`,
    `  --tint-info-ink: ${hex(look.tint.info.ink)};`,
    `  --tint-warning: ${hex(look.tint.warning.fill)};`,
    `  --tint-warning-border: ${hex(look.tint.warning.border)};`,
    `  --tint-warning-ink: ${hex(look.tint.warning.ink)};`,
    `  --tint-danger: ${hex(look.tint.danger.fill)};`,
    `  --tint-danger-border: ${hex(look.tint.danger.border)};`,
    `  --tint-danger-ink: ${hex(look.tint.danger.ink)};`,
    `  --tint-success: ${hex(look.tint.success.fill)};`,
    `  --tint-success-border: ${hex(look.tint.success.border)};`,
    `  --tint-success-ink: ${hex(look.tint.success.ink)};`,
    ...codeColorNames.map((name) => `  --code-${name}: ${hex(look.code[name])};`),
    `  --contrast: ${hex(look.color.contrast)};`,
    `  --on-contrast: ${hex(look.color.onContrast)};`,
    ...ownColorNames(look.design).flatMap((name) => {
      // Without a value outside a palette that has it, it's only known in there.
      if (!(name in look.color)) return [];
      const { fill, on, ink, tint } = ownColorOf(look, name);
      return [
        `  --own-${name}: ${hex(fill)};`,
        `  --own-${name}-on: ${hex(on)};`,
        `  --own-${name}-tint: ${hex(tint.fill)};`,
        `  --own-${name}-tint-border: ${hex(tint.border)};`,
        `  --own-${name}-ink: ${hex(ink)};`,
      ];
    }),
  ];
  if (colorsOnly) return colors.join("\n");
  const c = look.controls;
  const ctrl = look.design.controls;
  return [
    ...colors,
    `  --space-xs: ${look.space.xs}px;`,
    `  --space-sm: ${look.space.sm}px;`,
    `  --space-md: ${look.space.md}px;`,
    `  --space-lg: ${look.space.lg}px;`,
    `  --space-xl: ${look.space.xl}px;`,
    `  --page: ${look.page}px;`,
    `  --text-xs: ${look.textSize.xs}px;`,
    `  --text-sm: ${look.textSize.sm}px;`,
    `  --text-md: ${look.textSize.md}px;`,
    `  --text-lg: ${look.textSize.lg}px;`,
    `  --text-xl: ${look.textSize.xl}px;`,
    `  --radius-sm: ${look.radius.sm}px;`,
    `  --radius-md: ${look.radius.md}px;`,
    `  --radius-lg: ${look.radius.lg}px;`,
    `  --radius-full: ${look.radius.full}px;`,
    ...(ctrl?.button?.padding !== undefined ? [`  --btn-pad-x: ${c.button.padding.x}px;`, `  --btn-pad-y: ${c.button.padding.y}px;`] : []),
    ...(ctrl?.button?.compactPadding !== undefined ? [`  --btn-compact-pad-x: ${c.button.compactPadding.x}px;`, `  --btn-compact-pad-y: ${c.button.compactPadding.y}px;`] : []),
    ...(ctrl?.button?.radius !== undefined ? [`  --btn-radius: ${c.button.radius}px;`] : []),
    ...(ctrl?.input?.padding !== undefined ? [`  --input-pad-x: ${c.input.padding.x}px;`, `  --input-pad-y: ${c.input.padding.y}px;`] : []),
    ...(ctrl?.input?.width !== undefined ? [`  --input-width: ${c.input.width}px;`] : []),
    ...(ctrl?.input?.radius !== undefined ? [`  --input-radius: ${c.input.radius}px;`] : []),
    ...(ctrl?.choice?.inset !== undefined ? [`  --choice-inset: ${c.choice.inset}px;`] : []),
    ...(ctrl?.choice?.radius !== undefined ? [`  --choice-radius: ${c.choice.radius}px;`] : []),
    ...(ctrl?.choice?.padding !== undefined ? [`  --choice-pad-x: ${c.choice.padding.x}px;`, `  --choice-pad-y: ${c.choice.padding.y}px;`] : []),
    `  --sidebar-width: ${look.layout.sidebar}px;`,
    `  --motion-fast: ${look.motion.fast}ms;`,
    `  --motion-normal: ${look.motion.normal}ms;`,
    `  --motion-slow: ${look.motion.slow}ms;`,
  ].join("\n");
}

/** The see-through color that looks like `solid` on `below`. */
const overlayHex = (below: string, solid: string): string => {
  const { color, alpha } = unmix(Number.parseInt(below.slice(1), 16), Number.parseInt(solid.slice(1), 16));
  return `${hex(color)}${Math.round(alpha * 255).toString(16).padStart(2, "0")}`;
};

const cssColors = (look: Look): [string, string][] => [tokenVars(look, true), ...glassVars(look)].join("\n").split("\n").map((line) => { const [name, value] = line.trim().slice(0, -1).split(": "); return [name!, value!]; });

/** What the app's own fonts are called in CSS. A browser passes over the ones that the app doesn't have. */
const FAMILIES = {
  sans: '"doomed-sans",-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Roboto,Helvetica,Arial,sans-serif',
  mono: '"doomed-mono",ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace',
  serif: '"doomed-serif",Georgia,"Iowan Old Style","New York",ui-serif,serif',
};

/** Without the fonts, which are in the stylesheet, so the page doesn't load them twice. */
export function withoutFonts(design?: Design): Design | undefined {
  if (!design?.fonts) return design;
  const { fonts: _, ...rest } = design;
  return rest;
}

function fontFaces({ fonts = {} }: Design = {}): string {
  return Object.entries(fonts)
    .flatMap(([family, { regular, medium, bold, italic, boldItalic }]) => {
      const face = (src: string | undefined, weight: string, style: string) =>
        src ? [`@font-face { font-family: "doomed-${family}"; font-weight: ${weight}; font-style: ${style}; src: url("${src}"); }`] : [];
      // Without a bold file, bold text keeps the regular one, as in the window.
      return [
        ...face(regular, medium || bold ? "1 500" : "1 1000", "normal"),
        ...face(medium, "501 600", "normal"),
        ...face(bold, medium ? "601 1000" : "501 1000", "normal"),
        ...face(italic, boldItalic ? "1 500" : "1 1000", "italic"),
        ...face(boldItalic, "501 1000", "italic"),
      ];
    })
    .join("\n");
}

/** What floats over the page is glass without saying so. */
const FLOATS = ".dm-popover > .dm-surfaceHigh, .dm-toast > .dm-surfaceHigh, .dm-modal-card > .dm-surfaceHigh";

/** How the glass of each color blurs what is behind it. It is with the colors, because another theme can have other glass. */
const glassVars = (look: Look): string[] =>
  Object.entries(look.glass).flatMap(([tone, { opacity, blur, saturate, contrast, brightness }]) => {
    const colors = [["saturate", saturate], ["contrast", contrast], ["brightness", brightness]].filter(([, by]) => by !== 1).map(([name, by]) => ` ${name}(${by})`);
    return [`  --glass-${tone}: ${opacity * 100}%;`, `  --glass-${tone}-blur: blur(${blur}px)${colors.join("")};`, `  --glass-${tone}-room: ${3 * blur}px;`];
  });
const glassTones = (look: Look): string =>
  Object.keys(look.glass)
    .map((tone) => `.dm-glass-${tone}${tone === "surfaceHigh" ? `, ${FLOATS}` : ""} { --glass: var(--glass-${tone}); --glass-blur: var(--glass-${tone}-blur); --glass-room: var(--glass-${tone}-room); }`)
    .join("\n");

/**
 * The glass is a layer of its own, because a surface with a `backdrop-filter` hides what is behind it from the glass in it.
 * Browsers fade the blur near the edges, so the layer is larger than the surface, and a mask with round corners cuts it.
 * At the sides it's only a little larger, because what is next to a pane can have other colors.
 */
const glassCss = (glass: string) => `@supports (backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)) {
${glass} { position: relative; isolation: isolate; background: none; --glass-corner: var(--radius-md); --glass-line: 1px; --glass-side: 12px; }
${glass}.dm-rad-sm { --glass-corner: var(--radius-sm); }
${glass}.dm-rad-lg { --glass-corner: var(--radius-lg); }
${glass}.dm-border-none { --glass-line: 0px; }
${glass}::after {
  content: "";
  position: absolute;
  z-index: -1;
  inset: calc(-1 * var(--glass-room) - var(--glass-line)) calc(-1 * var(--glass-side) - var(--glass-line));
  padding: var(--glass-room) var(--glass-side);
  background: color-mix(in srgb, var(--glass-color) var(--glass), transparent);
  -webkit-backdrop-filter: var(--glass-blur);
  backdrop-filter: var(--glass-blur);
  pointer-events: none;
  --cut: #000 calc(var(--glass-corner) - 0.5px), #0000 calc(var(--glass-corner) + 0.5px);
  --shape: radial-gradient(circle at 100% 100%, var(--cut)) 0 0 / var(--glass-corner) var(--glass-corner) no-repeat content-box, radial-gradient(circle at 0 100%, var(--cut)) 100% 0 / var(--glass-corner) var(--glass-corner) no-repeat content-box, radial-gradient(circle at 100% 0, var(--cut)) 0 100% / var(--glass-corner) var(--glass-corner) no-repeat content-box, radial-gradient(circle at 0 0, var(--cut)) 100% 100% / var(--glass-corner) var(--glass-corner) no-repeat content-box, linear-gradient(#000 0 0) 50% 0 / calc(100% - 2 * var(--glass-corner)) 100% no-repeat content-box, linear-gradient(#000 0 0) 0 50% / 100% calc(100% - 2 * var(--glass-corner)) no-repeat content-box;
  -webkit-mask: var(--shape);
  mask: var(--shape);
}
${glass}.dm-rad-none { --glass-corner: 0px; }
.dm-stack.dm-row.dm-row-divided > * + .dm-glass:not(.dm-glass-clear, .dm-rad-full) { border-left-color: transparent; }
.dm-stack.dm-row.dm-row-divided > * + .dm-glass:not(.dm-glass-clear, .dm-rad-full)::after { left: calc(-1 * var(--glass-side) - 1px); background-image: linear-gradient(var(--border) 0 0); background-position: var(--glass-side) 0; background-size: 1px 100%; background-repeat: no-repeat; }
${glass}.dm-h-fill.dm-h-fill { overflow: visible; --glass-side: var(--glass-room); }
${glass}:is(.dm-rad-full, .dm-modal-card > *)::after { inset: 0; padding: 0; border-radius: inherit; -webkit-mask: none; mask: none; }
.dm-glass.dm-glass-clear::after { display: none; }
.dm-surface { --glass-color: var(--surface); }
.dm-surfaceLow { --glass-color: var(--surface-low); }
.dm-surfaceHigh { --glass-color: var(--surface-high); }
.dm-control { --glass-color: var(--control-solid); }
}
@media (prefers-reduced-transparency: reduce) {
${glass}::after { background: var(--glass-color); }
}`;

/** The colors that surfaces and controls have on glass. */
const ON_GLASS = /^--(control|border|border-strong|tint-\w+)$/;
const ON_CONTENT_GLASS = /^--(surface-low|control|border|border-strong|tint-\w+)$/;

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
        : `:root {\n  color-scheme: light dark;\n${tokenVars(light)}\n}\n@media (prefers-color-scheme: dark) {\n  :root {\n${tokenVars(dark, true)}\n  }\n}`;

  const paletteCss = (look: Look) =>
    Object.keys(design?.palettes ?? {})
      .map((name) => `.dm-palette-${name} {\n${tokenVars(scopedLook(look, { palette: name }), true)}\n  color: var(--text);\n}`)
      .join("\n");
  const palettes =
    mode === "system" ? `${paletteCss(light)}\n@media (prefers-color-scheme: dark) {\n${paletteCss(dark)}\n}` : paletteCss(mode === "dark" ? dark : light);

  const glass = !design?.glass
    ? ""
    : `:root {\n${glassVars(mode === "dark" ? dark : light).join("\n")}\n}\n${mode === "system" ? `@media (prefers-color-scheme: dark) {\n  :root {\n${glassVars(dark).join("\n")}\n  }\n}\n` : ""}${glassTones(light)}\n${glassCss(design.glass.surfaceHigh ? `:is(.dm-glass, ${FLOATS})` : ".dm-surface.dm-glass")}`;

  const evenPx = (n: number) => Math.max(12, Math.round(n / 2) * 2);
  const textLh = light.controls.lineHeight.text;
  const headingLh = light.controls.lineHeight.heading;
  const lhXs = evenPx(light.textSize.xs * (textLh === 1.45 ? 1.35 : textLh));
  const lhSm = evenPx(light.textSize.sm * (textLh === 1.45 ? 1.4 : textLh));
  const lhMd = evenPx(light.textSize.md * textLh);
  const lhLg = evenPx(light.textSize.lg * (headingLh === 1.25 ? 1.3 : headingLh));
  const lhXl = evenPx(light.textSize.xl * headingLh);
  const fullBleed = design?.page === 0;
  return `${design?.fonts ? `${fontFaces(design)}\n` : ""}${vars}
${design?.palettes ? palettes : ""}

*, *::before, *::after { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: var(--bg);
  color: var(--text);
  font-family: ${FAMILIES.sans};
  font-size: var(--text-md);
  line-height: ${lhMd}px;
  font-optical-sizing: auto;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}
#app {
  padding: var(--page);
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  ${fullBleed ? "height: 100vh; overflow: hidden;" : "min-height: 100vh;"}
}
#app.dm-full-bleed {
  padding: 0;
  height: 100vh;
  overflow: hidden;
}
.dm-stack { display: flex; flex-direction: column; min-width: 0; }
.dm-stack.dm-row { flex-direction: row; flex-wrap: wrap; align-items: center; }
.dm-stack.dm-row.dm-align-start { align-items: flex-start; }
.dm-stack.dm-row.dm-align-end { align-items: flex-end; }
.dm-stack.dm-row.dm-flex-row { flex-wrap: nowrap; align-items: flex-start; }
.dm-stack.dm-row > .dm-btn, .dm-stack.dm-row > .dm-choice, .dm-stack.dm-row > .dm-link, .dm-stack.dm-row > .dm-surface.dm-pad-xs.dm-rad-full { align-self: auto; }
.dm-stack.dm-row.dm-has-end { flex-wrap: nowrap; width: 100%; }
.dm-stack.dm-row.dm-has-end > :first-child { min-width: 0; }
.dm-stack.dm-row.dm-least { align-content: center; }
.dm-stack.dm-row.dm-least.dm-align-start { align-content: flex-start; }
.dm-stack.dm-row.dm-least.dm-align-end { align-content: flex-end; }
.dm-w-fill { width: 100%; min-width: 0; align-self: stretch; }
.dm-stack.dm-row > .dm-w-fill { flex: 1 1 0%; }
.dm-row > .dm-w-fill[style*="--most"] { width: var(--most); }
.dm-h-fill { flex: 1 1 0%; min-height: 0; height: 100%; }
.dm-stack.dm-row > .dm-h-fill { align-self: stretch; height: auto; }
.dm-surface.dm-h-fill > .dm-stack:only-child, .dm-surface.dm-h-fill > .dm-stack:first-child:has(+ .dm-backdrop) { flex: 1 1 0%; min-height: 0; }
.dm-full-bleed .dm-surface.dm-h-fill, .dm-full-bleed .dm-flex-row > .dm-surface.dm-w-fill { overflow-y: auto; }
.dm-w-sidebar, .dm-stack.dm-row > .dm-w-sidebar { flex: 0 0 var(--sidebar-width); width: var(--sidebar-width); }
.dm-gap-none { gap: 0; }
.dm-gap-own { gap: var(--gap); }
.dm-gap-xs { gap: var(--space-xs); }
.dm-gap-sm { gap: var(--space-sm); }
.dm-gap-md { gap: var(--space-md); }
.dm-gap-lg { gap: var(--space-lg); }
.dm-gap-xl { gap: var(--space-xl); }
.dm-justify-center { justify-content: safe center; }
.dm-justify-end { justify-content: safe flex-end; }
.dm-align-start { align-items: flex-start; }
.dm-align-center { align-items: center; }
.dm-row.dm-flex-row.dm-align-center > :not(.dm-h-fill) { align-self: center; }
.dm-row.dm-flex-row.dm-align-end > :not(.dm-h-fill) { align-self: flex-end; }
.dm-align-center > .dm-text { text-align: center; }
.dm-align-center > .dm-btn, .dm-align-center > .dm-choice { align-self: center; }
.dm-align-end { align-items: flex-end; }
.dm-align-end > .dm-btn, .dm-align-end > .dm-choice { align-self: flex-end; }
.dm-stack.dm-row.dm-flex-row.dm-align-center { align-items: center; }
.dm-stack.dm-row.dm-flex-row.dm-align-end { align-items: flex-end; }
.dm-stack:not(.dm-row).dm-align-center > .dm-w-fill { align-self: center; }
.dm-stack:not(.dm-row).dm-align-end > .dm-w-fill { align-self: flex-end; }
/* As much space above a line as below it. */
.dm-divided { --divide: 0px; }
.dm-divided.dm-gap-own { --divide: var(--gap); }
.dm-divided.dm-gap-xs { --divide: var(--space-xs); }
.dm-divided.dm-gap-sm { --divide: var(--space-sm); }
.dm-divided.dm-gap-md { --divide: var(--space-md); }
.dm-divided.dm-gap-lg { --divide: var(--space-lg); }
.dm-divided[class*="dm-gap-"] { gap: calc(2 * var(--divide) + 1px); }
.dm-divided > * + * { position: relative; }
.dm-divided > * + *::before { content: ""; position: absolute; left: 0; right: 0; top: calc(-1px - var(--divide)); height: 1px; background: var(--border); }
.dm-stack.dm-row.dm-row-divided > * + * { border-left: 1px solid var(--border); }
.dm-row.dm-divided > * + *::before { left: calc(-1px - var(--divide)); right: auto; top: 0; bottom: 0; width: 1px; height: auto; }
.dm-indent-sm { padding-left: 16px; }
.dm-indent-md { padding-left: 28px; }
.dm-guide { position: relative; border-left: 1px solid var(--border-strong); margin-left: 16px; padding-left: 12px; }
.dm-surface {
  display: flex;
  flex-direction: column;
  gap: var(--space-sm);
  padding: var(--space-md);
  border-radius: min(var(--radius-md), var(--dm-inner-r, 999px));
  background: var(--surface);
  border: 1px solid var(--border);
  color: var(--text);
}
.dm-surface.dm-pad-none { padding: 0; }
.dm-surface.dm-pad-xs { padding: calc(var(--space-xs) / 2) var(--space-sm); }
.dm-surface.dm-pad-xs.dm-rad-full:not(:has(> .dm-stack > .dm-w-fill)) { align-self: flex-start; width: fit-content; white-space: nowrap; flex-direction: row; align-items: center; flex-shrink: 0; }
.dm-surface.dm-pad-xs.dm-rad-full .dm-text { font-weight: 500; }
.dm-stack:not(.dm-row).dm-align-center > .dm-surface.dm-pad-xs.dm-rad-full { align-self: center; }
.dm-stack:not(.dm-row).dm-align-end > .dm-surface.dm-pad-xs.dm-rad-full { align-self: flex-end; }
.dm-surface.dm-pad-sm { padding: var(--space-sm); }
.dm-surface.dm-pad-lg { padding: var(--space-lg); }
.dm-surface.dm-rad-none { border-radius: 0; }
.dm-surface.dm-rad-sm { border-radius: var(--radius-sm); }
.dm-surface.dm-rad-lg { border-radius: var(--radius-lg); }
.dm-surface.dm-rad-full { border-radius: var(--radius-full); }
.dm-surface.dm-border-none { border: 0; }
.dm-surface.dm-border-strong { border-color: var(--border-strong); }
.dm-shadow-sm { box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08), 0 1px 2px rgba(0, 0, 0, 0.04); }
.dm-shadow-md { box-shadow: 0 4px 14px rgba(0, 0, 0, 0.09), 0 1px 3px rgba(0, 0, 0, 0.05); }
.dm-shadow-lg { box-shadow: 0 12px 32px rgba(0, 0, 0, 0.16), 0 2px 8px rgba(0, 0, 0, 0.08); }
.dm-surface.dm-surfaceLow { background: var(--surface-low); border-color: var(--border); }
.dm-surface.dm-surfaceHigh { background: var(--surface-high); border-color: var(--border-strong); }
.dm-surface.dm-control { background: var(--control); border-color: transparent; }
.dm-surface.dm-contrast { background: var(--contrast); border-color: transparent; color: var(--on-contrast); }
.dm-icon { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
.dm-surface.dm-accent { background: var(--tint-accent); border-color: var(--tint-accent-border); color: var(--tint-accent-ink); }
.dm-surface.dm-info { background: var(--tint-info); border-color: var(--tint-info-border); color: var(--tint-info-ink); }
.dm-surface.dm-warning { background: var(--tint-warning); border-color: var(--tint-warning-border); color: var(--tint-warning-ink); }
.dm-surface.dm-danger { background: var(--tint-danger); border-color: var(--tint-danger-border); color: var(--tint-danger-ink); }
.dm-surface.dm-success { background: var(--tint-success); border-color: var(--tint-success-border); color: var(--tint-success-ink); }
.dm-surface.dm-own, .dm-btn.dm-solid.dm-own, .dm-btn.dm-line.dm-selected.dm-own { background: var(--own); border-color: transparent; color: var(--own-on); }
.dm-text.dm-own, .dm-text .dm-own, .dm-btn.dm-ghost.dm-own, .dm-btn.dm-outline.dm-own { color: var(--own-ink); }
.dm-btn.dm-own, .dm-btn.dm-ghost.dm-selected.dm-own { background: var(--own-tint); border-color: var(--own-tint-border); color: var(--own-ink); }
.dm-btn.dm-ghost.dm-selected.dm-own { border-color: transparent; }
${ownColorNames(design).map((name) => `.dm-own-${name} { --own: var(--own-${name}); --own-on: var(--own-${name}-on); --own-tint: var(--own-${name}-tint); --own-tint-border: var(--own-${name}-tint-border); --own-ink: var(--own-${name}-ink); }`).join("\n")}
${glass}
.dm-docked { position: relative; }
.dm-docked > :nth-last-child(1 of :not(.dm-backdrop)) { position: absolute; z-index: 1; inset: var(--dock-at); }
.dm-divided.dm-docked > :nth-last-child(1 of :not(.dm-backdrop))::before { display: none; }
.dm-docked > .dm-scroll { padding-bottom: var(--dock, 0px); scroll-padding-bottom: var(--dock, 0px); }
.dm-divider { width: 100%; height: 1px; border: 0; margin: 0; background: var(--border); }
.dm-text { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
.dm-prose { max-width: 65ch; }
.dm-size-xs { font-size: var(--text-xs); line-height: ${lhXs}px; }
.dm-size-sm { font-size: var(--text-sm); line-height: ${lhSm}px; }
.dm-size-md { font-size: var(--text-md); line-height: ${lhMd}px; }
.dm-size-lg { font-size: var(--text-lg); line-height: ${lhLg}px; }
.dm-size-xl { font-size: var(--text-xl); line-height: ${lhXl}px; }
.dm-heading, .dm-bold { font-weight: 700; }
.dm-medium { font-weight: 600; }
.dm-regular { font-weight: 400; }
.dm-mono { font-family: ${FAMILIES.mono}; }
.dm-serif { font-family: ${FAMILIES.serif}; }
.dm-italic { font-style: italic; }
.dm-mark { border-radius: 3px; padding: 1px 0; }
.dm-bar { position: relative; }
.dm-bar::before { content: ""; position: absolute; left: -1px; top: calc(.6em - .5lh); width: 2px; height: 1lh; background: var(--bar); }
.dm-line-under { text-decoration: underline; }
.dm-line-through { text-decoration: line-through; }
.dm-text-align-start { text-align: start; }
.dm-text-align-center { text-align: center; }
.dm-text-align-end { text-align: end; }
.dm-truncate { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dm-clamp { display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden; }
.dm-color-muted { color: var(--muted); }
.dm-color-accent { color: var(--tint-accent-ink); }
.dm-color-info { color: var(--tint-info-ink); }
.dm-color-warning { color: var(--tint-warning-ink); }
.dm-color-danger { color: var(--tint-danger-ink); }
.dm-color-success { color: var(--tint-success-ink); }
.dm-color-text { color: var(--text); }
${codeColorNames.map((name) => `.dm-color-${name} { color: var(--code-${name}); }`).join("\n")}
.dm-scroll { overflow-y: auto; min-height: 0; display: flex; flex-direction: column; }
.dm-scroll:not([class*="dm-gap-"]) { gap: var(--space-sm); }
.dm-scroll > * { flex-shrink: 0; }
@property --dm-fade { syntax: "<length>"; inherits: false; initial-value: 0px; }
@keyframes dm-fade { 0%, 95% { --dm-fade: 28px; } 100% { --dm-fade: 0px; } }
.dm-scroll.dm-strip { flex-direction: row; align-items: center; min-width: 0; max-width: 100%; overflow: auto hidden; scrollbar-width: none; mask-image: linear-gradient(to right, #000 calc(100% - var(--dm-fade)), transparent); animation: dm-fade linear both; animation-timeline: scroll(self inline); }
.dm-scroll.dm-strip.dm-h-fill { align-items: flex-start; }
.dm-strip > .dm-h-fill { flex: 0 0 auto; align-self: stretch; height: auto; }
.dm-scroll.dm-virtual { position: relative; gap: 0; }
.dm-scroll.dm-virtual::before { content: ""; flex: none; height: var(--content-offset); }
.dm-scroll.dm-virtual::after { content: ""; position: absolute; top: 0; left: 0; width: 1px; height: var(--content-height); pointer-events: none; }
.dm-grid { display: grid; width: 100%; min-width: 0; }
.dm-image { display: block; flex-shrink: 0; }
.dm-image.dm-rad-sm { border-radius: var(--radius-sm); }
.dm-image.dm-rad-md { border-radius: var(--radius-md); }
.dm-image.dm-rad-lg { border-radius: var(--radius-lg); }
.dm-image.dm-rad-full { border-radius: var(--radius-full); }
.dm-link { color: var(--accent); text-decoration: underline; cursor: pointer; align-self: flex-start; }
.dm-link:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; border-radius: 2px; }
.dm-overlay { all: unset; }
.dm-overlay.dm-modal {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: max(16px, var(--page));
  background: rgba(0, 0, 0, 0.45);
}
.dm-overlay.dm-modal.dm-side-right { justify-content: flex-end; align-items: stretch; padding: 0; }
.dm-overlay.dm-modal.dm-side-left { justify-content: flex-start; align-items: stretch; padding: 0; }
.dm-overlay.dm-modal.dm-side-bottom { align-items: flex-end; justify-content: stretch; padding: 0; }
.dm-modal-card { width: min(480px, 100%); max-height: 90vh; overflow-y: auto; }
.dm-side-right > .dm-modal-card, .dm-side-left > .dm-modal-card { width: min(380px, 90vw); height: 100dvh; max-height: 100dvh; display: flex; flex-direction: column; overflow-y: auto; }
.dm-side-bottom > .dm-modal-card { width: 100%; max-height: 85dvh; overflow-y: auto; }
.dm-overlay.dm-popover { position: fixed; z-index: 1010; max-width: 320px; max-height: calc(100dvh - 16px); overflow-y: auto; }
.dm-overlay.dm-toast { position: fixed; right: max(16px, var(--page)); bottom: max(16px, var(--page)); z-index: 1020; max-width: 360px; }
.dm-btn {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  text-align: left;
  gap: var(--space-xs);
  align-self: flex-start;
  flex-shrink: 0;
  padding: var(--btn-pad-y, 7px) var(--btn-pad-x, 13px);
  border-radius: var(--btn-radius, var(--radius-sm));
  border: 1px solid var(--border);
  background: var(--control);
  color: var(--text);
  font: inherit;
  cursor: pointer;
  transition: opacity var(--motion-fast) ease, background var(--motion-fast) ease, border-color var(--motion-fast) ease;
}
.dm-btn-block { width: 100%; align-self: stretch; }
.dm-strip > .dm-btn-block { width: auto; align-self: auto; }
.dm-stack.dm-row > .dm-btn-block:not(.dm-w-fill) { width: auto; align-self: auto; }
.dm-stack:not(.dm-row).dm-align-center > .dm-btn-block:not(.dm-w-fill), .dm-stack:not(.dm-row).dm-align-end > .dm-btn-block:not(.dm-w-fill) { width: auto; max-width: 100%; }
.dm-btn-block > .dm-stack, .dm-btn-block > .dm-surface { width: 100%; }
.dm-btn:hover:not(:disabled) { filter: brightness(0.96); }
.dm-btn:active:not(:disabled) { filter: brightness(0.92); }
.dm-btn:focus-visible, .dm-input:focus-visible, .dm-option:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
.dm-btn.dm-color-accent { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
.dm-btn.dm-color-info { background: var(--tint-info); border-color: var(--tint-info-border); color: var(--tint-info-ink); }
.dm-btn.dm-color-warning { background: var(--tint-warning); border-color: var(--tint-warning-border); color: var(--tint-warning-ink); }
.dm-btn.dm-color-danger { background: var(--tint-danger); border-color: var(--tint-danger-border); color: var(--tint-danger-ink); }
.dm-btn.dm-color-success { background: var(--tint-success); border-color: var(--tint-success-border); color: var(--tint-success-ink); }
.dm-btn.dm-ghost { background: transparent; border-color: transparent; color: var(--text); }
.dm-btn.dm-ghost.dm-color-accent { color: var(--tint-accent-ink); }
.dm-btn.dm-ghost.dm-color-info { color: var(--tint-info-ink); }
.dm-btn.dm-ghost.dm-color-warning { color: var(--tint-warning-ink); }
.dm-btn.dm-ghost.dm-color-danger { color: var(--tint-danger-ink); }
.dm-btn.dm-ghost.dm-color-success { color: var(--tint-success-ink); }
.dm-btn.dm-ghost:hover:not(:disabled) { background: var(--control); filter: none; }
.dm-btn.dm-ghost.dm-selected { background: var(--control); border-color: transparent; color: var(--text); }
.dm-btn.dm-ghost.dm-selected.dm-color-accent { background: var(--tint-accent); color: var(--tint-accent-ink); }
.dm-btn.dm-ghost.dm-selected.dm-color-info { background: var(--tint-info); color: var(--tint-info-ink); }
.dm-btn.dm-ghost.dm-selected.dm-color-warning { background: var(--tint-warning); color: var(--tint-warning-ink); }
.dm-btn.dm-ghost.dm-selected.dm-color-danger { background: var(--tint-danger); color: var(--tint-danger-ink); }
.dm-btn.dm-ghost.dm-selected.dm-color-success { background: var(--tint-success); color: var(--tint-success-ink); }
.dm-btn.dm-outline { background: var(--surface); border-color: var(--border); color: var(--text); }
.dm-btn.dm-outline.dm-color-accent { color: var(--tint-accent-ink); }
.dm-btn.dm-outline.dm-color-danger { color: var(--tint-danger-ink); }
.dm-btn.dm-solid { background: var(--contrast); border-color: transparent; color: var(--on-contrast); }
.dm-btn.dm-solid.dm-color-accent { background: var(--accent); color: var(--on-accent); }
.dm-btn.dm-solid.dm-color-danger { background: var(--danger); color: var(--on-accent); }
.dm-btn.dm-solid.dm-color-success { background: var(--success); color: var(--on-accent); }
.dm-btn.dm-line { background: none; border-color: color-mix(in srgb, currentColor 16%, transparent); color: var(--text); }
.dm-btn.dm-line:hover:not(:disabled) { border-color: color-mix(in srgb, currentColor 40%, transparent); filter: none; }
.dm-btn.dm-line.dm-selected { background: var(--contrast); border-color: var(--contrast); color: var(--on-contrast); }
.dm-btn.dm-compact { padding: var(--btn-compact-pad-y, 4px) var(--btn-compact-pad-x, 8px); }
.dm-btn.dm-flush { padding: 0; border: 0; min-height: 0; }
.dm-btn.dm-ghost.dm-flush:hover:not(:disabled) { background: none; }
.dm-btn.dm-compact:has(> .dm-icon:only-child) { padding: 5px; }
.dm-btn.dm-rad-full:has(> .dm-icon:only-child) { padding: 8px; }
.dm-btn.dm-rad-full.dm-compact:has(> .dm-icon:only-child) { padding: 6px; }
.dm-parts { position: relative; }
.dm-parts > .dm-btn.dm-part { position: absolute; pointer-events: none; background: none; min-width: 0; }
.dm-btn.dm-rad-none { border-radius: 0; }
.dm-btn.dm-rad-full { border-radius: var(--radius-full); }
.dm-btn.dm-rad-lg { border-radius: var(--radius-lg); }
.dm-btn.dm-rad-md { border-radius: var(--radius-md); }
.dm-btn.dm-selected { background: var(--tint-accent); border-color: var(--tint-accent-border); color: var(--tint-accent-ink); }
.dm-btn.dm-solid.dm-selected.dm-color-accent { background: var(--accent); border-color: transparent; color: var(--on-accent); }
.dm-btn.dm-outline.dm-selected:not([class*="dm-color-"]) { background: var(--surface); border-color: var(--border); color: var(--text); }
.dm-btn:disabled, .dm-input:disabled, .dm-option:disabled { opacity: 0.45; cursor: not-allowed; }
.dm-scroll :focus-visible { outline-offset: -2px; }
.dm-scroll .dm-btn:is(.dm-solid, .dm-color-accent):focus-visible { box-shadow: inset 0 0 0 3px var(--surface); }
.dm-input {
  width: var(--input-width, 220px);
  max-width: 100%;
  padding: var(--input-pad-y, 7px) var(--input-pad-x, 13px);
  border-radius: var(--input-radius, var(--radius-sm));
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--text);
  font: inherit;
}
.dm-input.dm-w-fill { width: 100%; }
.dm-stack:not(.dm-row) > .dm-input, .dm-surface > .dm-input { width: 100%; }
.dm-textarea { width: 100%; resize: none; line-height: ${lhMd}px; }
.dm-input.dm-plain { border: 0; background: transparent; padding-inline: 2px; }
.dm-input.dm-plain:focus-visible { outline: none; box-shadow: inset 0 -2px 0 var(--focus-ring); }
@media (prefers-reduced-motion: reduce) {
  .dm-btn { transition: opacity var(--motion-fast) ease; }
}
.dm-choice {
  display: inline-flex;
  flex-wrap: wrap;
  align-self: flex-start;
  padding: var(--choice-inset, 2px);
  border-radius: var(--choice-radius, var(--radius-sm));
  border: 1px solid var(--border);
  background: var(--control);
  gap: var(--choice-inset, 2px);
}
.dm-option {
  padding: max(0px, calc(var(--choice-pad-y, 7px) - var(--choice-inset, 2px) - 1px)) calc(var(--choice-pad-x, 13px) - var(--choice-inset, 2px) / 2);
  border-radius: max(0px, calc(var(--choice-radius, var(--radius-sm)) - var(--choice-inset, 2px)));
  border: 0;
  background: transparent;
  color: var(--muted);
  font: inherit;
  cursor: pointer;
}
.dm-option[aria-checked="true"] { background: var(--surface); color: var(--text); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06), 0 0 0 1px var(--border); }
.dm-canvas { display: block; max-width: 100%; height: auto; border-radius: var(--radius-sm); touch-action: none; }
.dm-box { background: var(--surface); outline: 1px solid var(--border); outline-offset: -1px; }
.dm-canvas.dm-canvas-plain { border-radius: 0; pointer-events: none; }
.dm-has-backdrop { position: relative; isolation: isolate; }
/* A popover or toast can't come out above what follows, unless all of this does. */
.dm-has-backdrop:has(.dm-overlay) { z-index: 1000; }
.dm-has-backdrop > .dm-backdrop { position: absolute; top: 0; left: 0; z-index: -1; width: 100%; height: 100%; margin: 0; padding: 0; border: 0; pointer-events: none; }
.dm-cursors { position: fixed; inset: 0; pointer-events: none; z-index: 9999; overflow: hidden; }
.dm-peer-cursor { position: absolute; top: 0; left: 0; will-change: transform; display: flex; align-items: flex-start; gap: 4px; }
.dm-peer-dot { width: 12px; height: 12px; border-radius: 2px 9px 9px 9px; border: 1.5px solid var(--surface); box-shadow: 0 1px 3px rgba(0,0,0,0.25); }
.dm-peer-pill { margin-top: 10px; padding: 2px 7px; border-radius: 999px; font-size: var(--text-xs); font-weight: 700; color: var(--on-accent); white-space: nowrap; }
.dm-end-first { margin-left: auto; flex-shrink: 0; }
.dm-end-col { margin-top: auto; }
${focusGlow(light)}`;
}

/** The ring is 2 pixels away from the control and 2 pixels wide, so the glow starts after 4. */
function focusGlow({ controls: { focusRing } }: Look): string {
  if (focusRing.glow === 0) return "";
  const color = `color-mix(in srgb, var(--focus-ring) ${Math.round(focusRing.opacity * 100)}%, transparent)`;
  return `:is(.dm-btn, .dm-input:not(.dm-plain), .dm-option, .dm-link):focus-visible { box-shadow: 0 0 ${focusRing.glow}px 4px ${color}; }\n`;
}

const spaceVar = (space: Gap): string => (typeof space === "number" ? `${space}px` : space === "none" ? "0px" : `var(--space-${space})`);

function paddingSides(padding: Gap | SidePadding = "none"): Record<"top" | "right" | "bottom" | "left", string> {
  const { x = "none", y = "none", top = y, right = x, bottom = y, left = x } = typeof padding === "object" ? padding : { x: padding, y: padding };
  return { top: spaceVar(top), right: spaceVar(right), bottom: spaceVar(bottom), left: spaceVar(left) };
}

/** `indent` is what is at the left besides the padding. */
function paddingCss(padding: Gap | SidePadding | undefined, indent = 0): string {
  if (padding === undefined) return "";
  const { top, right, bottom, left } = paddingSides(padding);
  if (indent > 0) return `${top} ${right} ${bottom} calc(${indent}px + ${left})`;
  return top === bottom && left === right ? `${top} ${right}` : `${top} ${right} ${bottom} ${left}`;
}

/** A gap in pixels isn't in the stylesheet, so the element brings it. */
function syncGap(node: DomElement, gap: Gap | undefined): string[] {
  const isOwn = typeof gap === "number";
  node.style.setProperty?.("--gap", isOwn ? `${gap}px` : "");
  return gap === undefined ? [] : [`dm-gap-${isOwn ? "own" : gap}`];
}

function inkHex(look: Look, ink: CanvasColor | undefined): string {
  if (typeof ink === "number") return hex(ink);
  return hex(colorOf(look, ink ?? "text"));
}

function addRoundRectPath(ctx: DomCtx2D, x: number, y: number, w: number, h: number, radius: number): void {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  if (r <= 0) {
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    return;
  }
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function applyCanvasShadow(ctx: DomCtx2D, shadow: "sm" | "md" | "lg" | undefined): void {
  if (!shadow) return;
  const s = shadow === "lg" ? [0.18, 20, 8] : shadow === "md" ? [0.12, 10, 3] : [0.09, 3, 1];
  ctx.shadowColor = `rgba(0,0,0,${s[0]})`;
  ctx.shadowBlur = s[1]!;
  ctx.shadowOffsetY = s[2]!;
}

/** Work for the end of a render. All of it is measured at once, because each measurement after a change lays out the whole page again. */
const measures: (() => () => void)[] = [];

function paintCanvas(canvas: DomCanvas, element: Element, look: Look, dpr: number): () => void {
  const { width, height, shapes } = element.props as { width: number; height: number; shapes: readonly Drawing[] };
  const cssW = Math.min(width, canvas.getBoundingClientRect().width || width);
  const targetW = Math.max(1, Math.round(cssW * dpr));
  const targetH = Math.max(1, Math.round((cssW * height * dpr) / Math.max(1, width)));
  return () => {
    const ctx = clearedContext(canvas, targetW, targetH);
    if (!ctx) return;
    ctx.save();
    ctx.scale(targetW / Math.max(1, width), targetH / Math.max(1, height));
    paintDrawings(ctx, shapes, look);
    ctx.restore();
  };
}

let canvasSizes: DomResizeObserver | undefined;
/** Paints a canvas again when it gets another size without a new render, such as after a font loaded. */
function watchSize(canvas: DomElement): void {
  if (typeof ResizeObserver === "undefined") return;
  canvasSizes ??= new ResizeObserver((entries) => {
    const dpr = Math.max(1, (globalThis as unknown as DomWindow).devicePixelRatio ?? 1);
    for (const { target } of entries) {
      const width = Math.round(target.getBoundingClientRect().width * dpr);
      if (width > 0 && Math.abs(width - (target as DomCanvas).width) > 1) target.__dmPaint?.();
    }
  });
  canvasSizes.observe(canvas);
}

let rooms: DomResizeObserver | undefined;
/** Tells `onSize` how large an element is, now and after each change. */
function watchRoom(node: DomElement): void {
  if (node.__dmRoom || typeof ResizeObserver === "undefined") return;
  node.__dmRoom = { width: -1, height: -1 };
  rooms ??= new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const box = target.getBoundingClientRect();
      const [width, height] = [Math.floor(box.width), Math.floor(box.height)];
      if (target.__dmRoom?.width === width && target.__dmRoom.height === height) continue;
      target.__dmRoom = { width, height };
      target.__dmElement?.props.onSize?.({ width, height });
    }
  });
  rooms.observe(node);
}

let docks: DomResizeObserver | undefined;
/** Tells the `Scroll` below a `dock` how high that is. */
function watchDock(node: DomElement): void {
  const dock = Array.from(node.children).findLast(({ className }) => className !== "dm-backdrop");
  if (!dock || dock.__dmIsDock || typeof ResizeObserver === "undefined") return;
  dock.__dmIsDock = true;
  docks ??= new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const around = target.parentNode as DomElement | null;
      around?.style?.setProperty?.("--dock", `${target.getBoundingClientRect().height}px`);
      for (const scroll of Array.from(around?.children ?? [])) if (scroll.__dmElement?.props.stickToBottom && !scroll.__dmUp && scroll.scrollHeight !== undefined) scroll.scrollTop = scroll.scrollHeight;
    }
  });
  docks.observe(dock);
}

function clearedContext(canvas: DomCanvas, width: number, height: number): DomCtx2D | null | undefined {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext?.("2d");
  ctx?.clearRect(0, 0, width, height);
  return ctx;
}

/** The same line as in CSS: long enough for the corners to have the first and the last color. */
function canvasGradient(ctx: DomCtx2D, { x, y, width, height }: { x: number; y: number; width: number; height: number }, first: string, last: string, { angle = 180, radial, toAlpha = 1 }: Gradient): DomGradient {
  const [cx, cy] = [x + width / 2, y + height / 2];
  const turn = (angle * Math.PI) / 180;
  const [dx, dy] = [Math.sin(turn), -Math.cos(turn)];
  const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
  const made = radial ? ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(width, height) / 2) : ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
  made.addColorStop(0, first);
  // Canvas mixes colors before it fades them, so a color that fades away has to stay the same color.
  made.addColorStop(1, toAlpha <= 0 ? `${first}00` : `${last}${Math.round(toAlpha * 255).toString(16).padStart(2, "0")}`);
  return made;
}

function paintDrawings(ctx: DomCtx2D, drawings: readonly Drawing[], look: Look): void {
  const palette = INKS.map((name) => hex(look.color[name]));
  for (const drawing of drawings) {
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
    if ("box" in drawing || "circle" in drawing) {
      ctx.save();
      if (drawing.alpha !== undefined) ctx.globalAlpha = drawing.alpha;
      applyCanvasShadow(ctx, drawing.shadow);
      const isCircle = "circle" in drawing;
      const bw = drawing.borderWidth ?? 1;
      const trace = (inset: number) => {
        if (isCircle) {
          ctx.beginPath();
          ctx.arc(drawing.x, drawing.y, Math.max(0, drawing.radius - inset), 0, Math.PI * 2);
        } else {
          addRoundRectPath(ctx, drawing.x + inset, drawing.y + inset, Math.max(0, drawing.width - inset * 2), Math.max(0, drawing.height - inset * 2), Math.max(0, (drawing.radius ?? 0) - inset));
        }
      };
      trace(0);
      const first = inkHex(look, drawing.color ?? (isCircle ? "text" : "surface"));
      const { gradient } = drawing;
      ctx.fillStyle = gradient
        ? canvasGradient(ctx, isCircle ? { x: drawing.x - drawing.radius, y: drawing.y - drawing.radius, width: drawing.radius * 2, height: drawing.radius * 2 } : drawing, first, inkHex(look, gradient.to), gradient)
        : first;
      ctx.fill();
      if (drawing.border !== undefined) {
        ctx.shadowColor = "transparent";
        trace(bw / 2);
        ctx.strokeStyle = inkHex(look, drawing.border);
        ctx.lineWidth = bw;
        ctx.stroke();
      }
      ctx.restore();
      continue;
    }
    if ("text" in drawing) {
      ctx.save();
      if (drawing.alpha !== undefined) ctx.globalAlpha = drawing.alpha;
      const size = look.textSize[drawing.size ?? "md"];
      const family = FAMILIES[drawing.mono ? "mono" : drawing.serif ? "serif" : "sans"];
      ctx.fillStyle = inkHex(look, drawing.color);
      ctx.font = `${drawing.italic ? "italic " : ""}${drawing.bold ? (drawing.bold === "medium" ? "600 " : "700 ") : ""}${size}px ${family}`;
      // As in a window, `y` is the top of the line, and not of its letters.
      const ascent = Math.round(ctx.measureText?.("H").fontBoundingBoxAscent ?? size);
      ctx.textAlign = drawing.align === "center" ? "center" : drawing.align === "end" ? "right" : "left";
      ctx.fillText(drawing.text, Math.round(drawing.x), Math.round(drawing.y) + ascent);
      ctx.restore();
      continue;
    }
    const { points, stroke = 2, color, fill, alpha } = drawing;
    if (points.length < 2) continue;
    ctx.save();
    if (alpha !== undefined) ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.moveTo(points[0]!, points[1]!);
    for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i]!, points[i + 1]!);
    if (fill != null) {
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
    ctx.restore();
  }
}

/** Browsers show nothing in a canvas that is much larger. */
const MAX_CANVAS = 8192;

/** The elements with a `backdrop`, of all apps in the page. */
const backdrops = new Set<DomElement>();

/** Puts a canvas for the `backdrop` into an element, after its children, where it doesn't change which one is the first. */
function syncBackdrop(doc: DomDocument, node: DomElement): void {
  const { type, props } = node.__dmElement ?? {};
  const wanted = (type === "Surface" || type === "Stack") && props.backdrop instanceof Backdrop;
  const known = node.__dmBackdrop;
  if (!wanted) {
    if (known) dropBackdrop(node, known);
    return;
  }
  // `className` is new at each render, but not when the element is the same as before.
  if (!node.className.includes("dm-has-backdrop")) node.className += " dm-has-backdrop";
  if (known) return;
  const canvas = doc.createElement("canvas") as DomCanvas;
  canvas.className = "dm-backdrop";
  canvas.setAttribute("aria-hidden", "true");
  const made: DomBackdrop = { canvas, isVisible: true, observers: [] };
  node.__dmBackdrop = made;
  backdrops.add(node);
  node.appendChild(canvas);
  if (typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver(() => made.paint?.(true));
    observer.observe(node);
    made.observers.push(observer);
  }
  if (typeof IntersectionObserver !== "undefined") {
    const observer = new IntersectionObserver((entries) => {
      made.isVisible = entries.at(-1)!.isIntersecting;
      if (made.isVisible) made.paint?.();
    });
    observer.observe(node);
    made.observers.push(observer);
  }
}

function dropBackdrop(node: DomElement, { canvas, observers }: DomBackdrop): void {
  for (const observer of observers) observer.disconnect();
  if (canvas.parentNode === node) node.removeChild(canvas);
  node.__dmBackdrop = undefined;
  backdrops.delete(node);
}

/** Draws all backdrops in an app that are in view. */
function paintBackdrops(root: DomElement, look: Look, dpr: number, isStill: () => boolean): void {
  const paints: (() => void)[] = [];
  for (const node of [...backdrops]) {
    const known = node.__dmBackdrop!;
    if (node.isConnected === false) dropBackdrop(node, known);
    else if (isInside(node, root)) {
      known.paint = (onlyResized) => measureBackdrop(node, known, look, dpr, isStill(), onlyResized)?.();
      const paint = measureBackdrop(node, known, look, dpr, isStill());
      if (paint) paints.push(paint);
    }
  }
  for (const paint of paints) paint();
}

/** A batch can be filled again in place, so that is always drawn. */
const isSamePicture = (before: readonly Drawing[], now: readonly Drawing[]): boolean => !now.some(isPackedBatch) && sameValue(before, now);

function measureBackdrop(node: DomElement, known: DomBackdrop, look: Look, dpr: number, isStill: boolean, onlyResized = false): (() => void) | undefined {
  if (!known.isVisible) return;
  const { props, type } = node.__dmElement!;
  // In a `palette`, the colors are others than those of the page.
  if (node.__dmShown) look = node.__dmShown.look;
  const box = node.getBoundingClientRect();
  const border = type === "Surface" ? (node.clientLeft ?? 0) : 0;
  const width = box.width;
  let height = box.height;
  if (node.scrollHeight !== undefined && node.clientHeight !== undefined && node.scrollHeight > node.clientHeight + 1) {
    // It scrolls, so its content is higher. The canvas is as high as that, so `scrollHeight` can't tell when there is less.
    const last = node.children[node.children.length - 2]?.getBoundingClientRect() ?? box;
    const padding = Number.parseFloat(getComputedStyle(node).paddingBottom) || 0;
    height = Math.max(height, last.top + last.height - box.top + (node.scrollTop ?? 0) + padding + border);
  }
  const isHigher = height > box.height;
  const { canvas } = known;
  const [innerWidth, innerHeight] = [width - 2 * border, height - 2 * border];
  if (innerWidth <= 0 || innerHeight <= 0) return;
  if (onlyResized && known.width === width && known.height === height) return;
  return () => {
    canvas.style.height = isHigher ? `${innerHeight}px` : "";
    const corner = type === "Surface" ? (props.radius ?? (props.width === "sidebar" ? "none" : "md")) : "none";
    canvas.style.borderRadius = corner === "none" ? "" : `max(0px, var(--radius-${corner}) - ${border}px)`;
    const scale = Math.min(dpr, MAX_CANVAS / innerWidth, MAX_CANVAS / innerHeight);
    const drawings = (props.backdrop as Backdrop).drawings({ width, height }, isStill, (error) => console.error("Error in a backdrop:", error));
    const { drawn } = known;
    // Each canvas that is drawn again makes the browser put the page together again, even with the same picture.
    if (drawn && known.width === width && known.height === height && drawn.look === look && drawn.scale === scale && isSamePicture(drawn.drawings, drawings)) return;
    known.width = width;
    known.height = height;
    known.drawn = { drawings, look, scale };
    const ctx = clearedContext(canvas, Math.max(1, Math.round(innerWidth * scale)), Math.max(1, Math.round(innerHeight * scale)));
    if (!ctx) return;
    ctx.save();
    ctx.scale(scale, scale);
    ctx.translate(-border, -border);
    paintDrawings(ctx, drawings, look);
    ctx.restore();
  };
}

function setHandler(el: DomElement, event: string, fn: ((e: DomEvent) => void) | undefined): void {
  if (!el.__dmHandlers) el.__dmHandlers = {};
  if (!(event in el.__dmHandlers)) {
    el.addEventListener(event, (e) => el.__dmHandlers?.[event]?.(e));
  }
  el.__dmHandlers[event] = fn;
}

const ARIA_PAIRS: readonly [string, string][] = [
  ["expanded", "aria-expanded"],
  ["checked", "aria-checked"],
  ["selected", "aria-selected"],
  ["pressed", "aria-pressed"],
  ["level", "aria-level"],
  ["valueMin", "aria-valuemin"],
  ["valueMax", "aria-valuemax"],
  ["valueNow", "aria-valuenow"],
  ["activeDescendant", "aria-activedescendant"],
  ["controls", "aria-controls"],
];

const isInside = (node: DomNode | null, root: DomNode): boolean => {
  for (let at = node; at; at = at.parentNode) if (at === root) return true;
  return false;
};

/** The elements with an `id` under the pointer, innermost first, without what is dragged. */
function idsUnder(node: DomElement, x: number, y: number, doc: DomDocument): DragEvent["over"] {
  const found: DragEvent["over"] = [];
  // Along one axis, only the distance on that axis says what it's over.
  const drag = node.__dmElement?.props.drag;
  if (drag === "x" || drag === "y") {
    const size = node.getBoundingClientRect();
    const place = doc.__dmGlide?.placeOf(node) ?? { x: size.left, y: size.top };
    if (drag === "x") y = place.y + size.height / 2;
    else x = place.x + size.width / 2;
  }
  const first = doc.elementsFromPoint?.(x, y).find((other) => !isInside(other, node));
  for (let at = first as DomElement | null | undefined; at?.getAttribute; at = at.parentNode as DomElement | null) {
    const id = at.__dmElement?.props.id;
    if (id === undefined || at === node) continue;
    const { width, height } = at.getBoundingClientRect();
    const place = doc.__dmGlide?.placeOf(at) ?? { x: at.getBoundingClientRect().left, y: at.getBoundingClientRect().top };
    const ratio = (distance: number, size: number) => (size > 0 ? Math.max(0, Math.min(1, distance / size)) : 0);
    found.push({ id: String(id), ratioX: ratio(x - place.x, width), ratioY: ratio(y - place.y, height) });
  }
  return found;
}

function buildDomDragEvent(node: DomElement, state: DragState, doc: DomDocument): DragEvent {
  const track = node.__dmElement?.props.dragTrack;
  const rect = ((track && doc.getElementById(String(track))) || node).getBoundingClientRect();
  const lx = state.lastX - rect.left;
  const ly = state.lastY - rect.top;
  return {
    x: state.lastX,
    y: state.lastY,
    startX: state.startX,
    startY: state.startY,
    dx: state.lastX - state.startX,
    dy: state.lastY - state.startY,
    width: rect.width,
    height: rect.height,
    ratioX: rect.width > 0 ? Math.max(0, Math.min(1, lx / rect.width)) : 0,
    ratioY: rect.height > 0 ? Math.max(0, Math.min(1, ly / rect.height)) : 0,
    ...state.velocity.at(performance.now()),
    over: idsUnder(node, state.lastX, state.lastY, doc),
    shift: state.shift,
    mod: state.mod,
    alt: state.alt,
  };
}

const SELECTED_ROLES = new Set(["option", "tab", "row", "gridcell", "treeitem"]);
const CHECKED_ROLES = new Set(["checkbox", "radio", "switch", "option", "treeitem", "menuitem"]);

/** What is on or chosen, in the attribute that the role allows: a button is pressed, a tab is selected, a checkbox is checked. */
function ariaOf(type: string | undefined, { a11y, selected }: any): Record<string, any> {
  const aria = { ...a11y };
  const isButton = type === "Press" && (aria.role === undefined || aria.role === "button");
  if (type === "Press" && selected !== undefined) {
    if (isButton) aria.pressed = Boolean(selected);
    else if (SELECTED_ROLES.has(aria.role)) aria.selected ??= Boolean(selected);
  }
  if (aria.checked !== undefined && !CHECKED_ROLES.has(aria.role)) {
    if (isButton) aria.pressed = aria.checked;
    else if (SELECTED_ROLES.has(aria.role)) aria.selected = aria.checked;
    if (isButton || SELECTED_ROLES.has(aria.role)) delete aria.checked;
  }
  // A menu item that can be checked has a role of its own.
  if (aria.role === "menuitem" && aria.checked !== undefined) aria.role = "menuitemcheckbox";
  return aria;
}

function syncInteractiveAttrs(node: DomElement, props: any, doc: DomDocument): void {
  if (props.id !== undefined) node.setAttribute("id", String(props.id));
  else node.removeAttribute("id");

  const a11y = ariaOf(node.__dmElement?.type, props);
  if (a11y.role !== undefined) node.setAttribute("role", String(a11y.role));
  if (a11y.label) node.setAttribute("aria-label", a11y.label);
  if (a11y.hidden) node.setAttribute("aria-hidden", "true");
  else if (node.getAttribute("aria-hidden") === "true" && node.__dmElement?.type === "Press") node.removeAttribute("aria-hidden");
  for (const [key, attr] of ARIA_PAIRS) {
    const val = a11y[key];
    if (val !== undefined) node.setAttribute(attr, String(key === "expanded" ? Boolean(val) : val));
    else node.removeAttribute(attr);
  }

  if (props.cursor) node.style.cursor = String(props.cursor);
  else if (node.style.cursor) node.style.cursor = "";

  if (props.onKey) {
    setHandler(node, "keydown", (e) => {
      if (!e.key) return;
      const consumed = props.onKey({
        key: e.key,
        text: e.key.length === 1 && !e.metaKey && !e.ctrlKey ? e.key : "",
        shift: Boolean(e.shiftKey),
        mod: Boolean(e.metaKey || e.ctrlKey),
        alt: Boolean(e.altKey),
        control: Boolean(e.ctrlKey),
        repeat: Boolean(e.repeat),
      });
      if (consumed === true) {
        e.preventDefault?.();
        e.stopPropagation?.();
      }
    });
  } else if (node.__dmHandlers?.keydown && node.tagName !== "INPUT" && node.tagName !== "TEXTAREA") {
    node.__dmHandlers.keydown = undefined;
  }

  if (props.onHoverChange) {
    setHandler(node, "pointerenter", () => props.onHoverChange(true));
    setHandler(node, "pointerleave", () => props.onHoverChange(false));
  } else if (node.__dmHandlers) {
    node.__dmHandlers.pointerenter = undefined;
    node.__dmHandlers.pointerleave = undefined;
  }

  const ratiosAt = (e: DomEvent) => {
    const rect = node.getBoundingClientRect();
    const ratio = (distance: number, size: number) => Math.max(0, Math.min(1, distance / Math.max(1, size)));
    return { ratioX: ratio((e.clientX ?? 0) - rect.left, rect.width), ratioY: ratio((e.clientY ?? 0) - rect.top, rect.height) };
  };
  // Not `pointermove`, because dragging uses that. A finger doesn't hover.
  if (props.onHoverMove && !props.disabled) {
    setHandler(node, "mousemove", (e) => void (e.buttons || props.onHoverMove(ratiosAt(e))));
    setHandler(node, "mouseleave", () => props.onHoverMove(null));
  } else if (node.__dmHandlers) node.__dmHandlers.mousemove = node.__dmHandlers.mouseleave = undefined;

  if (props.onWheel && !props.disabled) {
    setHandler(node, "wheel", (e) => {
      const isZoom = Boolean(e.ctrlKey || e.metaKey);
      const group = node.__dmElement && node.parentNode;
      const focused = doc.activeElement;
      const hasFocus = focused === node || Boolean(focused && focused.parentNode === group && focused.__dmElement && isPart(focused.__dmElement));
      if (!isZoom && !hasFocus) return;
      e.preventDefault?.();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? (node.clientHeight ?? 1) : 1;
      const [dx, dy] = [(e.deltaX ?? 0) * unit, (e.deltaY ?? 0) * unit];
      props.onWheel({ ...ratiosAt(e), dx: isZoom ? 0 : 0 - dx, dy: isZoom ? 0 : 0 - dy, zoom: isZoom ? zoomOf(dy) : 1 });
    });
  } else if (node.__dmHandlers) node.__dmHandlers.wheel = undefined;

  syncFiles(node, props);

  if (props.onFocus) setHandler(node, "focus", () => props.onFocus(isPartPress || node.matches?.(":focus-visible") === false ? "pointer" : "key"));
  else if (node.__dmHandlers?.focus) node.__dmHandlers.focus = undefined;

  // Later, because removing the element from the page also takes its focus.
  if (props.onBlur) setHandler(node, "blur", () => queueMicrotask(() => void (node.isConnected === false || doc.activeElement === node || node.__dmElement?.props.onBlur?.())));
  else if (node.__dmHandlers?.blur) node.__dmHandlers.blur = undefined;

  if (props.onContextMenu) {
    setHandler(node, "contextmenu", (e) => {
      e.preventDefault?.();
      props.onContextMenu({ x: e.clientX ?? 0, y: e.clientY ?? 0 });
    });
  } else if (node.__dmHandlers) {
    node.__dmHandlers.contextmenu = undefined;
  }

  syncDrag(node, props, doc);
}

const hasFiles = (e: DomEvent): boolean => Boolean(e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files"));
/** Only what the app may know about them. */
const describeFiles = (files: ArrayLike<ChosenFile>): ChosenFile[] => Array.from(files, ({ name, size, type }) => ({ name, size, type }));

/** The element takes files that are dropped on it. The innermost one gets them. */
function syncFiles(node: DomElement, props: any): void {
  const takes = props.onFiles && !props.disabled;
  if (!takes && !node.__dmHandlers?.drop) return;
  const hold = (over: boolean) => {
    if (Boolean(node.__dmFilesOver) === over) return;
    node.__dmFilesOver = over;
    props.onFilesOver?.(over);
  };
  setHandler(node, "dragover", takes && ((e) => {
    if (!hasFiles(e)) return;
    const isTaken = Boolean(e.__dmTakesFiles);
    e.__dmTakesFiles = true;
    if (!isTaken) e.dataTransfer!.dropEffect = "copy";
    hold(!isTaken);
  }));
  setHandler(node, "dragleave", takes && ((e) => void (node.contains?.(e.relatedTarget ?? null) || hold(false))));
  setHandler(node, "drop", takes && ((e) => {
    hold(false);
    if (!hasFiles(e) || e.__dmTakesFiles) return;
    e.__dmTakesFiles = true;
    const { files, items } = e.dataTransfer!;
    const chosen = describeFiles(files).filter((_, i) => !items?.[i]?.webkitGetAsEntry?.()?.isDirectory);
    if (chosen.length > 0) props.onFiles(chosen);
  }));
}

/** Opens the browser's file dialog, which only works during a click. */
function openFileDialog(node: DomElement, doc: DomDocument, { accept, multiple }: FileChoice): void {
  const input = doc.createElement("input");
  input.setAttribute("type", "file");
  if (accept?.length) input.setAttribute("accept", accept.join(","));
  if (multiple) input.setAttribute("multiple", "");
  input.style.display = "none";
  const close = () => void doc.body?.removeChild(input);
  input.addEventListener("cancel", close);
  input.addEventListener("change", () => {
    const files = describeFiles(input.files ?? []);
    close();
    const { props } = node.__dmElement ?? {};
    if (files.length > 0 && !props?.disabled) props?.onFiles?.(files);
  });
  // Safari needs it in the page.
  doc.body?.appendChild(input);
  input.click?.();
}

/** Dragging. The listeners are on the window during a drag, because moving an element in the page ends its pointer capture. */
function syncDrag(node: DomElement, props: any, doc: DomDocument): void {
  const draggable = Boolean(props.drag || props.onDragStart || props.onDragMove || props.onDragEnd);
  const glide = doc.__dmGlide;
  if (props.drag || (props.motion && props.motion !== "none" && props.motion !== "effects" && props.key !== undefined)) glide?.add(node);
  else if (node.__dmGlides) glide?.remove(node);
  node.__dmGlides = Boolean(props.drag || props.motion);
  node.style.touchAction = !draggable ? "" : props.drag === "x" ? "pan-y" : props.drag === "y" ? "pan-x" : "none";
  node.style.userSelect = props.drag ? "none" : "";
  node.style.webkitUserSelect = node.style.userSelect;

  if (!draggable && node.__dmDrag?.active) {
    const prev = node.__dmDrag;
    node.__dmDrag = undefined;
    prev.stopListening?.();
    glide?.release(node, 0, 0);
    node.__dmDragEnd?.({ ...buildDomDragEvent(node, prev, doc), cancelled: true });
  }
  node.__dmDragEnd = props.onDragEnd;
  if (!draggable) {
    if (node.__dmHandlers && node.tagName !== "CANVAS") {
      node.__dmHandlers.pointerdown = node.__dmHandlers.pointermove = node.__dmHandlers.pointerup = node.__dmHandlers.pointercancel = undefined;
    }
    return;
  }

  const begin = (state: DragState) => {
    state.active = true;
    node.__dmSuppressClick = true;
    if (props.cursor === "grab") node.style.cursor = "grabbing";
    if (glide) state.from = glide.placeOf(node);
    doc.__dmDragged = node;
    props.onDragStart?.(buildDomDragEvent(node, state, doc));
  };
  const follow = (state: DragState) => {
    if (!props.drag || !glide || !state.from) return;
    const place = glide.placeOf(node);
    const moved = alongAxis(props.drag, state.lastX - state.startX, state.lastY - state.startY);
    glide.hold(node, state.from.x + moved.x - place.x, state.from.y + moved.y - place.y);
  };
  const finish = (e: DomEvent | undefined, cancelled: boolean) => {
    const state = node.__dmDrag;
    if (!state) return;
    node.__dmDrag = undefined;
    if (doc.__dmDragged === node) doc.__dmDragged = undefined;
    state.stopListening?.();
    if (state.pointerId !== undefined) {
      try {
        node.releasePointerCapture?.(state.pointerId);
      } catch {}
    }
    node.style.cursor = props.cursor ? String(props.cursor) : node.style.cursor === "grabbing" ? "" : (node.style.cursor ?? "");
    if (!state.active) return;
    state.lastX = e?.clientX ?? state.lastX;
    state.lastY = e?.clientY ?? state.lastY;
    const event = buildDomDragEvent(node, state, doc);
    const speed = alongAxis(props.drag, event.vx * 1000, event.vy * 1000);
    glide?.release(node, cancelled ? 0 : speed.x, cancelled ? 0 : speed.y);
    props.onDragEnd?.({ ...event, cancelled });
    // The click of this release comes right after it. A later one is for real.
    setTimeout(() => (node.__dmSuppressClick = false));
  };
  node.__dmFollow = () => node.__dmDrag?.active && follow(node.__dmDrag);
  node.__dmCancelDrag = () => finish(undefined, true);

  setHandler(node, "pointerdown", (e) => {
    if (props.disabled || (e.button ?? 0) !== 0) return;
    node.__dmCancelDrag?.();
    const slop = props.dragSlop ?? 4;
    const [x, y] = [e.clientX ?? 0, e.clientY ?? 0];
    const state: DragState = {
      startX: x,
      startY: y,
      lastX: x,
      lastY: y,
      slop,
      active: false,
      pointerId: e.pointerId,
      shift: Boolean(e.shiftKey),
      mod: Boolean(e.metaKey || e.ctrlKey),
      alt: Boolean(e.altKey),
      velocity: createVelocityTracker(),
    };
    state.velocity.add(performance.now(), x, y);
    node.__dmDrag = state;
    node.__dmSuppressClick = false;
    if (e.pointerId !== undefined) {
      try {
        node.setPointerCapture?.(e.pointerId);
      } catch {}
    }
    const win = globalThis as unknown as DomWindow;
    // The element's own listeners handle what still reaches it.
    const reaches = (event: DomEvent) => event.__dmSeen === true || event.pointerId !== state.pointerId;
    const onMove = (event: DomEvent) => void (reaches(event) || node.__dmHandlers?.pointermove?.(event));
    const onUp = (event: DomEvent) => void (reaches(event) || node.__dmHandlers?.pointerup?.(event));
    const onCancel = (event: DomEvent) => void (reaches(event) || node.__dmHandlers?.pointercancel?.(event));
    const onBlur = () => node.__dmCancelDrag?.();
    win.addEventListener?.("pointermove", onMove);
    win.addEventListener?.("pointerup", onUp);
    win.addEventListener?.("pointercancel", onCancel);
    win.addEventListener?.("blur", onBlur);
    state.stopListening = () => {
      win.removeEventListener?.("pointermove", onMove);
      win.removeEventListener?.("pointerup", onUp);
      win.removeEventListener?.("pointercancel", onCancel);
      win.removeEventListener?.("blur", onBlur);
    };
    if (slop <= 0) begin(state);
  });
  setHandler(node, "pointermove", (e) => {
    const state = node.__dmDrag;
    e.__dmSeen = true;
    if (!state || props.disabled) return;
    state.lastX = e.clientX ?? state.lastX;
    state.lastY = e.clientY ?? state.lastY;
    state.velocity.add(performance.now(), state.lastX, state.lastY);
    if (!state.active) {
      if (Math.hypot(state.lastX - state.startX, state.lastY - state.startY) < state.slop) return;
      begin(state);
    }
    follow(state);
    props.onDragMove?.(buildDomDragEvent(node, state, doc));
  });
  setHandler(node, "pointerup", (e) => {
    e.__dmSeen = true;
    finish(e, false);
  });
  setHandler(node, "pointercancel", (e) => {
    e.__dmSeen = true;
    finish(e, true);
  });
}

function tagFor(element: Element): string {
  switch (element.type) {
    case "text":
      return "span";
    case "Text":
      if (element.props.role === "heading") {
        if (element.props.size === "xs" || element.props.size === "sm") return "h3";
        return element.props.size === "md" ? "h2" : "h1";
      }
      return "p";
    case "Divider":
      return "hr";
    case "Icon":
      return "span";
    case "Image":
      return "img";
    case "Link":
      return "a";
    case "Press":
      return "button";
    case "TextArea":
      return "textarea";
    case "Input":
      return element.props.multiline ? "textarea" : "input";
    case "Choice":
      return "div";
    case "Canvas":
      return "canvas";
    case "Sound":
      return "audio";
    case "Scroll":
    case "Grid":
    case "Overlay":
      return "div";
    case "Surface":
    default:
      // A region can't also be a list or a group of radio buttons.
      return element.props.label && !element.props.a11y?.role ? "section" : "div";
  }
}

/** What each element would do if the page skipped it. The same element object always gives the same answer. */
let pageWidth: number | undefined;
/** Whether the app changed the theme, so the colors in the stylesheet are no longer right. */
let hasOwnTheme = false;
/** The palettes that the app changed, which the stylesheet has with their old colors. */
const ownPalettes = new Map<string, Colors>();
/** While a press on a drawing gives the focus to one of its parts. */
let isPartPress = false;
const skippable = new WeakMap<Element, boolean>();

/**
 * Whether the page can leave this element alone when the app shows the same one again.
 * Not if the page can change it without the app (typed text), or if it depends on where the focus or something else is.
 */
function canSkip(element: Element): boolean {
  const known = skippable.get(element);
  if (known !== undefined) return known;
  const { type, props } = element;
  const depends = type === "Input" || type === "TextArea" || type === "Overlay" || props.roving || props.stickToBottom;
  const answer = !depends && (!Array.isArray(props.children) || props.children.every(canSkip));
  skippable.set(element, answer);
  return answer;
}

/** Text that the app didn't take goes away again. */
function syncValue(node: DomElement, { value }: any): void {
  const text = String(value ?? "");
  if (node.value !== text) node.value = text;
}

/** For an element that is the same as before: only brings back what the page changed in it. False if it must be made again. */
function revisit(doc: DomDocument, node: DomElement, element: Element): boolean {
  if (canSkip(element)) return true;
  const { type, props } = element;
  if (type === "Overlay") return false;
  if (type === "Input" || type === "TextArea") {
    syncValue(node, props);
    return true;
  }
  for (const [i, inner] of (props.children as Element[]).entries()) {
    if (canSkip(inner)) continue;
    const child = node.children[i]!;
    const shown = child?.__dmShown;
    if (shown?.element !== inner) return false;
    syncElement(doc, child, inner, shown.look, shown.dpr, shown.endClass);
  }
  if (props.roving && node.__dmStop !== focusedIn(node, doc)) syncRovingTabIndex(node, doc, props.active);
  return true;
}

const focusedIn = (node: DomElement, doc: DomDocument): DomElement | null => (isInside(doc.activeElement, node) ? doc.activeElement : null);

/** The glass that the element which is now made is in. */
let glassBelow: { tone: string; opacity: number } | undefined;

function syncElement(
  doc: DomDocument,
  node: DomElement,
  element: Element,
  look: Look,
  dpr: number,
  endClass: "" | "dm-end-first" | "dm-end-col",
): void {
  const { type, props } = element;
  node.__dmElement = element;
  const shown = node.__dmShown;
  if (shown && shown.element === element && shown.look === look && shown.dpr === dpr && shown.endClass === endClass && shown.pageWidth === pageWidth && revisit(doc, node, element)) return;
  node.__dmShown = { element, look, dpr, endClass, pageWidth };
  switch (type) {
    case "text":
      node.className = endClass;
      if (node.textContent !== props.value) node.textContent = props.value;
      return;
    case "Divider":
      node.className = "dm-divider";
      node.setAttribute("aria-hidden", "true");
      return;
    case "Icon": {
      const size = props.size ?? 16;
      const parts = ICON_DATA[props.name as IconName] ?? [];
      const own = isColorToken(props.color) ? ownColorOf(look, props.color) : undefined;
      const main = own ? hex(own.ink) : props.color ? inkHex(look, props.color) : "currentColor";
      const tint = own ? hex(own.tint.fill) : props.color && props.color !== "text" && props.color !== "muted" ? hex(look.tint[props.color as keyof Look["tint"]].fill) : hex(look.color.control);
      const eye = hex(look.color.background);
      node.className = endClass ? `dm-icon ${endClass}` : "dm-icon";
      if (props.label) {
        node.setAttribute("role", "img");
        node.setAttribute("aria-label", props.label);
      } else {
        node.setAttribute("aria-hidden", "true");
      }
      const svgParts = parts.map((p) => {
        const col = p.tone === "tint" ? tint : p.tone === "eye" ? eye : main;
        if (p.kind === "box") {
          return `<rect x="${p.x ?? 0}" y="${p.y ?? 0}" width="${p.w ?? 0}" height="${p.h ?? 0}" rx="${p.r ?? 0}" fill="${p.border ? "none" : col}"${p.border ? ` stroke="${col}" stroke-width="1.3"` : ""}/>`;
        }
        const pts: string[] = [];
        for (let i = 0; i < (p.points?.length ?? 0); i += 2) pts.push(`${p.points![i]},${p.points![i + 1]}`);
        return `<polyline points="${pts.join(" ")}" fill="${p.fill ? col : "none"}" stroke="${col}" stroke-width="${p.stroke ?? 1.5}" stroke-linecap="round" stroke-linejoin="round"/>`;
      });
      (node as any).innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none">${svgParts.join("")}</svg>`;
      return;
    }
    case "Image": {
      const classes = ["dm-image"];
      if (props.radius && props.radius !== "none") classes.push(`dm-rad-${props.radius}`);
      if (endClass) classes.push(endClass);
      node.className = classes.join(" ");
      node.setAttribute("src", String(props.src ?? ""));
      node.setAttribute("alt", String(props.label ?? ""));
      node.setAttribute("width", String(props.width));
      node.setAttribute("height", String(props.height));
      node.style.width = `${props.width}px`;
      node.style.height = `${props.height}px`;
      node.style.objectFit = props.fit ?? "cover";
      return;
    }
    case "Sound": {
      const audio = node as unknown as AudioNode;
      if (typeof audio.play !== "function") return;
      if (!audio.__dmSound) pauseWhenHidden(audio, doc as Parameters<typeof pauseWhenHidden>[1]);
      followSound(audio, props as SoundProps);
      return;
    }
    case "Link": {
      node.className = endClass ? `dm-link ${endClass}` : "dm-link";
      if (isSafeUrl(String(props.href ?? ""))) {
        node.setAttribute("href", String(props.href));
      } else {
        node.removeAttribute("href");
      }
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noopener noreferrer");
      node.setAttribute("aria-label", props.label);
      setHandler(node, "click", (e) => {
        if (props.disabled) {
          e.preventDefault?.();
          return;
        }
        if (props.onOpen) {
          e.preventDefault?.();
          props.onOpen(props.href);
        } else if (!isSafeUrl(String(props.href ?? ""))) {
          e.preventDefault?.();
        }
      });
      const content = textOf(element) || props.label || props.href || "";
      if (node.textContent !== content) node.textContent = content;
      return;
    }
    case "Text": {
      const classes = ["dm-text", `dm-size-${props.size ?? "md"}`];
      if (props.role === "heading" && props.weight === undefined) classes.push("dm-heading");
      if (props.weight === "bold") classes.push("dm-bold");
      else if (props.weight === "medium") classes.push("dm-medium");
      if (props.mono) classes.push("dm-mono");
      if (props.serif) classes.push("dm-serif");
      if (props.italic) classes.push("dm-italic");
      if (props.line) classes.push(`dm-line-${props.line}`);
      if (props.align) classes.push(`dm-text-align-${props.align}`);
      if (props.truncate) classes.push("dm-truncate");
      if (props.prose) classes.push("dm-prose");
      if (props.maxLines) {
        classes.push("dm-clamp");
        node.style.webkitLineClamp = String(props.maxLines);
      } else if (node.style.webkitLineClamp) {
        node.style.webkitLineClamp = "";
      }
      const lineHeight = props.lineHeight ? `${props.lineHeight}px` : "";
      if (node.style.lineHeight !== lineHeight) node.style.lineHeight = lineHeight;
      if (isColorToken(props.color)) {
        classes.push("dm-own", `dm-own-${props.color.name}`);
        syncOwnColorVars(node, look, props.color);
      } else {
        clearOwnColorVars(node);
        if (props.color) classes.push(`dm-color-${props.color}`);
      }
      if (endClass) classes.push(endClass);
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
      const runs = runsOf(element);
      if (runs) return syncRuns(doc, node, runs, look);
      const content = textOf(element);
      if (node.children.length > 0 || node.textContent !== content) node.textContent = content;
      return;
    }
    case "Press": {
      const at = props.at && placeOf(props.at);
      const place = at ? [at.x, at.y, at.width, at.height].map((ratio: number) => `${ratio * 100}%`) : ["", "", "", ""];
      if (at || node.__dmIsPart) [node.style.left, node.style.top, node.style.width, node.style.height] = place as [string, string, string, string];
      node.__dmIsPart = Boolean(at);
      const isRichButton = props.children.length > 0 && !props.children.every((c: Element) => c.type === "text");
      const classes = ["dm-btn"];
      if (isRichButton || props.width === "fill") classes.push("dm-btn-block");
      if (props.width === "fill") classes.push("dm-w-fill");
      if (props.variant === "ghost") classes.push("dm-ghost");
      else if (props.variant === "solid") classes.push("dm-solid");
      else if (props.variant === "outline") classes.push("dm-outline");
      else if (props.variant === "line") classes.push("dm-line");
      if (props.compact) classes.push("dm-compact");
      if (props.flush) classes.push("dm-flush");
      if (at) classes.push("dm-part");
      if (props.radius && props.radius !== "sm") classes.push(`dm-rad-${props.radius}`);
      if (props.selected) classes.push("dm-selected");
      // A disabled button is gray, unless its color says more than what to press.
      const color = props.disabled && !props.selected && props.variant !== "ghost" && props.variant !== "outline" ? undefined : props.color;
      if (isColorToken(color)) {
        classes.push("dm-own", `dm-own-${color.name}`);
        syncOwnColorVars(node, look, color);
      } else {
        clearOwnColorVars(node);
        if (color) classes.push(`dm-color-${color}`);
      }
      if (props.shadow) classes.push(`dm-shadow-${props.shadow}`);
      if (endClass) classes.push(endClass);
      node.className = classes.join(" ");
      if (!at) node.style.padding = paddingCss(props.padding);
      node.setAttribute("type", "button");
      node.setAttribute("aria-label", props.label);
      node.disabled = Boolean(props.disabled);
      setHandler(node, "click", (e) => {
        if (node.__dmSuppressClick) {
          node.__dmSuppressClick = false;
          return;
        }
        if (!props.disabled) {
          props.onPress({
            shift: Boolean(e.shiftKey),
            mod: Boolean(e.metaKey || e.ctrlKey),
            alt: Boolean(e.altKey),
          });
          if (props.chooseFiles) openFileDialog(node, doc, props.chooseFiles);
        }
      });
      syncInteractiveAttrs(node, props, doc);
      if (props.skipTab || props.keepFocus) node.setAttribute("tabindex", "-1");
      else if (node.getAttribute("tabindex") === "-1") node.removeAttribute("tabindex");
      // A press on a drawing gives the focus to the part that is there.
      setHandler(node, "mousedown", (e) => {
        if (props.keepFocus) return e.preventDefault?.();
        const siblings = Array.from((node.parentNode as DomElement).children);
        const elements = siblings.map((other) => other.__dmElement!);
        if (at || !elements.some((other) => other && isPart(other))) return;
        const rect = node.getBoundingClientRect();
        const part = partAt(elements, ((e.clientX ?? 0) - rect.left) / Math.max(1, rect.width), ((e.clientY ?? 0) - rect.top) / Math.max(1, rect.height));
        e.preventDefault?.();
        isPartPress = true;
        (part ? siblings[elements.indexOf(part)]! : node).focus?.({ preventScroll: true });
        isPartPress = false;
      });
      if (at) {
        if (node.textContent) node.textContent = "";
      } else if (props.children.length === 0) {
        if (node.childNodes.length !== 1 || node.firstChild?.nodeType !== 3 || node.textContent !== props.label) {
          node.textContent = props.label;
        }
      } else {
        patchChildren(doc, node, props.children, look, dpr, -1, false);
      }
      return;
    }
    case "TextArea":
    case "Input": {
      const multiline = type === "TextArea" || Boolean(props.multiline);
      const classes = ["dm-input"];
      if (multiline) classes.push("dm-textarea");
      if (props.variant === "plain") classes.push("dm-plain");
      if (props.width === "fill") classes.push("dm-w-fill");
      else if (props.width === "sidebar") classes.push("dm-w-sidebar");
      if (endClass) classes.push(endClass);
      node.className = classes.join(" ");
      if (multiline) {
        node.setAttribute("rows", String(props.rows ?? 3));
      } else {
        node.setAttribute("type", props.secure ? "password" : "text");
      }
      node.setAttribute("placeholder", String(props.placeholder ?? props.label ?? ""));
      node.setAttribute("aria-label", props.label);
      node.disabled = Boolean(props.disabled);
      syncValue(node, props);
      setHandler(node, "input", (e) => props.onChange(String(e.target?.value ?? "")));
      setHandler(node, "keydown", (e) => {
        if (props.onKey && e.key) {
          const consumed = props.onKey({
            key: e.key,
            text: e.key.length === 1 && !e.metaKey && !e.ctrlKey ? e.key : "",
            shift: Boolean(e.shiftKey),
            mod: Boolean(e.metaKey || e.ctrlKey),
            alt: Boolean(e.altKey),
            control: Boolean(e.ctrlKey),
            repeat: Boolean(e.repeat),
          });
          if (consumed === true) {
            e.preventDefault?.();
            e.stopPropagation?.();
            return;
          }
        }
        if (e.key === "Enter" && (!multiline || (!e.shiftKey && props.onSubmit))) {
          // Without this, a button that gets the focus here would be pressed by the same Enter.
          e.preventDefault?.();
          props.onSubmit?.();
        }
      });
      // Apply ARIA/id attributes after base input setup (without clobbering input keydown handler)
      syncInteractiveAttrs(node, { ...props, onKey: undefined }, doc);
      return;
    }
    case "Scroll": {
      const classes = ["dm-scroll", ...syncGap(node, props.gap)];
      if (props.width === "fill") classes.push("dm-w-fill");
      else if (props.width === "sidebar") classes.push("dm-w-sidebar");
      const isStrip = props.direction === "row";
      if (isStrip) classes.push("dm-strip");
      if (props.height === "fill" || (!isStrip && props.maxHeight === undefined)) classes.push("dm-h-fill");
      if (endClass) classes.push(endClass);
      node.className = classes.join(" ");
      node.style.maxHeight = props.maxHeight !== undefined ? `${props.maxHeight}px` : "";
      if (props.contentHeight !== undefined) {
        classes.push("dm-virtual");
        node.className = classes.join(" ");
        node.style.setProperty?.("--content-height", `${props.contentHeight}px`);
        node.style.setProperty?.("--content-offset", `${props.contentOffset ?? 0}px`);
      }
      if (props.label) node.setAttribute("aria-label", props.label);
      else node.removeAttribute("aria-label");
      syncInteractiveAttrs(node, props, doc);
      // With nothing in it that takes the focus, the keyboard couldn't scroll it.
      const isStop = props.maxHeight !== undefined && !findControl(props.children, (control) => !control.props.disabled && !control.props.skipTab && control.type !== "Canvas");
      if (isStop) node.setAttribute("tabindex", "0");
      else node.removeAttribute("tabindex");
      if (isStop && !props.a11y?.role) node.setAttribute("role", "group");
      if (props.onScroll || props.stickToBottom) {
        setHandler(node, "scroll", () => {
          const top = (isStrip ? node.scrollLeft : node.scrollTop) ?? 0;
          if (node.__dmScroll) node.__dmScroll.told = [...node.__dmScroll.told.slice(-30), top];
          const [all, shown] = isStrip ? [node.scrollWidth, node.clientWidth] : [node.scrollHeight, node.clientHeight];
          const isAtEnd = top >= (all ?? 0) - (shown ?? 0) - 4;
          node.__dmUp = !isAtEnd;
          props.onScroll?.(top, isAtEnd);
        });
      } else if (node.__dmHandlers) {
        node.__dmHandlers.scroll = undefined;
      }
      patchChildren(doc, node, props.children, look, dpr, -1, false);
      if (props.roving) syncRovingTabIndex(node, doc, props.active);
      // Only when the app changes it, so that giving back what `onScroll` said doesn't stop the scrolling.
      if (node.__dmScroll ? node.__dmScroll.value !== props.scrollTop : props.scrollTop !== undefined) {
        const told = node.__dmScroll?.told ?? [];
        node.__dmScroll = { value: props.scrollTop, told };
        if (props.scrollTop !== undefined && !told.includes(props.scrollTop)) {
          const top = props.scrollTop;
          const scroll = () => void (node[isStrip ? "scrollLeft" : "scrollTop"] = top);
          scroll();
          // An element that isn't on the page yet can't scroll.
          if (node.isConnected === false) queueMicrotask(scroll);
        }
      }
      if (props.stickToBottom && !node.__dmUp) {
        measures.push(() => {
          const end = node.scrollHeight;
          return () => void (node.scrollTop = end);
        });
      }
      return;
    }
    case "Grid": {
      const isBento = props.layout === "bento";
      const classes = ["dm-grid", ...syncGap(node, props.gap ?? "sm")];
      if (props.width === "fill") classes.push("dm-w-fill");
      else if (props.width === "sidebar") classes.push("dm-w-sidebar");
      if (endClass) classes.push(endClass);
      node.className = classes.join(" ");
      if (!isBento) {
        node.style.gridTemplateColumns =
          props.columns === "auto"
            ? `repeat(auto-fill, minmax(${props.minColumnWidth ?? 220}px, 1fr))`
            : `repeat(${Math.max(1, Math.floor(props.columns ?? 2))}, minmax(0, 1fr))`;
      }
      if (props.label) node.setAttribute("aria-label", props.label);
      else node.removeAttribute("aria-label");
      syncInteractiveAttrs(node, props, doc);
      patchChildren(doc, node, props.children, look, dpr, -1, false);
      if (isBento) syncBento(node, props, look);
      else if (node.__dmBento) clearBento(node);
      if (props.roving) syncRovingTabIndex(node, doc, props.active);
      return;
    }
    case "Overlay": {
      const kind: "modal" | "popover" | "toast" = props.kind ?? "modal";
      const side = kind === "modal" && props.side ? ` dm-side-${props.side}` : "";
      node.className = `dm-overlay dm-${kind}${side}`;
      node.setAttribute("popover", "manual");
      measures.push(() => () => raise(doc, node, kind));
      // It's over the page, not in the glass that it's written in.
      const around = glassBelow;
      glassBelow = undefined;
      if (kind === "modal") {
        setHandler(node, "click", (e) => {
          if (e.target === node && props.dismissOnOutsidePress !== false) props.onDismiss?.();
        });
        let card = node.children[0];
        if (!card || card.className !== "dm-modal-card") {
          card = doc.createElement("div");
          card.className = "dm-modal-card";
          while (node.children.length > 0) node.removeChild(node.children[node.children.length - 1]!);
          node.appendChild(card);
        }
        card.setAttribute("role", props.a11y?.role ?? "dialog");
        card.setAttribute("aria-modal", "true");
        if (props.label) card.setAttribute("aria-label", props.label);
        patchChildren(doc, card, props.children, look, dpr, -1, false);
      } else {
        const isPopover = kind === "popover";
        node.setAttribute("role", isPopover ? "dialog" : "status");
        if (isPopover) node.style.maxWidth = props.maxWidth ? `min(${props.maxWidth}px, calc(100vw - 32px))` : "";
        else node.setAttribute("aria-live", "polite");
        if (props.label) node.setAttribute("aria-label", props.label);
        syncInteractiveAttrs(node, props, doc);
        patchChildren(doc, node, props.children, look, dpr, -1, false);
        if (isPopover && (props.anchor || props.anchorPoint)) measures.push(() => () => placePopover(doc, node, props));
      }
      glassBelow = around;
      return;
    }
    case "Choice": {
      node.className = endClass ? `dm-choice ${endClass}` : "dm-choice";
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
        btn.setAttribute("tabindex", opt.value === props.value || (i === 0 && !opts.some(({ value }) => value === props.value)) ? "0" : "-1");
        setHandler(btn, "click", () => {
          if (!props.disabled && opt.value !== props.value) props.onChange(opt.value);
        });
      }
      setHandler(node, "keydown", (e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        const at = opts.findIndex(({ value }) => value === props.value) + (e.key === "ArrowLeft" ? -1 : 1);
        if (props.disabled || !opts[at]) return;
        e.preventDefault?.();
        e.stopPropagation?.();
        props.onChange(opts[at]!.value);
        node.children[at]?.focus?.();
      });
      return;
    }
    case "Canvas": {
      const decorative = Boolean(props.plain && !props.onStart && !props.onMove);
      const classes = ["dm-canvas"];
      if (decorative) classes.push("dm-canvas-plain");
      if (!props.plain) classes.push("dm-box");
      if (endClass) classes.push(endClass);
      node.className = classes.join(" ");
      if (decorative) {
        node.setAttribute("aria-hidden", "true");
        node.removeAttribute("role");
        node.removeAttribute("aria-label");
      } else {
        node.removeAttribute("aria-hidden");
        node.setAttribute("role", "img");
        node.setAttribute("aria-label", props.label);
      }
      const pointOf = (e: DomEvent): Point => {
        const rect = node.getBoundingClientRect();
        const scale = canvasScale(props.width, rect.width);
        return {
          x: Math.max(0, Math.min(props.width, ((e.clientX ?? 0) - rect.left) / scale)),
          y: Math.max(0, Math.min(props.height, ((e.clientY ?? 0) - rect.top) / scale)),
        };
      };
      setHandler(node, "pointerdown", (e) => {
        if (props.disabled) return;
        node.__dmDrawing = true;
        if (e.pointerId !== undefined) node.setPointerCapture?.(e.pointerId);
        props.onStart?.(pointOf(e));
      });
      setHandler(node, "pointermove", (e) => {
        if (!node.__dmDrawing || props.disabled) return;
        props.onMove?.(pointOf(e));
      });
      if (props.id !== undefined) node.setAttribute("id", String(props.id));
      setHandler(node, "pointerup", (e) => {
        if (node.__dmDrawing) props.onEnd?.();
        node.__dmDrawing = false;
        if (e.pointerId !== undefined) node.releasePointerCapture?.(e.pointerId);
      });
      setHandler(node, "pointercancel", (e) => {
        if (node.__dmDrawing) props.onEnd?.();
        node.__dmDrawing = false;
        if (e.pointerId !== undefined) node.releasePointerCapture?.(e.pointerId);
      });
      node.style.width = `${props.width}px`;
      node.style.height = "auto";
      node.style.aspectRatio = `${props.width} / ${props.height}`;
      measures.push(() => paintCanvas(node as DomCanvas, element, look, dpr));
      if (!node.__dmPaint) watchSize(node);
      node.__dmPaint = () => paintCanvas(node as DomCanvas, element, look, dpr)();
      return;
    }
    case "Surface": {
      const isSidebar = props.width === "sidebar";
      const color = props.color ?? (isSidebar ? "surfaceLow" : "surface");
      const colorName = isColorToken(color) ? color.name : color;
      const palName = paletteNameOf(props.palette);
      const radius = props.radius ?? (isSidebar ? "none" : "md");
      const border = props.border ?? (isSidebar ? "none" : undefined);
      const classes = ["dm-surface"];
      if (color && color !== "surface") {
        if (isColorToken(color)) classes.push("dm-own", `dm-own-${color.name}`);
        else classes.push(isOwnColor(color) ? `dm-own dm-own-${color}` : `dm-${color}`);
      }
      if (palName !== undefined) classes.push(`dm-palette-${palName}`);
      if (typeof props.padding === "string" && props.padding !== "md") classes.push(`dm-pad-${props.padding}`);
      if (radius && radius !== "md") classes.push(`dm-rad-${radius}`);
      if (border === "none") classes.push("dm-border-none");
      else if (border === "strong") classes.push("dm-border-strong");
      if (props.shadow) classes.push(`dm-shadow-${props.shadow}`);
      if (props.width === "fill") classes.push("dm-w-fill");
      else if (isSidebar) classes.push("dm-w-sidebar");
      if (props.height === "fill" || isSidebar) classes.push("dm-h-fill");
      if (endClass) classes.push(endClass);
      const scoped = scopedLook(look, props);
      const glass = props.glass ? scoped.glass[colorName as GlassTone] : undefined;
      const around = glassBelow;
      const isClear = around?.tone === colorName;
      if (glass) classes.push("dm-glass", `dm-glass-${colorName}`, ...(isClear ? ["dm-glass-clear"] : []));
      node.className = classes.join(" ");
      node.style.maxWidth = props.maxWidth ? `${props.maxWidth}px` : "";
      // A row that is as wide as what is in it has room for all of that width, not only for the text.
      node.style.setProperty?.("--most", node.style.maxWidth);
      node.style.setProperty?.("--sidebar-width", isSidebar && props.maxWidth ? `${props.maxWidth}px` : "");
      node.style.padding = typeof props.padding === "string" ? "" : paddingCss(props.padding);
      node.style.minHeight = props.minHeight !== undefined ? `${props.minHeight}px` : "";
      if (props.label) node.setAttribute("aria-label", props.label);
      else node.removeAttribute("aria-label");
      syncInteractiveAttrs(node, props, doc);
      // The stylesheet has each palette in the theme of the page. A surface with its own theme or standalone PaletteToken brings its colors.
      const isStandalonePalette = isPaletteToken(props.palette) && !(palName! in (look.design.palettes ?? {}));
      const own = props.theme === undefined && !(palName !== undefined && (hasOwnTheme || ownPalettes.has(palName) || isStandalonePalette)) ? undefined : scoped;
      const vars = new Map(own && cssColors(own));
      // Propagate concentric corner-radius cap to nested surfaces when padding enters the outer arc.
      const padPx =
        typeof props.padding === "number"
          ? props.padding
          : typeof props.padding === "object"
            ? Math.min(
                typeof props.padding.x === "number" ? props.padding.x : props.padding.x === "none" ? 0 : scoped.space[props.padding.x as keyof Look["space"]],
                typeof props.padding.y === "number" ? props.padding.y : props.padding.y === "none" ? 0 : scoped.space[props.padding.y as keyof Look["space"]],
              )
            : props.padding === "none"
              ? 0
              : props.padding === "xs"
                ? 2
                : props.padding === "sm"
                  ? 8
                  : scoped.space[(props.padding ?? "md") as keyof Look["space"]];
      const outerR = radius === "none" ? 0 : scoped.radius[radius as keyof Look["radius"]];
      if (outerR > 0 && outerR < 999 && padPx < outerR) {
        vars.set("--dm-inner-r", `${Math.max(2, outerR - padPx - (border === "none" ? 0 : 1))}px`);
      }
      if (isColorToken(color) && !(color.name in scoped.color)) {
        const c = ownColorOf(scoped, color);
        vars.set("--own", hex(c.fill));
        vars.set("--own-on", hex(c.on));
        vars.set("--own-tint", hex(c.tint.fill));
        vars.set("--own-tint-border", hex(c.tint.border));
        vars.set("--own-ink", hex(c.ink));
      }
      if (glass) {
        const below = hex(scoped.color[colorName as GlassTone]);
        // Together with the glass below, it covers as much as it would alone.
        if (around && !isClear) vars.set("--glass", `${glass.opacity === 1 ? 100 : Math.round((1 - (1 - glass.opacity) / (1 - Math.min(around.opacity, glass.opacity))) * 100)}%`);
        if (colorName === "control") vars.set("--control-solid", below);
        for (const [name, value] of cssColors(scoped)) if ((colorName === "surface" ? ON_CONTENT_GLASS : ON_GLASS).test(name)) vars.set(name, overlayHex(below, value));
      }
      for (const name of node.__dmVars?.keys() ?? []) if (!vars.has(name)) node.style.setProperty?.(name, "");
      for (const [name, value] of vars) if (node.__dmVars?.get(name) !== value) node.style.setProperty?.(name, value);
      node.__dmVars = vars;
      // A tint has a color for its own text.
      node.style.color = own && ["surface", "surfaceLow", "surfaceHigh", "control"].includes(colorName) ? "var(--text)" : "";
      glassBelow = glass ? { tone: colorName as GlassTone, opacity: glass.opacity } : undefined;
      patchChildren(doc, node, props.children, scoped, dpr, -1, false);
      glassBelow = around;
      if (props.roving) syncRovingTabIndex(node, doc, props.active);
      return;
    }
    default: {
      const isRow = props.direction === "row";
      const hasSidebar = isRow && props.children.some((c: Element) => c.props?.width === "sidebar");
      const gap = props.gap ?? (hasSidebar ? "none" : "sm");
      const divided = props.divided !== undefined ? props.divided : hasSidebar;
      const classes = ["dm-stack", ...syncGap(node, gap)];
      if (props.children.some(isPart)) classes.push("dm-parts");
      if (isRow) {
        classes.push("dm-row");
        if (props.children.some((c: Element) => c.props?.width === "fill" || c.props?.width === "sidebar")) classes.push("dm-flex-row");
        if (props.endCount > 0 || (props.spread && props.children.length > 1)) classes.push("dm-has-end");
        if (divided && gap === "none") classes.push("dm-row-divided");
      }
      if (props.width === "fill") classes.push("dm-w-fill");
      else if (props.width === "sidebar") classes.push("dm-w-sidebar");
      if (props.height === "fill" || hasSidebar) classes.push("dm-h-fill");
      if (props.isDocked) classes.push("dm-docked");
      if (!isRow && props.justify) classes.push(`dm-justify-${props.justify}`);
      if (props.indent) classes.push(props.guide ? "dm-guide" : `dm-indent-${props.indent}`);
      const align = props.align ?? (isRow && props.minHeight !== undefined ? "center" : undefined);
      if (align) classes.push(`dm-align-${align}`);
      node.style.minHeight = props.minHeight !== undefined ? `${props.minHeight}px` : "";
      node.style.padding = paddingCss(props.padding, props.indent ? (props.guide ? 12 : props.indent === "sm" ? 16 : 28) : 0);
      if (props.isDocked) {
        const { right, bottom, left } = paddingSides(props.padding);
        node.style.setProperty?.("--dock-at", `auto ${right} ${bottom} ${left}`);
      }
      if (isRow && props.minHeight !== undefined) classes.push("dm-least");
      if (props.divided && (!isRow || gap !== "none")) classes.push("dm-divided");
      if (endClass) classes.push(endClass);
      node.className = classes.join(" ");
      node.style.maxWidth = props.maxWidth ? `${props.maxWidth}px` : "";
      // A row that is as wide as what is in it has room for all of that width, not only for the text.
      node.style.setProperty?.("--most", node.style.maxWidth);
      if (props.label) node.setAttribute("aria-label", props.label);
      else node.removeAttribute("aria-label");
      syncInteractiveAttrs(node, props, doc);
      const endStart = isRow
        ? props.endCount > 0
          ? props.children.length - props.endCount
          : props.spread && props.children.length > 1
            ? 1
            : -1
        : props.endCount > 0
          ? props.children.length - props.endCount - (props.isDocked ? 1 : 0)
          : -1;
      if (props.onSize) watchRoom(node);
      patchChildren(doc, node, props.children, look, dpr, endStart, isRow);
      if (props.isDocked) watchDock(node);
      if (props.roving) syncRovingTabIndex(node, doc, props.active);
    }
  }
}

/** Places the cards. It does so again when the grid gets another width, because that can change the number of columns. */
function syncBento(node: DomElement, props: any, look: Look): void {
  const gap = typeof props.gap === "number" ? props.gap : props.gap === "none" ? 0 : look.space[(props.gap ?? "sm") as keyof Look["space"]];
  const most = props.columns === "auto" ? Infinity : (props.columns ?? BENTO_COLUMNS);
  const tiles = (props.children as Element[]).map(({ type, props: { tile } }) => (type === "Overlay" ? null : tile));
  const previous = node.__dmBento;
  const bento: NonNullable<DomElement["__dmBento"]> = { observer: previous?.observer, place: () => measure()() };
  node.__dmBento = bento;

  function measure(): () => void {
    // A new page isn't in the document yet. The observer then runs before the browser shows it.
    const width = node.clientWidth;
    const columns = width
      ? columnsThatFit(width, gap, props.minColumnWidth ?? BENTO_MIN_COLUMN, most)
      : Math.max(1, Number.isFinite(most) ? Math.floor(most) : BENTO_COLUMNS);
    return () => place(columns);
  }

  function place(columns: number): void {
    const { cells, evenRows } = packBento(
      tiles.filter((tile) => tile !== null),
      columns,
    );
    node.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
    node.style.gridTemplateRows = evenRows.map((isEven) => (isEven ? "1fr" : "auto")).join(" ");
    let next = 0;
    for (const [index, tile] of tiles.entries()) {
      const child = node.children[index];
      if (tile === null || !child) continue;
      const cell = cells[next++]!;
      child.style.gridColumn = `${cell.column + 1} / span ${cell.columns}`;
      child.style.gridRow = `${cell.row + 1} / span ${cell.rows}`;
    }
  }

  if (!bento.observer && typeof ResizeObserver !== "undefined") {
    bento.observer = new ResizeObserver(() => node.__dmBento?.place());
    bento.observer.observe(node);
  }
  measures.push(measure);
}

function clearBento(node: DomElement): void {
  node.__dmBento?.observer?.disconnect();
  node.__dmBento = undefined;
  node.style.gridTemplateRows = "";
  for (let i = 0; i < node.children.length; i++) {
    const { style } = node.children[i]!;
    style.gridColumn = style.gridRow = "";
  }
}

/** What gets the focus once the page has the new elements. */
let nextFocus: DomElement | undefined;

/** The page's element for what the app shows. */
function domOf(root: DomElement, element: Element): DomElement | undefined {
  if (root.__dmElement === element) return root;
  for (let i = 0; i < root.children.length; i++) {
    const found = domOf(root.children[i]!, element);
    if (found) return found;
  }
  return undefined;
}

function tabStopIn(node: DomElement): DomElement | undefined {
  if (node.tagName === "BUTTON" && !node.disabled && node.getAttribute("tabindex") === "0") return node;
  for (let i = 0; i < node.children.length; i++) {
    const found = tabStopIn(node.children[i]!);
    if (found) return found;
  }
  return undefined;
}

function syncRovingTabIndex(container: DomElement, doc: DomDocument, activeId?: string | null): void {
  const focusables: DomElement[] = [];
  const collect = (n: DomElement) => {
    for (let i = 0; i < n.children.length; i++) {
      const c = n.children[i]!;
      if (c.tagName === "BUTTON" || c.tagName === "INPUT" || c.tagName === "TEXTAREA" || c.tagName === "A") {
        focusables.push(c);
      } else if (c.__dmElement?.type !== "Overlay") {
        // A submenu is a group of its own.
        collect(c);
      }
    }
  };
  collect(container);
  if (focusables.length === 0) return;
  const wanted = typeof activeId === "string" ? focusables.find((c) => !c.disabled && c.getAttribute("id") === activeId) : undefined;
  const current = focusables.find((c) => !c.disabled && c === doc.activeElement);
  if (wanted && current && wanted !== current && container.__dmActive !== undefined && container.__dmActive !== activeId) nextFocus = wanted;
  container.__dmActive = activeId;
  container.__dmStop = focusedIn(container, doc);
  const active =
    (nextFocus === wanted ? wanted : undefined) ??
    current ??
    wanted ??
    focusables.find((c) => !c.disabled && (c.getAttribute("aria-pressed") === "true" || c.className.includes("dm-selected"))) ??
    focusables.find((c) => !c.disabled);
  for (const c of focusables) {
    if (c.__dmElement?.props.skipTab || c.__dmElement?.props.keepFocus) continue;
    c.setAttribute("tabindex", c === active ? "0" : "-1");
  }
}

function reconcileKeyOf(element: Element): string | undefined {
  const { type, props } = element;
  if (props?.key !== undefined) return `k:${String(props.key)}`;
  if (props?.id !== undefined) return `id:${String(props.id)}`;
  if ((type === "Input" || type === "TextArea" || type === "Canvas") && props?.label) {
    return `c:${type}:${String(props.label)}`;
  }
  return undefined;
}

/**
 * Shows an overlay above everything that is open already, except toasts. It's in the top layer, because glass holds and
 * cuts off what is fixed in it. `.dm-overlay` undoes the look that browsers give a popover.
 */
function raise(doc: DomDocument, node: DomElement, kind: "modal" | "popover" | "toast"): void {
  if (!node.showPopover || node.matches?.(":popover-open")) return;
  node.showPopover();
  if (kind === "toast") return;
  for (const toast of doc.querySelectorAll?.(".dm-toast") ?? []) {
    toast.hidePopover?.();
    toast.showPopover?.();
  }
}

/** Only once all of a render is in the document, because before that a popover has no size. */
function placePopover(doc: DomDocument, node: DomElement, props: any): void {
  const win = globalThis as unknown as DomWindow;
  const at = props.anchor && doc.getElementById(props.anchor)?.getBoundingClientRect();
  if (props.anchor && !at) return;
  // Where it was before can leave it less room than it needs.
  node.style.left = "0";
  const { x, y } = computeAnchoredPosition(
    at ? { x: at.left, y: at.top, width: at.width, height: at.height } : { ...props.anchorPoint, width: 0, height: 0 },
    node.getBoundingClientRect(),
    { x: 0, y: 0, width: win.innerWidth ?? 1024, height: win.innerHeight ?? 768 },
    props,
  );
  node.style.left = `${Math.round(x)}px`;
  node.style.top = `${Math.round(y)}px`;
}

const OWN_VAR_NAMES = ["--own", "--own-on", "--own-tint", "--own-tint-border", "--own-ink"] as const;

/** Sets inline `--own*` vars only when a standalone `ColorToken` isn't pre-registered in `design.customColors`. */
function syncOwnColorVars(node: DomElement, look: Look, token: ColorToken): void {
  if (token.name in look.color) return clearOwnColorVars(node);
  const c = ownColorOf(look, token);
  node.style.setProperty?.("--own", hex(c.fill));
  node.style.setProperty?.("--own-on", hex(c.on));
  node.style.setProperty?.("--own-tint", hex(c.tint.fill));
  node.style.setProperty?.("--own-tint-border", hex(c.tint.border));
  node.style.setProperty?.("--own-ink", hex(c.ink));
}

function clearOwnColorVars(node: DomElement): void {
  for (const name of OWN_VAR_NAMES) node.style.setProperty?.(name, "");
}

/** Each is also the name of a class, after `dm-`. */
const RUN_FLAGS = ["mono", "serif", "italic", "mark", "bar"] as const;

/** One element for each part of a `Text` that looks different. */
function syncRuns(doc: DomDocument, node: DomElement, runs: TextRun[], look: Look): void {
  if (node.children.length === 0) node.textContent = "";
  while (node.children.length > runs.length) node.removeChild(node.children[node.children.length - 1]!);
  runs.forEach((run, index) => {
    const { text, color, weight, mark, bar } = run;
    let part = node.children[index];
    if (!part) node.appendChild((part = doc.createElement("span")));
    const colorClass = isColorToken(color) ? `dm-own dm-own-${color.name}` : color ? `dm-color-${color}` : "";
    const classes = [colorClass, weight && `dm-${weight}`, ...RUN_FLAGS.map((name) => run[name] && `dm-${name}`)].filter(Boolean).join(" ");
    if (part.className !== classes) part.className = classes;
    if (isColorToken(color)) syncOwnColorVars(part, look, color);
    else clearOwnColorVars(part);
    part.style.background = isColorToken(mark)
      ? mark.name in look.color
        ? `var(--own-${mark.name}-tint)`
        : hex(ownColorOf(look, mark).tint.fill)
      : mark
        ? `var(--tint-${mark})`
        : "";
    if (bar) {
      const barVal = isColorToken(bar)
        ? bar.name in look.color
          ? `var(--own-${bar.name}-ink)`
          : hex(ownColorOf(look, bar).ink)
        : `var(--tint-${bar}-ink)`;
      part.style.setProperty?.("--bar", barVal);
    }
    if (part.textContent !== text) part.textContent = text;
  });
}

function patchChildren(
  doc: DomDocument,
  parent: DomElement,
  elements: Element[],
  look: Look,
  dpr: number,
  endStart: number,
  parentIsRow: boolean,
): void {
  const oldNodes: DomElement[] = [];
  for (let i = 0; i < parent.children.length; i++) if (parent.children[i] !== parent.__dmBackdrop?.canvas) oldNodes.push(parent.children[i]!);

  const keyed = new Map<string, DomElement>();
  for (const old of oldNodes) {
    if (old.__dmKey !== undefined && !keyed.has(String(old.__dmKey))) {
      keyed.set(String(old.__dmKey), old);
    }
  }

  const used = new Set<DomElement>();
  const nextNodes = new Array<DomElement>(elements.length);

  for (let i = 0; i < elements.length; i++) {
    const element = elements[i]!;
    const tag = tagFor(element);
    // Only an element of the same type takes over a node, so nothing that the other type set stays on it.
    const kind = `${element.type} ${tag}`;
    const rkey = reconcileKeyOf(element);
    let child: DomElement | undefined;

    if (rkey !== undefined) {
      const match = keyed.get(rkey);
      if (match && !used.has(match) && match.__dmKind === kind) child = match;
    }
    if (!child) {
      const positional = oldNodes[i];
      if (positional && !used.has(positional) && positional.__dmKey === undefined && positional.__dmKind === kind) {
        child = positional;
      }
    }
    if (!child) {
      child = doc.createElement(tag);
      child.__dmKind = kind;
    }

    child.__dmKey = rkey;
    used.add(child);
    nextNodes[i] = child;
    const endClass = i === endStart ? (parentIsRow ? "dm-end-first" : "dm-end-col") : "";
    syncElement(doc, child, element, look, dpr, endClass);
    syncBackdrop(doc, child);
  }

  for (const old of oldNodes) {
    if (!used.has(old)) {
      if (old.__dmDrag?.active) {
        const s = old.__dmDrag;
        old.__dmDrag = undefined;
        s.stopListening?.();
        old.__dmDragEnd?.({ ...buildDomDragEvent(old, s, doc), cancelled: true });
      }
      parent.removeChild(old);
    }
  }
  for (let i = 0; i < nextNodes.length; i++) {
    const want = nextNodes[i]!;
    const at = parent.children[i];
    if (at !== want) parent.insertBefore(want, at ?? null);
  }
}

const overlaysIn = new WeakMap<Element, Element[]>();

/** The open modals and popovers. The last one is on top. */
function blockingOverlays(elements: Element[]): Element[] {
  const found: Element[] = [];
  for (const element of elements) {
    let inside = overlaysIn.get(element);
    if (!inside) {
      const { children, open, kind } = element.props;
      inside = blockingOverlays(children ?? []);
      if (element.type === "Overlay" && open !== false && kind !== "toast") inside.unshift(element);
      overlaysIn.set(element, inside);
    }
    found.push(...inside);
  }
  return found;
}

function resolveSyncUrl(options: WebMountOptions): string | undefined {
  if (options.sync?.url) return options.sync.url;
  if (options.server) return `${options.server.replace(/\/$/, "")}/sync`;
  return undefined;
}

/** Mounts a declarative Doomed `app(...)` into a browser DOM root element. */
export function mountWebApp(definition: App<any>, options: WebMountOptions): WebAppHandle {
  const win = globalThis as unknown as DomWindow;
  const doc = win.document;
  let currentDefinition = definition;
  let currentDesign = options.design;
  const appKey = options.storageKey ?? currentDefinition.title;
  const syncUrl = resolveSyncUrl(options);

  let engine = new Engine(currentDefinition, undefined, false, false);
  const media = win.matchMedia?.("(prefers-color-scheme: dark)");
  let themeOverride: "system" | "light" | "dark" = currentDesign?.theme ?? "system";
  let userToggledTheme = false;
  const resolvedDark = () => (themeOverride === "system" ? Boolean(media?.matches) : themeOverride === "dark");
  const resolvedDesign = () =>
    currentDesign || themeOverride !== "system" || ownPalettes.size > 0
      ? { ...currentDesign, theme: themeOverride, ...(ownPalettes.size > 0 && { palettes: { ...currentDesign?.palettes, ...Object.fromEntries(ownPalettes) } }) }
      : undefined;
  let look = lookOf(resolvedDesign(), resolvedDark(), Boolean(media?.matches));
  let elements: Element[] = [];
  let renderQueued = false;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let rafId: number | undefined;
  const intervals = new Map<string, { every: number; timer: ReturnType<typeof setInterval> }>();
  let frameTimers: string[] = [];
  let disposed = false;

  const findDomByLabel = (root: DomElement, label: string): DomElement | undefined => {
    if (
      (root.getAttribute("id") === label || root.getAttribute("aria-label") === label) &&
      (root.tagName === "INPUT" || root.tagName === "TEXTAREA" || root.tagName === "BUTTON" || root.tagName === "A")
    ) {
      return root;
    }
    for (let i = 0; i < root.children.length; i++) {
      const found = findDomByLabel(root.children[i]!, label);
      if (found) return found;
    }
    return undefined;
  };

  let askedFocus: string | undefined;
  const uiControls = {
    copy: (text: string) => {
      try {
        // The browser can refuse, for example while the page doesn't have the focus.
        (win as any).navigator?.clipboard?.writeText?.(text)?.catch?.(() => {});
      } catch {}
    },
    openUrl: (url: string) => {
      if (isSafeUrl(url)) (win as any).open?.(url, "_blank", "noopener,noreferrer");
    },
    setTheme: (theme: "system" | "light" | "dark") => {
      if (themeOverride === theme) return;
      userToggledTheme = true;
      themeOverride = theme;
      look = lookOf(resolvedDesign(), resolvedDark(), Boolean(media?.matches));
      // The stylesheet has the theme that the page started with.
      hasOwnTheme = true;
      const page = doc.documentElement?.style;
      for (const [name, value] of cssColors(look)) page?.setProperty?.(name, value);
      page?.setProperty?.("color-scheme", resolvedDark() ? "dark" : "light");
      scheduleRender();
      paintCursorOverlay();
    },
    get theme() {
      return themeOverride;
    },
    setPalette: (name: string | PaletteToken, colors: Colors) => {
      ownPalettes.set(paletteNameOf(name)!, colors);
      look = lookOf(resolvedDesign(), resolvedDark(), Boolean(media?.matches));
      scheduleRender();
    },
    focus: (label: string) => {
      // What it names is often only there once the page shows what the action changed.
      askedFocus = label;
      scheduleRender();
    },
  };
  engine.setUi(uiControls);

  const storage = options.storage ?? new IdbSyncStorage(appKey);
  const authStorage = new WebAuthStorage(appKey);
  const cursorOverlay = new CursorOverlay();
  const peerNodes = new Map<string, { root: DomElement; dot: DomElement; pill: DomElement }>();
  let cursorLayer: DomElement | undefined;
  let transport: SyncTransport | undefined;
  let coordinator: WebTabCoordinator | undefined;
  let lastPointerSent = -Infinity;
  let lastPointerX = NaN;
  let lastPointerY = NaN;

  let hasSync = Boolean(engine.syncSchema);
  let hasCursors = Boolean(engine.syncSchema?.presence.cursors);
  let cursorsBound = false;
  let hydrated = !(hasSync || options.storageKey);
  const earlyEntries: Entry[] = [];

  const act = (name: string, input: any) => void apply({ type: "action", name, input, by: "person" });
  const widgetAct = (id: string, transition: string, input: any) => void apply({ type: "widget", id, transition, input });

  function scheduleSave(): void {
    if (saveTimer !== undefined || disposed) return;
    saveTimer = setTimeout(() => {
      saveTimer = undefined;
      if (!disposed) storage.saveFeatureState(1, engine.savedState());
    }, 150);
  }

  const isStill = () => look.reducedMotion || Boolean(win.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  doc.__dmGlide ??= createGlide({
    look: () => look,
    reduced: isStill,
    frame: (run) => win.requestAnimationFrame(run),
    cancel: (id) => win.cancelAnimationFrame(id),
    now: () => performance.now(),
  });

  /** The open modals and popovers, and what had the focus before each. */
  let openOverlays: { key: string; before: DomElement | null; anchor?: string }[] = [];
  const isTyping = () => doc.activeElement?.tagName === "INPUT" || doc.activeElement?.tagName === "TEXTAREA";
  const hasNoFocus = () => !doc.activeElement || doc.activeElement === doc.body || doc.activeElement.isConnected === false;

  /** An opened modal or menu gets the focus, and what had it before gets it back. */
  function followOverlays(focusedBefore: DomElement | null): void {
    const open = blockingOverlays(elements);
    const keys = open.map(overlayKey);
    const closed = openOverlays.find(({ key }) => !keys.includes(key));
    openOverlays = openOverlays.filter(({ key }) => keys.includes(key));
    if (closed && (hasNoFocus() || !isInside(doc.activeElement, options.root))) {
      // What had the focus can be gone, such as the menu before this one. Then what opened it gets the focus.
      const { before, anchor } = closed;
      const isGone = !before || before === doc.body || before.isConnected === false;
      (isGone && anchor ? doc.getElementById(anchor) : before)?.focus?.();
    }
    for (const overlay of open) {
      const key = overlayKey(overlay);
      if (openOverlays.some((known) => known.key === key)) continue;
      const { anchor } = overlay.props;
      // The next menu of a menu bar takes the place of the last one, so the focus goes back to its own button.
      openOverlays.push({ key, before: closed && anchor ? null : focusedBefore, anchor });
      const node = domOf(options.root, overlay);
      if (!node || isInside(doc.activeElement, node)) continue;
      const target = overlayFocus(overlay, isTyping());
      if (target) domOf(node, target)?.focus?.();
    }
  }
  const routerFeat = (): RouterFeature | undefined =>
    currentDefinition.features.find((f): f is RouterFeature => Boolean((f as any).router));
  const locationPath = (): string => `${win.location?.pathname ?? "/"}${win.location?.search ?? ""}`;
  let lastSyncedUrl = "";
  let syncingFromPopstate = false;

  const syncUrlEnabled = options.syncUrl !== false;
  const webMcpEnabled = options.webMcp !== false;

  /** Opens the page that the address names. It wins over the page that was saved on the last visit. */
  function openLocation(): void {
    const rf = routerFeat();
    if (!syncUrlEnabled || !win.location?.pathname || !rf) return;
    lastSyncedUrl = locationPath();
    if (engine.state[rf.router.name]?.path === lastSyncedUrl) return;
    engine.apply({ type: "action", name: `${rf.router.name}.replace`, input: { path: lastSyncedUrl }, by: "person", at: Date.now(), seed: 1 });
  }
  openLocation();

  function isRootFullBleed(els: readonly Element[]): boolean {
    if (look.hasExplicitPage) return look.page === 0;
    const flow = els.filter((e) => e.type !== "Overlay");
    if (flow.length !== 1) return false;
    const root = flow[0]!;
    if (root.props?.height === "fill") return true;
    return root.type === "Stack" && root.props?.direction === "row" && Array.isArray(root.props?.children)
      && (root.props.children as Element[]).some((c) => c.props?.width === "sidebar");
  }

  const fold = new SidebarFold(scheduleRender);

  /** What the page shows. */
  let shown: { elements: Element[]; look: Look } | undefined;

  /** After a `"frame"` timer, often only a `backdrop` changed. Then the rest of the page stays as it is. */
  function renderFrame(): void {
    if (!shown || disposed) return renderNow();
    const next = fold.fit(engine.render(act, widgetAct), win.innerWidth ?? 1024, look.layout.sidebar);
    if (next !== shown.elements || look !== shown.look || routerFeat()) return renderNow();
    renderQueued = false;
    paintBackdrops(options.root, look, Math.max(1, win.devicePixelRatio ?? 1), isStill);
  }

  function renderNow(): void {
    renderQueued = false;
    if (disposed) return;
    elements = fold.fit(engine.render(act, widgetAct), win.innerWidth ?? 1024, look.layout.sidebar);
    shown = { elements, look };
    const fullBleed = isRootFullBleed(elements);
    const rootClasses = (options.root.className || "").split(/\s+/).filter((c) => c && c !== "dm-full-bleed");
    if (fullBleed) rootClasses.push("dm-full-bleed");
    options.root.className = rootClasses.join(" ");
    const focusedBefore = doc.activeElement;
    const focusedId = focusedBefore?.getAttribute?.("id");
    const dpr = Math.max(1, win.devicePixelRatio ?? 1);
    nextFocus = undefined;
    let group = focusedBefore as DomNode | null;
    while (group && group !== options.root && (group as DomElement).__dmActive === undefined) group = group.parentNode;
    const patch = () => {
      // In another width, canvases can get another size.
      pageWidth = win.innerWidth;
      patchChildren(doc, options.root, elements, look, dpr, -1, false);
      for (const finish of measures.splice(0).map((measure) => measure())) finish();
      paintBackdrops(options.root, look, dpr, isStill);
    };
    if (doc.__dmGlide) doc.__dmGlide.around(patch);
    else patch();
    doc.__dmDragged?.__dmFollow?.();
    // An element that changed place loses the focus.
    if (hasNoFocus() && focusedBefore && focusedBefore !== doc.body && isInside(focusedBefore, options.root)) focusedBefore.focus?.({ preventScroll: true });
    // One that went into another part of the page is a new element there, with the same id.
    if (hasNoFocus() && focusedBefore?.isConnected === false && focusedId) doc.getElementById(focusedId)?.focus?.({ preventScroll: true });
    (nextFocus as DomElement | undefined)?.focus?.();
    nextFocus = undefined;
    // It went away, such as a removed row. The Tab stop of its group gets the focus.
    if (group && group !== options.root && hasNoFocus() && focusedBefore?.isConnected === false) tabStopIn(group as DomElement)?.focus?.();
    if (askedFocus !== undefined) findDomByLabel(options.root, askedFocus)?.focus?.();
    askedFocus = undefined;
    followOverlays(focusedBefore);
    const rf = routerFeat();
    if (rf) {
      const curPath = String(engine.state[rf.router.name]?.path ?? rf.router.initial);
      const resolved = rf.router.resolve(curPath, engine.state);
      doc.title = resolved.title ?? currentDefinition.title;
      if (syncUrlEnabled && !syncingFromPopstate && curPath !== lastSyncedUrl) {
        lastSyncedUrl = curPath;
        win.history?.pushState?.({ path: curPath }, "", curPath);
      }
    } else {
      doc.title = currentDefinition.title;
    }
  }

  function scheduleRender(): void {
    if (renderQueued || disposed) return;
    renderQueued = true;
    queueMicrotask(() => {
      if (renderQueued) renderNow();
    });
  }

  function ensureCursorLayer(): DomElement | undefined {
    if (cursorLayer) return cursorLayer;
    if (!doc.body) return undefined;
    cursorLayer = doc.createElement("div");
    cursorLayer.className = "dm-cursors";
    cursorLayer.setAttribute("aria-hidden", "true");
    doc.body.appendChild(cursorLayer);
    return cursorLayer;
  }

  function paintCursorOverlay(): void {
    if (!hasCursors) return;
    const layer = ensureCursorLayer();
    if (!layer) return;
    const scrollX = win.scrollX ?? 0;
    const scrollY = win.scrollY ?? 0;
    const active = new Set<string>();
    for (const c of cursorOverlay.all()) {
      active.add(c.clientId);
      let node = peerNodes.get(c.clientId);
      if (!node) {
        const root = doc.createElement("div");
        root.className = "dm-peer-cursor";
        const dot = doc.createElement("div");
        dot.className = "dm-peer-dot";
        const pill = doc.createElement("span");
        pill.className = "dm-peer-pill";
        root.appendChild(dot);
        root.appendChild(pill);
        layer.appendChild(root);
        node = { root, dot, pill };
        peerNodes.set(c.clientId, node);
      }
      const color = hex(look.color[c.color]);
      node.dot.style.background = color;
      node.pill.style.background = color;
      if (node.pill.textContent !== c.label) node.pill.textContent = c.label;
      node.root.style.transform = `translate3d(${Math.round(c.x - scrollX)}px, ${Math.round(c.y - scrollY)}px, 0)`;
    }
    for (const [id, node] of [...peerNodes]) {
      if (!active.has(id)) {
        layer.removeChild(node.root);
        peerNodes.delete(id);
      }
    }
  }

  function ensureRaf(): void {
    if (disposed || rafId !== undefined) return;
    if (frameTimers.length > 0 || cursorOverlay.isMoving) {
      rafId = win.requestAnimationFrame(stepFrame);
    }
  }

  function stepFrame(): void {
    rafId = undefined;
    if (disposed) return;
    if (frameTimers.length > 0) {
      for (const name of [...frameTimers]) apply({ type: "timer", name });
      renderFrame();
    }
    if (cursorOverlay.isMoving) {
      cursorOverlay.step(performance.now());
      paintCursorOverlay();
    }
    ensureRaf();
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
    if (frames.length > 0 || cursorOverlay.isMoving) ensureRaf();
    else if (rafId !== undefined) {
      win.cancelAnimationFrame(rafId);
      rafId = undefined;
    }
  }

  function pushPendingOutbox(): void {
    if (!engine.syncStore || !transport || !syncUrl) return;
    const pending = engine.syncStore.pendingMutations();
    if (pending.length === 0) return;
    engine.syncStore.markInFlight(pending.map((m) => m.id));
    transport.handle({
      type: "push",
      mutations: pending.map(({ id, name, input, timestamp }) => ({ id, name, input, timestamp })),
      cookie: engine.syncStore.cookie,
      scopes: engine.syncStore.scopes,
    });
  }

  function handleSyncEffects(outcome: Outcome): void {
    const store = engine.syncStore;
    const eff = outcome.syncEffect;
    if (!store) return;

    for (const delta of eff.enqueued) {
      if (delta.kind === "enqueued") storage.enqueueMutation(delta.mutation, store.nextMutationId);
      else storage.replaceMutation(delta.mutation);
      coordinator?.broadcast({ type: "enqueued", mutation: delta.mutation });
    }
    if (eff.enqueued.length > 0) pushPendingOutbox();

    if (eff.pullCommit) {
      storage.commitPull({ ...eff.pullCommit, schemaHash: store.schema.schemaHash });
      if (eff.pullCommit.nextReconcile) {
        transport?.handle({ type: "pull", cookie: store.cookie, scopes: store.scopes, reconcile: eff.pullCommit.nextReconcile });
      }
    } else if (outcome.entry.type === "sync:pushed" && outcome.entry.response.results.some((r) => r.status === "rejected")) {
      const rejectedIds = outcome.entry.response.results.filter((r) => r.status === "rejected").map((r) => r.id);
      const recentRejections = store.rejections.filter((r) => rejectedIds.includes(r.mutationId));
      storage.recordRejections(recentRejections, rejectedIds);
    }
    for (const mid of eff.dismissedRejections) storage.dismissRejection(mid);

    if (eff.authChanged !== undefined) {
      if (eff.authChanged === null) {
        storage.clearSyncData();
        coordinator?.broadcast({ type: "signOut" });
      }
      transport?.handle({ type: "auth", credentials: eff.authChanged });
    }
    if (eff.scopesChanged) transport?.handle({ type: "scopes", scopes: eff.scopesChanged.scopes, cookie: store.cookie, reconcile: store.buildRbsrMessage() });
    if (eff.pullRequested) transport?.handle({ type: "pull", cookie: store.cookie, scopes: store.scopes, reconcile: store.buildRbsrMessage() });
    if (eff.retryRequested) transport?.handle({ type: "retry" });
    if (eff.presenceChanged) {
      transport?.handle({
        type: "presence",
        seq: eff.presenceChanged.seq,
        cursor: eff.presenceChanged.cursor,
        state: eff.presenceChanged.state,
      });
    }
  }

  function apply(entry: EntryInput): Outcome {
    const complete: Entry = { ...entry, at: Date.now(), seed: Math.floor(Math.random() * 2 ** 31) } as Entry;
    if (!hydrated && (entry.type === "action" || entry.type === "timer" || entry.type === "set")) {
      earlyEntries.push(complete);
    }
    const outcome = engine.apply(complete);
    for (const check of outcome.failedChecks) console.error(`Check failed after ${outcome.label}: ${check}`);
    if (outcome.error) console.error(`${outcome.label}: ${outcome.error}`);
    handleSyncEffects(outcome);

    if (engine.presenceStore && hasCursors && (entry.type === "presence:snapshot" || entry.type === "presence:update" || entry.type === "presence:leave")) {
      cursorOverlay.syncPeers(engine.presenceStore.rawPeers(), elements, () => ({ x: 0, y: 0, width: 0, height: 0 }));
      paintCursorOverlay();
      ensureRaf();
    }

    if (!outcome.syncEffect.cursorOnly) {
      updateTimers();
      scheduleRender();
      scheduleSave();
    }
    if (entry.type === "timer") engine.timerRan(entry.name);
    return outcome;
  }

  function handleTransportEvent(event: SyncEvent): void {
    if (disposed) return;
    switch (event.type) {
      case "pushed":
        apply({ type: "sync:pushed", response: event.response });
        return;
      case "pulled":
        apply({ type: "sync:pulled", response: event.response });
        coordinator?.broadcast({ type: "pulled", response: event.response });
        return;
      case "status":
        apply({ type: "sync:status", online: event.online, syncing: event.syncing, authRequired: event.authRequired, error: event.error });
        return;
      case "presence:snapshot":
        apply({ type: "presence:snapshot", peers: event.peers });
        return;
      case "presence:update":
        apply({ type: "presence:update", clientId: event.clientId, seq: event.seq, cursor: event.cursor, state: event.state, updatedAt: event.updatedAt });
        coordinator?.broadcast({ type: "presence", clientId: event.clientId, seq: event.seq, cursor: event.cursor, state: event.state, updatedAt: event.updatedAt });
        return;
      case "presence:leave":
        apply({ type: "presence:leave", clientId: event.clientId });
        return;
    }
  }

  function configureTransport(): void {
    if (!engine.syncStore || !syncUrl || !coordinator?.isLeader) return;
    transport ??= new SyncTransport(handleTransportEvent, authStorage);
    const localPresence = engine.presenceStore?.localPayload();
    transport.handle({
      type: "configure",
      url: syncUrl,
      schemaHash: engine.syncStore.schema.schemaHash,
      clientGroupId: engine.syncStore.clientGroupId,
      clientId: engine.syncStore.clientId,
      cookie: engine.syncStore.cookie,
      scopes: engine.syncStore.scopes,
      presence: localPresence ? { cursor: localPresence.cursor, state: localPresence.state } : undefined,
      authRefreshPath: options.sync?.auth?.refreshPath,
      hasPresence: hasCursors || Object.keys(engine.syncSchema!.presence.state).length > 0,
      reconcile: engine.syncStore.buildRbsrMessage(),
    });
    pushPendingOutbox();
  }

  function handleTabMessage(msg: TabMessage): void {
    if (disposed) return;
    if (msg.type === "pulled") apply({ type: "sync:pulled", response: msg.response });
    else if (msg.type === "presence") {
      apply({ type: "presence:update", clientId: msg.clientId, seq: msg.seq, cursor: msg.cursor, state: msg.state, updatedAt: msg.updatedAt });
    } else if (msg.type === "signOut") {
      engine.syncStore?.clearAll();
      scheduleRender();
    } else if (msg.type === "enqueued") {
      engine.syncStore?.adoptExternalMutation(msg.mutation);
      scheduleRender();
      if (coordinator?.isLeader) pushPendingOutbox();
    }
  }

  // Browser pointer capture for live multiplayer cursors.
  const onPointerMove = (e: DomEvent) => {
    if (!hasCursors || !engine.presenceStore) return;
    const x = Math.round(((e.clientX ?? 0) + (win.scrollX ?? 0)) * 10) / 10;
    const y = Math.round(((e.clientY ?? 0) + (win.scrollY ?? 0)) * 10) / 10;
    const throttle = engine.syncSchema!.presence.cursorThrottleMs;
    const now = performance.now();
    if (Math.hypot(x - lastPointerX, y - lastPointerY) < 1.5 || now - lastPointerSent < throttle) return;
    lastPointerSent = now;
    lastPointerX = x;
    lastPointerY = y;
    const cursor: CursorPoint = { x, y, ...(((e.buttons ?? 0) & 1) !== 0 && { pressed: true }) };
    const delta = engine.presenceStore.setLocalCursor(cursor, Date.now());
    if (delta) transport?.handle({ type: "presence", seq: delta.seq, cursor: delta.cursor });
  };

  const onPointerLeave = () => {
    if (!hasCursors || !engine.presenceStore) return;
    const delta = engine.presenceStore.setLocalCursor(null, Date.now());
    if (delta) transport?.handle({ type: "presence", seq: delta.seq, cursor: null });
  };

  function syncCursorListeners(): void {
    if (hasCursors && !cursorsBound) {
      options.root.addEventListener("pointermove", onPointerMove);
      options.root.addEventListener("pointerleave", onPointerLeave);
      cursorsBound = true;
    } else if (!hasCursors && cursorsBound) {
      options.root.removeEventListener?.("pointermove", onPointerMove);
      options.root.removeEventListener?.("pointerleave", onPointerLeave);
      cursorsBound = false;
    }
  }
  syncCursorListeners();

  const onTheme = () => {
    look = lookOf(resolvedDesign(), resolvedDark(), Boolean(media?.matches));
    scheduleRender();
    paintCursorOverlay();
  };
  media?.addEventListener?.("change", onTheme);
  // A canvas doesn't change on its own when a font of the app arrives.
  const onFonts = () => {
    const repaint = (node: DomElement) => {
      node.__dmPaint?.();
      if (node.__dmBackdrop) {
        node.__dmBackdrop.drawn = undefined;
        node.__dmBackdrop.paint?.();
      }
      for (let i = 0; i < node.children.length; i++) repaint(node.children[i]!);
    };
    repaint(options.root);
  };
  doc.fonts?.addEventListener("loadingdone", onFonts);

  /** Tab stays in an open modal. */
  const trapTab = (e: DomEvent): void => {
    const modal = blockingOverlays(elements).findLast(({ props }) => (props.kind ?? "modal") === "modal");
    const node = modal && domOf(options.root, modal);
    if (!node) return;
    const stops: DomElement[] = [];
    const collect = (at: DomElement) => {
      if (["BUTTON", "INPUT", "TEXTAREA", "A"].includes(at.tagName)) {
        if (!at.disabled && at.getAttribute("tabindex") !== "-1") stops.push(at);
      } else for (let i = 0; i < at.children.length; i++) collect(at.children[i]!);
    };
    collect(node);
    const at = stops.indexOf(doc.activeElement!);
    if (at > 0 && at < stops.length - 1) return;
    if (at === 0 && !e.shiftKey && stops.length > 1) return;
    if (at === stops.length - 1 && at > 0 && e.shiftKey) return;
    e.preventDefault?.();
    (e.shiftKey ? stops.at(-1) : stops[0])?.focus?.();
  };

  /** Without this, files that miss their place open instead of the app. */
  const onStrayFiles = (e: DomEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault?.();
    if (!e.__dmTakesFiles) e.dataTransfer!.dropEffect = "none";
  };
  const onKeyDown = (e: DomEvent) => {
    if (!e?.key) return;
    if (e.key === "Tab") return trapTab(e);
    if (e.key === "Escape" && doc.__dmDragged) {
      e.preventDefault?.();
      return doc.__dmDragged.__dmCancelDrag?.();
    }
    if (e.key === "Escape") {
      const ov = blockingOverlays(elements).at(-1);
      if (ov) {
        e.preventDefault?.();
        if (ov.props.dismissOnEscape !== false) ov.props.onDismiss?.();
        return;
      }
    }
    const activeTag = doc.activeElement?.tagName;
    const inField = activeTag === "INPUT" || activeTag === "TEXTAREA";
    const hasMod = Boolean(e.metaKey || e.ctrlKey || e.altKey);
    if (inField && !hasMod) return;
    const control = doc.activeElement?.__dmElement;
    const member = control && !hasMod && moveInGroup(elements, control, e.key);
    if (member) {
      e.preventDefault?.();
      domOf(options.root, member)?.focus?.();
      if (choosesOnArrow(member, e.key)) member.props.onPress({ shift: false, mod: false, alt: false });
      return;
    }
    const parts: string[] = [];
    if (e.metaKey || e.ctrlKey) parts.push("mod");
    if (e.altKey) parts.push("alt");
    if (e.shiftKey) parts.push("shift");
    parts.push(e.key.toLowerCase());
    const combo = normalizeShortcut(parts.join("+"));
    if (engine.handleShortcut(combo, act)) e.preventDefault?.();
  };

  /** A press outside of the open popover closes it, and does nothing else, as in the window. */
  let pressDismissed = false;
  const onPressOutside = (e: DomEvent): void => {
    pressDismissed = false;
    if (!isInside(e.target, options.root)) return;
    const open = blockingOverlays(elements);
    const top = open.at(-1);
    if (!top || top.props.kind !== "popover") return;
    for (const overlay of open.toReversed()) {
      const node = domOf(options.root, overlay);
      if (!node || isInside(e.target, node)) return;
      if (!overlay.props.attached) break;
    }
    pressDismissed = true;
    e.preventDefault?.();
    e.stopPropagation?.();
    if (top.props.dismissOnOutsidePress !== false) top.props.onDismiss?.();
  };
  /** Without this, what is under the pointer gets the focus. */
  const onMouseOutside = (e: DomEvent): void => {
    if (!pressDismissed) return;
    e.preventDefault?.();
    e.stopPropagation?.();
  };
  const onClickOutside = (e: DomEvent): void => {
    onMouseOutside(e);
    pressDismissed = false;
  };

  const onOnline = () => {
    if (!engine.syncStore) return;
    apply({ type: "sync:status", online: true });
    transport?.handle({ type: "retry" });
  };
  const onOffline = () => {
    if (!engine.syncStore) return;
    apply({ type: "sync:status", online: false, syncing: false });
  };
  const onPageHide = () => {
    storage.saveFeatureState(1, engine.savedState());
  };
  const onPopState = () => {
    const rf = routerFeat();
    if (!syncUrlEnabled || !rf || !win.location) return;
    const nextPath = locationPath();
    if (nextPath === engine.state[rf.router.name]?.path) return;
    lastSyncedUrl = nextPath;
    syncingFromPopstate = true;
    try {
      apply({ type: "action", name: `${rf.router.name}.replace`, input: { path: nextPath }, by: "person" });
    } finally {
      syncingFromPopstate = false;
    }
  };
  const onResize = () => {
    scheduleRender();
  };
  win.addEventListener?.("keydown", onKeyDown);
  win.addEventListener?.("dragover", onStrayFiles);
  win.addEventListener?.("drop", onStrayFiles);
  win.addEventListener?.("pointerdown", onPressOutside, true);
  win.addEventListener?.("mousedown", onMouseOutside, true);
  win.addEventListener?.("click", onClickOutside, true);
  win.addEventListener?.("popstate", onPopState);
  win.addEventListener?.("online", onOnline);
  win.addEventListener?.("offline", onOffline);
  win.addEventListener?.("pagehide", onPageHide);
  win.addEventListener?.("resize", onResize);

  function ensureCoordinator(): void {
    if (!hasSync || !syncUrl || coordinator || disposed) return;
    coordinator = new WebTabCoordinator(
      appKey,
      (isLeader) => {
        if (disposed) return;
        if (isLeader) {
          configureTransport();
        } else if (transport) {
          transport.close();
          transport = undefined;
        }
      },
      handleTabMessage,
    );
    if (coordinator.isLeader) configureTransport();
  }

  function update(nextDefinition: App<any>, nextDesign?: Design): void {
    if (disposed) return;
    const prevSchemaHash = engine.syncStore?.schema.schemaHash;
    const prevScopesHash = engine.syncStore?.scopesHash;
    const snap = engine.snapshot();
    // Construct and validate the next engine BEFORE replacing the live one so broken edits never wipe running state.
    const nextEngine = new Engine(nextDefinition, snap, false, false);
    nextEngine.setUi(uiControls);

    currentDefinition = nextDefinition;
    engine = nextEngine;
    if (nextDesign !== undefined) {
      currentDesign = nextDesign;
      if (!userToggledTheme) themeOverride = nextDesign.theme ?? "system";
      look = lookOf(resolvedDesign(), resolvedDark(), Boolean(media?.matches));
    }
    hasSync = Boolean(engine.syncSchema);
    hasCursors = Boolean(engine.syncSchema?.presence.cursors);
    syncCursorListeners();

    if (hasSync && syncUrl) {
      if (!coordinator) ensureCoordinator();
      else if (coordinator.isLeader && (prevSchemaHash !== engine.syncStore?.schema.schemaHash || prevScopesHash !== engine.syncStore?.scopesHash)) {
        configureTransport();
      }
    }
    exposeDebug();
    updateTimers();
    engine.showLook();
    renderNow();
    paintCursorOverlay();
  }

  const agent = createAgent(() => engine, {
    allow: options.agentAllow,
    onOutcome: (outcome) => {
      if (!hydrated && (outcome.entry.type === "action" || outcome.entry.type === "widget" || outcome.entry.type === "set")) {
        earlyEntries.push(outcome.entry);
      }
      for (const check of outcome.failedChecks) console.error(`Check failed after ${outcome.label}: ${check}`);
      if (outcome.error) console.error(`${outcome.label}: ${outcome.error}`);
      handleSyncEffects(outcome);
    },
    onChange: () => {
      updateTimers();
      renderNow();
      scheduleSave();
    },
  });
  const disposeWebMcp =
    webMcpEnabled && agent
      ? registerWebMcpTools(agent, (doc as any).modelContext ?? (win as any).navigator?.modelContext)
      : () => {};

  const exposeDebug = () => {
    win.__doomed = {
      map: () => toMarkdown(engine, elements),
      state: () => engine.snapshot(),
      hotSwap: update,
      engine,
      ...(agent && { agent }),
    };
  };
  exposeDebug();

  // The page of the app, unless the page around it says something else.
  if (options.root.tagName === "DIV" && !options.root.getAttribute?.("role")) options.root.setAttribute?.("role", "main");
  engine.showLook();
  renderNow();
  updateTimers();

  // Hydrate durable IndexedDB state + start multi-tab sync transport asynchronously (non-blocking first paint!).
  if (hasSync || options.storageKey) {
    void (async () => {
      try {
        const [persistedSync, savedState] = await Promise.all([
          hasSync ? storage.load() : Promise.resolve(undefined),
          storage.loadFeatureState(1),
        ]);
        if (disposed) return;
        hydrated = true;
        if (persistedSync || savedState) {
          const from: Snapshot | undefined = savedState ? { state: savedState } : undefined;
          engine = new Engine(currentDefinition, from, false, false, persistedSync);
          engine.setUi(uiControls);
          openLocation();
          // Replay any user interactions performed before async IndexedDB hydration resolved.
          for (const entry of earlyEntries) {
            const outcome = engine.apply(entry);
            handleSyncEffects(outcome);
          }
          earlyEntries.length = 0;
          exposeDebug();
          engine.showLook();
          renderNow();
          updateTimers();
        } else {
          earlyEntries.length = 0;
        }
        ensureCoordinator();
      } catch (err) {
        console.error("Doomed web storage hydration failed:", err);
      }
    })();
  }

  const unmount = () => {
    disposed = true;
    ownPalettes.clear();
    for (const node of [...backdrops]) if (isInside(node, options.root)) dropBackdrop(node, node.__dmBackdrop!);
    if (doc.__dmDragged && isInside(doc.__dmDragged, options.root)) doc.__dmDragged.__dmCancelDrag?.();
    doc.__dmGlide?.forget(options.root);
    disposeWebMcp();
    media?.removeEventListener?.("change", onTheme);
    doc.fonts?.removeEventListener("loadingdone", onFonts);
    win.removeEventListener?.("keydown", onKeyDown);
    win.removeEventListener?.("dragover", onStrayFiles);
    win.removeEventListener?.("drop", onStrayFiles);
    win.removeEventListener?.("pointerdown", onPressOutside, true);
    win.removeEventListener?.("mousedown", onMouseOutside, true);
    win.removeEventListener?.("click", onClickOutside, true);
    win.removeEventListener?.("popstate", onPopState);
    win.removeEventListener?.("online", onOnline);
    win.removeEventListener?.("offline", onOffline);
    win.removeEventListener?.("pagehide", onPageHide);
    win.removeEventListener?.("resize", onResize);
    if (cursorsBound) {
      options.root.removeEventListener?.("pointermove", onPointerMove);
      options.root.removeEventListener?.("pointerleave", onPointerLeave);
      cursorsBound = false;
    }
    if (cursorLayer && doc.body) {
      try {
        doc.body.removeChild(cursorLayer);
      } catch {}
    }
    if (rafId !== undefined) win.cancelAnimationFrame(rafId);
    if (saveTimer !== undefined) clearTimeout(saveTimer);
    for (const { timer } of intervals.values()) clearInterval(timer);
    intervals.clear();
    transport?.close();
    coordinator?.close();
    storage.close();
  };

  return Object.assign(unmount, {
    update,
    state: () => engine.snapshot(),
  });
}
