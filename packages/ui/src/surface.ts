// The part of an app that a person sees and uses: draws the screen, and turns clicks and keys into what elements do.
import type { CursorPoint, PeerPresence } from "@doomed/protocol/sync";
import type { TextMetrics } from "@doomed/window/text";
import type { A11yNode, Area, Box, CursorKind, FileChoice, InputEvent, Line, Page, Shape, Size, SoundState, TextLine, WheelArea } from "@doomed/window";
import { GESTURE_MS } from "@doomed/window/scroll";
import { getShmWriter } from "@doomed/window/shm";
import { Animator, pinShapes, type AnimatedSegment, type AnimatorSegmentState } from "./motion/animator";
import { captureCursorPoint, CursorOverlay } from "./motion/cursors";
import { normalizeShortcut } from "./engine";
import type { DragEvent, Element, KeyEvent, Point, PressEvent } from "./feature";
import { isPart, partAt } from "./parts";
import { choosesOnArrow, groupOf, moveInGroup, overlayFocus, overlayKey, tabStopOf, tabStops } from "./focus";
import { SidebarFold } from "./fold";
import { alongAxis, createVelocityTracker, type VelocityTracker } from "./motion/gesture";
import { boundaries, isFullBleedShell, Layout, rowWith, scrollIdOf, type Attention, type Block, type OverlayLayer, type ScrollRegion, type Target } from "./layout";
import { Marks, type Style } from "./inspect/marks";
import { PerfTracker, type PerfReport, type PerfThresholds } from "./inspect/perf";
import { canvasScale } from "./kit/positioning";
import { controls, findControl, optionsOf, pathTo } from "./screen";
import { type Colors, lookOf, paletteNameOf, type Design, type Look, type PaletteToken, type Scope } from "@doomed/protocol/tokens";

/** Allows only safe external link schemes (`https:`, `http:`, `mailto:`). Blocks `javascript:`, `file:`, `data:`, etc. */
export function isSafeUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "mailto:";
  } catch {
    return false;
  }
}

const isTextInput = (el: Element | undefined): el is Element => el !== undefined && (el.type === "Input" || el.type === "TextArea");
const isMultiline = (el: Element): boolean => el.type === "TextArea" || Boolean(el.props.multiline);

function collectOverlays(elements: Element[], out: Element[] = []): Element[] {
  for (const el of elements) {
    if (el.type === "Overlay") {
      if (el.props.open === false) continue;
      out.push(el);
    }
    const children = el.props?.children;
    if (Array.isArray(children)) collectOverlays(children, out);
  }
  return out;
}

/** The sounds of a screen. The keys around a sound and its file name it, so that it goes on when something else comes or goes. */
function collectSounds(elements: Element[], out: SoundState[] = []): SoundState[] {
  for (const { type, props } of elements) {
    const { length } = out;
    if (type === "Sound") {
      const { src, playing, at, rate, volume } = props;
      out.push({ id: src.slice(-200), src, playing, at, rate, volume });
    } else if (Array.isArray(props?.children) && !(type === "Overlay" && props.open === false)) collectSounds(props.children, out);
    if (props?.key !== undefined) for (const sound of out.slice(length)) sound.id = `${props.key}/${sound.id}`;
  }
  return out;
}

/** Sounds with the same name get a number. */
function soundsOf(elements: Element[]): SoundState[] {
  const sounds = collectSounds(elements);
  const counts = new Map<string, number>();
  for (const sound of sounds) {
    const count = (counts.get(sound.id) ?? 0) + 1;
    counts.set(sound.id, count);
    if (count > 1) sound.id += `#${count}`;
  }
  return sounds;
}

/** The palette and the theme of the surfaces around an overlay. The overlay shows on top of everything, but keeps those colors. */
function scopeAround(elements: Element[], overlay: Element): Scope {
  const surfaces = pathTo(elements, overlay)?.filter(({ type }) => type === "Surface") ?? [];
  const last = (name: keyof Scope) => surfaces.findLast(({ props }) => props[name] !== undefined)?.props[name];
  return { palette: last("palette"), theme: last("theme") };
}

/** Finds a control or interactive element again after a change or an update: id, key, or `nth` with its label. */
interface Name {
  type: string;
  label: string;
  nth: number;
  key?: string | number;
  id?: string;
}

interface DragSession {
  name: Name;
  element: Element;
  target: Target;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  slop: number;
  active: boolean;
  mods: PressEvent;
  velocity: VelocityTracker;
  /** Where the element was in the window when the drag started, for `drag`. */
  from?: Point;
}

/** The labels around something, as the layout uses them to tell scroll areas apart. */
const labelPath = (path: Element[]): string => path.map(({ props }) => (props?.label ? `/${props.label}` : "")).join("");

function findAnyElement(elements: Element[], fits: (element: Element) => boolean): Element | undefined {
  for (const element of elements) {
    if (fits(element)) return element;
    const children = element.props?.children;
    if (Array.isArray(children)) {
      const found = findAnyElement(children, fits);
      if (found) return found;
    }
  }
  return undefined;
}

const groupName = ({ type, props }: Element): string => `${type}:${props.id ?? props.key ?? props.label}`;

function makeDragEvent(session: DragSession, now: number, over: DragEvent["over"] = []): DragEvent {
  const { target, startX, startY, lastX, lastY, mods } = session;
  const w = Math.max(1, target.width);
  const h = Math.max(1, target.height);
  const localX = lastX - target.x;
  const localY = lastY - target.y;
  return {
    x: lastX,
    y: lastY,
    startX,
    startY,
    dx: lastX - startX,
    dy: lastY - startY,
    width: target.width,
    height: target.height,
    ratioX: Math.max(0, Math.min(1, localX / w)),
    ratioY: Math.max(0, Math.min(1, localY / h)),
    ...session.velocity.at(now),
    over,
    shift: mods.shift,
    mod: mods.mod,
    alt: mods.alt,
  };
}

interface EditSnapshot {
  value: string;
  anchor: number;
  caret: number;
}

/** What an update keeps, so that someone can go on typing. */
export interface SurfaceState {
  attention: Pick<Attention, "ring" | "anchor" | "caret" | "offset"> & { focused?: Name };
  scroll: number;
  /** Persistent scroll positions for nested `<Scroll>` containers. */
  scrollOffsets?: Record<string, number>;
  /** Missing in what an earlier version of Doomed gives. */
  styles?: Style[];
}

export interface SurfaceOptions {
  metrics: TextMetrics;
  width: number;
  height: number;
  /** Minimum viewport height used for `height="fill"` when `height` is `Infinity` (e.g. full-page screenshots). */
  minHeight?: number;
  design?: Design;
  /** The computer uses its dark theme. */
  isDark?: boolean;
  state?: SurfaceState;
  render(): Element[];
  draw(shapes: Shape[], page: Page): void;
  copy(text: string): void;
  /** Gets what a `backdrop` throws, which then isn't drawn. Without this, `draw` throws it. */
  onBackdropError?(error: unknown): void;
  /** Opens a validated external URL (`https:`, `http:`, `mailto:`). */
  onOpenUrl?(url: string): void;
  /** Updates the OS pointer cursor shape on hover. */
  onCursor?(cursor: CursorKind): void;
  /** Gets the sounds of each screen that is drawn. */
  onSounds?(sounds: SoundState[]): void;
  /** A press asks for files. They come back as a `files` event. */
  onChooseFiles?(choice: FileChoice): void;
  /** Whether files can be dropped where they are now. */
  onTakeFiles?(active: boolean): void;
  /** Dispatches global keyboard shortcuts (returns `true` if handled). */
  onShortcut?(combo: string): boolean;
  /** Throttled local pointer callback for live multiplayer cursor presence. */
  onPointer?(cursor: CursorPoint | null): void;
  /** Minimum interval in ms between emitted local pointer frames (default 33 ms / ~30 Hz). */
  cursorThrottleMs?: number;
  /** Enables 120 FPS post-layout spring transitions, hover glides, and exit ghosts (default false for instant tests). */
  animate?: boolean;
  /** Honors OS "Reduce motion" by replacing spatial springs with stationary opacity cross-fades. */
  reducedMotion?: boolean;
  /** Optional clock source in ms (override for deterministic virtual-clock testing & GIF capture). */
  now?: () => number;
  /** Starts the Surface directly on a deterministic 0ms virtual clock (advanced only by `advance(dtMs)`). */
  virtualClock?: boolean;
  /** Fired whenever `surface.animating` transitions between active and idle (drives `window.animate`). */
  onAnimating?(active: boolean): void;
  /** Optional overrides for development performance warning thresholds. */
  perfThresholds?: PerfThresholds;
}

/** While someone uses the app, an agent that uses it too doesn't scroll away what they look at. */
const IN_USE_MS = 2_000;

/** How many windows full of rows the window gets above and below what it shows, to scroll without this process. */
const EXTRA = 1;

/** What moves the caret together with Command. */
const COMMAND_EDITS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Backspace", "Delete"]);

/** Where the caret goes when the app shows something else than what was typed, such as "4242 4" for "42424". */
function caretIn(shown: string, typed: string, caret: number): number {
  if (caret >= typed.length) return shown.length;
  const isSign = (character: string) => !/[\p{L}\p{N}]/u.test(character);
  let left = [...typed.slice(0, caret)].filter((character) => !isSign(character)).length;
  let at = 0;
  for (const character of shown) {
    if (left === 0) break;
    if (!isSign(character)) left--;
    at += character.length;
  }
  return at;
}

const before = (text: string, index: number) => boundaries(text).findLast((at) => at < index) ?? 0;
const after = (text: string, index: number) => boundaries(text).find((at) => at > index) ?? text.length;
const wordBefore = (text: string, index: number) => /\S*\s*$/.exec(text.slice(0, index))!.index;
const wordAfter = (text: string, index: number) => index + /^\s*\S*/.exec(text.slice(index))![0].length;

interface Range {
  from: number;
  to: number;
}

const words = /* @__PURE__ */ new Intl.Segmenter(undefined, { granularity: "word" });
/** The word that has the character at a position, or the space or sign that is there. At the end, it's the last one. */
function wordAt(text: string, index: number): Range {
  const found = words.segment(text).containing(Math.min(index, text.length - 1));
  return found ? { from: found.index, to: found.index + found.segment.length } : { from: 0, to: 0 };
}

/** Where the mouse is in a drawing. A line ends at the edge. */
const pointIn = ({ x, y, width, height }: Area, at: Point): Point => ({
  x: Math.max(0, Math.min(width, at.x - x)),
  y: Math.max(0, Math.min(height, at.y - y)),
});

const ratiosIn = (area: Area, at: Point) => {
  const { x, y } = pointIn(area, at);
  return { ratioX: x / Math.max(1, area.width), ratioY: y / Math.max(1, area.height) };
};

