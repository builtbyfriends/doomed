// The part of an app that a person sees and uses: draws the screen, and turns clicks and keys into what elements do.
import type { CursorPoint, PeerPresence } from "../sync/protocol";
import type { TextMetrics } from "../text";
import type { A11yNode, Area, InputEvent, Page, Shape, Size } from "../window";
import { getShmWriter } from "../window/shm";
import { Animator, type AnimatedSegment } from "./animator";
import { captureCursorPoint, CursorOverlay } from "./cursors";
import type { Element, Point } from "./feature";
import { Layout, type Attention, type Block, type Target } from "./layout";
import { Marks, type Style } from "./marks";
import { controls, findControl, optionsOf, pathTo } from "./screen";
import { lookOf, type Design, type Look } from "./tokens";

/** Finds a control again after a change or an update: the `nth` one of its type with its label. */
interface Name {
  type: string;
  label: string;
  nth: number;
}

/** What an update keeps, so that someone can go on typing. */
export interface SurfaceState {
  attention: Pick<Attention, "ring" | "anchor" | "caret" | "offset"> & { focused?: Name };
  scroll: number;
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
  /** Fired whenever `surface.animating` transitions between active and idle (drives `window.animate`). */
  onAnimating?(active: boolean): void;
}

/** While someone uses the app, an agent that uses it too doesn't scroll away what they look at. */
const IN_USE_MS = 2_000;

/** How many windows full of rows the window gets above and below what it shows, to scroll without this process. */
const EXTRA = 1;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
/** The positions between characters. An emoji can be several units of a string, but it's one character. */
const boundaries = (text: string) => [...[...graphemes.segment(text)].map(({ index }) => index), text.length];

const before = (text: string, index: number) => boundaries(text).findLast((at) => at < index) ?? 0;
const after = (text: string, index: number) => boundaries(text).find((at) => at > index) ?? text.length;
const wordBefore = (text: string, index: number) => /\S*\s*$/.exec(text.slice(0, index))!.index;
const wordAfter = (text: string, index: number) => index + /^\s*\S*/.exec(text.slice(index))![0].length;

interface Range {
  from: number;
  to: number;
}

const words = new Intl.Segmenter(undefined, { granularity: "word" });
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