/** Whether two draws show the same element. */
const isSameElement = (a: Element, b: Element): boolean =>
  a.type === b.type && a.props.id === b.props.id && a.props.key === b.props.key && a.props.label === b.props.label;

/** The same, in the drawing's own numbers when it's drawn smaller. */
const pointOnCanvas = (target: Target, at: Point): Point => {
  const scale = canvasScale(target.element.props.width, target.width);
  const { x, y } = pointIn(target, at);
  return { x: x / scale, y: y / scale };
};

function sameA11y(a: A11yNode[], b: A11yNode[] | undefined): boolean {
  if (!b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    if (
      x.id !== y.id ||
      x.role !== y.role ||
      x.label !== y.label ||
      x.value !== y.value ||
      x.group !== y.group ||
      x.selected !== y.selected ||
      x.disabled !== y.disabled ||
      x.focused !== y.focused ||
      x.expanded !== y.expanded ||
      x.checked !== y.checked ||
      x.level !== y.level ||
      x.valueMin !== y.valueMin ||
      x.valueMax !== y.valueMax ||
      x.valueNow !== y.valueNow ||
      x.activeDescendant !== y.activeDescendant ||
      x.controls !== y.controls ||
      x.x !== y.x ||
      x.y !== y.y ||
      x.width !== y.width ||
      x.height !== y.height
    ) {
      return false;
    }
  }
  return true;
}

export interface AgentCursorState {
  x: number;
  y: number;
  pressed?: boolean;
  label?: string;
  trail?: readonly Point[];
}

const isBlocking = ({ kind }: OverlayLayer): boolean => kind === "modal" || kind === "popover";

export class Surface {
  private readonly attention: Attention;
  private layout: Layout;
  look: Look;
  /** The window decides this, except when something here has to show. */
  private scroll: number;
  private jump = false;
  private width: number;
  private height: number;
  /** The height of the whole screen, also the part that doesn't fit in the window. */
  contentHeight = 0;
  /** What the app shows. */
  private rendered: Element[] | undefined = undefined;
  /** The same with the styles that an agent gave. */
  elements: Element[] = [];
  private block: Block | undefined = undefined;
  /** The elements that `block` is made of. */
  private laidOut: Element[] | undefined = undefined;
  private laidOutHeight = -1;
  private shown: { shapes: Shape[]; page: Page } | undefined = undefined;
  private baseShapes: Shape[] = [];
  private overlayShapes: Shape[] = [];
  private scrollRegions: ScrollRegion[] = [];
  /** Where the scroll regions of each overlay start in `scrollRegions`. */
  private overlayRegions: number[] = [];
  /** The nested `<Scroll>` that the last wheel event moved. */
  private lastWheel: { id: string; at: number } | undefined = undefined;
  /** What an input has if the app takes what was typed as it is. */
  private typed: { before: string; value: string } | undefined = undefined;
  /** Where the caret wants to be when it moves up and down through shorter rows. */
  private goal: { caret: number; x: number } | undefined = undefined;
  private overlayLayers: OverlayLayer[] = [];
  private basePage: Page | undefined = undefined;
  private lastA11y: A11yNode[] | undefined = undefined;
  private names: { focused?: Name; pressed?: Name; hovered?: Name; typing?: Name; drawnIn?: Name; choosing?: Name; filesOver?: Name };
  private askedFocus: string | undefined = undefined;
  /** The open modals and popovers, and what had the focus before each. */
  private openOverlays: { key: string; before?: Name; anchor?: string }[] = [];
  /** The Tab stop that the group with the focus had. */
  private lastActive: { group: string; active: string | null } | undefined = undefined;
  private hoverCallbackEl: Element | undefined = undefined;
  private hoverMoveEl: Element | undefined = undefined;
  /** What last heard that it has the focus. */
  private toldFocus: Name | undefined = undefined;
  private downMods: PressEvent = { shift: false, mod: false, alt: false };
  private dragSession: DragSession | undefined = undefined;
  private readonly editHistory = new Map<string, { undo: EditSnapshot[]; redo: EditSnapshot[] }>();
  private themeOverride: "system" | "light" | "dark";
  /** The palettes that the app changed since it opened. */
  private palettes: Record<string, Colors> = {};
  private systemIsDark: boolean;
  private lastCursor: CursorKind = "default";
  private stale = true;
  private drawing = false;
  /** The mouse is selecting text in the input that has the focus. After a double click it goes on by whole words, from this one. */
  private selecting: { by: "character" } | { by: "all" } | { by: "word"; first: Range } | undefined = undefined;
  private readonly marks: Marks;
  private readonly cursors = new CursorOverlay();
  private agentCursorState: AgentCursorState | null = null;
  private readonly animator: Animator;
  private readonly animationsEnabled: boolean;
  private reducedMotionFlag: boolean;
  readonly perf: PerfTracker;
  private virtualNowMs = 0;
  private usingVirtualClock = false;
  private lastClockMs = 0;
  private lastAnimating = false;
  private lastPointerEmitAt = -Infinity;
  private lastPointerX = NaN;
  private lastPointerY = NaN;
  private lastPointerPressed = false;
  private pointerFlushTimer: Timer | undefined = undefined;
  private pendingPointer: CursorPoint | null | undefined = undefined;
  private lastUsed = -Infinity;
  /** What got the focus since the last layout. It must be visible. */
  private toReveal: Element | undefined = undefined;

  constructor(private readonly options: SurfaceOptions) {
    const { focused, ...attention } = options.state?.attention ?? { anchor: 0, caret: 0 };
    this.attention = {
      ...attention,
      scrollOffsets: new Map(Object.entries(options.state?.scrollOffsets ?? {})),
      scrollAtBottom: new Map(),
      scrollGiven: new Map(),
    };
    this.names = { focused };
    this.scroll = options.state?.scroll ?? 0;
    this.width = options.width;
    this.height = options.height;
    this.themeOverride = options.design?.theme ?? "system";
    this.systemIsDark = Boolean(options.isDark);
    this.look = lookOf(this.resolvedDesign(), this.resolvedIsDark(), this.systemIsDark);
    this.layout = this.newLayout();
    this.marks = new Marks(() => this.changed(), options.state?.styles);
    this.animationsEnabled = Boolean(options.animate);
    this.reducedMotionFlag = Boolean(options.reducedMotion || this.look.reducedMotion);
    this.usingVirtualClock = Boolean(options.virtualClock);
    this.animator = new Animator(this.reducedMotionFlag);
    this.perf = new PerfTracker(options.perfThresholds);
  }

  private newLayout(): Layout {
    const surface = this;
    return new Layout(this.options.metrics, this.attention, this.look, {
      get isStill() {
        return surface.isReducedMotion;
      },
      onBackdropError: this.options.onBackdropError,
    });
  }

  private resolvedDesign(): Design | undefined {
    const { design } = this.options;
    const hasOwnPalettes = Object.keys(this.palettes).length > 0;
    if (!design && this.themeOverride === "system" && !hasOwnPalettes) return undefined;
    return { ...design, theme: this.themeOverride, ...(hasOwnPalettes && { palettes: { ...design?.palettes, ...this.palettes } }) };
  }

  private resolvedIsDark(): boolean {
    return this.themeOverride === "system" ? this.systemIsDark : this.themeOverride === "dark";
  }

  /** Active theme preference (`"system"`, `"light"`, or `"dark"`). */
  get theme(): "system" | "light" | "dark" {
    return this.themeOverride;
  }

  /** Dynamically switches the runtime theme and repaints immediately. */
  setTheme(theme: "system" | "light" | "dark"): void {
    if (this.themeOverride === theme) return;
    this.themeOverride = theme;
    this.newLook();
    this.changed();
  }

  /** Changes the colors of a palette and repaints immediately. */
  setPalette(name: string | PaletteToken, colors: Colors): void {
    const key = paletteNameOf(name)!;
    this.palettes = { ...this.palettes, [key]: colors };
    this.newLook();
    this.changed();
  }

  /** The colors changed. The layout before this remembers the old ones. */
  private newLook(): void {
    this.look = lookOf(this.resolvedDesign(), this.resolvedIsDark(), this.systemIsDark);
    this.layout = this.newLayout();
    this.block = undefined;
    this.animator.snapLayout();
  }

  /** Programmatically moves keyboard focus to the first enabled control with `id` or `label`. */
  focusByLabel(label: string): void {
    if (this.stale) this.draw();
    this.focusNamed(label);
    this.changed();
  }

  /** Puts the focus there after the next drawing, because an action often also shows what gets the focus. */
  askFocus(label: string): void {
    this.askedFocus = label;
    this.changed();
  }

  private focusNamed(label: string): void {
    const target = controls(this.elements).find((el) => !el.props.disabled && (el.props.id === label || el.props.label === label));
    if (!target) return;
    this.focus(target, true);
    if (isTextInput(target)) {
      const len = String(target.props.value ?? "").length;
      this.select(len, len);
    }
  }

  private now(): number {
    const t = this.options.now ? this.options.now() : this.usingVirtualClock ? this.virtualNowMs : performance.now();
    this.lastClockMs = t;
    return t;
  }

  private readonly toldSizes = new WeakMap<Element, Size>();
  /** Calls `onSize` after this draw, because it can change the state. */
  private tellSizes(): void {
    for (const [element, size] of this.layout.sized) {
      const told = this.toldSizes.get(element);
      if (told?.width === size.width && told.height === size.height) continue;
      this.toldSizes.set(element, size);
      queueMicrotask(() => element.props.onSize(size));
    }
  }

  private notifyAnimating(): void {
    const active = this.animating;
    if (active === this.lastAnimating) return;
    this.lastAnimating = active;
    this.options.onAnimating?.(active);
  }

  get state(): SurfaceState {
    const { ring, anchor, caret, offset, scrollOffsets } = this.attention;
    const savedScrolls = scrollOffsets && scrollOffsets.size > 0 ? Object.fromEntries(scrollOffsets) : undefined;
    return {
      attention: { ring, anchor, caret, offset, focused: this.names.focused },
      scroll: this.scroll,
      ...(savedScrolls && { scrollOffsets: savedScrolls }),
      styles: this.marks.state,
    };
  }

  get size(): Size {
    return { width: this.width, height: this.height };
  }

  /** Effective outer window padding: automatically `0` for full-bleed viewport/sidebar shells unless `design.page` was explicitly set. */
  private pagePadding(): number {
    if (this.look.hasExplicitPage) return this.look.page;
    return isFullBleedShell(this.elements) ? 0 : this.look.page;
  }

  private readonly fold = new SidebarFold(() => this.changed());

  /** Where the screen starts in the window. Before a click, the window tells which position it really shows. */
  private get top(): number {
    return this.pagePadding() - this.scroll;
  }

  /** Draws soon. Several changes in a row are drawn once. */
  changed(): void {
    this.stale = true;
    if (this.drawing) return;
    this.drawing = true;
    queueMicrotask(() => {
      this.drawing = false;
      if (this.stale) this.draw();
    });
  }

  draw(): void {
    const t0 = performance.now();
    const shm = getShmWriter();
    if (shm) {
      const pinned = new Set<number>();
      if (this.shown) {
        for (const shape of this.shown.shapes) if ("batch" in shape && shape.shm) pinned.add(shape.shm.slot);
      }
      shm.beginFrame(pinned);
    }
    let rendered: Element[];
    try {
      rendered = this.fold.fit(this.options.render(), this.width, this.look.layout.sidebar);
    } finally {
      shm?.endFrame();
    }
    const tRender = performance.now();
    if (rendered !== this.rendered) {
      this.rendered = rendered;
      this.elements = this.marks.apply(rendered);
      this.keepAttention();
      this.marks.update(this.elements);
    }
    if (this.askedFocus !== undefined) {
      const label = this.askedFocus;
      this.askedFocus = undefined;
      this.focusNamed(label);
    }
    const { elements } = this;
    this.options.onSounds?.(soundsOf(elements));
    const { color: { background } } = this.look;
    const page = this.pagePadding();
    const width = this.width - 2 * page;
    const viewportHeight = Number.isFinite(this.height) ? this.height : (this.options.minHeight ?? 0);
    const minHeight = Math.max(0, viewportHeight - 2 * page);
    let layoutRebuilt = false;
    if (this.block?.width !== width || this.laidOut !== elements || this.laidOutHeight !== minHeight) {
      this.block = this.layout.screen(elements, width, minHeight);
      this.laidOutHeight = minHeight;
      layoutRebuilt = true;
    }
    const tLayout = performance.now();
    this.laidOut = elements;
    this.contentHeight = this.block.height + 2 * page;
    if (this.toReveal) {
      const element = this.toReveal;
      this.toReveal = undefined;
      if (pathTo(elements, element)) this.reveal(element, "nearest");
    }
    this.scroll = Math.max(0, Math.min(this.scroll, this.contentHeight - this.height));
    this.stale = false;
    const { contentHeight: height, scroll: position, jump } = this;
    const from = Math.max(0, position - EXTRA * this.height);
    const to = Math.min(height, position + (1 + EXTRA) * this.height);
    const dragged = this.dragSession?.active && this.dragSession.element.props.drag ? this.dragSession : undefined;
    const segments: AnimatedSegment[] | undefined = this.animationsEnabled || dragged ? [] : undefined;
    const scrollRegions: ScrollRegion[] = [];
    this.layout.sized.clear();
    const rawShapes = this.layout.draw(this.block, page, page, from, to, [], segments, "", undefined, scrollRegions);
    if (this.layout.sized.size > 0) this.tellSizes();
    const held = dragged && segments!.find(({ element }) => element === dragged.element);
    const distance = held && this.distanceOf(dragged, held.area);
    if (this.animationsEnabled && held && distance) this.animator.pin({ id: held.id, dx: distance.dx, dy: distance.dy });
    const shapes = this.animationsEnabled
      ? this.animator.commit(rawShapes, segments!, this.look, this.now())
      : held
        ? pinShapes(rawShapes, held, distance!)
        : rawShapes;
    const markShapes = this.marks.shapes((path) => this.areaOf(path), this.look);

    const openOverlays = collectOverlays(elements);

    const overlayLayers: OverlayLayer[] = [];
    const overlayShapes: Shape[] = [];
    const overlayA11y: A11yNode[] = [];
    const vpH = Number.isFinite(this.height) ? this.height : (this.options.minHeight ?? 600);
    const overlayRegions: number[] = [];
    const rootBlock = this.block;
    const layout = this.layout;
    const surfaceWidth = this.width;
    for (const ov of openOverlays) {
      overlayRegions.push(scrollRegions.length);
      const inside: AnimatedSegment[] | undefined = dragged && !held ? [] : undefined;
      const layer = layout.layoutOverlay(ov, surfaceWidth, vpH, position, scrollRegions, rootBlock, page, inside, scopeAround(elements, ov), overlayLayers);
      const lifted = inside?.find(({ element }) => element === dragged!.element);
      overlayLayers.push(layer);
      overlayShapes.push(...(lifted ? pinShapes(layer.shapes, lifted, this.distanceOf(dragged!, lifted.area)) : layer.shapes));
      overlayA11y.push(...layer.a11y);
    }
    this.scrollRegions = scrollRegions;
    this.overlayRegions = overlayRegions;
    this.overlayLayers = overlayLayers;
    this.overlayShapes = overlayShapes;

    const sceneShapes =
      markShapes.length > 0 || overlayShapes.length > 0 ? [...shapes, ...markShapes, ...overlayShapes] : shapes;
    this.baseShapes = sceneShapes;
    const cursorShapes = this.allCursorShapes(from, to);
    const fullShapes = cursorShapes.length > 0 ? [...sceneShapes, ...cursorShapes] : sceneShapes;
    const baseA11y = this.layout.a11y(this.block, page, page, from, to);
    const a11y = overlayA11y.length > 0 ? [...baseA11y, ...overlayA11y] : baseA11y;
    const a11yChanged = !sameA11y(a11y, this.lastA11y);
    const wheels = this.wheelAreas();
    this.jump = false;
    const tDraw = performance.now();
    // The window has the same content already.
    const known = this.shown?.page;
    if (!jump && !a11yChanged && known?.height === height && known.from === from && known.to === to && known.background === background && Bun.deepEquals(known.wheels, wheels) && Bun.deepEquals(fullShapes, this.shown!.shapes)) {
      this.perf.recordFrame({
        renderMs: tRender - t0,
        layoutMs: tLayout - tRender,
        drawMs: tDraw - tLayout,
        totalMs: tDraw - t0,
        shapes: fullShapes.length,
        elements: elements.length,
        layoutRebuilt,
        skipped: true,
      });
      this.notifyAnimating();
      return;
    }
    if (a11yChanged) this.lastA11y = a11y;
    this.basePage = { height, from, to, position, jump: false, background, wheels };
    const nextPage: Page = { ...this.basePage, jump, ...(a11yChanged && { a11y }) };
    this.shown = { shapes: fullShapes, page: nextPage };
    this.options.draw(fullShapes, nextPage);
    this.perf.recordFrame({
      renderMs: tRender - t0,
      layoutMs: tLayout - tRender,
      drawMs: tDraw - tLayout,
      totalMs: tDraw - t0,
      shapes: fullShapes.length,
      elements: elements.length,
      layoutRebuilt,
      skipped: false,
    });
    this.notifyAnimating();
  }

  /** How far the dragged element is from where the layout has it now. The app can change its place during the drag. */
  private distanceOf(session: DragSession, area: Area): { dx: number; dy: number } {
    const from = (session.from ??= { x: area.x, y: area.y - this.scroll });
    const moved = alongAxis(session.element.props.drag, session.lastX - session.startX, session.lastY - session.startY);
    return { dx: from.x + moved.x - area.x, dy: from.y + moved.y + this.scroll - area.y };
  }

  /** Syncs remote peer cursors against the current layout without re-running JSX or Layout. */
  syncPeers(peers: Iterable<PeerPresence>): boolean {
    if (!this.block) return false;
    const changed = this.cursors.syncPeers(peers, this.elements, (path) => this.areaOf(path));
    if (changed) {
      this.drawOverlayOnly();
      this.notifyAnimating();
    }
    return changed;
  }

  /** True while remote cursors are interpolating toward their targets (drives 120 FPS display link). */
  get cursorsMoving(): boolean {
    return this.cursors.isMoving;
  }

  /** True while any UI spring, exit ghost, or remote cursor is actively animating. */
  get animating(): boolean {
    return this.animator.isAnimating || this.cursors.isMoving;
  }

  /** Steps remote cursor springs on each display refresh and repaints post-layout shapes only. */
  stepCursors(nowMs = this.now()): boolean {
    if (!this.cursors.step(nowMs)) return false;
    this.drawOverlayOnly();
    this.notifyAnimating();
    return true;
  }

  /** Steps UI springs, exit ghosts, and remote cursors on a display refresh with zero JSX or layout cost. */
  stepAnimations(nowMs = this.now()): boolean {
    const animated = this.animationsEnabled ? this.animator.step(nowMs) : undefined;
    const cursorsMoved = this.cursors.step(nowMs);
    if (!animated && !cursorsMoved) {
      this.notifyAnimating();
      return false;
    }
    if (animated) {
      const markShapes = this.marks.shapes((path) => this.areaOf(path), this.look);
      this.baseShapes =
        markShapes.length > 0 || this.overlayShapes.length > 0
          ? [...animated, ...markShapes, ...this.overlayShapes]
          : animated;
    }
    this.drawOverlayOnly();
    this.notifyAnimating();
    return true;
  }

  /** Deterministic virtual-clock step (for tests and animated GIF clips). Advances time by `dtMs` and repaints. */
  advance(dtMs: number): boolean {
    if (!this.options.now && !this.usingVirtualClock) {
      this.usingVirtualClock = true;
      this.virtualNowMs = this.lastClockMs;
    }
    this.virtualNowMs += dtMs;
    const t = this.options.now ? this.options.now() : this.virtualNowMs;
    this.lastClockMs = t;
    this.stepAnimations(t);
    return this.animating;
  }

  /** True if OS or design-preset reduced motion is active. */
  get isReducedMotion(): boolean {
    return this.reducedMotionFlag || Boolean(this.look.reducedMotion);
  }

  /** Live per-segment positions, velocities, alphas, and exit ghosts from the post-layout Animator. */
  motionSnapshot(): AnimatorSegmentState[] {
    return this.animationsEnabled ? this.animator.snapshot() : [];
  }

  /** Returns the live (in-flight animated) page-coordinate bounding box of `element`. */
  liveTargetBox(element: Element): Area | undefined {
    if (!this.block) this.draw();
    const path = pathTo(this.elements, element);
    if (!path) return undefined;
    const base = this.areaOf(path);
    if (!this.animationsEnabled) return base;
    const { dx, dy } = this.animator.liveOffsetFor(base);
    return { x: base.x + dx, y: base.y + dy, width: base.width, height: base.height };
  }

  /** Current Agent Cursor position and trail rendered in the post-layout overlay. */
  get agentCursor(): AgentCursorState | null {
    return this.agentCursorState;
  }

  /** Updates the visible Agent Cursor overlay with zero JSX/layout relayout cost. */
  setAgentCursor(cursor: AgentCursorState | null): void {
    this.agentCursorState = cursor;
    this.drawOverlayOnly();
  }