function sameA11y(a: A11yNode[], b: A11yNode[] | undefined): boolean {
  if (!b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    if (
      x.role !== y.role ||
      x.label !== y.label ||
      x.value !== y.value ||
      x.group !== y.group ||
      x.selected !== y.selected ||
      x.disabled !== y.disabled ||
      x.focused !== y.focused ||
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
  private rendered: Element[] | undefined;
  /** The same with the styles that an agent gave. */
  elements: Element[] = [];
  private block: Block | undefined;
  /** The elements that `block` is made of. */
  private laidOut: Element[] | undefined;
  private laidOutHeight = -1;
  private shown: { shapes: Shape[]; page: Page } | undefined;
  private baseShapes: Shape[] = [];
  private basePage: Page | undefined;
  private lastA11y: A11yNode[] | undefined;
  private names: { focused?: Name; pressed?: Name; hovered?: Name; typing?: Name; drawnIn?: Name };
  private stale = true;
  private drawing = false;
  /** The mouse is selecting text in the input that has the focus. After a double click it goes on by whole words, from this one. */
  private selecting: { by: "character" } | { by: "all" } | { by: "word"; first: Range } | undefined;
  private readonly marks: Marks;
  private readonly cursors = new CursorOverlay();
  private readonly animator: Animator;
  private readonly animationsEnabled: boolean;
  private virtualNowMs = 0;
  private lastAnimating = false;
  private lastPointerEmitAt = -Infinity;
  private lastPointerX = NaN;
  private lastPointerY = NaN;
  private lastPointerPressed = false;
  private pointerFlushTimer: Timer | undefined;
  private pendingPointer: CursorPoint | null | undefined;
  private lastUsed = -Infinity;

  constructor(private readonly options: SurfaceOptions) {
    const { focused, ...attention } = options.state?.attention ?? { anchor: 0, caret: 0 };
    this.attention = attention;
    this.names = { focused };
    this.scroll = options.state?.scroll ?? 0;
    this.width = options.width;
    this.height = options.height;
    this.look = lookOf(options.design, options.isDark);
    this.layout = new Layout(options.metrics, this.attention, this.look);
    this.marks = new Marks(() => this.changed(), options.state?.styles);
    this.animationsEnabled = Boolean(options.animate);
    this.animator = new Animator(Boolean(options.reducedMotion));
  }

  private now(): number {
    return this.options.now ? this.options.now() : performance.now();
  }

  private notifyAnimating(): void {
    const active = this.animating;
    if (active === this.lastAnimating) return;
    this.lastAnimating = active;
    this.options.onAnimating?.(active);
  }

  get state(): SurfaceState {
    const { ring, anchor, caret, offset } = this.attention;
    return { attention: { ring, anchor, caret, offset, focused: this.names.focused }, scroll: this.scroll, styles: this.marks.state };
  }

  get size(): Size {
    return { width: this.width, height: this.height };
  }

  /** Where the screen starts in the window. Before a click, the window tells which position it really shows. */
  private get top(): number {
    return this.look.page - this.scroll;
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
      rendered = this.options.render();
    } finally {
      shm?.endFrame();
    }
    if (rendered !== this.rendered) {
      this.rendered = rendered;
      this.elements = this.marks.apply(rendered);
      this.keepAttention();
      this.marks.update(this.elements);
    }
    const { elements } = this;
    const { page, color: { background } } = this.look;
    const width = this.width - 2 * page;
    const viewportHeight = Number.isFinite(this.height) ? this.height : (this.options.minHeight ?? 0);
    const minHeight = Math.max(0, viewportHeight - 2 * page);
    if (this.block?.width !== width || this.laidOut !== elements || this.laidOutHeight !== minHeight) {
      this.block = this.layout.screen(elements, width, minHeight);
      this.laidOutHeight = minHeight;
    }
    this.laidOut = elements;
    this.contentHeight = this.block.height + 2 * page;
    this.scroll = Math.max(0, Math.min(this.scroll, this.contentHeight - this.height));
    this.stale = false;
    const { contentHeight: height, scroll: position, jump } = this;
    const from = Math.max(0, position - EXTRA * this.height);
    const to = Math.min(height, position + (1 + EXTRA) * this.height);
    const segments: AnimatedSegment[] | undefined = this.animationsEnabled ? [] : undefined;
    const rawShapes = this.layout.draw(this.block, page, page, from, to, [], segments);
    const shapes = this.animationsEnabled ? this.animator.commit(rawShapes, segments!, this.look, this.now()) : rawShapes;
    const markShapes = this.marks.shapes((path) => this.areaOf(path), this.look);
    const sceneShapes = markShapes.length > 0 ? [...shapes, ...markShapes] : shapes;
    this.baseShapes = sceneShapes;
    const cursorShapes = this.cursors.shapes(this.look, from, to);
    const fullShapes = cursorShapes.length > 0 ? [...sceneShapes, ...cursorShapes] : sceneShapes;
    const a11y = this.layout.a11y(this.block, page, page, from, to);
    const a11yChanged = !sameA11y(a11y, this.lastA11y);
    this.jump = false;
    // The window has the same content already.
    const known = this.shown?.page;
    if (!jump && !a11yChanged && known?.height === height && known.from === from && known.to === to && known.background === background && Bun.deepEquals(fullShapes, this.shown!.shapes)) {
      this.notifyAnimating();
      return;
    }
    if (a11yChanged) this.lastA11y = a11y;
    const nextPage: Page = a11yChanged ? { height, from, to, position, jump, background, a11y } : { height, from, to, position, jump, background };
    this.basePage = { height, from, to, position, jump: false, background };
    this.shown = { shapes: fullShapes, page: nextPage };
    this.options.draw(fullShapes, nextPage);
    this.notifyAnimating();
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
      this.baseShapes = markShapes.length > 0 ? [...animated, ...markShapes] : animated;
    }
    this.drawOverlayOnly();
    this.notifyAnimating();
    return true;
  }

  /** Deterministic virtual-clock step (for tests and animated GIF clips). Advances time by `dtMs` and repaints. */
  advance(dtMs: number): boolean {
    this.virtualNowMs += dtMs;
    const t = this.options.now ? this.options.now() : this.virtualNowMs;
    this.stepAnimations(t);
    return this.animating;
  }

  /** Repaints only the remote cursor overlay on top of cached post-layout shapes (zero JSX/layout cost!). */
  private drawOverlayOnly(): void {
    if (!this.basePage) return;
    const { from, to } = this.basePage;
    const cursorShapes = this.cursors.shapes(this.look, from, to);
    const fullShapes = cursorShapes.length > 0 ? [...this.baseShapes, ...cursorShapes] : this.baseShapes;
    const page: Page = { ...this.basePage, position: this.scroll, jump: false };
    this.shown = { shapes: fullShapes, page };
    this.options.draw(fullShapes, page);
  }

  private emitPointer(x: number, y: number, pressed: boolean): void {
    if (!this.options.onPointer || !this.block) return;
    const dist = Math.hypot(x - this.lastPointerX, y - this.lastPointerY);
    if (pressed === this.lastPointerPressed && dist < 1.5) return;
    this.lastPointerX = x;
    this.lastPointerY = y;
    this.lastPointerPressed = pressed;
    const target = this.targetAt({ x, y });
    const point = captureCursorPoint(x, y, this.scroll, pressed, this.elements, (path) => this.areaOf(path), target);
    const throttle = this.options.cursorThrottleMs ?? 33;
    const now = performance.now();
    if (now - this.lastPointerEmitAt >= throttle || pressed !== this.lastPointerPressed) {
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
    if (!element) this.names.focused = undefined;
    else if (element.type === "Input") {
      const { length } = element.props.value;
      this.attention.caret = Math.min(this.attention.caret, length);
      this.attention.anchor = Math.min(this.attention.anchor, length);
    }
  }

  private find(name: Name | undefined): Element | undefined {
    if (!name) return undefined;
    let nth = 0;
    return findControl(this.elements, ({ type, props }) => type === name.type && props.label === name.label && nth++ === name.nth);
  }

  private nameOf(element: Element): Name {
    const { type, props } = element;
    let nth = 0;
    findControl(this.elements, (other) => other === element || (other.type === type && other.props.label === props.label && nth++ < 0));
    return { type, label: props.label, nth };
  }

  handle(event: InputEvent): void {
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
        this.look = lookOf(this.options.design, event.isDark);
        // The one before it remembers colors.
        this.layout = new Layout(this.options.metrics, this.attention, this.look);
        this.block = undefined;
        this.animator.snapLayout();
        break;
      case "scroll":
        this.scrollTo(this.scroll + event.by);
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
        if (this.names.drawnIn) this.drawTo(event);
        else this.dragTo(event.x);
        this.emitPointer(event.x, event.y, true);
        break;
      case "pointer":
        this.emitPointer(event.x, event.y, false);
        if (!this.updateHover(event)) return;
        break;
      case "pointerLeave":
        this.emitPointerLeave();
        if (!this.clearHover()) return;
        break;
      case "up":
        this.up(event);
        this.emitPointer(event.x, event.y, false);
        break;
      case "key":
        this.key(event);
        break;
      case "paste":
        this.insert(event.text.replace(/\s*\n\s*/g, " "));
        break;
    }
    this.changed();
  }

  private scrollTo(position: number): void {
    this.scroll = position;
    this.jump = true;
  }

  private areaOf(path: Element[]): Area {
    return this.layout.areaOf(path, this.block!, this.look.page, this.look.page);
  }

  /** Scrolls to an element: into the middle, or only as far as it takes to show it. */
  reveal(element: Element, to: "middle" | "nearest"): void {
    const { page } = this.look;
    const { y, height } = this.areaOf(pathTo(this.elements, element) ?? []);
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
    const [from, to] = [this.scroll, Math.min(this.contentHeight, this.scroll + this.height)];
    return { elements: this.layout.visible(this.block!, this.look.page, from, to), from, to, height: this.contentHeight };
  }

  /** Accessible elements currently visible in the window, in window coordinates. */
  get a11y(): A11yNode[] {
    if (!this.block) return [];
    const from = this.scroll;
    const to = Math.min(this.contentHeight, this.scroll + this.height);
    return this.layout.a11y(this.block, this.look.page, this.look.page, from, to).map((node) => ({ ...node, y: node.y - this.scroll }));
  }

  /** The shapes in the window, for a picture of it. */
  get picture(): { shapes: Shape[]; page: Page; size: Size } {
    const { shapes, page } = this.shown!;
    return { shapes, page: { ...page, position: this.scroll }, size: this.size };
  }

  /** Before the process ends. */
  close(): void {
    clearTimeout(this.pointerFlushTimer);
    this.pointerFlushTimer = undefined;
    this.marks.close();
  }

  private targetAt({ x, y }: { x: number; y: number }): Target | undefined {
    const near = (top: number, height: number) => y >= top && y < top + height;
    return this.layout
      .targets(this.block!, this.look.page, this.top, (block, top) => near(top, block.height))
      .find((target) => x >= target.x && x < target.x + target.width && near(target.y, target.height));
  }

  /** The control with the focus, unless it can't be used. */
  private get focused(): Element | undefined {
    const { focused } = this.attention;
    return focused?.props.disabled ? undefined : focused;
  }

  private focus(element: Element | undefined, ring: boolean): void {
    if (this.attention.focused !== element) this.attention.offset = 0;
    this.attention.focused = element;
    this.names.focused = element && this.nameOf(element);
    this.attention.ring = ring;
  }

  private press(element: Element | undefined): void {
    this.attention.pressed = element;
    this.names.pressed = element && this.nameOf(element);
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

  private down(event: Extract<InputEvent, { type: "down" }>): void {
    const target = this.targetAt(event);
    if (!target || target.element.props.disabled) {
      this.focus(undefined, false);
      return;
    }
    const { element } = target;
    if (element.type === "Canvas") {
      this.focus(undefined, false);
      this.names.drawnIn = this.nameOf(element);
      return element.props.onStart?.(pointIn(target, event));
    }
    // Before the focus changes, because the text can move when it does.
    const [index, word] = element.type === "Input" ? [this.indexAt(target, event.x), this.wordUnder(target, event.x)] : [0];
    const wasFocused = this.attention.focused === element;
    this.focus(element, false);
    if (element.type !== "Input") {
      this.press(element);
      return;
    }
    const text: string = element.props.value;
    this.selecting = event.clicks === 2 ? { by: "word", first: word! } : event.clicks > 2 ? { by: "all" } : { by: "character" };
    if (event.clicks === 2) this.select(word!.from, word!.to);
    else if (event.clicks > 2) this.select(0, text.length);
    else this.select(event.shift && wasFocused ? this.attention.anchor : index, index);
  }

  private drawTo(event: Point): void {
    const element = this.find(this.names.drawnIn);
    const target = element && this.locate(element);
    if (target && !element.props.disabled) element.props.onMove?.(pointIn(target, event));
  }

  private dragTo(x: number): void {
    if (!this.selecting || this.focused?.type !== "Input") return;
    const target = this.locate(this.focused);
    if (!target || this.selecting.by === "all") return;
    if (this.selecting.by === "character") {
      this.attention.caret = this.indexAt(target, x);
      return;
    }
    const { first } = this.selecting;
    const word = this.wordUnder(target, x);
    if (word.from < first.from) this.select(first.to, word.from);
    else this.select(first.from, Math.max(first.to, word.to));
  }

  private up(event: Extract<InputEvent, { type: "up" }>): void {
    const { pressed } = this.attention;
    this.press(undefined);
    this.selecting = undefined;
    this.names.drawnIn = undefined;
    const target = this.targetAt(event);
    // Moving away before letting go is how a person changes their mind.
    if (target && target.element === pressed) this.use(target);
  }

  private locate(control: Element): Target | undefined {
    return this.layout.locate(control, this.block!, this.look.page, this.top);
  }

  private use({ element: { type, props }, option }: Pick<Target, "element" | "option">): void {
    if (props.disabled) return;
    if (type === "Press") props.onPress();
    if (type === "Choice" && option !== props.value) props.onChange(option);
  }

  private select(anchor: number, caret: number): void {
    this.attention.anchor = anchor;
    this.attention.caret = caret;
  }

  private xOf({ element, textX = 0 }: Target, index: number): number {
    return textX + this.options.metrics.widthBefore(element.props.value, index, this.look.textSize.md, false);
  }

  /** The position in an input's text that is closest to a click. */
  private indexAt(target: Target, x: number): number {
    const distance = (index: number) => Math.abs(this.xOf(target, index) - x);
    return boundaries(target.element.props.value).reduce((best, index) => (distance(index) < distance(best) ? index : best), 0);
  }

  /** The word under the mouse. Not the one at the closest position, because the last half of a word's last letter is closer to what comes after it. */
  private wordUnder(target: Target, x: number): Range {
    const { value } = target.element.props;
    return wordAt(value, boundaries(value).findLast((index) => this.xOf(target, index) <= x) ?? 0);
  }

  private key(event: Extract<InputEvent, { type: "key" }>): void {
    if (event.key === "Tab") return this.focusNext(event.shift ? -1 : 1);
    const element = this.focused;
    if (!element) return;
    const { type, props } = element;
    if (type === "Input") return this.edit(event, props);
    if (type === "Press" && (event.key === "Enter" || event.key === " ")) return this.use({ element });
    if (type === "Choice" && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      const values = optionsOf(element).map(({ value }) => value);
      const next = values[values.indexOf(props.value) + (event.key === "ArrowLeft" ? -1 : 1)];
      if (next !== undefined) props.onChange(next);
    }
  }

  private focusNext(step: 1 | -1): void {
    const stops = controls(this.elements).filter(({ props }) => !props.disabled);
    const current = stops.indexOf(this.attention.focused!);
    const element = stops.at(current === -1 && step === -1 ? -1 : (current + step) % stops.length);
    if (!element) return;
    this.focus(element, true);
    if (element.type === "Input") this.select(0, element.props.value.length);
    this.reveal(element, "nearest");
  }

  private edit(event: Extract<InputEvent, { type: "key" }>, props: any): void {
    const text: string = props.value;
    const { anchor, caret } = this.attention;
    const [from, to] = [Math.min(anchor, caret), Math.max(anchor, caret)];
    const go = (index: number) => this.select(event.shift ? anchor : index, index);
    const left = event.command ? 0 : event.option ? wordBefore(text, caret) : before(text, caret);
    const right = event.command ? text.length : event.option ? wordAfter(text, caret) : after(text, caret);
    const selected = from !== to;

    if (event.command && event.key === "a") return this.select(0, text.length);
    if (event.command && (event.key === "c" || event.key === "x")) {
      if (!selected) return;
      this.options.copy(text.slice(from, to));
      if (event.key === "x") this.insert("");
      return;
    }
    switch (event.key) {
      case "Enter":
        return props.onSubmit?.();
      case "Escape":
        return this.focus(undefined, false);
      case "ArrowLeft":
        return go(selected && !event.shift && !event.command ? from : left);
      case "ArrowRight":
        return go(selected && !event.shift && !event.command ? to : right);
      case "Home":
      case "ArrowUp":
        return go(0);
      case "End":
      case "ArrowDown":
        return go(text.length);
      case "Backspace":
        if (!selected) this.select(left, caret);
        return this.insert("");
      case "Delete":
        if (!selected) this.select(caret, right);
        return this.insert("");
    }
    if (event.text && !event.command) this.insert(event.text);
  }

  /** Replaces the selected text. The app decides what the input then has. */
  private insert(added: string): void {
    if (this.focused?.type !== "Input") return;
    const { value, onChange } = this.focused.props;
    const from = Math.min(this.attention.anchor, this.attention.caret);
    const to = Math.max(this.attention.anchor, this.attention.caret);
    if (from === to && !added) return;
    this.select(from + added.length, from + added.length);
    onChange(value.slice(0, from) + added + value.slice(to));
  }
}