  private allCursorShapes(fromY: number, toY: number): Shape[] {
    const peerShapes = this.cursors.shapes(this.look, fromY, toY);
    const agentShapes = this.agentCursorShapes(fromY, toY);
    if (peerShapes.length === 0) return agentShapes;
    if (agentShapes.length === 0) return peerShapes;
    return [...peerShapes, ...agentShapes];
  }

  private agentCursorShapes(fromY: number, toY: number): Shape[] {
    const c = this.agentCursorState;
    if (!c) return [];
    if (c.y + 40 < fromY || c.y - 12 > toY) return [];
    const out: Shape[] = [];
    const fill = this.look.color.agent;
    const ink = this.look.color.onAccent;
    const x = Math.round(c.x);
    const y = Math.round(c.y);

    // Subtle fading telepointer trail (Gutwin & Penner) while gliding
    if (c.trail && c.trail.length >= 2) {
      const n = c.trail.length;
      for (let i = 1; i < n; i++) {
        const a = c.trail[i - 1]!;
        const b = c.trail[i]!;
        const ratio = i / (n - 1);
        const minX = Math.min(a.x, b.x);
        const minY = Math.min(a.y, b.y);
        out.push({
          x: minX,
          y: minY,
          width: Math.max(1, Math.abs(b.x - a.x)),
          height: Math.max(1, Math.abs(b.y - a.y)),
          points: [a.x - minX, a.y - minY, b.x - minX, b.y - minY],
          stroke: 1.5 + ratio * 1.5,
          color: fill,
          alpha: 0.08 + ratio * 0.32,
        } satisfies Line);
      }
    }

    if (c.pressed) {
      out.push({
        x: x - 7,
        y: y - 7,
        width: 14,
        height: 14,
        radius: 7,
        color: this.look.tint.accent.fill,
        border: fill,
        borderWidth: 1.5,
      } satisfies Box);
    }

    // Crisp vector cursor arrow polygon
    out.push({
      x,
      y,
      width: 16,
      height: 18,
      points: [0, 0, 0, 15, 4.5, 11.5, 9.5, 16, 12, 14.5, 7, 10, 13, 9.5, 0, 0],
      stroke: 1.5,
      color: this.look.color.surface,
      fill,
    } satisfies Line);

    if (c.label) {
      const badgeFontSize = this.look.textSize.xs;
      const badgeHeight = Math.round(badgeFontSize * 1.45) + 4;
      const estTextWidth = Math.max(24, Math.round(c.label.length * badgeFontSize * 0.62));
      const pillW = estTextWidth + 12;
      const pillX = x + 13;
      const pillY = y + 14;
      out.push(
        {
          x: pillX,
          y: pillY,
          width: pillW,
          height: badgeHeight,
          radius: Math.round(badgeHeight / 2),
          color: fill,
        } satisfies Box,
        {
          x: pillX + 6,
          y: pillY + 2,
          text: c.label,
          size: badgeFontSize,
          bold: true,
          color: ink,
          width: estTextWidth,
          height: badgeHeight - 4,
        } satisfies TextLine,
      );
    }
    return out;
  }

  /** Repaints only the remote + agent cursor overlays on top of cached post-layout shapes (zero JSX/layout cost!). */
  private drawOverlayOnly(): void {
    if (!this.basePage) return;
    const { from, to } = this.basePage;
    const cursorShapes = this.allCursorShapes(from, to);
    const fullShapes = cursorShapes.length > 0 ? [...this.baseShapes, ...cursorShapes] : this.baseShapes;
    const page: Page = { ...this.basePage, position: this.scroll, jump: false };
    this.shown = { shapes: fullShapes, page };
    this.options.draw(fullShapes, page);
  }

  private emitPointer(x: number, y: number, pressed: boolean): void {
    if (!this.options.onPointer || !this.block) return;
    const dist = Math.hypot(x - this.lastPointerX, y - this.lastPointerY);
    const pressedChanged = pressed !== this.lastPointerPressed;
    if (!pressedChanged && dist < 1.5) return;
    this.lastPointerX = x;
    this.lastPointerY = y;
    this.lastPointerPressed = pressed;
    const target = this.targetAt({ x, y });
    const point = captureCursorPoint(x, y, this.scroll, pressed, this.elements, (path) => this.areaOf(path), target);
    const throttle = this.options.cursorThrottleMs ?? 33;
    const now = performance.now();
    if (now - this.lastPointerEmitAt >= throttle || pressedChanged) {
      this.lastPointerEmitAt = now;
      clearTimeout(this.pointerFlushTimer);
      this.pointerFlushTimer = undefined;
      this.pendingPointer = undefined;
      this.options.onPointer(point);
    } else {
      this.pendingPointer = point;
      this.pointerFlushTimer ??= setTimeout(() => {
        this.pointerFlushTimer = undefined;
        if (this.pendingPointer === undefined) return;
        this.lastPointerEmitAt = performance.now();
        const next = this.pendingPointer;
        this.pendingPointer = undefined;
        this.options.onPointer?.(next);
      }, Math.max(1, throttle - (now - this.lastPointerEmitAt)));
    }
  }

  private emitPointerLeave(): void {
    if (!this.options.onPointer) return;
    clearTimeout(this.pointerFlushTimer);
    this.pointerFlushTimer = undefined;
    this.pendingPointer = undefined;
    this.lastPointerX = NaN;
    this.lastPointerY = NaN;
    this.lastPointerPressed = false;
    this.options.onPointer(null);
  }

  /** The app can change or remove what someone was using. */
  private keepAttention(): void {
    const { focused, pressed, hovered, typing } = this.names;
    this.attention.typing = this.find(typing);
    this.attention.pressed = this.find(pressed);
    this.attention.hovered = this.find(hovered);
    const element = (this.attention.focused = this.find(focused));
    const isGone = Boolean(focused) && !element;
    if (!element) {
      this.names.focused = undefined;
      this.attention.composition = undefined;
    } else {
      this.names.focused = this.nameOf(element);
      if (isTextInput(element)) {
        const value = String(element.props.value ?? "");
        const { length } = value;
        const { typed } = this;
        // Until the app has an answer, the input still shows what was there before.
        if (typed && value !== typed.before) {
          this.typed = undefined;
          if (value !== typed.value) this.select(caretIn(value, typed.value, this.attention.anchor), caretIn(value, typed.value, this.attention.caret));
        }
        this.attention.caret = Math.min(this.attention.caret, length);
        this.attention.anchor = Math.min(this.attention.anchor, length);
      }
    }
    // Auto-cancel active drag if its element unmounted mid-gesture (zero leaked pointer captures!).
    if (this.dragSession) {
      const stillThere = this.findAny(this.dragSession.name);
      if (!stillThere) {
        const prev = this.dragSession;
        this.dragSession = undefined;
        this.animator.release(0, 0);
        if (prev.active) prev.element.props.onDragEnd?.({ ...makeDragEvent(prev, this.now()), cancelled: true });
      } else {
        this.dragSession.element = stillThere;
      }
    }
    this.followOverlays();
    if (isGone && !this.attention.focused) this.stayInGroup();
    this.followActive();
  }

  /** An opened modal or menu gets the focus, and what had it before gets it back. */
  private followOverlays(): void {
    const open = collectOverlays(this.elements).filter((overlay) => (overlay.props.kind ?? "modal") !== "toast");
    const keys = open.map(overlayKey);
    const closed = this.openOverlays.find(({ key }) => !keys.includes(key));
    this.openOverlays = this.openOverlays.filter(({ key }) => keys.includes(key));
    if (closed && !this.attention.focused) {
      // What had the focus can be gone, such as the menu before this one. Then what opened it gets the focus.
      const before = (closed.before && this.find(closed.before)) ?? controls(this.elements).find(({ props }) => closed.anchor !== undefined && props.id === closed.anchor);
      if (before && !before.props.disabled) this.focus(before, true);
    }
    for (const overlay of open) {
      const key = overlayKey(overlay);
      if (this.openOverlays.some((known) => known.key === key)) continue;
      const { focused } = this.attention;
      const { anchor } = overlay.props;
      // The next menu of a menu bar takes the place of the last one, so the focus goes back to its own button.
      this.openOverlays.push({ key, before: closed && anchor ? undefined : this.names.focused, anchor });
      if (focused && pathTo([overlay], focused)) continue;
      const target = overlayFocus(overlay, isTextInput(focused));
      if (target) this.focusOn(target, this.attention.ring ?? false);
    }
  }

  /** The focus goes to the `active` member of its group when the app changes it. */
  private followActive(): void {
    const { focused, ring } = this.attention;
    const last = this.lastActive;
    const group = this.noteGroup();
    if (!focused || !group || last?.group !== this.lastActive!.group || last.active === this.lastActive!.active) return;
    const { active } = this.lastActive!;
    if (active === null || focused.props.id === active) return;
    const member = controls([group], [], false).find(({ props }) => props.id === active && !props.disabled);
    if (member) this.focusOn(member, ring ?? false);
  }

  /** The element with the focus went away, such as a removed row. The Tab stop of its group gets the focus. */
  private stayInGroup(): void {
    const group = this.lastActive && findAnyElement(this.elements, (element) => Boolean(element.props?.roving) && groupName(element) === this.lastActive!.group);
    const member = group && tabStopOf(group);
    if (member) this.focusOn(member, this.attention.ring ?? false);
  }

  /** Remembers the `active` of the group with the focus, to see when the app changes it. */
  private noteGroup(): Element | undefined {
    const { focused } = this.attention;
    const group = focused && groupOf(this.elements, focused);
    this.lastActive = group && group.props.active !== undefined ? { group: groupName(group), active: group.props.active } : undefined;
    return this.lastActive && group;
  }

  private focusOn(element: Element, ring: boolean): void {
    this.focus(element, ring);
    if (isTextInput(element)) this.select(0, String(element.props.value ?? "").length);
    this.toReveal = element;
  }

  private find(name: Name | undefined): Element | undefined {
    if (!name) return undefined;
    if (name.id !== undefined) {
      const byId = findControl(this.elements, ({ type, props }) => type === name.type && props.id === name.id);
      if (byId) return byId;
    }
    if (name.key !== undefined) {
      const byKey = findControl(this.elements, ({ type, props }) => type === name.type && props.key === name.key);
      if (byKey) return byKey;
    }
    let nth = 0;
    return findControl(this.elements, ({ type, props }) => type === name.type && props.label === name.label && nth++ === name.nth);
  }

  private findAny(name: Name | undefined): Element | undefined {
    if (!name) return undefined;
    if (name.id !== undefined) {
      const byId = findAnyElement(this.elements, ({ type, props }) => type === name.type && props.id === name.id);
      if (byId) return byId;
    }
    if (name.key !== undefined) {
      const byKey = findAnyElement(this.elements, ({ type, props }) => type === name.type && props.key === name.key);
      if (byKey) return byKey;
    }
    let nth = 0;
    return findAnyElement(this.elements, ({ type, props }) => type === name.type && props.label === name.label && nth++ === name.nth);
  }

  private nameOf(element: Element): Name {
    const { type, props } = element;
    let nth = 0;
    findAnyElement(this.elements, (other) => other === element || (other.type === type && other.props.label === props.label && nth++ < 0));
    return {
      type,
      label: props.label ?? "",
      nth,
      ...(props.key !== undefined && { key: props.key }),
      ...(props.id !== undefined && { id: String(props.id) }),
    };
  }

  handle(event: InputEvent): void {
    this.take(event);
    this.tellFocus(event.type === "down" || event.type === "up" ? "pointer" : "key");
  }

  private tellFocus(from: "key" | "pointer"): void {
    const { focused } = this.attention;
    const now = this.names.focused;
    const last = this.toldFocus;
    const keyOf = (name: Name | undefined) => name && (name.id ?? name.key ?? `${name.type} ${name.nth} ${name.label}`);
    if (keyOf(now) === keyOf(last)) return;
    this.toldFocus = now;
    if (last) this.find(last)?.props.onBlur?.();
    focused?.props.onFocus?.(from);
  }

  private take(event: InputEvent): void {
    // The screen must show what earlier events did, because this one is about that.
    if (this.stale) this.draw();
    this.lastUsed = performance.now();
    switch (event.type) {
      case "resize":
        this.width = event.width;
        this.height = event.height;
        this.animator.snapLayout();
        break;
      case "theme":
        this.systemIsDark = event.isDark;
        this.newLook();
        break;
      case "reducedMotion":
        this.reducedMotionFlag = event.enabled;
        this.animator.setReducedMotion(event.enabled);
        break;
      case "scroll":
        if (!this.wheelOn(event) && !this.scrollNested(event)) this.scrollTo(this.scroll + event.by);
        this.animator.snapLayout();
        break;
      case "scrolled":
        this.scroll = event.to;
        this.animator.snapLayout();
        break;
      case "down":
        this.down(event);
        this.emitPointer(event.x, event.y, true);
        break;
      case "move":
        if (this.dragSession) this.dragMove(event);
        else if (this.names.drawnIn) this.drawTo(event);
        else this.dragTo(event.x, event.y);
        this.emitPointer(event.x, event.y, true);
        break;
      case "pointer":
        this.emitPointer(event.x, event.y, false);
        this.updateCursor(event);
        this.updateHoverCallbacks(event);
        if (!this.updateHover(event)) return;
        break;
      case "pointerLeave":
        this.emitPointerLeave();
        this.clearHoverCallbacks();
        if (this.lastCursor !== "default") {
          this.lastCursor = "default";
          this.options.onCursor?.("default");
        }
        if (!this.clearHover()) return;
        break;
      case "up":
        this.up(event);
        this.emitPointer(event.x, event.y, false);
        break;
      case "key":
        this.key(event);
        break;
      case "composition":
        if (event.phase === "end") {
          this.attention.composition = undefined;
          if (event.text) this.insert(event.text);
        } else {
          this.attention.composition = event.text;
        }
        break;
      case "paste":
        if (this.focused && isMultiline(this.focused)) this.insert(event.text);
        else this.insert(event.text.replace(/\s*\n\s*/g, " "));
        break;
      case "files": {
        const taker = event.x === undefined ? this.findAny(this.names.choosing) : this.takerAt({ x: event.x, y: event.y! });
        this.names.choosing = undefined;
        this.holdFilesOver(undefined);
        if (!taker?.props.disabled) taker?.props.onFiles?.(event.files);
        break;
      }
      case "filesOver":
        this.holdFilesOver(event.x === undefined ? undefined : this.takerAt({ x: event.x, y: event.y! }));
        break;
    }
    this.changed();
  }

  /** The innermost element at a place that takes dropped files. Nothing behind a modal does. */
  private takerAt({ x, y }: Point): Element | undefined {
    const modal = this.overlayLayers.findLast(({ kind }) => kind === "modal")?.overlay;
    let taker: Element | undefined;
    findAnyElement(modal ? [modal] : this.elements, (element) => {
      if (!element.props?.onFiles || element.props.disabled) return false;
      const area = this.placeOf(element);
      const top = area.y - this.scroll;
      if (x >= area.x && x < area.x + area.width && y >= top && y < top + area.height) taker = element;
      return false;
    });
    return taker;
  }

  private holdFilesOver(next: Element | undefined): void {
    const before = this.findAny(this.names.filesOver);
    if (before === next) return;
    this.names.filesOver = next && this.nameOf(next);
    this.options.onTakeFiles?.(next !== undefined);
    before?.props.onFilesOver?.(false);
    next?.props.onFilesOver?.(true);
  }

  /** What the window has to leave the wheel to. */
  private wheelAreas(): WheelArea[] {
    const areas = this.scrollRegions.filter(({ maxScroll }) => maxScroll > 0).map(({ x, y, width, height, isStrip }): WheelArea => ({ x, y, width, height, ...(isStrip && { isStrip }) }));
    const { focused } = this;
    if (!focused || !this.elements) return areas;
    const group: Element[] = (isPart(focused) && pathTo(this.elements, focused)?.at(-2)?.props.children) || [focused];
    const element = group.find((child) => child?.props?.onWheel && !child.props.disabled);
    const area = element && this.locate(element);
    if (area) areas.push({ x: area.x, y: area.y + this.scroll, width: area.width, height: area.height });
    return areas;
  }

  /** A pinch or wheel for what is under the pointer. Without the focus, the wheel alone stays for scrolling. */
  private wheelOn(event: Extract<InputEvent, { type: "scroll" }>): boolean {
    if (event.x === undefined || event.y === undefined || !this.block) return false;
    const at = { x: event.x, y: event.y };
    const target = this.targetAt(at);
    const path = target && pathTo(this.elements, target.element);
    const element = path?.findLast(({ props }) => props?.onWheel && !props.disabled);
    if (!element) return false;
    const group = path!.at(-2);
    const { focused } = this.attention;
    const hasFocus = focused === element || (focused !== undefined && isPart(focused) && Boolean(group?.props.children?.includes(focused)));
    if (event.zoom === undefined && !hasFocus) return false;
    const area = this.locate(element) ?? target!;
    element.props.onWheel({ ...ratiosIn(area, at), dx: event.zoom === undefined ? -(event.byX ?? 0) : 0, dy: event.zoom === undefined ? -event.by : 0, zoom: event.zoom ?? 1 });
    return true;
  }

  /** Routes wheel events with pointer coordinates to the innermost nested `<Scroll>` under the cursor. */
  private scrollNested(event: Extract<InputEvent, { type: "scroll" }>): boolean {
    if (event.x === undefined || event.y === undefined || this.scrollRegions.length === 0) return false;
    const px = event.x;
    const py = event.y + this.scroll;
    const now = this.now();
    // What is behind an overlay doesn't scroll when a list in the overlay is at its end.
    let first = 0;
    let isInside = false;
    const isUnder = (r: ScrollRegion) => px >= r.x && px < r.x + r.width && py >= r.y && py < r.y + r.height;
    // A list in a strip, such as a column of a board, leaves what goes sideways to the strip.
    const { isSideways = Math.abs(event.byX ?? 0) > Math.abs(event.by) } = event;
    const strip = isSideways ? this.scrollRegions.findLastIndex((r) => r.isStrip && r.maxScroll > 0 && isUnder(r)) : -1;
    for (let i = this.scrollRegions.length - 1; i >= first; i--) {
      const r = this.scrollRegions[i]!;
      if (!isUnder(r) || r.maxScroll <= 0) continue;
      const layer = this.overlayRegions.findLast((start) => start <= i) ?? 0;
      if (!r.isStrip && strip >= layer) continue;
      // A strip only takes what goes sideways.
      const by = r.isStrip ? (event.byX ?? 0) : event.by;
      if (r.isStrip && !isSideways) continue;
      if (!isInside) first = layer;
      isInside = true;
      const prev = this.attention.scrollOffsets?.get(r.id) ?? r.scrollTop;
      const next = Math.max(0, Math.min(r.maxScroll, prev + by));
      if (next !== prev) this.setNested(r, next);
      // At the end of a list, what is around it scrolls, but not with the rest of the gesture that got there.
      else if (this.lastWheel?.id !== r.id || now - this.lastWheel.at > GESTURE_MS) continue;
      this.lastWheel = { id: r.id, at: now };
      return true;
    }
    return isInside && (first > 0 || this.contentHeight <= this.height);
  }

  /** Scrolls each `<Scroll>` around an element as far as it takes to show it. */
  private revealInScrolls(path: Element[]): void {
    let end = path.length;
    const start = Math.max(0, path.findLastIndex(({ type }) => type === "Overlay"));
    for (let i = path.length - 2; i >= start; i--) {
      const scroller = path[i]!;
      const id = scroller.type === "Scroll" ? scrollIdOf(scroller, labelPath(path.slice(start, i))) : undefined;
      const region = id && this.scrollRegions.find((known) => known.id === id);
      if (!region || region.maxScroll <= 0) continue;
      const inner = this.areaOf(path.slice(0, end));
      const outer = this.areaOf(path.slice(0, i + 1));
      const around = path[i - 1];
      if (around?.props.isDocked && around.props.children.at(-1) !== scroller) outer.height -= this.areaOf([...path.slice(0, i), around.props.children.at(-1)]).height;
      end = i + 1;
      const [edge, size] = region.isStrip ? (["x", "width"] as const) : (["y", "height"] as const);
      const by = inner[edge] < outer[edge] ? inner[edge] - outer[edge] : Math.max(0, inner[edge] + inner[size] - outer[edge] - outer[size]);
      if (by === 0) continue;
      const next = Math.max(0, Math.min(region.maxScroll, (this.attention.scrollOffsets!.get(region.id) ?? 0) + by));
      this.setNested(region, next);
    }
  }

  private setNested(region: ScrollRegion, next: number): void {
    this.attention.scrollOffsets?.set(region.id, next);
    this.attention.scrollAtBottom?.set(region.id, next >= region.maxScroll - 4);
    const given = this.attention.scrollGiven?.get(region.id);
    if (given) given.told = [...given.told.slice(-30), next];
    region.element.props.onScroll?.(next, next >= region.maxScroll - 4);
  }

  private scrollTo(position: number): void {
    this.scroll = position;
    this.jump = true;
  }

  private areaOf(path: Element[]): Area {
    const page = this.pagePadding();
    if (this.overlayLayers.length > 0) {
      let at = -1;
      for (let i = path.length - 1; i >= 0; i--) {
        if (path[i]!.type === "Overlay") {
          at = i;
          break;
        }
      }
      if (at >= 0) {
        const want = overlayKey(path[at]!);
        for (let i = 0; i < this.overlayLayers.length; i++) {
          const layer = this.overlayLayers[i]!;
          if (overlayKey(layer.overlay) === want) {
            // An overlay with one child is laid out as that child (or a viewport-bounded auto-scroll wrapper around it).
            const rootEl = layer.block.element;
            const matchesFirst = rootEl === path[at + 1] || rootEl?.props?.__overlayOrig === path[at + 1];
            const inside = path.slice(matchesFirst ? at + 2 : at + 1);
            return this.layout.areaOf(inside, layer.block, layer.x, layer.y, labelPath([layer.overlay]));
          }
        }
      }
    }
    return this.layout.areaOf(path, this.block!, page, page);
  }

  /** Where an element is on the page, also one that can't be used. */
  placeOf(element: Element): Area {
    return this.areaOf(pathTo(this.elements, element)!);
  }

  /** Where an element at an already-walked root-to-element `path` sits on the page (avoids O(N) `pathTo` rescans). */
  placeOfPath(path: Element[]): Area | undefined {
    if (path.length === 0 || !this.block) return undefined;
    try {
      return this.areaOf(path);
    } catch {
      return undefined;
    }
  }

  /** Collects page-coordinate bounding areas for every laid-out element (including open overlays) in one O(N) pass. */
  elementAreas(): Map<Element, Area> {
    const out = new Map<Element, Area>();
    if (!this.block) return out;
    const page = this.pagePadding();
    this.layout.collectAreas(this.block, page, page, out);
    for (let i = 0; i < this.overlayLayers.length; i++) {
      const layer = this.overlayLayers[i]!;
      out.set(layer.overlay, layer.cardArea);
      this.layout.collectAreas(layer.block, layer.x, layer.y, out, labelPath([layer.overlay]));
    }
    return out;
  }

  /** The element with this `id`, or else this label, also if it's scrolled out of view. */
  named(name: string): Element | undefined {
    return findAnyElement(this.elements, ({ props }) => props.id === name) ?? findAnyElement(this.elements, ({ props }) => props.label === name);
  }

  /** Scrolls to an element: into the middle, or only as far as it takes to show it. */
  reveal(element: Element, to: "middle" | "nearest"): void {
    const page = this.pagePadding();
    const path = pathTo(this.elements, element) ?? [];
    this.revealInScrolls(path);
    if (path.some(({ type }) => type === "Overlay")) return;
    const { y, height } = this.areaOf(path);
    // Something taller than the window shows from its start.
    if (to === "middle") return this.scrollTo(y - Math.max(page, (this.height - height) / 2));
    if (y < this.scroll) this.scrollTo(y - page);
    else if (y + height > this.scroll + this.height) this.scrollTo(Math.min(y - page, y + height - this.height + page));
  }

  /** Shows the person which element an agent uses, or which one it means. */
  point(element: Element, isUsed: boolean): void {
    if (performance.now() - this.lastUsed > IN_USE_MS) this.reveal(element, "nearest");
    this.marks.flash(this.elements, element, isUsed);
    this.changed();
  }

  style(element: Element, values: string[]): void {
    this.marks.style(this.elements, element, values);
    this.rendered = undefined;
    this.changed();
  }

  /** The input that an agent types in shows the end of its text. */
  showTyping(element: Element | undefined): void {
    this.attention.typing = element;
    this.names.typing = element && this.nameOf(element);
    this.changed();
  }

  /** What the window shows, without the rest of a long screen. */
  get visible(): { elements: Element[]; from: number; to: number; height: number } {
    if (this.stale) this.draw();
    const [from, to] = [this.scroll, Math.min(this.contentHeight, this.scroll + this.height)];
    return { elements: this.layout.visible(this.block!, this.pagePadding(), from, to), from, to, height: this.contentHeight };
  }

  /** Accessible elements currently visible in the window, in window coordinates. */
  get a11y(): A11yNode[] {
    if (this.stale) this.draw();
    if (!this.block) return [];
    const from = this.scroll;
    const to = Math.min(this.contentHeight, this.scroll + this.height);
    const page = this.pagePadding();
    const base = this.layout.a11y(this.block, page, page, from, to);
    const over = this.overlayLayers.flatMap((layer) => layer.a11y);
    return [...base, ...over].map((node) => ({ ...node, y: node.y - this.scroll }));
  }

  /** The shapes in the window, for a picture of it. Materializes shared-memory Canvas batches so snapshots work cross-process. */
  get picture(): { shapes: Shape[]; page: Page; size: Size } {
    const { shapes, page } = this.shown!;
    const writer = getShmWriter();
    const materialized =
      writer && shapes.some((s) => "batch" in s && s.shm && !s.data)
        ? shapes.map((s) => {
            if ("batch" in s && s.shm && !s.data) {
              const { shm, ...rest } = s;
              return { ...rest, data: writer.slice(shm.offset, shm.length).slice() };
            }
            return s;
          })
        : shapes;
    return { shapes: materialized, page: { ...page, position: this.scroll }, size: this.size };
  }

  /** Current rendered shapes (page coordinates). */
  shapes(): Shape[] {
    return this.shown?.shapes ?? [];
  }

  /** Interactive hit targets in page coordinates across the current laid-out screen. */
  targets(): Target[] {
    if (!this.block) return [];
    const page = this.pagePadding();
    const list = this.layout.targets(this.block, page, page, () => true);
    for (let i = 0; i < this.overlayLayers.length; i++) {
      const layer = this.overlayLayers[i]!;
      const overlayPath = layer.overlay.props.label ? `/${layer.overlay.props.label}` : "";
      const start = list.length;
      this.layout.targets(layer.block, layer.x, layer.y, () => true, list, overlayPath);
      for (let k = start; k < list.length; k++) list[k]!.layer = i + 1;
    }
    return list;
  }

  /** Open overlay cards in viewport coordinates (`0..width`, `0..height`). */
  overlays(): { overlay: Element; kind: "modal" | "popover" | "toast"; area: Area }[] {
    return this.overlayLayers.map(({ overlay, kind, cardArea }) => ({
      overlay,
      kind,
      area: { x: cardArea.x, y: cardArea.y - this.scroll, width: cardArea.width, height: cardArea.height },
    }));
  }

  /** Rendered shapes grouped by owning open `Overlay` element (for layer-isolated inspection). */
  overlayShapeMap(): Map<Element, Shape[]> {
    const map = new Map<Element, Shape[]>();
    for (let i = 0; i < this.overlayLayers.length; i++) {
      const layer = this.overlayLayers[i]!;
      map.set(layer.overlay, layer.shapes);
    }
    return map;
  }

  /** Measures interactive targets on a scratch Layout with simulated hover/focus without mutating or flickering the live window. */
  inspectAttentionShift(control: Element | undefined, mode: "hover" | "focus"): Target[] {
    const scratchAttention: Attention =
      mode === "hover"
        ? { ...this.attention, hovered: control }
        : { ...this.attention, focused: control, ring: true };
    const scratch = new Layout(this.options.metrics, scratchAttention, this.look);
    const page = this.pagePadding();
    const width = this.width - 2 * page;
    const viewportHeight = Number.isFinite(this.height) ? this.height : (this.options.minHeight ?? 0);
    const minHeight = Math.max(0, viewportHeight - 2 * page);
    const block = scratch.screen(this.elements, width, minHeight);
    return scratch.targets(block, page, page, () => true);
  }

  /** Per-frame timing, scene, memory, and warning telemetry snapshot. */
  perfReport(): PerfReport {
    return this.perf.report();
  }

  /** Before the process ends. */
  close(): void {
    clearTimeout(this.pointerFlushTimer);
    this.pointerFlushTimer = undefined;
    this.marks.close();
  }

  private targetAt({ x, y }: { x: number; y: number }): Target | undefined {
    const near = (top: number, height: number) => y >= top && y < top + height;
    const range = { top: y, bottom: y + 1 };
    for (let i = this.overlayLayers.length - 1; i >= 0; i--) {
      const layer = this.overlayLayers[i]!;
      const cardY = layer.cardArea.y - this.scroll;
      const inCard =
        x >= layer.cardArea.x &&
        x < layer.cardArea.x + layer.cardArea.width &&
        y >= cardY &&
        y < cardY + layer.cardArea.height;
      if (inCard) {
        const overlayPath = layer.overlay.props.label ? `/${layer.overlay.props.label}` : "";
        const hit = this.layout
          .targets(layer.block, layer.x, layer.y - this.scroll, (block, top) => near(top, block.height), [], overlayPath, range)
          .find((target) => !isPart(target.element) && x >= target.x && x < target.x + target.width && near(target.y, target.height));
        return hit;
      }
      if (isBlocking(layer) && !layer.overlay.props.attached) return undefined;
    }
    return this.layout
      .targets(this.block!, this.pagePadding(), this.top, (block, top) => near(top, block.height), [], "", range)
      .find((target) => !isPart(target.element) && x >= target.x && x < target.x + target.width && near(target.y, target.height));
  }

  /** How far the window is scrolled. */
  get scrolled(): number {
    return this.scroll;
  }

  /** The label of the control with the focus. */
  get focusedLabel(): string | undefined {
    return this.attention.focused?.props.label;
  }

  /** The control with the focus, unless it can't be used. */
  private get focused(): Element | undefined {
    const { focused } = this.attention;
    return focused?.props.disabled ? undefined : focused;
  }

  private focus(element: Element | undefined, ring: boolean): void {
    if (this.attention.focused !== element) {
      this.attention.offset = 0;
      this.attention.composition = undefined;
    }
    this.attention.focused = element;
    this.names.focused = element && this.nameOf(element);
    this.attention.ring = ring;
    this.noteGroup();
  }

  private press(element: Element | undefined): void {
    this.attention.pressed = element;
    this.names.pressed = element && this.nameOf(element);
  }

  private updateCursor(at: Point): void {
    if (!this.options.onCursor || !this.block) return;
    if (this.dragSession?.active) {
      const c: CursorKind = this.dragSession.element.props.cursor === "grab" ? "grabbing" : (this.dragSession.element.props.cursor ?? "grabbing");
      if (c !== this.lastCursor) {
        this.lastCursor = c;
        this.options.onCursor(c);
      }
      return;
    }
    const target = this.targetAt(at);
    let next: CursorKind = "default";
    if (target) {
      const { type, props } = target.element;
      if (props.disabled) next = "not-allowed";
      else if (props.cursor) next = props.cursor;
      else if (type === "Press" || type === "Choice" || type === "Link") next = "pointer";
      else if (type === "Input" || type === "TextArea") next = "text";
      else if (type === "Canvas") next = "crosshair";
    }
    if (next !== this.lastCursor) {
      this.lastCursor = next;
      this.options.onCursor(next);
    }
  }

  private updateHoverCallbacks(at: Point): void {
    if (!this.block) return;
    const target = this.targetAt(at);
    let next: Element | undefined;
    if (target && !target.element.props.disabled) {
      const path = pathTo(this.elements, target.element) ?? [target.element];
      for (let i = path.length - 1; i >= 0; i--) {
        const el = path[i]!;
        if (!el.props?.disabled && el.props?.onHoverChange) {
          next = el;
          break;
        }
      }
    }
    this.tellHoverMove(target, at);
    const prev = this.hoverCallbackEl;
    this.hoverCallbackEl = next;
    // The same one after another draw is a new object.
    if (next === prev || (next && prev && isSameElement(next, prev))) return;
    prev?.props.onHoverChange?.(false);
    next?.props.onHoverChange?.(true);
  }

  private tellHoverMove(target: Target | undefined, at: Point): void {
    const next = target?.element.props.onHoverMove && !target.element.props.disabled ? target.element : undefined;
    const prev = this.hoverMoveEl;
    this.hoverMoveEl = next;
    if (prev && !(next && isSameElement(next, prev))) prev.props.onHoverMove(null);
    if (next) next.props.onHoverMove(ratiosIn(target!, at));
  }

  private clearHoverCallbacks(): void {
    const moved = this.hoverMoveEl;
    this.hoverMoveEl = undefined;
    moved?.props.onHoverMove(null);
    if (!this.hoverCallbackEl) return;
    const prev = this.hoverCallbackEl;
    this.hoverCallbackEl = undefined;
    prev.props.onHoverChange?.(false);
  }

  private updateHover(at: Point): boolean {
    if (!this.animationsEnabled || !this.block) return false;
    const target = this.targetAt(at);
    const next = target?.element.type === "Press" && !target.element.props.disabled ? target.element : undefined;
    if (next === this.attention.hovered) return false;
    this.attention.hovered = next;
    this.names.hovered = next && this.nameOf(next);
    return true;
  }

  private clearHover(): boolean {
    if (!this.attention.hovered) return false;
    this.attention.hovered = undefined;
    this.names.hovered = undefined;
    return true;
  }

  private topBlockingOverlay(): OverlayLayer | undefined {
    return this.overlayLayers.findLast(isBlocking);
  }

  /** Whether a press is in the overlay on top, or in one that stays usable below it. */
  private isInOverlay({ x, y }: Point): boolean {
    for (const layer of this.overlayLayers.filter(isBlocking).toReversed()) {
      const { cardArea: card } = layer;
      const top = card.y - this.scroll;
      if (x >= card.x && x < card.x + card.width && y >= top && y < top + card.height) return true;
      if (!layer.overlay.props.attached) return false;
    }
    return false;
  }

  private down(event: Extract<InputEvent, { type: "down" }>): void {
    const blocking = this.topBlockingOverlay();
    if (blocking && !this.isInOverlay(event)) {
      if (blocking.overlay.props.dismissOnOutsidePress !== false) {
        blocking.overlay.props.onDismiss?.();
        this.focus(undefined, false);
      }
      return;
    }

    const target = this.targetAt(event);
    if (event.button === "right") {
      if (target) {
        const path = pathTo(this.elements, target.element) ?? [target.element];
        for (let i = path.length - 1; i >= 0; i--) {
          const handler = path[i]!.props?.onContextMenu;
          if (handler) {
            handler({ x: event.x, y: event.y });
            return;
          }
        }
      }
      return;
    }
    if (!target || target.element.props.disabled) {
      this.focus(undefined, false);
      return;
    }
    const { element } = target;
    const mods: PressEvent = {
      shift: Boolean(event.shift),
      mod: Boolean(event.command),
      alt: Boolean(event.option),
    };
    this.downMods = mods;

    if (element.type === "Canvas") {
      this.focus(undefined, false);
      this.names.drawnIn = this.nameOf(element);
      return element.props.onStart?.(pointOnCanvas(target, event));
    }

    const draggable = Boolean(element.props.drag || element.props.onDragStart || element.props.onDragMove || element.props.onDragEnd);
    if (draggable) {
      const slop = element.props.dragSlop ?? 4;
      const session: DragSession = {
        name: this.nameOf(element),
        element,
        target,
        startX: event.x,
        startY: event.y,
        lastX: event.x,
        lastY: event.y,
        slop,
        active: slop <= 0,
        mods,
        velocity: createVelocityTracker(),
      };
      session.velocity.add(this.now(), event.x, event.y);
      this.measureTrack(session);
      this.dragSession = session;
      if (session.active) {
        if (element.type === "Press") this.focus(this.partUnder(target, event) ?? element, false);
        element.props.onDragStart?.(this.dragEvent(session));
        return;
      }
    }

    if (element.type !== "Press" && element.type !== "Choice" && element.type !== "Link" && !isTextInput(element)) {
      this.focus(undefined, false);
      return;
    }

    // Before the focus changes, because the text can move when it does.
    const [index, word] = isTextInput(element) ? [this.indexAt(target, event.x, event.y), this.wordUnder(target, event.x, event.y)] : [0];
    const wasFocused = this.attention.focused === element;
    if (!element.props.keepFocus) this.focus(this.partUnder(target, event) ?? element, false);
    if (!isTextInput(element)) {
      this.press(element);
      return;
    }
    const text: string = String(element.props.value ?? "");
    this.selecting = event.clicks === 2 ? { by: "word", first: word! } : event.clicks > 2 ? { by: "all" } : { by: "character" };
    if (event.clicks === 2) this.select(word!.from, word!.to);
    else if (event.clicks > 2) this.select(0, text.length);
    else this.select(event.shift && wasFocused ? this.attention.anchor : index, index);
  }

  /** In a drawing, a press gives the focus to the part that is there. */
  private partUnder(target: Target, at: Point): Element | undefined {
    const siblings = pathTo(this.elements, target.element)?.at(-2)?.props.children as Element[] | undefined;
    if (!siblings?.some(isPart)) return undefined;
    const { ratioX, ratioY } = ratiosIn(target, at);
    return partAt(siblings, ratioX, ratioY);
  }

  private dragEvent(session: DragSession): DragEvent {
    // Along one axis, only the distance on that axis says what it's over.
    const { drag } = session.element.props;
    const { target } = session;
    const at = {
      x: drag === "y" ? target.x + target.width / 2 : session.lastX,
      y: drag === "x" ? target.y + target.height / 2 : session.lastY,
    };
    const layer = this.overlayLayers.findLast(({ cardArea: { x, y, width, height } }) => at.x >= x && at.x < x + width && at.y >= y - this.scroll && at.y < y - this.scroll + height);
    const found = layer
      ? this.layout.idsAt(at, layer.block, layer.x, layer.y - this.scroll, session.element, layer.overlay.props.label ? `/${layer.overlay.props.label}` : "")
      : this.layout.idsAt(at, this.block!, this.pagePadding(), this.top, session.element);
    const over = found.map(({ id, area }) => {
      const inside = pointIn(area, at);
      return { id, ratioX: inside.x / Math.max(1, area.width), ratioY: inside.y / Math.max(1, area.height) };
    });
    return makeDragEvent(session, this.now(), over);
  }

  /** With `dragTrack`, the ratios are about that element. */
  private measureTrack(session: DragSession): void {
    const track = session.element.props.dragTrack;
    if (!track) return;
    const area = this.areaOfId(String(track));
    if (area) session.target = { ...session.target, ...area, y: area.y - this.scroll };
  }

  private areaOfId(id: string): Area | undefined {
    const page = this.pagePadding();
    return this.layout.areaInLayers(id, this.overlayLayers) ?? this.layout.findAreaById(id, this.block!, page, page);
  }

  private cancelDrag(): boolean {
    const drag = this.dragSession;
    if (!drag?.active) return false;
    this.dragSession = undefined;
    this.animator.release(0, 0);
    drag.element.props.onDragEnd?.({ ...this.dragEvent(drag), cancelled: true });
    return true;
  }

  private dragMove(event: Point): void {
    const session = this.dragSession;
    if (!session) return;
    session.lastX = event.x;
    session.lastY = event.y;
    session.velocity.add(this.now(), event.x, event.y);
    const latestEl = this.findAny(session.name);
    if (latestEl) {
      session.element = latestEl;
      const latestTarget = this.locate(latestEl);
      if (latestTarget) session.target = latestTarget;
      this.measureTrack(session);
    }
    if (!session.active) {
      if (Math.hypot(event.x - session.startX, event.y - session.startY) < session.slop) return;
      // Drag wins the per-pointer gesture arena: cancel Press click!
      session.active = true;
      this.press(undefined);
      session.element.props.onDragStart?.(this.dragEvent(session));
    }
    session.element.props.onDragMove?.(this.dragEvent(session));
  }

  private drawTo(event: Point): void {
    const element = this.find(this.names.drawnIn);
    const target = element && this.locate(element);
    if (target && !element.props.disabled) element.props.onMove?.(pointOnCanvas(target, event));
  }

  private dragTo(x: number, y: number): void {
    if (!this.selecting || !isTextInput(this.focused)) return;
    const target = this.locate(this.focused);
    if (!target || this.selecting.by === "all") return;
    if (this.selecting.by === "character") {
      this.attention.caret = this.indexAt(target, x, y);
      return;
    }
    const { first } = this.selecting;
    const word = this.wordUnder(target, x, y);
    if (word.from < first.from) this.select(first.to, word.from);
    else this.select(first.from, Math.max(first.to, word.to));
  }

  private up(event: Extract<InputEvent, { type: "up" }>): void {
    const { pressed } = this.attention;
    const drag = this.dragSession;
    this.dragSession = undefined;
    this.press(undefined);
    this.selecting = undefined;
    const drawn = this.find(this.names.drawnIn);
    this.names.drawnIn = undefined;
    if (drawn) return drawn.props.onEnd?.();
    if (drag?.active) {
      drag.lastX = event.x;
      drag.lastY = event.y;
      const last = this.dragEvent(drag);
      const speed = alongAxis(drag.element.props.drag, last.vx * 1000, last.vy * 1000);
      this.animator.release(speed.x, speed.y);
      drag.element.props.onDragEnd?.({ ...last, cancelled: false });
      return;
    }
    const target = this.targetAt(event);
    // Moving away before letting go is how a person changes their mind.
    if (target && target.element === pressed) this.use(target, this.downMods);
  }

  private locate(control: Element): Target | undefined {
    for (let i = this.overlayLayers.length - 1; i >= 0; i--) {
      const layer = this.overlayLayers[i]!;
      const hit = this.layout.locate(control, layer.block, layer.x, layer.y - this.scroll);
      if (hit) return hit;
    }
    return this.layout.locate(control, this.block!, this.pagePadding(), this.top);
  }

  private use({ element, option }: Pick<Target, "element" | "option">, mods?: PressEvent): void {
    const { type, props } = element;
    if (props.disabled) return;
    if (type === "Press") {
      props.onPress(mods);
      if (props.chooseFiles) {
        this.names.choosing = this.nameOf(element);
        this.options.onChooseFiles?.(props.chooseFiles);
      }
    }
    if (type === "Choice" && option !== props.value) props.onChange(option);
    if (type === "Link") {
      if (props.onOpen) props.onOpen(props.href);
      else if (isSafeUrl(props.href)) this.options.onOpenUrl?.(props.href);
    }
  }

  private select(anchor: number, caret: number): void {
    this.typed = undefined;
    this.attention.anchor = anchor;
    this.attention.caret = caret;
  }

  private xOf({ element, textX = 0 }: Target, index: number): number {
    return textX + this.options.metrics.widthBefore(String(element.props.value ?? ""), index, this.look.textSize.md, false);
  }

  /** The position in an input's text that is closest to a click. */
  private indexAt(target: Target, x: number, y?: number): number {
    const value = String(target.element.props.value ?? "");
    if (isMultiline(target.element) && y !== undefined) {
      // All of it, also if only a part of the input shows.
      const area = this.locate(target.element) ?? target;
      return this.layout.textIndexAt(target.element, area, x - area.x, y - area.y);
    }
    const distance = (index: number) => Math.abs(this.xOf(target, index) - x);
    return boundaries(value).reduce((best, index) => (distance(index) < distance(best) ? index : best), 0);
  }

  /** The word under the mouse. Not the one at the closest position, because the last half of a word's last letter is closer to what comes after it. */
  private wordUnder(target: Target, x: number, y?: number): Range {
    const value = String(target.element.props.value ?? "");
    if (isMultiline(target.element) && y !== undefined) {
      return wordAt(value, this.indexAt(target, x, y));
    }
    return wordAt(value, boundaries(value).findLast((index) => this.xOf(target, index) <= x) ?? 0);
  }

  private shortcutCombo(event: Extract<InputEvent, { type: "key" }>): string {
    const parts: string[] = [];
    if (event.command) parts.push("mod");
    if (event.control) parts.push("ctrl");
    if (event.option) parts.push("alt");
    if (event.shift) parts.push("shift");
    parts.push(event.key.toLowerCase());
    return normalizeShortcut(parts.join("+"));
  }

  private buildKeyEvent(event: Extract<InputEvent, { type: "key" }>): KeyEvent {
    return {
      key: event.key,
      text: event.text,
      shift: event.shift,
      mod: Boolean(event.command),
      alt: Boolean(event.option),
      control: Boolean(event.control),
      ...(event.repeat !== undefined && { repeat: event.repeat }),
    };
  }

  private key(event: Extract<InputEvent, { type: "key" }>): void {
    if (event.key === "Escape") {
      if (this.cancelDrag()) return;
      const blocking = this.topBlockingOverlay();
      if (blocking) {
        if (blocking.overlay.props.dismissOnEscape !== false) {
          blocking.overlay.props.onDismiss?.();
          this.attention.ring = true;
        } else {
          // What is in it can still use the key, such as to go back a page.
          const path = this.focused && pathTo(this.elements, this.focused);
          path?.findLast(({ props }) => props?.onKey?.(this.buildKeyEvent(event)) === true);
        }
        return;
      }
    }
    if (event.key === "Tab") return this.focusNext(event.shift ? -1 : 1);
    const element = this.focused;
    const keyEv = this.buildKeyEvent(event);
    if (element) {
      const { type, props } = element;
      // 1. Focused element's own scoped onKey handler runs first.
      if (props.onKey?.(keyEv) === true) return;
      if (isTextInput(element)) {
        if (this.edit(event, element)) return;
        // Bubble unhandled keys (e.g. ArrowDown in combobox or Cmd shortcuts) up ancestors.
        const path = pathTo(this.elements, element);
        if (path) {
          for (let i = path.length - 2; i >= 0; i--) {
            if (path[i]!.props?.onKey?.(keyEv) === true) return;
          }
        }
        if (event.command || event.control || event.option) {
          this.options.onShortcut?.(this.shortcutCombo(event));
        }
        return;
      }
      // 2. For non-text controls, bubble scoped onKey bottom-up before default activation (mirrors DOM preventDefault).
      const path = pathTo(this.elements, element);
      if (path) {
        for (let i = path.length - 2; i >= 0; i--) {
          if (path[i]!.props?.onKey?.(keyEv) === true) return;
        }
      }
      if ((type === "Press" || type === "Link") && (event.key === "Enter" || event.key === " ")) {
        return this.use({ element }, { shift: event.shift, mod: Boolean(event.command), alt: Boolean(event.option) });
      }
      if (type === "Choice" && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        const values = optionsOf(element).map(({ value }) => value);
        const next = values[values.indexOf(props.value) + (event.key === "ArrowLeft" ? -1 : 1)];
        if (next !== undefined) props.onChange(next);
        return;
      }
      const member = moveInGroup(this.elements, element, event.key);
      if (member) {
        this.focusOn(member, true);
        if (choosesOnArrow(member, event.key)) member.props.onPress({ shift: false, mod: false, alt: false });
        return;
      }
    }
    this.options.onShortcut?.(this.shortcutCombo(event));
  }

  private focusNext(step: 1 | -1): void {
    let topModal: OverlayLayer | undefined;
    for (let i = this.overlayLayers.length - 1; i >= 0; i--) {
      if (this.overlayLayers[i]!.kind === "modal") {
        topModal = this.overlayLayers[i]!;
        break;
      }
    }
    const scope = topModal ? [topModal.overlay] : this.elements;
    const stops = tabStops(scope, this.attention.focused);
    const current = stops.indexOf(this.attention.focused!);
    const element = stops.at(current === -1 && step === -1 ? -1 : (current + step) % stops.length);
    if (!element) return;
    this.focus(element, true);
    if (isTextInput(element)) this.select(0, String(element.props.value ?? "").length);
    this.reveal(element, "nearest");
  }

  private historyKey(element: Element): string {
    const n = this.nameOf(element);
    return `${n.type}:${n.key ?? n.label}:${n.nth}`;
  }

  private historyFor(element: Element): { undo: EditSnapshot[]; redo: EditSnapshot[] } {
    const key = this.historyKey(element);
    let hist = this.editHistory.get(key);
    if (!hist) this.editHistory.set(key, (hist = { undo: [], redo: [] }));
    return hist;
  }

  private edit(event: Extract<InputEvent, { type: "key" }>, element: Element): boolean {
    const props = element.props;
    const text: string = String(props.value ?? "");
    const { anchor, caret } = this.attention;
    const [from, to] = [Math.min(anchor, caret), Math.max(anchor, caret)];
    const go = (index: number) => this.select(event.shift ? anchor : index, index);
    const left = event.command ? 0 : event.option ? wordBefore(text, caret) : before(text, caret);
    const right = event.command ? text.length : event.option ? wordAfter(text, caret) : after(text, caret);
    const selected = from !== to;
    const lowerKey = event.key.toLowerCase();

    if (event.command && lowerKey === "a") {
      this.select(0, text.length);
      return true;
    }
    if (event.command && (lowerKey === "c" || lowerKey === "x")) {
      if (selected) {
        this.options.copy(text.slice(from, to));
        if (lowerKey === "x") this.insert("");
      }
      return true;
    }
    if (event.command && lowerKey === "z") {
      const hist = this.historyFor(element);
      if (event.shift) {
        const next = hist.redo.pop();
        if (!next) return false;
        hist.undo.push({ value: text, anchor, caret });
        this.select(next.anchor, next.caret);
        props.onChange(next.value);
        return true;
      }
      const prev = hist.undo.pop();
      if (!prev) return false;
      hist.redo.push({ value: text, anchor, caret });
      this.select(prev.anchor, prev.caret);
      props.onChange(prev.value);
      return true;
    }
    if (event.control || (event.command && !COMMAND_EDITS.has(event.key))) return false;
    if (isMultiline(element) && /^(Arrow(Up|Down)|Home|End)$/.test(event.key) && !event.command) {
      go(this.inRows(element, event.key, caret));
      return true;
    }

    switch (event.key) {
      case "Enter":
        if (isMultiline(element)) {
          if (event.shift || !props.onSubmit) this.insert("\n");
          else props.onSubmit();
        } else {
          props.onSubmit?.();
        }
        return true;
      case "Escape":
        this.focus(undefined, false);
        return true;
      case "ArrowLeft":
        go(selected && !event.shift && !event.command ? from : left);
        return true;
      case "ArrowRight":
        go(selected && !event.shift && !event.command ? to : right);
        return true;
      case "Home":
      case "ArrowUp":
        go(0);
        return true;
      case "End":
      case "ArrowDown":
        go(text.length);
        return true;
      case "Backspace":
        if (!selected) this.select(left, caret);
        this.insert("");
        return true;
      case "Delete":
        if (!selected) this.select(caret, right);
        this.insert("");
        return true;
    }
    if (event.text) {
      this.insert(event.text);
      return true;
    }
    return false;
  }

  /** Where the caret goes from row to row, or to an end of its row. */
  private inRows(element: Element, key: string, caret: number): number {
    const path = pathTo(this.elements, element);
    const { rows } = this.layout.textRows(element, path ? this.areaOf(path) : { width: this.width, height: this.height });
    const row = rowWith(rows, caret);
    const { text, start, end } = rows[row]!;
    if (key === "Home") return start;
    if (key === "End") return end;
    const x = this.goal?.caret === caret ? this.goal.x : this.layout.xInRow(text, caret - start);
    const next = rows[row + (key === "ArrowUp" ? -1 : 1)];
    const at = next ? this.layout.indexInRow(next, x) : key === "ArrowUp" ? 0 : end;
    this.goal = { caret: at, x };
    return at;
  }

  /** Replaces the selected text. The app decides what the input then has. */
  private insert(added: string): void {
    if (!isTextInput(this.focused)) return;
    const { value: rawValue, onChange } = this.focused.props;
    const value = String(rawValue ?? "");
    const from = Math.min(this.attention.anchor, this.attention.caret);
    const to = Math.max(this.attention.anchor, this.attention.caret);
    if (from === to && !added) return;
    const hist = this.historyFor(this.focused);
    hist.undo.push({ value, anchor: this.attention.anchor, caret: this.attention.caret });
    if (hist.undo.length > 100) hist.undo.shift();
    hist.redo.length = 0;
    this.select(from + added.length, from + added.length);
    const next = value.slice(0, from) + added + value.slice(to);
    this.typed = { before: value, value: next };
    onChange(next);
  }
}
