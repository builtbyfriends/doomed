// Turns the elements of a screen into shapes with positions.
import { flagEnabled } from "@doomed/protocol/flags";
import { boldKey, type Bold, type TextMetrics } from "@doomed/window/text";
import type { A11yNode, A11yRole, Area, Box, Clip, ImageShape, Line, Shape, Size, TextLine } from "@doomed/window";
import { intersectClip, movedClip } from "@doomed/window/clip";
import { Backdrop } from "./backdrop";
import type { ActivePreset, AnimatedSegment } from "./motion/animator";
import { BENTO_COLUMNS, BENTO_MIN_COLUMN, columnsThatFit, packBento } from "./bento";
import { INKS, isPackedBatch, type Align, type CanvasColor, type Circles, type Drawing, type Element, type Gap, type Ink, type Lines, type Padding, type Placement, type Rects, type SidePadding, type TokenPadding } from "./feature";
import { iconShapes } from "./kit/icons";
import type { MotionPreset } from "./motion";
import { canvasScale, computeAnchoredPosition } from "./kit/positioning";
import { isInFlow, isPart, placeOf } from "./parts";
import { optionsOf, pathTo, runsOf, type TextRun, textOf } from "./screen";
import { type CodeColor, type ColorToken, type GlassTone, inkOn, isColorToken, mix, type Look, type RadiusName, type Scope, scopedLook, type Signal, type SurfaceTone, colorOf, ownColorOf } from "@doomed/protocol/tokens";

export { computeAnchoredPosition };

const graphemes = /* @__PURE__ */ new Intl.Segmenter(undefined, { granularity: "grapheme" });
/** The positions between characters. An emoji can be several units of a string, but it's one character. */
export const boundaries = (text: string): number[] => [...[...graphemes.segment(text)].map(({ index }) => index), text.length];

/** What is left of the color of a blurred edge, from the edge (0) to where the blur ends (1). */
const blurred = (at: number): number => 0.5 * (1 - Math.min(1, at)) ** 2 * (1 + 0.5 * at);

/** The points of a line around an area, `inset` from its edges. */
function outlineOf(width: number, height: number, corner: number, inset: number): number[] {
  const own = Math.max(0, corner - inset);
  const [left, right, top, bottom] = [corner || inset, width - (corner || inset), corner || inset, height - (corner || inset)];
  const points: number[] = [];
  for (const [cx, cy, from] of [[right, top, -90], [right, bottom, 0], [left, bottom, 90], [left, top, 180]] as const) {
    for (let step = 0; step <= (own > 0 ? 6 : 0); step++) {
      const angle = ((from + step * 15) * Math.PI) / 180;
      points.push(cx + own * Math.cos(angle), cy + own * Math.sin(angle));
    }
  }
  return [...points, points[0]!, points[1]!];
}

const isStrip = (element: Element | undefined): boolean => element?.type === "Scroll" && element.props.direction === "row";
/** A `<Scroll>` that takes the height that is left. */
const isScrollPane = (element: Element): boolean => element.type === "Scroll" && element.props?.maxHeight === undefined && !isStrip(element);
/** How much of the end of a strip fades. */
const STRIP_FADE = 28;

/** Next to a pane, what takes the full height and says no width takes the room that is left, as on the web. */
const widthInRow = (element: Element): "sidebar" | "fill" | undefined =>
  element.props?.width ?? (element.props?.height === "fill" || isScrollPane(element) || isStrip(element) ? "fill" : undefined);

/** True when the root screen element is a viewport-filling shell (`height="fill"` or a row containing a `width="sidebar"` pane). */
export function isFullBleedShell(elements: readonly Element[]): boolean {
  const flow = elements.filter(isInFlow);
  if (flow.length !== 1) return false;
  const root = flow[0]!;
  if (root.props?.height === "fill") return true;
  if (root.type === "Stack" && root.props?.direction === "row") {
    const children: Element[] = root.props?.children ?? [];
    return children.some((c) => c.props?.width === "sidebar");
  }
  return false;
}

const isSidebarRow = (el: Element): boolean =>
  el.type === "Stack" &&
  el.props?.direction === "row" &&
  Array.isArray(el.props?.children) &&
  (el.props.children as Element[]).some((c) => c.props?.width === "sidebar");

function applyA11yProps(node: A11yNode, props: any): A11yNode {
  if (props.id !== undefined) node.id = String(props.id);
  const a11y = props.a11y;
  if (!a11y) return node;
  if (a11y.role !== undefined) node.role = a11y.role;
  if (a11y.expanded !== undefined) node.expanded = a11y.expanded;
  if (a11y.checked !== undefined) node.checked = a11y.checked;
  if (a11y.level !== undefined) node.level = a11y.level;
  if (a11y.valueMin !== undefined) node.valueMin = a11y.valueMin;
  if (a11y.valueMax !== undefined) node.valueMax = a11y.valueMax;
  if (a11y.valueNow !== undefined) node.valueNow = a11y.valueNow;
  if (a11y.activeDescendant !== undefined) node.activeDescendant = a11y.activeDescendant;
  if (a11y.controls !== undefined) node.controls = a11y.controls;
  return node;
}

const isInteractiveContainer = (element: Element | undefined): boolean =>
  element !== undefined &&
  (element.type === "Surface" || element.type === "Stack" || element.type === "Scroll" || element.type === "Grid") &&
  Boolean(element.props.drag || element.props.onDragStart || element.props.onDragMove || element.props.onDragEnd || element.props.onHoverChange || element.props.onContextMenu);

const areaIn = ({ x, y, width, height }: Area): Area => ({ x, y, width, height });

/** The part of a `Scroll` that shows, in page coordinates. */
export interface ScrollRegion {
  id: string;
  element: Element;
  x: number;
  y: number;
  width: number;
  height: number;
  contentHeight: number;
  /** Moves sideways, and then `scrollTop` is how far. */
  isStrip?: boolean;
  maxScroll: number;
  scrollTop: number;
  stickToBottom: boolean;
}

/** Laid-out floating overlay layer (modal, popover, or toast) rendered above the base scene. */
export interface OverlayLayer {
  overlay: Element;
  kind: "modal" | "popover" | "toast";
  cardArea: Area;
  block: Block;
  x: number;
  y: number;
  shapes: Shape[];
  a11y: A11yNode[];
}

/** Somewhere to click. A `Choice` has one for each option. */
export interface Target {
  element: Element;
  option?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Where the text of an `Input` starts. */
  textX?: number;
  /** True when this target is partially clipped by an enclosing `<Scroll>` viewport edge. */
  scrollClipped?: boolean;
  /** Z-layer index (`0` = base page, `1+` = open overlay layers in paint order). */
  layer?: number;
}

/** A row of a multi-line input, and which part of its text is in it. */
export interface TextRow {
  text: string;
  start: number;
  end: number;
}

/** The row that shows the caret. */
export const rowWith = (rows: TextRow[], caret: number): number => {
  const row = rows.findIndex(({ end }) => caret <= end);
  return row === -1 ? rows.length - 1 : row;
};

/** What the person is doing, which isn't part of the app's state. */
export interface Attention {
  focused?: Element;
  /** The focus came from the keyboard, so show where it is. */
  ring?: boolean;
  /** The mouse button is down on this control. */
  pressed?: Element;
  /** The pointer is currently hovering over this control. */
  hovered?: Element;
  /** The selected part of the focused `Input` / `TextArea`. `caret` is the end that moves. */
  anchor: number;
  caret: number;
  /** Active IME composition marked text inserted at `caret`. */
  composition?: string;
  /** How far the text of the focused `Input` is moved left, because it's longer than the input. */
  offset?: number;
  /** The `Input` that an agent types in. The person can use another one at the same time. */
  typing?: Element;
  /** Persistent per-`<Scroll>` vertical scroll offsets keyed by container ID. */
  scrollOffsets?: Map<string, number>;
  /** What `scrollTop` of each `<Scroll>` was, and the positions its `onScroll` told since. */
  scrollGiven?: Map<string, { value?: number; told: number[] }>;
  /** Tracks whether a `stickToBottom` `<Scroll>` is currently pinned to the bottom edge. */
  scrollAtBottom?: Map<string, boolean>;
}

/** An element with a size. It doesn't know where it is, so it stays the same when only something else changes. */
export interface Block {
  element?: Element;
  width: number;
  height: number;
  /** The color of text that doesn't have its own. */
  ink: number;
  /** The tokens where it is. A `Surface` with a `palette` has other colors inside. */
  look: Look;
  /** Minimum height constraint when `height="fill"` is active. */
  minHeight?: number;
  /** Concentric corner-radius cap inherited from a tight rounded ancestor `Surface`. */
  maxRadius?: number;
  /** The room at the end of a `Scroll` for what is docked over it. */
  dockRoom?: number;
  /** Only made when it shows, because it needs the exact width of all text. */
  content?: Content;
}
interface Content {
  height: number;
  /** What it always shows, from its own top left. How a control looks also depends on what the person is doing. */
  shapes?: Shape[];
  inside?: Placed[];
  /** True when `inside` is monotonically sorted top-to-bottom (column layout), enabling O(log N) visibility lookup. */
  ordered?: boolean;
  /** The last one of `inside` covers the others. */
  isDocked?: boolean;
  /** Where the options of a `Choice` are. */
  options?: { value: string; label: string; x: number; y: number; width: number }[];
  /** Full inner content height for a `<Scroll>` container. */
  scrollContentHeight?: number;
  /** The width of everything in a strip. */
  scrollContentWidth?: number;
}
interface Placed {
  block: Block;
  x: number;
  y: number;
  /** Where the line above it is, if there is one. */
  line?: number;
}

/** Large text needs less room between its lines. */
const HEADING_SIZE = 20;
/** The `mark` and the `bar` of a `Text`. */
const MARK_RADIUS = 3;
const BAR = 2;
/** A plain field starts nearly where the text above it does. */
const PLAIN_PADDING_X = 2;
const CARET_WIDTH = 2;
/** How much of its color the text of something that can't be used has. */
const DISABLED = 0.45;
const PRESSED = 0.1;
const HOVERED = 0.05;
const LINE = 1;
/** Text is a little wider or narrower than its characters one by one. */
const KERNING = 1.05;
/** In a longer list only this many of the widest items are measured. The list can then be a little wider than it has to be. */
const MEASURED_ITEMS = 20;

const moved = <T extends { x: number; y: number }>(item: T, x: number, y: number): T => ({ ...item, x: item.x + x, y: item.y + y });
const movedShape = (shape: Shape, x: number, y: number): Shape =>
  shape.clip ? { ...moved(shape, x, y), clip: movedClip(shape.clip, x, y) } : moved(shape, x, y);

const SCALED = new Set(["x", "y", "width", "height", "radius", "borderWidth", "stroke", "size"]);
/** A shape of a drawing with all its sizes multiplied. */
const scaled = (shape: Shape, scale: number): Shape =>
  Object.fromEntries(
    Object.entries(shape).map(([name, value]) => [name, SCALED.has(name) ? (value as number) * scale : name === "points" ? (value as number[]).map((at) => at * scale) : value]),
  ) as unknown as Shape;

/** What fills a box up to its edges stays inside of the line around it, as on the web. What reaches further is meant to. */
function keepInside(shapes: Shape[], from: number, box: Box): void {
  const line = box.borderWidth ?? 1;
  const inner = { x: box.x + line, y: box.y + line, width: box.width - 2 * line, height: box.height - 2 * line };
  if (inner.width <= 0 || inner.height <= 0) return;
  const radius = Math.max(0, (box.radius ?? 0) - line);
  const [right, bottom] = [box.x + box.width, box.y + box.height];
  for (let i = from; i < shapes.length; i++) {
    const shape = shapes[i]!;
    if ("text" in shape || ("shadow" in shape && shape.shadow)) continue;
    // Something in a `Scroll` only reaches as far as the scroll.
    const { x, y, width, height } = shape.clip ? intersectClip(shape.clip, shape) : shape;
    const [end, low] = [x + width, y + height];
    if (x < box.x - 0.01 || y < box.y - 0.01 || end > right + 0.01 || low > bottom + 0.01) continue;
    const isBeside = x < inner.x + radius || end > right - line - radius;
    const isAtCorner = radius > 0 && isBeside && (y < inner.y + radius || low > bottom - line - radius);
    if (!isAtCorner && x >= inner.x && y >= inner.y && end <= right - line && low <= bottom - line) continue;
    const clip: Clip = intersectClip(shape.clip, inner);
    shapes[i] = { ...shape, clip: isAtCorner && !clip.round ? { ...clip, round: { ...inner, radius } } : clip };
  }
}

function clipShape(shape: Shape, clip: Area): Shape {
  return { ...shape, clip: intersectClip(shape.clip, clip) };
}

const boldOf = (props: any): Bold =>
  props.weight === "medium" ? "medium" : props.weight === "bold" || (props.weight === undefined && props.role === "heading");

const isMultilineInput = (element: Element): boolean => element.type === "TextArea" || Boolean(element.props.multiline);

export const scrollIdOf = (element: Element, group: string): string =>
  element.props.key !== undefined
    ? `sk:${String(element.props.key)}`
    : element.props.label
      ? `sl:${group}/${element.props.label}`
      : `sa:${group}`;

/** Characters that are as wide in a text as on their own, and that never start a line. */
const isSimple = (code: number) => (code >= 0x20 && code < 0x7f) || (code >= 0xa0 && code < 0x300) || (code >= 0x2010 && code < 0x2028);

/**
 * Puts one block below the other, with `gap` between them. If they are divided, that much is above and below each line.
 * `before` is the last result, because in a long list most blocks stay where they are.
 */
function column(blocks: Block[], gap: number, x = 0, top = 0, isDivided = false, before: Placed[] = []): { inside: Placed[]; height: number; ordered: true } {
  const between = gapOf(gap, isDivided);
  let y = top;
  const inside = new Array<Placed>(blocks.length);
  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index]!;
    const line = isDivided && index > 0 ? y - gap - LINE : undefined;
    const old = before[index];
    inside[index] = old?.block === block && old.x === x && old.y === y && old.line === line ? old : { block, x, y, line };
    y += block.height + between;
  }
  return { inside, height: Math.max(0, y - between - top), ordered: true };
}

/** Binary search for the first block in a vertically ordered column whose bottom edge extends past `top`. */
function firstVisible(blocks: Placed[], y: number, top: number): number {
  let low = 0;
  let high = blocks.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    const placed = blocks[mid]!;
    if (y + placed.y + placed.block.height <= top) low = mid + 1;
    else high = mid;
  }
  return low;
}

const gapOf = (gap: number, isDivided = false) => (isDivided ? 2 * gap + LINE : gap);

/** What a button says, or nothing if it has other elements in it. Its label is for agents and screen readers. */
function buttonText({ props }: Element): string | undefined {
  if (props.children.length === 0) return props.label;
  return props.children.every((child: Element) => child.type === "text") ? props.children.map(textOf).join("") : undefined;
}

const inksOfLooks = new WeakMap<Look, readonly number[]>();
/** The colors that batches name, as one list for as long as the look is the same. */
function inksOf(look: Look): readonly number[] {
  let inks = inksOfLooks.get(look);
  if (!inks) inksOfLooks.set(look, (inks = INKS.map((name) => look.color[name])));
  return inks;
}

export class Layout {
  /** An element that didn't change is the same object, and keeps its block. */
  private readonly blocks = new WeakMap<Element, Block>();
  /** What is now placed below a dock. */
  private underDock: { children: Element[]; room: number } | undefined;
  /** What the last screen was made of. */
  private placed: Placed[] = [];
  private readonly naturalWidths = new WeakMap<Element, number>();
  /** How high each card of a bento is on its own, before it's as high as its row. */
  private readonly cardHeights = new WeakMap<Element, { width: number; ink: number; height: number }>();
  private readonly estimates = new WeakMap<Element, Size>();
  /** For each size, the widths of single characters. */
  private readonly characters = new Map<number, number[]>();
  private readonly baselines = new Map<number, number>();
  /** Concentric corner-radius cap propagated from the nearest tight rounded ancestor `Surface`. */
  private maxChildRadius = Infinity;

  constructor(
    private readonly metrics: TextMetrics,
    private readonly attention: Attention,
    private look: Look,
    private readonly behind: { isStill: boolean; onBackdropError?(error: unknown): void } = { isStill: false },
  ) {}

  /** Runs something with the tokens of a block. */
  private within<T>(look: Look, run: () => T): T {
    if (look === this.look) return run();
    const before = this.look;
    this.look = look;
    try {
      return run();
    } finally {
      this.look = before;
    }
  }

  /** Lays out a whole screen below each other. */
  screen(elements: Element[], width: number, minHeight = 0): Block {
    const flow = elements.filter(isInFlow);
    const blocks = new Array<Block>(flow.length);
    const ink = this.look.color.text;
    const fillRoot = isFullBleedShell(flow) ? minHeight : 0;
    for (let index = 0; index < flow.length; index++) {
      const element = flow[index]!;
      const mh = index === 0 ? fillRoot : 0;
      // Faster than looking it up, because most rows of a long list are at the same place as last time.
      const block = this.placed[index]?.block;
      blocks[index] =
        block?.element === element && block.width === width && block.ink === ink && block.look === this.look && (block.minHeight ?? 0) === mh
          ? block
          : this.place(element, width, ink, mh);
    }
    const content = column(blocks, this.look.space.sm, 0, 0, false, this.placed);
    this.placed = content.inside;
    return { width, height: content.height, ink, look: this.look, content };
  }

  /** The shapes of a block at a position, but only the parts that are between `top` and `bottom`. */
  /** The sizes of the elements with `onSize` that were drawn last. */
  readonly sized = new Map<Element, Size>();

  draw(
    block: Block,
    x: number,
    y: number,
    top: number,
    bottom: number,
    shapes: Shape[] = [],
    segments?: AnimatedSegment[],
    group = "",
    seenIds?: Map<string, number>,
    scrollRegions?: ScrollRegion[],
    outerClip?: Area,
  ): Shape[] {
    if (y >= bottom || y + block.height <= top) return shapes;
    if (block.look !== this.look) {
      return this.within(block.look, () => this.draw(block, x, y, top, bottom, shapes, segments, group, seenIds, scrollRegions, outerClip));
    }
    const el = block.element;
    if (el?.type === "Overlay") return shapes;
    if (el?.props?.onSize) this.sized.set(el, { width: block.width, height: block.height });
    const ids = segments ? (seenIds ?? new Map<string, number>()) : undefined;
    const uniqueId = (base: string) => {
      const n = ids!.get(base) ?? 0;
      ids!.set(base, n + 1);
      return n === 0 ? base : `${base}#${n}`;
    };

    const startIdx = shapes.length;
    let elementSeg: AnimatedSegment | undefined;
    let pressSeg: AnimatedSegment | undefined;
    let choiceSeg: AnimatedSegment | undefined;

    if (segments && el) {
      const drag = el.props?.drag !== undefined;
      const motion = (el.props?.motion ?? (drag ? "spatial" : undefined)) as MotionPreset | undefined;
      const hasMotion = drag || (motion !== undefined && motion !== "none");
      if (hasMotion) {
        const keyVal = el.props.key ?? (drag ? el.props.id : undefined) ?? el.props.label;
        const id = keyVal !== undefined ? uniqueId(`k:${String(keyVal)}`) : uniqueId(`m:${group}:${el.type}`);
        elementSeg = {
          id,
          kind: "element",
          preset: (motion === "none" ? "spatial" : motion) as ActivePreset,
          ...(drag && { element: el }),
          start: startIdx,
          end: startIdx,
          area: { x, y, width: this.ownWidth(block), height: block.height },
          exitable: true,
          clipOnResize: el.type === "Surface",
        };
        segments.push(elementSeg);
      }
      if (el.type === "Press" && motion !== "none") {
        const keyPart = el.props.key !== undefined ? `k:${String(el.props.key)}` : `${group}:${el.props.label ?? ""}`;
        pressSeg = {
          id: uniqueId(`p:${keyPart}`),
          kind: "press",
          preset: "effects",
          start: startIdx,
          end: startIdx,
          area: { x, y, width: this.ownWidth(block), height: block.height },
          exitable: false,
        };
        segments.push(pressSeg);
      } else if (el.type === "Choice") {
        const keyPart = el.props.key !== undefined ? `k:${String(el.props.key)}` : `${group}:${el.props.label ?? ""}`;
        choiceSeg = {
          id: uniqueId(`c:${keyPart}`),
          kind: "choice",
          preset: "spatial",
          start: startIdx,
          end: startIdx,
          area: { x, y, width: block.width, height: block.height },
          exitable: false,
        };
        segments.push(choiceSeg);
      }
    }

    const add = (shape: Shape): number => {
      let at = movedShape(shape, x, y);
      if (outerClip) at = clipShape(at, outerClip);
      if (at.y < bottom && at.y + ("text" in at ? (at.height ?? at.size * 2) : at.height) > top) {
        shapes.push(at);
        return shapes.length - 1;
      }
      return -1;
    };
    const content = this.contentOf(block);
    const { shapes: own, inside: blocks, ordered } = content;
    const isBox = el?.type === "Surface";
    // Not while it's out of view, because the app's code draws it.
    const behind = el?.props.backdrop && y < bottom && y + block.height > top ? this.backdrop(block, isBox ? (own?.[0] as Box) : undefined) : [];
    if (!isBox) behind.forEach(add);
    let frame: Box | undefined;
    if (own) {
      for (let i = 0; i < own.length; i++) {
        const idx = add(own[i]!);
        if (i === 0 && idx >= 0 && isBox) {
          frame = shapes[idx] as Box;
          if (elementSeg) elementSeg.boxIndex = idx;
        }
      }
    }
    if (isBox) behind.forEach(add);
    if (el) {
      const ctrl = this.control(block, el);
      for (let i = 0; i < ctrl.length; i++) {
        const idx = add(ctrl[i]!);
        if (i === 0 && idx >= 0 && el.type === "Press") frame = shapes[idx] as Box;
        if (idx >= 0 && pressSeg && i === 0 && !("text" in ctrl[i]!) && !("points" in ctrl[i]!) && !("batch" in ctrl[i]!) && !("image" in ctrl[i]!)) {
          pressSeg.boxIndex = idx;
          if (elementSeg && el.type === "Press") elementSeg.boxIndex = idx;
        }
        if (idx >= 0 && choiceSeg && i > 0 && !("text" in ctrl[i]!) && !("points" in ctrl[i]!) && !("batch" in ctrl[i]!) && !("image" in ctrl[i]!)) {
          const pill = shapes[idx] as Box;
          choiceSeg.boxIndex = idx;
          choiceSeg.area = { x: pill.x, y: pill.y, width: pill.width, height: pill.height };
        }
        const seg = choiceSeg ?? (el.type === "Press" ? elementSeg : undefined);
        if (idx >= 0 && seg && i > 0 && "points" in ctrl[i]!) (seg.glow ??= []).push(idx);
      }
    }
    const nextGroup = el?.props?.label ? `${group}/${el.props.label}` : group;
    const contentIdx = shapes.length;
    if (el && isStrip(el) && blocks) {
      const contentWidth = content.scrollContentWidth!;
      const maxScroll = Math.max(0, contentWidth - block.width);
      const sid = scrollIdOf(el, group);
      this.takeGivenScroll(el, sid);
      const left = this.scrollOffsetFor(el, group, contentWidth, block.width);
      this.attention.scrollOffsets?.set(sid, left);
      const view = { x, y, width: block.width, height: block.height };
      const scrollClip = outerClip ? intersectClip(outerClip, view) : view;
      scrollRegions?.push({ id: sid, element: el, ...areaIn(scrollClip), contentHeight: block.height, isStrip: true, maxScroll, scrollTop: left, stickToBottom: false });
      for (const { block: inner, x: at, y: down } of blocks) {
        const innerX = x + at - left;
        if (innerX >= x + block.width || innerX + inner.width <= x) continue;
        this.draw(inner, innerX, y + down, top, bottom, shapes, segments, nextGroup, ids, scrollRegions, scrollClip);
      }
      if (left < maxScroll) {
        // It fades to what is behind it.
        const [fadeX, middle] = [x + block.width - STRIP_FADE, y + block.height / 2];
        const behind = shapes.slice(0, startIdx).findLast((shape): shape is Box & { width: number; height: number } => !("text" in shape || "points" in shape || "batch" in shape || "image" in shape) && shape.x <= fadeX && shape.x + shape.width >= x + block.width && shape.y <= middle && shape.y + shape.height >= middle);
        const color = behind?.color ?? this.look.color.background;
        shapes.push({ x: fadeX, y, width: STRIP_FADE, height: block.height, color, gradient: { to: color, toAlpha: 0, angle: 270 }, clip: scrollClip });
      }
    } else if (el?.type === "Scroll" && blocks) {
      const offsetTop = el.props.contentOffset ?? 0;
      const contentHeight = Math.max((content.scrollContentHeight ?? block.height) + offsetTop, el.props.contentHeight ?? 0);
      const maxScroll = Math.max(0, contentHeight - block.height);
      const sid = scrollIdOf(el, group);
      const offsets = this.attention.scrollOffsets;
      const atBottomMap = this.attention.scrollAtBottom;
      this.takeGivenScroll(el, sid);
      let scrollTop = offsets?.get(sid);
      if (el.props.stickToBottom) {
        const wasAtBottom = scrollTop === undefined || atBottomMap?.get(sid) !== false;
        if (wasAtBottom) scrollTop = maxScroll;
      }
      scrollTop = Math.max(0, Math.min(scrollTop ?? 0, maxScroll));
      offsets?.set(sid, scrollTop);
      atBottomMap?.set(sid, maxScroll === 0 || scrollTop >= maxScroll - 4);

      const scrollClip = outerClip ? intersectClip(outerClip, { x, y, width: block.width, height: block.height }) : { x, y, width: block.width, height: block.height };
      scrollRegions?.push({
        id: sid,
        element: el,
        ...areaIn(scrollClip),
        contentHeight,
        maxScroll,
        scrollTop,
        stickToBottom: Boolean(el.props.stickToBottom),
      });

      const innerTop = Math.max(top, y);
      const innerBottom = Math.min(bottom, y + block.height);
      const shiftedY = y - scrollTop + offsetTop;
      const start = ordered && blocks.length > 32 ? firstVisible(blocks, shiftedY, innerTop) : 0;
      for (let i = start; i < blocks.length; i++) {
        const { block: inner, x: left, y: down } = blocks[i]!;
        if (ordered && shiftedY + down >= innerBottom) break;
        this.draw(inner, x + left, shiftedY + down, innerTop, innerBottom, shapes, segments, nextGroup, ids, scrollRegions, scrollClip);
      }
      if (maxScroll > 0 && block.height > 12) {
        // It ends above what is docked over the list, because it couldn't be seen behind that.
        const dockRoom = block.dockRoom ?? 0;
        const track = block.height - dockRoom;
        const thumbH = Math.max(20, Math.round((track / (contentHeight - dockRoom)) * track));
        const trackRange = Math.max(1, track - thumbH - 4);
        const thumbY = y + 2 + Math.round((scrollTop / maxScroll) * trackRange);
        shapes.push({
          x: x + block.width - 5,
          y: thumbY,
          width: 4,
          height: thumbH,
          color: this.look.color.borderStrong,
          radius: 2,
          alpha: 0.7,
          clip: scrollClip,
        });
      }
    } else if (blocks) {
      const start = ordered && blocks.length > 32 ? firstVisible(blocks, y, top) : 0;
      for (let i = start; i < blocks.length; i++) {
        const { block: inner, x: left, y: down, line } = blocks[i]!;
        if (ordered && y + (line ?? down) >= bottom) break;
        if (line !== undefined && y + line < bottom && y + line + LINE > top) {
          const lineShape: Shape = { x: x + left, y: y + line, width: inner.width, height: LINE, color: this.look.color.border };
          shapes.push(outerClip ? clipShape(lineShape, outerClip) : lineShape);
        }
        let clip = outerClip;
        if (content.isDocked && inner.element?.type === "Scroll") {
          const dock = blocks.at(-1)!;
          const end = this.endBehind(dock.block);
          if (end !== undefined) {
            const seen = { x, y, width: block.width, height: Math.max(0, dock.y + end) };
            clip = clip ? intersectClip(clip, seen) : seen;
          }
        }
        this.draw(inner, x + left, y + down, top, bottom, shapes, segments, nextGroup, ids, scrollRegions, clip);
      }
    }
    if (frame?.border !== undefined) keepInside(shapes, contentIdx, frame);
    const endIdx = shapes.length;
    if (elementSeg) elementSeg.end = endIdx;
    if (pressSeg) pressSeg.end = endIdx;
    if (choiceSeg) choiceSeg.end = endIdx;
    return shapes;
  }

  /** Finds the laid-out page-space `Area` of an element by its `id` prop (used for anchored popovers & tooltips). */
  findAreaById(id: string, block: Block, x: number, y: number, scrollPath = ""): Area | undefined {
    const el = block.element;
    if (el?.props?.id === id) return { x, y, width: this.ownWidth(block), height: block.height };
    const content = this.contentOf(block);
    const blocks = content.inside;
    if (!blocks) return undefined;
    const nextPath = el?.props?.label ? `${scrollPath}/${el.props.label}` : scrollPath;
    const shift = this.scrollShift(scrollPath, content, block);
    for (const placed of blocks) {
      const found = this.findAreaById(id, placed.block, x - shift.x + placed.x, y - shift.y + placed.y, nextPath);
      if (found) return found;
    }
    return undefined;
  }

  /** The elements with an `id` at a point, innermost first, without `except` and what is in it. */
  idsAt(point: { x: number; y: number }, block: Block, x: number, y: number, except?: Element, scrollPath = ""): { id: string; area: Area }[] {
    const el = block.element;
    if (el?.type === "Overlay" || el === except || (el && isPart(el))) return [];
    if (point.y < y || point.y >= y + block.height || point.x < x || point.x >= x + block.width) return [];
    const content = this.contentOf(block);
    const nextPath = el?.props?.label ? `${scrollPath}/${el.props.label}` : scrollPath;
    const shift = this.scrollShift(scrollPath, content, block);
    const top = y - shift.y;
    const blocks = content.inside ?? [];
    const found: { id: string; area: Area }[] = [];
    const start = content.ordered && blocks.length > 32 ? firstVisible(blocks, top, point.y) : 0;
    for (let i = start; i < blocks.length; i++) {
      const placed = blocks[i]!;
      if (content.ordered && top + placed.y > point.y) break;
      found.push(...this.idsAt(point, placed.block, x - shift.x + placed.x, top + placed.y, except, nextPath));
    }
    if (el?.props?.id !== undefined) found.push({ id: String(el.props.id), area: { x, y, width: this.ownWidth(block), height: block.height } });
    return found;
  }

  /** Lays out an open `<Overlay>` (`modal` | `popover` | `toast`) in viewport coordinates above the base scene. */
  layoutOverlay(overlay: Element, ...rest: [viewportWidth: number, viewportHeight: number, scroll: number, scrollRegions?: ScrollRegion[], rootBlock?: Block, pagePadding?: number, segments?: AnimatedSegment[], scope?: Scope, below?: readonly OverlayLayer[]]): OverlayLayer {
    const { page } = this.look;
    const [width, height, scroll, regions, root, padding = page, segments, scope = {}, below = []] = rest;
    return this.within(scopedLook(this.look, scope), () => this.overlayLayer(overlay, width, height, scroll, regions, root, padding, segments, below));
  }

  private overlayLayer(
    overlay: Element,
    viewportWidth: number,
    viewportHeight: number,
    scroll: number,
    scrollRegions?: ScrollRegion[],
    rootBlock?: Block,
    pagePadding = this.look.page,
    segments?: AnimatedSegment[],
    below: readonly OverlayLayer[] = [],
  ): OverlayLayer {
    const kind: "modal" | "popover" | "toast" = overlay.props.kind ?? "modal";
    const side: "left" | "right" | "bottom" | undefined = kind === "modal" ? overlay.props.side : undefined;
    const margin = Math.max(16, this.look.page);
    const maxW =
      side === "bottom"
        ? viewportWidth
        : side === "left" || side === "right"
          ? Math.min(380, Math.max(240, viewportWidth - 40))
          : kind === "modal"
            ? Math.min(480, Math.max(200, viewportWidth - 2 * margin))
            : kind === "toast"
              ? Math.min(360, Math.max(200, viewportWidth - 2 * margin))
              : Math.min(overlay.props.maxWidth ?? 320, Math.max(180, viewportWidth - 2 * margin));
    const innerChildren: Element[] = overlay.props.children ?? [];
    const wrapper: Element = innerChildren.length === 1 ? innerChildren[0]! : { type: "Stack", props: { gap: "sm", children: innerChildren } };
    const cardW = kind === "modal" ? maxW : Math.min(maxW, Math.max(160, this.naturalWidth(wrapper)));
    const drawerMinH = side === "left" || side === "right" ? viewportHeight : 0;

    // Resolve anchor upfront so anchored popovers can cap height to available side space and avoid overflowing or covering their anchor.
    const anchorArea: Area | undefined =
      kind === "popover" || (kind === "toast" && (overlay.props.anchor || overlay.props.anchorPoint))
        ? overlay.props.anchorPoint
          ? { x: overlay.props.anchorPoint.x, y: overlay.props.anchorPoint.y + scroll, width: 0, height: 0 }
          : overlay.props.anchor && rootBlock
            ? (this.areaInLayers(String(overlay.props.anchor), below) ?? this.findAreaById(String(overlay.props.anchor), rootBlock, pagePadding, pagePadding))
            : undefined
        : undefined;

    const placement = overlay.props.placement ?? "bottom-start";
    const offset = overlay.props.offset ?? 6;
    const isSidePlacement = placement.startsWith("left") || placement.startsWith("right");
    let maxH: number;
    if (side === "left" || side === "right") {
      maxH = Math.max(80, viewportHeight);
    } else if (side === "bottom") {
      maxH = Math.max(120, Math.round(viewportHeight * 0.85));
    } else if (kind === "modal") {
      maxH = Math.max(120, viewportHeight - 2 * margin);
    } else if (kind === "toast") {
      maxH = Math.max(80, viewportHeight - 2 * margin);
    } else if (anchorArea && !isSidePlacement) {
      const spaceBelow = scroll + viewportHeight - (anchorArea.y + anchorArea.height) - offset - 8;
      const spaceAbove = anchorArea.y - scroll - offset - 8;
      const bestSide = Math.max(spaceBelow, spaceAbove);
      maxH = bestSide >= 120 ? Math.min(viewportHeight - 16, Math.floor(bestSide)) : Math.max(80, viewportHeight - 16);
    } else {
      maxH = Math.max(80, viewportHeight - 16);
    }

    let block = this.place(wrapper, cardW, this.look.color.text, drawerMinH);
    if (flagEnabled("viewport_bounded_overlays") && Number.isFinite(viewportHeight) && viewportHeight > 0 && block.height > maxH + 0.5) {
      // First try shrinking an existing internal vertical <Scroll maxHeight> (e.g. CommandPalette) to avoid double-nested scrollbars
      // and keep headers/search bars pinned; fall back to wrapping the overlay body in an automatic <Scroll>.
      const excess = Math.ceil(block.height - maxH);
      let shrunk = false;
      const shrinkInnerScroll = (el: Element): Element => {
        if (shrunk) return el;
        if (el.type === "Scroll" && !isStrip(el) && typeof el.props.maxHeight === "number" && el.props.maxHeight > 80) {
          shrunk = true;
          return { ...el, props: { ...el.props, __overlayOrig: el, maxHeight: Math.max(80, el.props.maxHeight - excess) } };
        }
        const kids: Element[] | undefined = el.props?.children;
        if (!Array.isArray(kids) || kids.length === 0) return el;
        let changed = false;
        const nextKids = kids.map((child) => {
          const next = shrinkInnerScroll(child);
          if (next !== child) changed = true;
          return next;
        });
        return changed ? { ...el, props: { ...el.props, __overlayOrig: el, children: nextKids } } : el;
      };
      const candidate = shrinkInnerScroll(wrapper);
      if (shrunk) {
        block = this.place(candidate, cardW, this.look.color.text, Math.min(drawerMinH, maxH));
      }
      if (block.height > maxH + 0.5) {
        const scrollId = `${String(overlay.props.id ?? overlay.props.label ?? kind)}-auto-scroll`;
        const boundedWrapper: Element =
          candidate.type === "Surface"
            ? {
                ...candidate,
                props: {
                  ...candidate.props,
                  __overlayOrig: candidate.props.__overlayOrig ?? candidate,
                  children: [
                    {
                      type: "Scroll",
                      props: {
                        id: scrollId,
                        label: overlay.props.label,
                        gap: "sm",
                        maxHeight: Math.max(40, maxH - 2 * this.surfacePadding(candidate.props.padding).y),
                        __overlayAutoScroll: true,
                        children: candidate.props.children ?? [],
                      },
                    },
                  ],
                },
              }
            : {
                type: "Scroll",
                props: {
                  id: scrollId,
                  label: overlay.props.label,
                  gap: "none",
                  maxHeight: maxH,
                  __overlayAutoScroll: true,
                  children: [candidate],
                },
              };
        block = this.place(boundedWrapper, cardW, this.look.color.text, Math.min(drawerMinH, maxH));
      }
    }

    let cardX =
      side === "left" || side === "bottom"
        ? 0
        : side === "right"
          ? Math.max(0, viewportWidth - cardW)
          : kind === "modal"
            ? Math.max(margin, Math.round((viewportWidth - cardW) / 2))
            : kind === "toast"
              ? Math.max(margin, viewportWidth - cardW - margin)
              : Math.max(margin, Math.min(viewportWidth - cardW - margin, margin));
    let cardY =
      side === "left" || side === "right"
        ? scroll
        : side === "bottom"
          ? scroll + Math.max(40, viewportHeight - block.height)
          : kind === "modal"
            ? scroll + Math.max(margin, Math.round((viewportHeight - Math.min(block.height, Math.max(80, viewportHeight - 2 * margin))) / 2))
            : kind === "toast"
              ? scroll + Math.max(margin, viewportHeight - block.height - margin)
              : scroll + margin;

    if (anchorArea) {
      const placed = computeAnchoredPosition(
        anchorArea,
        { width: cardW, height: block.height },
        { x: 0, y: scroll, width: viewportWidth, height: viewportHeight },
        { placement, offset, padding: 8 },
      );
      cardX = placed.x;
      cardY = placed.y;
    }

    const cardArea: Area = { x: cardX, y: cardY, width: cardW, height: block.height };
    const shapes: Shape[] = [];
    if (kind === "modal") {
      shapes.push({ x: 0, y: scroll, width: viewportWidth, height: viewportHeight, color: 0x000000, alpha: 0.45 });
    }
    const overlayPath = overlay.props.label ? `/${overlay.props.label}` : "";
    this.draw(block, cardX, cardY, scroll, scroll + viewportHeight, shapes, segments, overlayPath, undefined, scrollRegions);
    const a11y = this.a11y(block, cardX, cardY, scroll, scroll + viewportHeight, [], overlay.props.label, overlayPath);
    return { overlay, kind, cardArea, block, x: cardX, y: cardY, shapes, a11y };
  }

  /** Where an element is that an overlay has, from the one on top down. */
  areaInLayers(id: string, layers: readonly OverlayLayer[]): Area | undefined {
    for (const { overlay, block, x, y } of layers.toReversed()) {
      const area = this.findAreaById(id, block, x, y, overlay.props.label ? `/${overlay.props.label}` : "");
      if (area) return area;
    }
    return undefined;
  }

  /** Scrolls to the `scrollTop` that the app gives, unless it only gives back what `onScroll` told it. */
  private takeGivenScroll(el: Element, sid: string): void {
    const value = el.props.scrollTop as number | undefined;
    const given = (this.attention.scrollGiven ??= new Map());
    const last = given.get(sid);
    if (last ? last.value === value : value === undefined) return;
    if (value !== undefined && !last?.told.includes(value)) this.attention.scrollOffsets?.set(sid, value);
    given.set(sid, { value, told: last?.told ?? [] });
  }

  /** How far what is in a `<Scroll>` is above, or left of, where it would be without scrolling. */
  private scrollShift(scrollPath: string, content: Content, block: Block): { x: number; y: number } {
    const el = block.element;
    if (el?.type !== "Scroll") return { x: 0, y: 0 };
    if (isStrip(el)) return { x: this.scrollOffsetFor(el, scrollPath, content.scrollContentWidth ?? block.width, block.width), y: 0 };
    const offsetTop = el.props.contentOffset ?? 0;
    const height = Math.max((content.scrollContentHeight ?? block.height) + offsetTop, el.props.contentHeight ?? 0);
    return { x: 0, y: this.scrollOffsetFor(el, scrollPath, height, block.height) - offsetTop };
  }

  private scrollOffsetFor(el: Element, scrollPath: string, contentHeight: number, viewHeight: number): number {
    const maxScroll = Math.max(0, contentHeight - viewHeight);
    const sid = scrollIdOf(el, scrollPath);
    const offsets = this.attention.scrollOffsets;
    const atBottomMap = this.attention.scrollAtBottom;
    let scrollTop = offsets?.get(sid);
    if (el.props.stickToBottom) {
      const wasAtBottom = scrollTop === undefined || atBottomMap?.get(sid) !== false;
      if (wasAtBottom) scrollTop = maxScroll;
    }
    return Math.max(0, Math.min(scrollTop ?? 0, maxScroll));
  }

  /** Where a control or interactive surface is in a block at a position. A `Choice` gives its first option. */
  locate(control: Element, block: Block, x: number, y: number): Target | undefined {
    const isAround = ({ element }: Block) => !element || pathTo([element], control) !== undefined;
    return this.targets(block, x, y, isAround).find((t) => t.element === control);
  }

  /** Where an element is. `path` has everything that it's in. */
  areaOf(path: Element[], block: Block, x: number, y: number, scrollPath = ""): Area {
    const findChild = (inside: Placed[] | undefined, element: Element): Placed | undefined => {
      if (!inside) return undefined;
      for (let i = 0; i < inside.length; i++) {
        const el = inside[i]!.block.element;
        if (el === element || el?.props?.__overlayOrig === element) return inside[i]!;
      }
      return undefined;
    };
    for (let p = 0; p < path.length; p++) {
      const element = path[p]!;
      let content = this.contentOf(block);
      let next = findChild(content.inside, element);
      if (!next && content.inside?.length === 1 && content.inside[0]!.block.element?.props?.__overlayAutoScroll) {
        const wrap = content.inside[0]!;
        const wrapShift = this.scrollShift(scrollPath, content, block);
        if (block.element?.props?.label) scrollPath = `${scrollPath}/${block.element.props.label}`;
        block = wrap.block;
        x = x - wrapShift.x + wrap.x;
        y = y - wrapShift.y + wrap.y;
        content = this.contentOf(block);
        next = findChild(content.inside, element);
      }
      if (!next) break;
      const shift = this.scrollShift(scrollPath, content, block);
      if (block.element?.props?.label) scrollPath = `${scrollPath}/${block.element.props.label}`;
      block = next.block;
      x = x - shift.x + next.x;
      y = y - shift.y + next.y;
    }
    return { x, y, width: this.ownWidth(block), height: block.height };
  }

  /** Collects page-coordinate bounding areas for every laid-out element in a single O(N) pass. */
  collectAreas(block: Block, x: number, y: number, out: Map<Element, Area>, scrollPath = ""): void {
    const el = block.element;
    if (el !== undefined) {
      if (el.type === "Overlay") return;
      const area: Area = { x, y, width: this.ownWidth(block), height: block.height };
      out.set(el, area);
      const orig = el.props?.__overlayOrig as Element | undefined;
      if (orig !== undefined) out.set(orig, area);
    }
    const content = this.contentOf(block);
    const inside = content.inside;
    if (!inside || inside.length === 0) return;
    const shift = this.scrollShift(scrollPath, content, block);
    const nextPath = el?.props?.label ? `${scrollPath}/${el.props.label}` : scrollPath;
    const baseX = x - shift.x;
    const baseY = y - shift.y;
    for (let i = 0; i < inside.length; i++) {
      const placed = inside[i]!;
      this.collectAreas(placed.block, baseX + placed.x, baseY + placed.y, out, nextPath);
    }
  }

  /** The elements of a block that are at least partly between `top` and `bottom`. */
  visible(block: Block, y: number, top: number, bottom: number, scrollPath = ""): Element[] {
    const content = this.contentOf(block);
    const { inside: blocks, ordered } = content;
    if (!blocks) return [];
    const el = block.element;
    const nextPath = el?.props?.label ? `${scrollPath}/${el.props.label}` : scrollPath;
    let baseY = y;
    let innerTop = top;
    let innerBottom = bottom;
    if (el?.type === "Scroll") {
      baseY = y - this.scrollShift(scrollPath, content, block).y;
      innerTop = Math.max(top, y);
      innerBottom = Math.min(bottom, y + block.height);
    }
    const start = ordered && blocks.length > 32 ? firstVisible(blocks, baseY, innerTop) : 0;
    const out: Element[] = [];
    for (let i = start; i < blocks.length; i++) {
      const placed = blocks[i]!;
      if (ordered && baseY + placed.y >= innerBottom) break;
      if (baseY + placed.y >= innerBottom || baseY + placed.y + placed.block.height <= innerTop) continue;
      const element = placed.block.element!;
      if (element.type === "Overlay") continue;
      if (element.type !== "Stack" && element.type !== "Surface" && element.type !== "Scroll" && element.type !== "Grid") out.push(element);
      else out.push({ ...element, props: { label: element.props.label, direction: element.props.direction, children: this.visible(placed.block, baseY + placed.y, innerTop, innerBottom, nextPath) } });
    }
    return out;
  }

  /** What can be used in a block at a position, in the order in which it is shown, but only in the blocks that fit. */
  targets(
    block: Block,
    x: number,
    y: number,
    fits: (block: Block, y: number) => boolean,
    targets: Target[] = [],
    scrollPath = "",
    range?: { top: number; bottom: number },
    scrollClip?: { top: number; bottom: number; left?: number; right?: number },
  ): Target[] {
    if (block.element?.type === "Overlay") return targets;
    if (!fits(block, y)) return targets;
    if (range && (y >= range.bottom || y + block.height <= range.top)) return targets;
    if (scrollClip && (y >= scrollClip.bottom || y + block.height <= scrollClip.top)) return targets;
    if (scrollClip && (x >= (scrollClip.right ?? Infinity) || x + block.width <= (scrollClip.left ?? -Infinity))) return targets;
    const { element, width, height } = block;
    const content = this.contentOf(block);
    const { options, inside: blocks = [], ordered } = content;
    const pushTarget = (
      targetEl: Element,
      tx: number,
      ty: number,
      tw: number,
      th: number,
      option: string | undefined = undefined,
      textX: number | undefined = undefined,
    ) => {
      if (!scrollClip) {
        targets.push({ element: targetEl, option, x: tx, y: ty, width: tw, height: th, textX, scrollClipped: undefined });
        return;
      }
      const top = Math.max(ty, scrollClip.top);
      const bottom = Math.min(ty + th, scrollClip.bottom);
      const left = Math.max(tx, scrollClip.left ?? tx);
      const right = Math.min(tx + tw, scrollClip.right ?? Infinity);
      if (bottom <= top || right <= left) return;
      const clipped = top > ty || bottom < ty + th || left > tx || right < tx + tw;
      targets.push(
        clipped
          ? { element: targetEl, option, x: left, y: top, width: right - left, height: bottom - top, textX, scrollClipped: true }
          : { element: targetEl, option, x: tx, y: ty, width: tw, height: th, textX, scrollClipped: undefined },
      );
    };
    if (options) {
      const own = this.controlHeight();
      for (const option of options) pushTarget(element!, x + option.x, y + option.y, option.width, own, option.value);
    } else if (element?.type === "Press" || element?.type === "Link") {
      pushTarget(element, x, y, this.ownWidth(block), height);
    } else if (element?.type === "Canvas") {
      if (!element.props?.plain || element.props?.onStart || element.props?.onMove) {
        pushTarget(element, x, y, this.ownWidth(block), height);
      }
    } else if (element?.type === "Input" || element?.type === "TextArea") {
      pushTarget(element, x, y, width, height, undefined, x + this.textX(element, width));
    } else if (isStrip(element)) {
      const shift = this.scrollShift(scrollPath, content, block);
      const clip = { top: Math.max(scrollClip?.top ?? y, y), bottom: Math.min(scrollClip?.bottom ?? Infinity, y + height), left: Math.max(scrollClip?.left ?? x, x), right: Math.min(scrollClip?.right ?? Infinity, x + width) };
      const nextPath = element!.props.label ? `${scrollPath}/${element!.props.label}` : scrollPath;
      for (const inside of blocks) this.targets(inside.block, x - shift.x + inside.x, y + inside.y, fits, targets, nextPath, range, clip);
    } else if (element?.type === "Scroll") {
      const offsetTop = element.props.contentOffset ?? 0;
      const vHeight = Math.max((content.scrollContentHeight ?? height) + offsetTop, element.props.contentHeight ?? 0);
      const scrollTop = this.scrollOffsetFor(element, scrollPath, vHeight, height);
      const nextClip = scrollClip ? { ...scrollClip, top: Math.max(scrollClip.top, y), bottom: Math.min(scrollClip.bottom, y + height) } : { top: y, bottom: y + height };
      if (nextClip.top >= nextClip.bottom) return targets;
      const scrollRange = range ? { top: Math.max(range.top, nextClip.top), bottom: Math.min(range.bottom, nextClip.bottom) } : nextClip;
      if (scrollRange.top >= scrollRange.bottom) return targets;
      const nextPath = element.props?.label ? `${scrollPath}/${element.props.label}` : scrollPath;
      const shiftedY = y - scrollTop + offsetTop;
      const start = ordered && blocks.length > 32 ? firstVisible(blocks, shiftedY, scrollRange.top) : 0;
      for (let i = start; i < blocks.length; i++) {
        const inside = blocks[i]!;
        if (ordered && shiftedY + inside.y >= scrollRange.bottom) break;
        this.targets(inside.block, x + inside.x, shiftedY + inside.y, fits, targets, nextPath, scrollRange, nextClip);
      }
    } else {
      const nextPath = element?.props?.label ? `${scrollPath}/${element.props.label}` : scrollPath;
      const start = ordered && blocks.length > 32 && range ? firstVisible(blocks, y, range.top) : 0;
      for (let i = start; i < blocks.length; i++) {
        const inside = blocks[i]!;
        if (ordered && range && y + inside.y >= range.bottom) break;
        // What is behind the dock can't be used there.
        const dockTop = content.isDocked && i < blocks.length - 1 ? y + blocks.at(-1)!.y : undefined;
        const clip = dockTop === undefined ? scrollClip : { ...scrollClip, top: scrollClip?.top ?? -Infinity, bottom: Math.min(scrollClip?.bottom ?? Infinity, dockTop) };
        this.targets(inside.block, x + inside.x, y + inside.y, fits, targets, nextPath, range, clip);
      }
      if (isInteractiveContainer(element)) {
        pushTarget(element!, x, y, width, height);
      }
    }
    return targets;
  }

  /** Accessible nodes derived from the semantic UI tree, clipped to `[top, bottom]`. */
  a11y(block: Block, x: number, y: number, top: number, bottom: number, nodes: A11yNode[] = [], group?: string, scrollPath = ""): A11yNode[] {
    if (y >= bottom || y + block.height <= top) return nodes;
    const { element, width, height } = block;
    if (element) {
      const { type, props } = element;
      switch (type) {
        case "Divider":
        case "Overlay":
          return nodes;
        case "Icon": {
          if (props.label) nodes.push({ role: "text", label: String(props.label), group, x, y, width, height });
          return nodes;
        }
        case "Image": {
          if (props.label) nodes.push({ role: "image", label: String(props.label), group, x, y, width, height });
          return nodes;
        }
        case "text": {
          const label = String(props.value ?? "").trim();
          if (label) nodes.push({ role: "text", label, group, x, y, width, height });
          return nodes;
        }
        case "Text": {
          const label = textOf(element).trim();
          if (label) {
            const role: A11yRole = props.role === "heading" ? "heading" : props.role === "status" ? "status" : props.role === "alert" ? "alert" : "text";
            nodes.push({ role, label, group, x, y, width, height });
          }
          return nodes;
        }
        case "Press": {
          const label = props.label || buttonText(element) || "";
          const node: A11yNode = { role: "button", label, x, y, width: this.ownWidth(block), height };
          if (group) node.group = group;
          if (props.selected) node.selected = true;
          if (props.disabled) node.disabled = true;
          if (this.attention.focused === element) node.focused = true;
          nodes.push(applyA11yProps(node, props));
          return nodes;
        }
        case "Link": {
          const label = props.label || textOf(element) || props.href || "";
          const node: A11yNode = { role: "link", label, x, y, width: this.ownWidth(block), height };
          if (group) node.group = group;
          if (props.disabled) node.disabled = true;
          if (this.attention.focused === element) node.focused = true;
          nodes.push(applyA11yProps(node, props));
          return nodes;
        }
        case "Input":
        case "TextArea": {
          const rawVal = String(props.value ?? "");
          const val = props.secure ? (rawVal ? "••••" : "") : rawVal;
          const node: A11yNode = { role: "input", label: props.label || props.placeholder || "", value: val, x, y, width, height };
          if (group) node.group = group;
          if (props.disabled) node.disabled = true;
          if (this.attention.focused === element) node.focused = true;
          nodes.push(applyA11yProps(node, props));
          return nodes;
        }
        case "Choice": {
          const { options = [] } = this.contentOf(block);
          const own = this.controlHeight();
          const choiceGroup = props.label || group;
          const focused = this.attention.focused === element;
          for (const option of options) {
            const oy = y + option.y;
            if (oy >= bottom || oy + own <= top) continue;
            const selected = option.value === props.value;
            const node: A11yNode = { role: "option", label: option.label, x: x + option.x, y: oy, width: option.width, height: own };
            if (choiceGroup) node.group = choiceGroup;
            if (selected) node.selected = true;
            if (props.disabled) node.disabled = true;
            if (focused && selected) node.focused = true;
            nodes.push(node);
          }
          return nodes;
        }
        case "Canvas": {
          if (props.plain && !props.onStart && !props.onMove) return nodes;
          const node: A11yNode = { role: "canvas", label: props.label || "Canvas", x, y, width, height };
          if (group) node.group = group;
          if (props.disabled) node.disabled = true;
          nodes.push(applyA11yProps(node, props));
          return nodes;
        }
      }
    }
    if (element?.props?.a11y?.role) {
      const containerNode: A11yNode = { role: element.props.a11y.role, label: element.props.label || element.props.a11y.label || "", x, y, width, height };
      if (group) containerNode.group = group;
      nodes.push(applyA11yProps(containerNode, element.props));
    }
    const content = this.contentOf(block);
    const { inside: blocks, ordered } = content;
    if (!blocks) return nodes;
    const nextGroup = element?.props.label || group;
    const nextPath = element?.props?.label ? `${scrollPath}/${element.props.label}` : scrollPath;
    if (isStrip(element)) {
      const shift = this.scrollShift(scrollPath, content, block);
      for (const placed of blocks) {
        const left = x - shift.x + placed.x;
        if (left < x + width && left + placed.block.width > x) this.a11y(placed.block, left, y + placed.y, top, bottom, nodes, nextGroup, nextPath);
      }
      return nodes;
    }
    if (element?.type === "Scroll") {
      const offsetTop = element.props.contentOffset ?? 0;
      const vHeight = Math.max((content.scrollContentHeight ?? height) + offsetTop, element.props.contentHeight ?? 0);
      const scrollTop = this.scrollOffsetFor(element, scrollPath, vHeight, height);
      const innerTop = Math.max(top, y);
      const innerBottom = Math.min(bottom, y + height);
      const shiftedY = y - scrollTop + offsetTop;
      const start = ordered && blocks.length > 32 ? firstVisible(blocks, shiftedY, innerTop) : 0;
      for (let i = start; i < blocks.length; i++) {
        const placed = blocks[i]!;
        if (ordered && shiftedY + placed.y >= innerBottom) break;
        this.a11y(placed.block, x + placed.x, shiftedY + placed.y, innerTop, innerBottom, nodes, nextGroup, nextPath);
      }
      return nodes;
    }
    const start = ordered && blocks.length > 32 ? firstVisible(blocks, y, top) : 0;
    for (let i = start; i < blocks.length; i++) {
      const placed = blocks[i]!;
      if (ordered && y + placed.y >= bottom) break;
      this.a11y(placed.block, x + placed.x, y + placed.y, top, bottom, nodes, nextGroup, nextPath);
    }
    return nodes;
  }

  private control(block: Block, element: Element): Shape[] {
    switch (element.type) {
      case "Press": {
        if (isPart(element)) return this.partRing(block, element);
        const { box, ink } = this.button(element, this.ownWidth(block), block.height);
        if (element.props.variant !== "line" || element.props.selected || box?.border !== undefined) {
          const isRinged = this.attention.focused === element && this.attention.ring && !element.props.disabled;
          // The box is first, because its color changes smoothly.
          return box ? [box, ...(isRinged ? this.glow(box, box.radius ?? 0) : [])] : [];
        }
        const isHovered = this.attention.hovered === element && !element.props.disabled;
        const corner = this.cornerOf(element, block.height);
        return [{ x: 0, y: 0, width: this.ownWidth(block), height: block.height, points: outlineOf(this.ownWidth(block), block.height, corner, 0.5), stroke: 1, color: ink, alpha: isHovered ? 0.4 : 0.16 }];
      }
      case "Choice":
        return this.choice(block, element);
      case "Input":
      case "TextArea":
        return this.input(block, element);
      case "Link":
        return this.link(block, element);
      default:
        return [];
    }
  }

  private lineHeight(size: number): number {
    const lh = this.look.controls.lineHeight;
    return Math.round(size * (size < HEADING_SIZE ? lh.text : lh.heading));
  }

  private inputPaddingX({ props }: Element): number {
    return props.variant === "plain" ? PLAIN_PADDING_X : this.look.controls.input.padding.x;
  }

  private cornerOf({ props }: Element, height: number): number {
    if (props.radius === "none") return 0;
    const raw =
      props.radius !== undefined
        ? this.look.radius[props.radius as RadiusName]
        : Math.min(this.look.controls.button.radius, this.maxChildRadius);
    return Math.min(raw, height / 2);
  }

  private partRing(block: Block, element: Element): Shape[] {
    if (this.attention.focused !== element || !this.attention.ring || element.props.disabled) return [];
    const [width, height] = [block.width + 4, block.height + 4];
    const points = outlineOf(width, height, Math.min(this.cornerOf(element, height), width / 2), 0);
    const ring: Line = { x: -2, y: -2, width, height, points, stroke: 2, color: this.look.color.focusRing };
    return [...this.glow({ x: -3, y: -3, width: width + 2, height: height + 2 }, this.cornerOf(element, height) + 1), ring];
  }

  /** The glow of the focus ring, outside of an area. It's lines around each other that get fainter, like a shadow with a blur in CSS. */
  private glow({ x, y, width, height }: Area, radius: number): Shape[] {
    const { glow, opacity } = this.look.controls.focusRing;
    return Array.from({ length: Math.ceil(glow) }, (_, i): Line => {
      const out = i + 1;
      const [w, h] = [width + 2 * out, height + 2 * out];
      const corner = Math.min(radius, width / 2, height / 2) + out;
      return { x: x - out, y: y - out, width: w, height: h, points: outlineOf(w, h, corner, 0.5), stroke: 1, color: this.look.color.focusRing, alpha: opacity * blurred((i + 0.5) / glow) };
    });
  }

  private link(block: Block, element: Element): Shape[] {
    const { props } = element;
    const { color } = this.look;
    const label = textOf(element) || props.label || props.href || "";
    const size = this.look.textSize.md;
    const ink = props.disabled ? mix(color.background, color.accent, DISABLED) : color.accent;
    const w = Math.min(block.width, this.metrics.width(label, size, false));
    const own = this.metrics.height(size, false);
    const lh = this.lineHeight(size);
    const ty = Math.round((lh - own) / 2);
    const shapes: Shape[] = [
      { x: 0, y: ty, width: w, height: own, text: label, size, bold: false, color: ink },
      { x: 0, y: ty + own + 1, width: w, height: 1, color: ink },
    ];
    if (this.attention.focused === element && this.attention.ring && !props.disabled) {
      const radius = Math.min(this.look.radius.sm, (lh + 2) / 2);
      shapes.unshift(...this.glow({ x: -3, y: -1, width: w + 6, height: lh + 2 }, radius), {
        x: -3,
        y: -1,
        width: w + 6,
        height: lh + 2,
        color: this.look.tint.accent.fill,
        border: color.focusRing,
        borderWidth: 2,
        radius: this.look.radius.sm,
      });
    }
    return shapes;
  }

  /** A button is only as wide as its text, unless `width="fill"` is requested. */
  private ownWidth({ element, width }: Block): number {
    if (element?.type === "Press" && element.props?.width !== "fill" && !isPart(element) && buttonText(element) !== undefined) {
      return Math.min(width, this.naturalWidth(element));
    }
    if (element?.type === "Link") return Math.min(width, this.naturalWidth(element));
    return width;
  }

  private naturalWidth(element: Element): number {
    let width = this.naturalWidths.get(element);
    if (width === undefined) this.naturalWidths.set(element, (width = Math.min(this.measure(element), element.props?.maxWidth ?? Infinity)));
    return width;
  }

  private gapPx(gap: Gap = "sm"): number {
    return typeof gap === "number" ? gap : gap === "none" ? 0 : this.look.space[gap];
  }

  private indentPx(indent: "sm" | "md" | undefined): number {
    return indent === "sm" ? 16 : indent === "md" ? 28 : 0;
  }

  private tokenPadding(padding: TokenPadding = "none"): { x: number; y: number } {
    const { x, y } = typeof padding === "object" ? padding : { x: padding, y: padding };
    return { x: this.gapPx(x), y: this.gapPx(y) };
  }

  /** The room at each side of a `Stack`. */
  private stackPadding(padding: Gap | SidePadding = "none"): Record<"top" | "right" | "bottom" | "left", number> {
    const { x = "none", y = "none", top = y, right = x, bottom = y, left = x } = typeof padding === "object" ? padding : { x: padding, y: padding };
    return { top: this.gapPx(top), right: this.gapPx(right), bottom: this.gapPx(bottom), left: this.gapPx(left) };
  }

  private pressPadding({ props }: Element): { x: number; y: number } {
    if (props.padding !== undefined) return this.tokenPadding(props.padding);
    if (props.flush) return { x: 0, y: 0 };
    const isIconOnly = props.children.length === 1 && props.children[0]!.type === "Icon";
    if (isIconOnly && props.radius === "full") {
      const p = props.compact ? 6 : 8;
      return { x: p, y: p };
    }
    if (isIconOnly && props.compact) return { x: 5, y: 5 };
    return props.compact ? this.look.controls.button.compactPadding : this.look.controls.button.padding;
  }

  private textareaHeight(element: Element): number {
    const rows = Math.max(1, element.props.rows ?? 3);
    return rows * this.lineHeight(this.look.textSize.md) + 2 * this.look.controls.input.padding.y;
  }

  private measure(element: Element): number {
    const { type, props } = element;
    switch (type) {
      case "Overlay":
      case "Sound":
        return 0;
      case "text":
        return this.wholeWidth(props.value, this.look.textSize.md, false);
      case "Text": {
        const runs = runsOf(element);
        if (runs) return Math.ceil(this.styled(runs, props, Infinity, 0).width);
        return this.wholeWidth(
          textOf(element),
          this.look.textSize[(props.size ?? "md") as keyof Look["textSize"]],
          boldOf(props),
          Boolean(props.mono),
          Boolean(props.serif),
          Boolean(props.italic),
        );
      }
      case "Divider":
        return 0;
      case "Icon":
        return props.size ?? 16;
      case "Image":
        return props.width;
      case "Link":
        return this.wholeWidth(textOf(element) || props.label || props.href || "", this.look.textSize.md, false);
      case "Input":
      case "TextArea":
        return this.look.controls.input.width;
      case "Canvas":
        return props.width;
      case "Choice":
        return optionsOf(element).reduce((sum, { label }) => sum + this.choiceOptionWidth(label), 0);
      case "Press": {
        const pad = this.pressPadding(element);
        const label = buttonText(element);
        return label === undefined ? this.widest(props.children) + 2 * pad.x : this.wholeWidth(label, this.look.textSize.md, false) + 2 * pad.x;
      }
      case "Surface": {
        const pad = this.surfacePadding(props.padding);
        return this.widest(props.children) + 2 * pad.x;
      }
      case "Scroll":
        if (isStrip(element)) return this.naturalWidth({ ...element, type: "Stack" });
        return this.widest(props.children);
      case "Grid":
        return props.columns === "auto" ? (props.minColumnWidth ?? 220) : this.widest(props.children);
      default: {
        const { left, right } = this.stackPadding(props.padding);
        const indent = this.indentPx(props.indent) + left + right;
        const children = (props.children as Element[]).filter(isInFlow);
        if (props.direction !== "row") return this.widest(children) + indent;
        const gap = this.gapPx(props.gap);
        return Math.max(0, children.reduce((sum: number, child: Element) => sum + this.widthInMeasuredRow(child) + gap, -gap)) + indent;
      }
    }
  }

  /** What takes the room of a row gets its `maxWidth`, however little is in it. */
  private widthInMeasuredRow(child: Element): number {
    const { width, maxWidth } = child.props ?? {};
    return width === "fill" && maxWidth !== undefined ? maxWidth : this.naturalWidth(child);
  }

  private widest(elements: Element[]): number {
    const flow = elements.filter(isInFlow);
    if (flow.length <= MEASURED_ITEMS) return Math.max(0, ...flow.map((element) => this.naturalWidth(element)));
    const widths = flow.map((element) => ({ element, estimate: this.estimate(element).width })).sort((a, b) => (a.estimate === b.estimate ? 0 : b.estimate - a.estimate));
    let widest = 0;
    for (const [index, { element, estimate }] of widths.entries()) {
      if (estimate <= widest) break;
      if (index >= MEASURED_ITEMS && estimate < Infinity) return estimate;
      widest = Math.max(widest, this.naturalWidth(element));
    }
    return widest;
  }
  /** The room for a text in whole pixels, so that the edges of what comes after it are sharp. */
  private wholeWidth = (text: string, size: number, bold: Bold, mono = false, serif = false, italic = false) =>
    Math.ceil(this.metrics.width(text, size, bold, mono, serif, italic));
  private choiceOptionWidth = (label: string) => this.wholeWidth(label, this.look.textSize.md, false) + 2 * this.look.controls.choice.padding.x;
  private controlHeight = () => this.lineHeight(this.look.textSize.md) + 2 * this.look.controls.input.padding.y;
  private choiceHeight = () => this.lineHeight(this.look.textSize.md) + 2 * this.look.controls.choice.padding.y;

  private place(element: Element, room: number, ink = this.look.color.text, minHeight = 0, fullBleedPane = false, isStretched = false): Block {
    const clampedRoom = element.props?.maxWidth !== undefined ? Math.min(room, element.props.maxWidth) : room;
    // Canvas & Image positions are in pixels, so they don't stretch wider than their declared width.
    const width = element.type === "Canvas" || element.type === "Image" ? Math.min(clampedRoom, element.props.width) : clampedRoom;
    const fillsHeight =
      element.props?.height === "fill" ||
      element.props?.width === "sidebar" ||
      element.props?.width === "fill" ||
      isStretched ||
      isScrollPane(element) ||
      isSidebarRow(element) ||
      (element.type === "Stack" && minHeight > 0);
    const mh = fillsHeight ? minHeight : 0;
    const dockRoom = element.type === "Scroll" && this.underDock?.children.includes(element) ? this.underDock.room : 0;
    const known = this.blocks.get(element);
    if (known && (known.dockRoom ?? 0) === dockRoom && known.width === width && known.ink === ink && known.look === this.look && (known.minHeight ?? 0) === mh && (known.maxRadius ?? Infinity) === this.maxChildRadius && !fullBleedPane) return known;
    const estimate = this.estimate(element);
    // When it surely fits and has no minHeight fill constraint, its height is known without measuring text.
    const content = mh === 0 && dockRoom === 0 && !fullBleedPane && estimate.width <= width ? undefined : this.contents(element, width, ink, mh, fullBleedPane, dockRoom);
    const block: Block = {
      element,
      width,
      height: content?.height ?? estimate.height,
      ink,
      look: this.look,
      ...(mh > 0 && { minHeight: mh }),
      ...(this.maxChildRadius < Infinity && { maxRadius: this.maxChildRadius }),
      ...(dockRoom > 0 && { dockRoom }),
      content,
    };
    if (!fullBleedPane) this.blocks.set(element, block);
    return block;
  }

  private contentOf(block: Block): Content {
    return (block.content ??= this.within(block.look, () => {
      const prev = this.maxChildRadius;
      this.maxChildRadius = block.maxRadius ?? Infinity;
      try {
        return this.contents(block.element!, block.width, block.ink, block.minHeight ?? 0, false, block.dockRoom);
      } finally {
        this.maxChildRadius = prev;
      }
    }));
  }

  /** A width in which nothing needs another line, and the height it then has. The exact width can be a little smaller. */
  private estimate(element: Element): Size {
    let size = this.estimates.get(element);
    if (!size) {
      const { width, height } = this.unwrapped(element);
      this.estimates.set(element, (size = { width, height: Math.max(height, element.props?.minHeight ?? 0) }));
    }
    return size;
  }

  private unwrapped(element: Element): Size {
    const { type, props } = element;
    const below = (children: Element[], gap: number, padding = { x: 0, y: 0 }): Size => {
      const flow = children.filter(isInFlow);
      let [width, height] = [0, -gap];
      for (const child of flow) {
        const size = this.estimate(child);
        width = Math.max(width, size.width);
        height += size.height + gap;
      }
      return { width: width + 2 * padding.x, height: Math.max(0, height) + 2 * padding.y };
    };
    switch (type) {
      case "Overlay":
        return { width: 0, height: 0 };
      case "Scroll":
      case "Grid":
        return { width: Infinity, height: 0 };
      case "text":
        return this.oneLine(props.value, this.look.textSize.md, false);
      case "Text":
        if (props.maxLines || props.truncate || props.align || props.mono || props.serif || props.italic || props.line || props.lineHeight || runsOf(element)) return { width: Infinity, height: 0 };
        return this.oneLine(textOf(element), this.look.textSize[(props.size ?? "md") as keyof Look["textSize"]], boldOf(props));
      case "Press": {
        const padding = this.pressPadding(element);
        const label = buttonText(element);
        if (label === undefined) return below(props.children, this.look.space.xs, padding);
        const { width, height } = this.oneLine(label, this.look.textSize.md, false);
        return { width: width + 2 * padding.x, height: height + 2 * padding.y };
      }
      case "Divider":
        return { width: 0, height: LINE };
      case "Icon": {
        const s = props.size ?? 16;
        return { width: s, height: s };
      }
      case "Image":
        return { width: props.width, height: props.height };
      case "Link": {
        const { width } = this.oneLine(textOf(element) || props.label || props.href || "", this.look.textSize.md, false);
        return { width, height: Math.max(24, this.lineHeight(this.look.textSize.md)) };
      }
      case "TextArea":
        return { width: this.look.controls.input.width, height: this.textareaHeight(element) };
      case "Input":
        return { width: this.look.controls.input.width, height: isMultilineInput(element) ? this.textareaHeight(element) : this.controlHeight() };
      case "Canvas":
        return { width: props.width, height: props.height };
      case "Choice":
        return {
          width: optionsOf(element).reduce((sum, { label }) => sum + this.oneLine(label, this.look.textSize.md, false).width + 2 * this.look.controls.choice.padding.x, 0),
          height: this.choiceHeight(),
        };
      case "Surface":
        if (props.height === "fill" || props.width === "sidebar" || props.width === "fill" || props.maxWidth !== undefined) return { width: Infinity, height: 0 };
        return below(props.children, this.look.space.sm, this.surfacePadding(props.padding));
      default: {
        if (props.height === "fill" || props.indent || props.guide || props.maxWidth !== undefined) return { width: Infinity, height: 0 };
        const flow = (props.children as Element[]).filter(isInFlow);
        const gap = this.gapPx(props.gap);
        const { top, right, bottom, left } = this.stackPadding(props.padding);
        if (props.direction !== "row") {
          const { width, height } = below(flow, gapOf(gap, props.divided));
          return { width: width + left + right, height: height + top + bottom };
        }
        if (flow.some((child: Element) => child.props?.width === "fill" || child.props?.width === "sidebar")) {
          return { width: Infinity, height: 0 };
        }
        const sizes: Size[] = flow.map((child: Element) => this.estimate(child));
        return { width: sizes.reduce((sum, { width }) => sum + width + gap, left + right), height: this.sideBySide(flow, sizes).height + top + bottom };
      }
    }
  }

  /** Adds up the characters, because measuring each text that doesn't show takes most of the time of a long list. */
  private oneLine(text: string, size: number, bold: Bold): Size {
    const font = size + boldKey(bold) * 10_000;
    let widths = this.characters.get(font);
    if (!widths) this.characters.set(font, (widths = []));
    let width = 0;
    for (let index = 0; index < text.length; index++) {
      const code = text.charCodeAt(index);
      if (!isSimple(code)) return { width: Infinity, height: 0 };
      width += widths[code] ??= this.metrics.width(text[index]!, size, bold);
    }
    return { width: Math.ceil(width * KERNING), height: this.lineHeight(size) };
  }

  private contents(element: Element, width: number, ink: number, minHeight = 0, fullBleedPane = false, dockRoom = 0): Content {
    const { type, props } = element;
    if (type === "Surface" && (props.palette !== undefined || props.theme !== undefined)) {
      const scoped = scopedLook(this.look, props);
      if (scoped !== this.look) return this.within(scoped, () => this.contents(element, width, ink, minHeight, fullBleedPane, dockRoom));
    }
    if (type === "Stack" && props.padding !== undefined) return this.padded(element, width, ink, minHeight, fullBleedPane);
    const below = (
      rawChildren: Element[],
      inner: number,
      gap: number,
      x = 0,
      y = 0,
      inherited = ink,
      isDivided = false,
      align?: "start" | "center" | "end",
      endCount = 0,
      targetMinHeight = 0,
      justify?: "start" | "center" | "end",
    ) => {
      const children = rawChildren.filter(isInFlow);
      const between = gapOf(gap, isDivided);
      const customAlign = align === "center" || align === "end";
      // An aligned child is as wide as its content. With `width="fill"` it takes the room, up to its `maxWidth`.
      const widthOf = (child: Element) => (customAlign && child.props?.width !== "fill" ? Math.min(inner, this.naturalWidth(child)) : inner);
      const fillIndices: number[] = [];
      if (targetMinHeight > 0) {
        const isFillChild = (c: Element): boolean =>
          c.props?.height === "fill" ||
          isScrollPane(c) ||
          (c.type === "Stack" && children.length === 1 && justify === undefined);
        for (let i = 0; i < children.length; i++) {
          if (isFillChild(children[i]!)) fillIndices.push(i);
        }
      }
      const blocks = new Array<Block>(children.length);
      if (fillIndices.length > 0) {
        const fillSet = new Set(fillIndices);
        let fixedHeight = 0;
        for (let i = 0; i < children.length; i++) {
          const child = children[i]!;
          if (fillSet.has(i)) continue;
          const childWidth = widthOf(child);
          const b = this.place(child, childWidth, inherited, 0);
          blocks[i] = b;
          fixedHeight += b.height;
        }
        const totalBetween = between * Math.max(0, children.length - 1);
        const remaining = Math.max(0, targetMinHeight - fixedHeight - totalBetween);
        const eachFill = Math.floor(remaining / fillIndices.length);
        let extra = remaining - eachFill * fillIndices.length;
        for (const i of fillIndices) {
          const child = children[i]!;
          const childWidth = widthOf(child);
          const fh = eachFill + (extra > 0 ? 1 : 0);
          if (extra > 0) extra--;
          blocks[i] = this.place(child, childWidth, inherited, fh);
        }
      } else {
        for (let i = 0; i < children.length; i++) {
          const child = children[i]!;
          const childWidth = widthOf(child);
          blocks[i] = this.place(child, childWidth, inherited, 0);
        }
      }
      let cursor = y;
      const inside = new Array<Placed>(children.length);
      for (let index = 0; index < children.length; index++) {
        const block = blocks[index]!;
        const cx = align === "center" ? x + Math.round((inner - block.width) / 2) : align === "end" ? x + (inner - block.width) : x;
        const line = isDivided && index > 0 ? cursor - gap - LINE : undefined;
        inside[index] = { block, x: cx, y: cursor, line };
        cursor += block.height + between;
      }
      const used = Math.max(0, cursor - between - y);
      const height = Math.max(used, targetMinHeight);
      const free = height - used;
      if (free > 0 && (justify === "center" || justify === "end")) {
        const pinned = Math.min(endCount, inside.length);
        const down = justify === "center" ? Math.floor(free / 2) : free;
        for (let i = 0; i < inside.length - pinned; i++) {
          const placed = inside[i]!;
          inside[i] = { ...placed, y: placed.y + down, line: placed.line === undefined ? undefined : placed.line + down };
        }
      }
      if (free > 0 && endCount > 0 && endCount <= inside.length) {
        for (let i = inside.length - endCount; i < inside.length; i++) {
          inside[i] = { ...inside[i]!, y: inside[i]!.y + free };
        }
      }
      return { inside, height, ordered: true as const };
    };
    switch (type) {
      case "Overlay":
      case "Sound":
        return { height: 0 };
      case "Divider":
        return { height: LINE, shapes: [{ x: 0, y: 0, width, height: LINE, color: this.look.color.border }] };
      case "Icon": {
        const s = props.size ?? 16;
        return { height: s, shapes: iconShapes(props.name, s, props.color, ink, this.look) };
      }
      case "Image": {
        const w = Math.min(width, props.width);
        const h = props.height;
        const corner = props.radius && props.radius !== "none" ? this.look.radius[props.radius as RadiusName] : 0;
        const radius = corner > 0 ? Math.min(corner, Math.floor(Math.min(w, h) / 2)) : 0;
        const imgShape: ImageShape = {
          x: 0,
          y: 0,
          width: w,
          height: h,
          image: props.src,
          fit: props.fit ?? "cover",
          ...(radius > 0 && { radius }),
        };
        return { height: h, shapes: [imgShape] };
      }
      case "Link":
        return { height: Math.max(24, this.lineHeight(this.look.textSize.md)) };
      case "text":
        return this.text(props.value, width, this.look.textSize.md, false, ink);
      case "Text": {
        const size = this.look.textSize[(props.size ?? "md") as keyof Look["textSize"]];
        const textWidth = props.prose ? Math.min(width, Math.round(size * 38)) : width;
        const runs = runsOf(element);
        if (runs) return this.styled(runs, props, textWidth, ink);
        const own = this.textInk(props.color, ink);
        const maxLines = props.maxLines ?? (props.truncate ? 1 : undefined);
        return this.text(
          textOf(element),
          textWidth,
          size,
          boldOf(props),
          own,
          Boolean(props.mono),
          props.align ?? "start",
          maxLines,
          Boolean(props.serif),
          Boolean(props.italic),
          props.line,
          props.lineHeight,
        );
      }
      case "Press": {
        const pad = this.pressPadding(element);
        const label = buttonText(element);
        const content: Element[] = label === undefined ? props.children : [{ type: "text", props: { value: label } }];
        const own = this.button(element, 0, 0).ink;
        const { inside, height } = below(content, width - 2 * pad.x, this.look.space.xs, pad.x, pad.y, own);
        return { inside, height: height + 2 * pad.y };
      }
      case "TextArea":
        return { height: this.textareaHeight(element) };
      case "Input":
        return { height: isMultilineInput(element) ? this.textareaHeight(element) : this.controlHeight() };
      case "Canvas":
        return this.canvas(element, width);
      case "Choice":
        return this.options(element, width);
      case "Scroll": {
        if (isStrip(element)) return this.strip(props, width, ink, minHeight);
        const innerW = width > 60 ? width - 10 : width;
        const inner = below(props.children, innerW, this.gapPx(props.gap), 0, 0, ink);
        const contentHeight = inner.height + dockRoom;
        let viewHeight: number;
        if ((props.height === "fill" || props.maxHeight === undefined) && minHeight > 0) {
          viewHeight = props.maxHeight !== undefined ? Math.min(minHeight, props.maxHeight) : minHeight;
        } else if (props.maxHeight !== undefined) {
          viewHeight = Math.min(contentHeight, props.maxHeight);
        } else {
          viewHeight = contentHeight;
        }
        return { height: viewHeight, inside: inner.inside, ordered: true, scrollContentHeight: contentHeight };
      }
      case "Grid": {
        const gap = this.gapPx(props.gap);
        const items = (props.children as Element[]).filter(isInFlow);
        if (props.layout === "bento") return this.bento(props, items, width, gap, ink);
        const cols =
          props.columns === "auto"
            ? Math.max(1, Math.floor((width + gap) / ((props.minColumnWidth ?? 220) + gap)))
            : Math.max(1, Math.floor(props.columns ?? 2));
        const colW = Math.max(1, Math.floor((width - gap * (cols - 1)) / cols));
        const inside: Placed[] = [];
        let y = 0;
        for (let i = 0; i < items.length; i += cols) {
          const rowItems = items.slice(i, i + cols);
          const blocks = rowItems.map((child) => this.place(child, colW, ink));
          let rowH = 0;
          for (const b of blocks) if (b.height > rowH) rowH = b.height;
          for (let c = 0; c < blocks.length; c++) {
            inside.push({ block: blocks[c]!, x: c * (colW + gap), y });
          }
          y += rowH + gap;
        }
        return { inside, height: Math.max(0, y - gap) };
      }
      case "Surface": {
        const isSidebar = props.width === "sidebar";
        const isEdgePane = isSidebar || fullBleedPane;
        const pad = this.surfacePadding(props.padding);
        const resolvedColor = props.color ?? (isSidebar ? "surfaceLow" : "surface");
        const [fill, defaultBorder, surfaceInk] = this.boxColors(resolvedColor);
        const glass = props.glass ? this.look.glass[resolvedColor as GlassTone] : undefined;
        const borderProp = props.border ?? (isEdgePane ? "none" : undefined);
        const border =
          borderProp === "none" ? undefined : borderProp === "strong" ? this.look.color.borderStrong : defaultBorder;
        const radiusProp = props.radius ?? (isEdgePane ? "none" : "md");
        const rawCorner = radiusProp === "none" ? 0 : this.look.radius[radiusProp as RadiusName];
        const corner = props.radius === undefined && rawCorner < 999 ? Math.min(rawCorner, this.maxChildRadius) : rawCorner;
        const innerMinH = minHeight > 0 ? Math.max(0, minHeight - 2 * pad.y) : 0;
        const minPad = Math.min(pad.x, pad.y);
        const borderW = border !== undefined ? 1 : 0;
        const prevMaxRadius = this.maxChildRadius;
        this.maxChildRadius = corner > 0 && corner < 999 && minPad < corner ? Math.max(2, corner - minPad - borderW) : Infinity;
        let inside: Placed[];
        let inner: number;
        try {
          ({ inside, height: inner } = below(props.children, width - 2 * pad.x, this.look.space.sm, pad.x, pad.y, surfaceInk, false, undefined, 0, innerMinH));
        } finally {
          this.maxChildRadius = prevMaxRadius;
        }
        const height = Math.max(inner + 2 * pad.y, minHeight, props.minHeight ?? 0);
        const radius = corner > 0 ? Math.min(corner, Math.floor(height / 2)) : 0;
        return {
          height,
          inside,
          shapes: [
            {
              x: 0,
              y: 0,
              width,
              height,
              color: fill,
              ...(border !== undefined && { border }),
              ...(radius > 0 && { radius }),
              ...(props.shadow && { shadow: props.shadow }),
              ...(glass && { glass: glass.opacity }),
            },
          ],
        };
      }
      default: {
        const hasSidebar =
          props.direction === "row" &&
          Array.isArray(props.children) &&
          (props.children as Element[]).some((c) => c.props?.width === "sidebar");
        const gap = this.gapPx(props.gap ?? (hasSidebar ? "none" : undefined));
        if (props.direction === "row") {
          const flow = (props.children as Element[]).filter(isInFlow);
          const divided = props.divided !== undefined ? props.divided : hasSidebar;
          return this.row(flow, width, gap, ink, props.spread, props.endCount, props.align ?? (props.minHeight === undefined ? undefined : "center"), divided, minHeight, hasSidebar, props.minHeight);
        }
        if (props.isDocked) {
          const { children, isDocked, ...column } = props;
          return this.docked(children, width, ink, (others) => this.contents({ ...element, props: { ...column, children: others } }, width, ink, minHeight, fullBleedPane));
        }
        const indent = this.indentPx(props.indent);
        // Only these use the room that `minHeight` adds.
        const usesRoom = props.justify || props.endCount || (props.children as Element[]).some((child) => child.props?.height === "fill");
        const room = usesRoom ? Math.max(minHeight, props.minHeight ?? 0) : minHeight;
        const placed = below(props.children, Math.max(0, width - indent), gap, indent, 0, ink, props.divided, props.align, props.endCount ?? 0, room, props.justify);
        const res = { ...placed, height: Math.max(placed.height, props.minHeight ?? 0) };
        const parts = (props.children as Element[]).filter(isPart);
        if (parts.length > 0 && res.inside[0]) return { height: res.height, inside: [...res.inside, ...this.parts(parts, res.inside[0], ink)] };
        if (props.guide && indent > 0 && res.inside.length > 0) {
          const gx = Math.min(16, Math.floor(indent * 0.6));
          const last = res.inside[res.inside.length - 1]!;
          const stemH = Math.max(1, Math.round(last.y + last.block.height / 2));
          const shapes: Shape[] = [{ x: gx, y: 0, width: LINE, height: stemH, color: this.look.color.borderStrong }];
          const tickW = Math.max(4, indent - gx + 2);
          for (const placed of res.inside) {
            const cy = Math.round(placed.y + placed.block.height / 2);
            shapes.push({ x: gx + LINE, y: cy, width: tickW, height: LINE, color: this.look.color.borderStrong });
          }
          return { ...res, shapes };
        }
        return res;
      }
    }
  }

  /** A `Stack` with room around what it has. */
  private padded({ type, props }: Element, width: number, ink: number, minHeight: number, fullBleedPane: boolean): Content {
    const { padding, ...others } = props;
    const { top: y, right, bottom, left: x } = this.stackPadding(padding);
    const least = others.minHeight !== undefined && { minHeight: Math.max(0, others.minHeight - y - bottom) };
    const content = this.contents({ type, props: { ...others, ...least } }, Math.max(0, width - x - right), ink, Math.max(0, minHeight - y - bottom), fullBleedPane);
    let inside: Placed[] | undefined;
    if (content.inside) {
      const src = content.inside;
      inside = [];
      for (let i = 0; i < src.length; i++) {
        const placed = src[i]!;
        inside.push({ block: placed.block, x: placed.x + x, y: placed.y + y, line: placed.line === undefined ? undefined : placed.line + y });
      }
    }
    let shapes: Shape[] | undefined;
    if (content.shapes) {
      const src = content.shapes;
      shapes = [];
      for (let i = 0; i < src.length; i++) {
        shapes.push(movedShape(src[i]!, x, y));
      }
    }
    return {
      ...content,
      height: y + content.height + bottom,
      inside,
      ...(shapes && { shapes }),
    };
  }

  /** One line that moves sideways. */
  private strip(props: any, width: number, ink: number, minHeight: number): Content {
    const gap = this.gapPx(props.gap);
    const isFilled = props.height === "fill" && minHeight > 0;
    const most = props.maxHeight ?? Infinity;
    const children = (props.children as Element[]).filter(isInFlow);
    const fills = (child: Element) => child.props?.height === "fill" || isScrollPane(child);
    const widthOf = ({ props: own }: Element) => (own?.width === "fill" ? width : own?.width === "sidebar" ? Math.min(width, own.maxWidth ?? this.look.layout.sidebar) : undefined);
    const placeAll = (height: number) => children.map((child) => this.place(child, widthOf(child) ?? this.naturalWidth(child), ink, fills(child) ? height : 0));
    let blocks = placeAll(isFilled ? Math.min(minHeight, most) : 0);
    const height = Math.min(isFilled ? minHeight : Math.max(0, ...blocks.map((block) => block.height)), most);
    // What takes the full height is as high as the highest one next to it.
    if (!isFilled && children.some(fills)) blocks = placeAll(height);
    let x = 0;
    const inside = blocks.map((block, index): Placed => {
      const left = x;
      x += block.width + gap;
      return { block, x: left, y: isFilled || fills(children[index]!) ? 0 : Math.round((height - block.height) / 2) };
    });
    return { height, inside, scrollContentWidth: Math.max(0, x - gap) };
  }

  /** Where a list behind a dock ends: where the lowest surface of the dock starts to get round. Below that, bits of rows would show beside it. */
  private endBehind(block: Block): number | undefined {
    const { shapes, inside = [] } = this.contentOf(block);
    const box = block.element?.type === "Surface" ? (shapes?.[0] as Box | undefined) : undefined;
    if (box) return box.y + box.height - (box.radius ?? 0);
    const ends = inside.map((placed) => ({ placed, end: this.endBehind(placed.block) })).filter(({ end }) => end !== undefined);
    return ends.length > 0 ? Math.max(...ends.map(({ placed, end }) => placed.y + end!)) : undefined;
  }

  /** The last child stays at the bottom, over the others. A `Scroll` among them gets as much more room at its end. */
  private docked(children: Element[], width: number, ink: number, column: (others: Element[]) => Content): Content {
    const dock = this.place(children.at(-1)!, width, ink);
    const others = children.slice(0, -1);
    const around = this.underDock;
    this.underDock = { children: others, room: dock.height };
    const { inside = [], shapes, height: used } = column(others);
    this.underDock = around;
    const height = Math.max(used, dock.height);
    return { height, ...(shapes && { shapes }), inside: [...inside, { block: dock, x: 0, y: height - dock.height }], isDocked: true };
  }

  /** Puts the parts of a drawing where the drawing shows them. */
  private parts(parts: Element[], drawing: Placed, ink: number): Placed[] {
    const [width, height] = [this.ownWidth(drawing.block), drawing.block.height];
    return parts.map((element) => {
      const at = placeOf(element.props.at);
      const size = { width: at.width * width, height: at.height * height };
      return { block: { element, ...size, ink, look: this.look, content: { height: size.height } }, x: drawing.x + at.x * width, y: drawing.y + at.y * height };
    });
  }

  private bento(props: any, items: Element[], width: number, gap: number, ink: number): Content {
    const most = props.columns === "auto" ? Infinity : (props.columns ?? BENTO_COLUMNS);
    const columns = columnsThatFit(width, gap, props.minColumnWidth ?? BENTO_MIN_COLUMN, most);
    const { cells, evenRows } = packBento(
      items.map((item) => item.props.tile),
      columns,
    );
    const left = (column: number) => Math.round((column * (width + gap)) / columns);
    const widths = cells.map((cell) => left(cell.column + cell.columns) - gap - left(cell.column));
    const heights = new Array<number>(evenRows.length).fill(0);
    let even = 0;
    cells.forEach((cell, index) => {
      const own = this.cardHeight(items[index]!, widths[index]!, ink);
      if (evenRows[cell.row]) even = Math.max(even, Math.ceil((own - gap * (cell.rows - 1)) / cell.rows));
      else heights[cell.row] = own;
    });
    const tops: number[] = [];
    let y = 0;
    for (const [row, isEven] of evenRows.entries()) {
      tops.push(y);
      y += (isEven ? even : heights[row]!) + gap;
    }
    tops.push(y);
    const inside = cells.map((cell, index): Placed => {
      const top = tops[cell.row]!;
      return { block: this.place(items[index]!, widths[index]!, ink, tops[cell.row + cell.rows]! - gap - top, false, true), x: left(cell.column), y: top };
    });
    return { inside, height: Math.max(0, y - gap) };
  }

  private cardHeight(element: Element, width: number, ink: number): number {
    const known = this.cardHeights.get(element);
    if (known && known.width === width && known.ink === ink) return known.height;
    const { height } = this.place(element, width, ink);
    this.cardHeights.set(element, { width, ink, height });
    return height;
  }

  /** Next to each other, and on another line when there is no more room (or flex panes when children declare `width`). */
  private row(
    children: Element[],
    width: number,
    gap: number,
    ink: number,
    isSpread = false,
    endCount = 0,
    align?: "start" | "center" | "end",
    isDivided = false,
    minHeight = 0,
    hasSidebar = false,
    /** What the row itself asks for. Its children don't get higher by it, except with `height="fill"`. */
    leastHeight = 0,
  ): Content {
    const down = (free: number, side: Align) => (free <= 0 || side === "start" ? 0 : side === "center" ? Math.round(free / 2) : free);
    const hasFlex = children.some((child) => child.props?.width === "fill" || child.props?.width === "sidebar");
    if (hasFlex && children.length > 0) {
      let fixed = 0;
      let fills = 0;
      const widths = children.map((child) => {
        const role = widthInRow(child);
        if (role === "fill") {
          fills++;
          return -1;
        }
        const w = role === "sidebar" ? Math.min(width, child.props.maxWidth ?? this.look.layout.sidebar) : Math.min(width, this.naturalWidth(child));
        fixed += w;
        return w;
      });
      const totalGap = gapOf(gap, isDivided) * Math.max(0, children.length - 1);
      let remaining = Math.max(0, width - fixed - totalGap);
      // What would get more than its `maxWidth` leaves the rest to the others.
      for (let i = 0; i < children.length; i++) {
        const most = children[i]!.props?.maxWidth;
        if (widths[i]! >= 0 || most === undefined || most > remaining / fills) continue;
        widths[i] = most;
        remaining -= most;
        fills--;
        i = -1;
      }
      // Next to panes that take all the room, a pane still gets some. But that must not make a narrow row wider than it is.
      const fairShare = Math.max(1, Math.floor((width - totalGap) / children.length));
      const eachFill = fills > 0 ? Math.max(Math.min(120, fairShare), Math.floor(remaining / fills)) : 0;
      let fillLeft = remaining - eachFill * fills;
      let cursor = 0;
      const line: Placed[] = [];
      const dividerXs: number[] = [];
      for (let i = 0; i < children.length; i++) {
        if (isDivided && i > 0) {
          dividerXs.push(cursor);
          cursor += LINE + gap;
        }
        const child = children[i]!;
        let w = widths[i]!;
        if (w < 0) {
          w = eachFill + (fillLeft > 0 ? 1 : 0);
          if (fillLeft > 0) fillLeft--;
        }
        const isEdgePane = hasSidebar && child.type === "Surface" && (child.props?.width === "sidebar" || child.props?.width === "fill");
        const block = this.place(child, w, ink, minHeight, isEdgePane);
        line.push({ block, x: cursor, y: 0, line: undefined });
        cursor += w + gap;
      }
      const { height: naturalH, tops } = this.sideBySide(
        line.map(({ block }) => block.element!),
        line.map(({ block }) => block),
        align ?? "start",
        leastHeight > minHeight ? leastHeight : 0,
      );
      const height = Math.max(naturalH, minHeight, leastHeight);
      const moved = down(height - Math.max(naturalH, minHeight), align ?? "start");
      for (let index = 0; index < tops.length; index++) tops[index]! += moved;
      // A pane that takes the full height is as high as the highest one next to it, as on the web.
      for (let index = 0; index < line.length; index++) {
        const placed = line[index]!;
        const child = children[index]!;
        if (child.props?.height !== "fill" || placed.block.height >= height) continue;
        placed.block = this.place(child, placed.block.width, ink, height, hasSidebar && child.type === "Surface" && child.props.width !== undefined);
        tops[index] = 0;
      }
      for (let index = 0; index < line.length; index++) {
        line[index]!.y = tops[index]!;
      }
      const shapes: Shape[] | undefined =
        dividerXs.length > 0 ? dividerXs.map((dx) => ({ x: dx, y: 0, width: LINE, height, color: this.look.color.border })) : undefined;
      return {
        inside: line,
        height,
        ...(shapes && { shapes }),
      };
    }

    // What is at the end stays there, as on the web, and what is before it gets narrower. Unless there is hardly any room for that.
    const widths = children.map((child) => Math.min(width, this.naturalWidth(child)));
    if (endCount > 0 && endCount < children.length) {
      const over = widths.reduce((sum, own) => sum + own + gap, -gap) - width;
      if (over > 0.5 && widths[0]! - over >= width / 3) widths[0]! -= over;
    }
    const lines: Placed[][] = [];
    let currentLine: Placed[] | undefined;
    let x = Infinity;
    for (let index = 0; index < children.length; index++) {
      const child = children[index]!;
      const own = widths[index]!;
      if (x + own > width + 0.5 || !currentLine) {
        currentLine = [];
        lines.push(currentLine);
        x = 0;
      }
      currentLine.push({ block: this.place(child, own, ink), x, y: 0, line: undefined });
      x += own + gap;
    }
    if (lines.length === 1) {
      const free = width - (x - gap);
      if (free > 0) {
        if (endCount > 0 && endCount < lines[0]!.length) {
          for (const placed of lines[0]!.slice(lines[0]!.length - endCount)) placed.x += free;
        } else if (endCount > 0 && endCount === lines[0]!.length) {
          for (const placed of lines[0]!) placed.x += free;
        } else if (isSpread) {
          for (const placed of lines[0]!.slice(1)) placed.x += free;
        }
      }
    }
    let y = 0;
    const inside = lines.flatMap((line) => {
      const { height, tops } = this.sideBySide(line.map(({ block }) => block.element!), line.map(({ block }) => block), align, lines.length === 1 ? leastHeight : 0);
      const top = y;
      y += height + gap;
      return line.map((placed, index) => ({ ...placed, y: top + tops[index]! }));
    });
    const height = Math.max(0, y - gap);
    const moved = down(leastHeight - height, align ?? "center");
    return { inside: moved > 0 ? inside.map((placed) => ({ ...placed, y: placed.y + moved })) : inside, height: Math.max(height, leastHeight) };
  }

  /** Where things on one line go. Single lines of text stand on the same line, whatever their size, unless `align` overrides it. */
  private sideBySide(elements: Element[], sizes: Pick<Size, "height">[], align?: "start" | "center" | "end", least = 0): { height: number; tops: number[] } {
    if (align) {
      // Each one is centered in the whole height, because centering the row after them would round twice.
      let height = least;
      for (const s of sizes) if (s.height > height) height = s.height;
      return {
        height,
        tops: sizes.map(({ height: own }) => (align === "start" ? 0 : align === "center" ? Math.round((height - own) / 2) : height - own)),
      };
    }
    const baselines = elements.map((element, index) => this.baselineOf(element, sizes[index]!.height));
    let [above, below, height] = [0, 0, 0];
    for (const [index, baseline] of baselines.entries()) {
      const own = sizes[index]!.height;
      height = Math.max(height, own);
      if (baseline === undefined) continue;
      above = Math.max(above, baseline);
      below = Math.max(below, own - baseline);
    }
    height = Math.max(height, above + below);
    const top = Math.round((height - above - below) / 2);
    return { height, tops: baselines.map((baseline, index) => (baseline === undefined ? Math.round((height - sizes[index]!.height) / 2) : top + above - baseline)) };
  }

  /** From the top of an element to the line that its letters stand on, if it has one line of text. */
  private baselineOf({ type, props }: Element, height: number): number | undefined {
    if (type === "text" || type === "Text") {
      const size = this.look.textSize[(props.size ?? "md") as keyof Look["textSize"]];
      const line = props.lineHeight ?? this.lineHeight(size);
      return height === line
        ? this.baselineIn(line, size, type === "Text" && boldOf(props), type === "Text" && Boolean(props.mono), type === "Text" && Boolean(props.serif), Boolean(props.italic))
        : undefined;
    }
    if (type === "Link") {
      const size = this.look.textSize.md;
      const line = this.lineHeight(size);
      return height === line ? this.baselineIn(line, size, false, false, false) : undefined;
    }
    if (type === "Input") return height === this.controlHeight() ? this.baselineIn(height, this.look.textSize.md, false, false, false) : undefined;
    if (type === "Choice") return height === this.choiceHeight() ? this.baselineIn(height, this.look.textSize.md, false, false, false) : undefined;
    if (type === "Press" && buttonText({ type, props }) !== undefined) {
      const expected = this.lineHeight(this.look.textSize.md) + 2 * this.pressPadding({ type, props }).y;
      return height === expected ? this.baselineIn(height, this.look.textSize.md, false, false, false) : undefined;
    }
    return undefined;
  }

  private baselineIn(height: number, size: number, bold: Bold, mono = false, serif = false, italic = false): number {
    const key = ((((height * 100 + size) * 2 + (mono ? 1 : 0)) * 2 + (serif ? 1 : 0)) * 2 + (italic ? 1 : 0)) * 3 + boldKey(bold);
    let baseline = this.baselines.get(key);
    if (baseline === undefined) {
      this.baselines.set(
        key,
        (baseline = Math.round((height - this.metrics.height(size, bold, mono, serif, italic)) / 2) + this.metrics.ascent(size, bold, mono, serif, italic)),
      );
    }
    return baseline;
  }

  private text(
    text: string,
    width: number,
    size: number,
    bold: Bold,
    fill: number,
    mono = false,
    align: Align = "start",
    maxLines?: number,
    serif = false,
    italic = false,
    drawn?: "under" | "through",
    height = this.lineHeight(size),
  ): { shapes: Shape[]; height: number } {
    const own = this.metrics.height(size, bold, mono, serif, italic);
    let lines = this.wrap(text, width, size, bold, mono, serif, italic);
    if (maxLines !== undefined && maxLines > 0 && lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      let last = lines[maxLines - 1]!;
      const ell = "…";
      while (last.length > 0 && this.metrics.width(last + ell, size, bold, mono, serif, italic) > width + 0.5) {
        last = last.slice(0, -1);
      }
      lines[maxLines - 1] = last.trimEnd() + ell;
    }
    const written = lines.map((line, index): TextLine => {
      const w = this.metrics.width(line, size, bold, mono, serif, italic);
      const x = align === "center" ? Math.max(0, Math.round((width - w) / 2)) : align === "end" ? Math.max(0, Math.round(width - w)) : 0;
      return {
        x,
        // On a whole pixel, like the line that the letters stand on.
        y: index * height + Math.round((height - own) / 2),
        width: w,
        height: own,
        text: line,
        size,
        bold,
        ...(mono && { mono: true }),
        ...(serif && { serif: true }),
        ...(italic && { italic: true }),
        color: fill,
      };
    });
    if (!drawn) return { height: lines.length * height, shapes: written };
    const thick = Math.max(1, Math.round(size / 14));
    // Small letters are about half as high as the ascent, so this is their middle.
    const ascent = this.metrics.ascent(size, bold, mono, serif, italic);
    const down = drawn === "under" ? ascent + thick + 1 : Math.round(ascent * 0.68);
    const rules = written.map(({ x, y, width: length }): Shape => ({ x, y: y + down, width: length ?? 0, height: thick, color: fill }));
    return { height: lines.length * height, shapes: [...written, ...rules] };
  }

  private textInk(name: string | ColorToken | undefined, ink: number): number {
    if (name === undefined) return ink;
    if (isColorToken(name)) return ownColorOf(this.look, name).ink;
    if (name === "text" || name === "muted") return this.look.color[name];
    if (name in this.look.code) return this.look.code[name as CodeColor];
    return this.look.tint[name as Signal]?.ink ?? ownColorOf(this.look, name).ink;
  }

  /** Text with parts that look different. A line can break in a part, and all parts of a line stand on the same line. */
  private styled(runs: TextRun[], props: any, width: number, ink: number): { shapes: Shape[]; height: number; width: number } {
    const size = this.look.textSize[(props.size ?? "md") as keyof Look["textSize"]];
    const height = props.lineHeight ?? this.lineHeight(size);
    const parts = runs.map(({ text, color, weight, mono = false, serif = false, italic = false, mark, bar }) => ({ text, color, bold: boldOf({ weight }), mono, serif, italic, mark, bar, start: 0 }));
    let text = "";
    for (const part of parts) {
      part.start = text.length;
      text += part.text;
    }
    type Part = (typeof parts)[number];
    const widthOf = (part: Part, shown: string) => this.metrics.width(shown, size, part.bold, part.mono, part.serif, part.italic);
    const cut = (start: number, end: number): { part: Part; text: string }[] => {
      let [low, high] = [0, parts.length - 1];
      while (low < high) {
        const middle = (low + high + 1) >> 1;
        if (parts[middle]!.start <= start) low = middle;
        else high = middle - 1;
      }
      const pieces: { part: Part; text: string }[] = [];
      for (let index = low; index < parts.length && parts[index]!.start < end; index++) {
        const part = parts[index]!;
        const shown = part.text.slice(Math.max(0, start - part.start), end - part.start);
        if (shown) pieces.push({ part, text: shown });
      }
      return pieces;
    };
    const widthFrom = (start: number, end: number) => cut(start, end).reduce((sum, piece) => sum + widthOf(piece.part, piece.text), 0);
    const fits = (start: number, end: number) => widthFrom(start, end) <= width + 0.5;

    let lines: [start: number, end: number][] = [];
    let from = 0;
    for (const paragraph of text.split("\n")) {
      const last = from + paragraph.length;
      let start = from;
      if (!fits(start, last)) {
        let end = start;
        for (let at = start; at <= last; ) {
          const space = text.indexOf(" ", at);
          const next = space === -1 || space > last ? last : space;
          if (!fits(start, next)) {
            if (end > start) {
              if (text.slice(start, end).trim()) lines.push([start, end]);
              start = at;
            }
            // A word that is longer than a line breaks where it has to.
            for (let char = start; char < next; ) {
              const after = char + String.fromCodePoint(text.codePointAt(char)!).length;
              if (char > start && width > 0 && !fits(start, after)) {
                lines.push([start, char]);
                start = char;
              }
              char = after;
            }
          }
          end = next;
          at = next + 1;
        }
      }
      lines.push([start, last]);
      from = last + 1;
    }

    const maxLines = props.maxLines ?? (props.truncate ? 1 : undefined);
    const isCut = maxLines !== undefined && maxLines > 0 && lines.length > maxLines;
    if (isCut) lines = lines.slice(0, maxLines);
    const { align = "start" } = props;
    const base = this.baselineIn(height, size, boldOf(props), Boolean(props.mono), Boolean(props.serif), Boolean(props.italic));
    let widest = 0;
    // What is behind the text comes first, so that it never covers a letter next to it.
    const behind: Box[] = [];
    const shapes = lines.flatMap(([start, end], index): TextLine[] => {
      let pieces = cut(start, end);
      if (isCut && index === lines.length - 1) {
        const withDots = () => {
          pieces = cut(start, end);
          const last = pieces.at(-1);
          if (last) last.text = `${last.text.trimEnd()}…`;
          else pieces = [{ part: parts[0]!, text: "…" }];
          return pieces.reduce((sum, piece) => sum + widthOf(piece.part, piece.text), 0);
        };
        while (withDots() > width + 0.5 && end > start) end--;
      }
      const widths = pieces.map((piece) => widthOf(piece.part, piece.text));
      const whole = widths.reduce((sum, own) => sum + own, 0);
      widest = Math.max(widest, whole);
      let x = align === "center" ? Math.max(0, Math.round((width - whole) / 2)) : align === "end" ? Math.max(0, Math.round(width - whole)) : 0;
      return pieces.flatMap(({ part, text: shown }, at) => {
        const left = x;
        x += widths[at]!;
        const { bold, mono, serif, italic, mark, bar } = part;
        if (mark) {
          const resolved =
            typeof mark === "boolean"
              ? (part.color && typeof part.color === "string" && part.color in this.look.tint ? part.color : "warning")
              : mark;
          const tintEntry = isColorToken(resolved)
            ? ownColorOf(this.look, resolved).tint
            : this.look.tint[resolved as keyof typeof this.look.tint];
          if (tintEntry) {
            behind.push({ x: left, y: index * height + 1, width: widths[at]!, height: height - 2, radius: MARK_RADIUS, color: tintEntry.fill });
          }
        }
        // A part that breaks into lines has its bar only where it starts.
        if (bar && part.start >= start) {
          const barColor = isColorToken(bar) ? ownColorOf(this.look, bar).ink : this.look.tint[bar].ink;
          behind.push({ x: left - 1, y: index * height, width: BAR, height, color: barColor });
        }
        if (!shown.trim()) return [];
        return {
          x: left,
          y: index * height + base - this.metrics.ascent(size, bold, mono, serif, italic),
          width: widths[at]!,
          height: this.metrics.height(size, bold, mono, serif, italic),
          text: shown,
          size,
          bold,
          ...(mono && { mono: true }),
          ...(serif && { serif: true }),
          ...(italic && { italic: true }),
          color: this.textInk(part.color, ink),
        };
      });
    });
    return { shapes: [...behind, ...shapes], height: lines.length * height, width: widest };
  }

  private wrap(text: string, width: number, size: number, bold: Bold, mono = false, serif = false, italic = false): string[] {
    const fits = (line: string) => this.metrics.width(line, size, bold, mono, serif, italic) <= width + 0.5;
    const breakWord = (word: string): string[] => {
      if (fits(word) || width <= 0) return [word];
      const chunks: string[] = [];
      let cur = "";
      for (const ch of word) {
        if (cur && !fits(cur + ch)) {
          chunks.push(cur);
          cur = ch;
        } else cur += ch;
      }
      if (cur) chunks.push(cur);
      return chunks.length > 0 ? chunks : [word];
    };
    return text.split("\n").flatMap((paragraph) => {
      if (fits(paragraph)) return [paragraph];
      const lines: string[] = [];
      let line = "";
      for (const word of paragraph.split(" ")) {
        const longer = line ? `${line} ${word}` : word;
        if (fits(longer)) {
          line = longer;
        } else if (line) {
          lines.push(line);
          const parts = breakWord(word);
          lines.push(...parts.slice(0, -1));
          line = parts.at(-1)!;
        } else {
          const parts = breakWord(word);
          lines.push(...parts.slice(0, -1));
          line = parts.at(-1)!;
        }
      }
      return [...lines, line];
    });
  }

  private surfacePadding(size: Padding = "md"): { x: number; y: number } {
    if (typeof size === "object") return { x: this.gapPx(size.x), y: this.gapPx(size.y) };
    if (typeof size === "number") return { x: size, y: size };
    if (size === "none") return { x: 0, y: 0 };
    if (size === "xs") return { x: 7, y: 2 };
    if (size === "sm") return { x: 10, y: 8 };
    return { x: this.look.space[size], y: this.look.space[size] };
  }

  private boxColors(name: SurfaceTone | Signal | "control" | "contrast" | ColorToken = "surface"): [fill: number, border: number | undefined, ink: number] {
    const { color, tint } = this.look;
    if (isColorToken(name)) {
      const { fill, on } = ownColorOf(this.look, name);
      return [fill, undefined, on];
    }
    if (name === "surface") return [color.surface, color.border, color.text];
    if (name === "surfaceLow") return [color.surfaceLow, color.border, color.text];
    if (name === "surfaceHigh") return [color.surfaceHigh, color.borderStrong, color.text];
    if (name === "control") return [color.control, undefined, color.text];
    if (name === "contrast") return [color.contrast, undefined, color.onContrast];
    if (name in tint) return [tint[name as Signal].fill, tint[name as Signal].border, tint[name as Signal].ink];
    const { fill, on } = ownColorOf(this.look, name);
    return [fill, undefined, on];
  }

  private button(element: Element, width: number, height: number): { box: Box | undefined; ink: number } {
    const { props } = element;
    const { color, tint } = this.look;
    const rawColor: Signal | ColorToken | undefined = props.color;
    const own = isColorToken(rawColor) ? ownColorOf(this.look, rawColor) : undefined;
    const signal: Signal | undefined = own ? undefined : (rawColor as Signal | undefined);
    const hasColor = Boolean(own || signal);
    const resolvedTint = own ? own.tint : signal ? tint[signal] : undefined;
    const resolvedSolid = own ? own.fill : signal ? color[signal] : undefined;
    const resolvedSolidInk = own ? own.on : signal ? inkOn(color[signal], this.look.design.minContrast) : undefined;
    const variant: "default" | "ghost" | "solid" | "outline" | "line" = props.variant ?? "default";
    // The line of a `line` button isn't a box, because what is behind it shows.
    const isGhost = variant === "ghost" || (variant === "line" && !props.selected);
    const isSolid = variant === "solid" || variant === "line";
    const isOutline = variant === "outline";
    const isMain = (signal === "accent" && !isGhost && !isOutline && !props.selected && !props.disabled) || (isSolid && !isGhost && !props.disabled);

    let [fill, border, ink]: [number | undefined, number | undefined, number] = isGhost
      ? [undefined, undefined, resolvedTint ? resolvedTint.ink : color.text]
      : isOutline
        ? [color.surface, color.border, resolvedTint ? resolvedTint.ink : color.text]
        : [color.control, undefined, color.text];

    if (props.selected && variant !== "line" && !(variant === "solid" && hasColor)) {
      if (isGhost) {
        [fill, border, ink] = resolvedTint ? [resolvedTint.fill, undefined, resolvedTint.ink] : [color.control, undefined, color.text];
      } else if (isOutline && !hasColor) {
        [fill, border, ink] = [color.surface, color.border, color.text];
      } else {
        const chosen = resolvedTint ?? tint.accent;
        [fill, border, ink] = [chosen.fill, chosen.border, chosen.ink];
      }
    } else if (isSolid && !isGhost && !props.disabled) {
      [fill, border, ink] = resolvedSolid !== undefined ? [resolvedSolid, undefined, resolvedSolidInk!] : [color.contrast, undefined, color.onContrast];
    } else if (isSolid && !isGhost && props.disabled) {
      [fill, border, ink] = [mix(color.surface, color.contrast, 0.48), undefined, color.onContrast];
    } else if (isMain) {
      [fill, ink] = [color.accent, color.onAccent];
    } else if (resolvedTint && !props.disabled && !isGhost && !isOutline) {
      [fill, border, ink] = [resolvedTint.fill, resolvedTint.border, resolvedTint.ink];
    } else if (!isGhost && !isOutline && buttonText(element) === undefined) {
      [fill, border] = [color.surface, color.border];
    }

    const isRinged = this.attention.focused === element && this.attention.ring && !props.disabled;
    if (isRinged) border = isMain ? color.text : color.focusRing;
    if (this.attention.pressed === element && !props.disabled) {
      fill = fill !== undefined ? mix(fill, color.text, PRESSED) : color.control;
    } else if (this.attention.hovered === element && !props.disabled && !props.flush) {
      if (fill === undefined) fill = mix(color.surface, color.control, 0.72);
      else if (isSolid || isMain) fill = mix(fill, color.surface, 0.12);
      else fill = mix(fill, color.text, HOVERED);
    }
    if (props.disabled && !isSolid) ink = mix(fill ?? color.surface, ink, DISABLED);
    if (fill === undefined && border === undefined) return { box: undefined, ink };
    const r = Math.floor(this.cornerOf(element, height));
    return {
      box: {
        x: 0,
        y: 0,
        width,
        height,
        color: fill ?? color.surface,
        radius: r,
        ...(border !== undefined && { border, borderWidth: isRinged ? 2 : 1 }),
        ...(props.shadow && { shadow: props.shadow }),
      },
      ink,
    };
  }

  private options(element: Element, width: number): Content {
    const height = this.choiceHeight();
    let [x, y] = [0, 0];
    const options = optionsOf(element).map((option) => {
      const own = Math.min(width, this.choiceOptionWidth(option.label));
      if (x > 0 && x + own > width + 0.5) [x, y] = [0, y + height];
      const placed = { ...option, x, y, width: own };
      x += own;
      return placed;
    });
    return { height: y + height, options };
  }

  private choice(block: Block, element: Element): Shape[] {
    const { props } = element;
    const { color, controls } = this.look;
    const height = this.choiceHeight();
    const padX = controls.choice.padding.x;
    const inset = controls.choice.inset;
    const trackRadius = controls.choice.radius;
    const options = this.contentOf(block).options!;
    const isRinged = this.attention.focused === element && this.attention.ring && !props.disabled;
    const track: Box = { x: 0, y: 0, width: Math.max(0, ...options.map(({ x, width }) => x + width)), height: block.height, color: color.control, radius: trackRadius };
    return [
      track,
      ...options.flatMap(({ value, label, x, y, width }) => {
        const isSelected = value === props.value;
        const fill = isSelected ? color.raised : color.control;
        const ink = isSelected ? color.text : color.muted;
        const text = this.controlText(label, x + padX, y, props.disabled ? mix(fill, ink, DISABLED) : ink, { x, y, width, height }, height);
        if (!isSelected) return [text];
        const box: Box = {
          x: x + inset,
          y: y + inset,
          width: width - 2 * inset,
          height: height - 2 * inset,
          color: fill,
          radius: Math.max(0, trackRadius - inset),
          ...(!props.disabled && { shadow: "sm" as const }),
        };
        return [...(isRinged ? this.glow(box, box.radius!) : []), isRinged ? { ...box, border: color.focusRing, borderWidth: 2 } : box, text];
      }),
    ];
  }

  private inputDisplayValue = (element: Element): string => {
    const raw = String(element.props.value ?? "");
    return element.props.secure ? "•".repeat(raw.length) : raw;
  };

  private widthBefore = (element: Element, index: number) =>
    this.metrics.widthBefore(this.inputDisplayValue(element), index, this.look.textSize.md, false);

  /**
   * Where the text of an input starts. Text that is longer than the input only moves when the caret would go out of view.
   * Otherwise it would move away under the mouse of someone who clicks or selects.
   */
  private textX(element: Element, width: number): number {
    const padX = this.inputPaddingX(element);
    if (isMultilineInput(element)) return padX;
    const caret = this.caretIn(element);
    if (caret === undefined) return padX;
    const { attention } = this;
    const room = width - 2 * padX;
    const at = this.widthBefore(element, caret);
    if (attention.typing === element) return padX - Math.ceil(Math.max(0, at - room));
    const end = Math.ceil(Math.max(0, this.widthBefore(element, element.props.value.length) - room));
    const offset = Math.min(attention.offset ?? 0, Math.floor(at), end);
    attention.offset = Math.max(offset, Math.ceil(at - room), 0);
    return padX - attention.offset;
  }

  private caretIn(element: Element): number | undefined {
    if (element.props.disabled) return undefined;
    if (this.attention.typing === element) return String(element.props.value ?? "").length;
    return this.attention.focused === element ? this.attention.caret : undefined;
  }

  /** The rows of a multi-line input, which wrap to its width, and the first one that shows. */
  textRows(element: Element, { width, height }: Size, text = this.inputDisplayValue(element), caret = this.caretIn(element)): { rows: TextRow[]; first: number; rowHeight: number } {
    const size = this.look.textSize.md;
    const rowHeight = this.lineHeight(size);
    const padX = this.inputPaddingX(element);
    const padY = this.look.controls.input.padding.y;
    const rows: TextRow[] = [];
    let pos = 0;
    for (const paragraph of text.split("\n")) {
      let start = pos;
      for (const line of this.wrap(paragraph, Math.max(1, width - 2 * padX), size, false)) {
        rows.push({ text: line, start, end: start + line.length });
        start += line.length;
        if (paragraph[start - pos] === " ") start++;
      }
      pos += paragraph.length + 1;
    }
    const visible = Math.max(1, Math.floor(Math.max(1, height - 2 * padY) / rowHeight));
    const last = caret === undefined ? rows.length - 1 : rowWith(rows, caret);
    return { rows, first: Math.max(0, last - visible + 1), rowHeight };
  }

  /** Where in its text a point in a multi-line input is, from the top left of the input. */
  textIndexAt(element: Element, area: Size, x: number, y: number): number {
    const { rows, first, rowHeight } = this.textRows(element, area);
    const padY = this.look.controls.input.padding.y;
    const row = Math.max(0, Math.min(rows.length - 1, first + Math.floor((y - padY) / rowHeight)));
    return this.indexInRow(rows[row]!, x - this.inputPaddingX(element));
  }

  /** The position in a row that is closest to a distance from its start. */
  indexInRow({ text, start }: TextRow, x: number): number {
    const distance = (index: number) => Math.abs(this.xInRow(text, index) - x);
    return start + boundaries(text).reduce((best, index) => (distance(index) < distance(best) ? index : best), 0);
  }

  xInRow = (text: string, index: number): number => this.metrics.widthBefore(text, index, this.look.textSize.md, false);

  private input({ width, height }: Block, element: Element): Shape[] {
    const { props } = element;
    const { color, controls } = this.look;
    const padX = this.inputPaddingX(element);
    const padY = controls.input.padding.y;
    const focused = this.attention.focused === element && !props.disabled;
    const isPlain = props.variant === "plain";
    const fill = props.disabled ? color.background : color.surface;
    const ink = props.disabled ? mix(fill, color.text, DISABLED) : color.text;
    const placeholder = props.placeholder ?? props.label ?? "";
    const shapes: Shape[] = isPlain
      ? focused
        ? [{ x: 0, y: height - 2, width, height: 2, color: color.focusRing }]
        : []
      : [...(focused ? this.glow({ x: 0, y: 0, width, height }, controls.input.radius) : []), { x: 0, y: 0, width, height, color: fill, border: focused ? color.focusRing : color.borderStrong, borderWidth: focused ? 2 : 1, radius: controls.input.radius }];
    const typing = this.attention.typing === element;
    const caret = this.caretIn(element);
    const comp = focused && !typing && this.attention.composition ? this.attention.composition : "";
    const baseDisplay = this.inputDisplayValue(element);
    const caretPos = Math.min(caret ?? baseDisplay.length, baseDisplay.length);
    const shownText = comp ? baseDisplay.slice(0, caretPos) + comp + baseDisplay.slice(caretPos) : baseDisplay;

    if (isMultilineInput(element)) {
      const size = this.look.textSize.md;
      const lh = this.lineHeight(size);
      const own = Math.round(this.metrics.height(size, false));
      const innerW = Math.max(1, width - 2 * padX);
      const innerH = Math.max(1, height - 2 * padY);
      const clip: Area = { x: padX - 1, y: padY - 1, width: innerW + 2, height: innerH + 2 };

      if (!shownText) {
        shapes.push({
          x: padX,
          y: padY + Math.round((lh - own) / 2),
          width: this.metrics.width(placeholder, size, false),
          height: own,
          text: placeholder,
          size,
          bold: false,
          color: props.disabled ? mix(fill, color.muted, DISABLED) : color.muted,
          clip,
        });
        if (caret !== undefined) {
          shapes.push({
            x: padX - CARET_WIDTH / 2,
            y: padY + Math.round((lh - own) / 2),
            width: CARET_WIDTH,
            height: own,
            color: typing ? color.agent : color.accent,
            clip,
          });
        }
        return shapes;
      }

      const effectiveCaret = caret !== undefined ? caretPos + comp.length : undefined;
      const { rows: visualLines, first: scrollRow } = this.textRows(element, { width, height }, shownText, effectiveCaret);
      const caretRow = rowWith(visualLines, effectiveCaret ?? shownText.length);
      const [selFrom, selTo] =
        focused && !typing ? ([this.attention.anchor, this.attention.caret].sort((a, b) => a - b) as [number, number]) : [0, 0];
      const hasSel = selTo > selFrom && !comp;

      for (let i = scrollRow; i < visualLines.length; i++) {
        const rowY = padY + (i - scrollRow) * lh;
        if (rowY >= height) break;
        const vl = visualLines[i]!;
        const textY = rowY + Math.round((lh - own) / 2);
        if (hasSel && selTo > vl.start && selFrom < vl.end) {
          const s0 = Math.max(0, selFrom - vl.start);
          const s1 = Math.min(vl.text.length, selTo - vl.start);
          const x0 = padX + this.metrics.widthBefore(vl.text, s0, size, false);
          const x1 = padX + this.metrics.widthBefore(vl.text, s1, size, false);
          if (x1 > x0) shapes.push({ x: x0, y: textY, width: x1 - x0, height: own, color: color.selection, clip });
        }
        shapes.push({
          x: padX,
          y: textY,
          width: this.metrics.width(vl.text, size, false),
          height: own,
          text: vl.text,
          size,
          bold: false,
          color: ink,
          clip,
        });
        if (comp && caretPos + comp.length > vl.start && caretPos < vl.end) {
          const c0 = Math.max(0, caretPos - vl.start);
          const c1 = Math.min(vl.text.length, caretPos + comp.length - vl.start);
          const cx0 = padX + this.metrics.widthBefore(vl.text, c0, size, false);
          const cx1 = padX + this.metrics.widthBefore(vl.text, c1, size, false);
          if (cx1 > cx0) shapes.push({ x: cx0, y: textY + own, width: cx1 - cx0, height: 1, color: color.accent, clip });
        }
        if (effectiveCaret !== undefined && !hasSel && i === caretRow) {
          const col = Math.max(0, Math.min(vl.text.length, effectiveCaret - vl.start));
          const cx = padX + this.metrics.widthBefore(vl.text, col, size, false);
          shapes.push({ x: cx - CARET_WIDTH / 2, y: textY, width: CARET_WIDTH, height: own, color: typing ? color.agent : color.accent, clip });
        }
      }
      return shapes;
    }

    const at = (index: number) => this.metrics.widthBefore(shownText, index, this.look.textSize.md, false);
    const textX = this.textX(element, width);
    const clip = { x: padX - 1, y: 0, width: width - 2 * padX + 2, height };
    // As high as the letters can be, like the text in it.
    const line = Math.round(this.metrics.height(this.look.textSize.md, false));
    const top = Math.round((height - line) / 2);
    let selected = false;
    if (focused && !typing && !comp) {
      const [from, to] = [this.attention.anchor, this.attention.caret].map(at).sort((a, b) => a - b) as [number, number];
      if (to > from) {
        selected = true;
        const left = Math.max(clip.x, textX + from);
        const right = Math.min(clip.x + clip.width, textX + to);
        shapes.push({ x: left, y: top, width: right - left, height: line, color: color.selection });
      }
    }
    shapes.push(
      shownText
        ? this.controlText(shownText, textX, 0, ink, clip)
        : this.controlText(placeholder, padX, 0, props.disabled ? mix(fill, color.muted, DISABLED) : color.muted, clip),
    );
    if (comp) {
      const cx0 = textX + at(caretPos);
      const cx1 = textX + at(caretPos + comp.length);
      shapes.push({ x: cx0, y: top + line, width: Math.max(1, cx1 - cx0), height: 1, color: color.accent, clip });
    }
    // Between two letters, not on the second one. Selected text shows where typing goes without it.
    if (caret !== undefined && !selected) {
      shapes.push({ x: textX + at(caretPos + comp.length) - CARET_WIDTH / 2, y: top, width: CARET_WIDTH, height: line, color: typing ? color.agent : color.accent });
    }
    return shapes;
  }

  /** Someone who draws adds to one shape at a time, so the others are kept. */
  private readonly drawings = new WeakMap<Look, WeakMap<Drawing, Shape>>();

  /** With less room than its width, all of a drawing gets smaller, as on a web page. */
  private canvas({ props }: Element, width: number): Content {
    const scale = canvasScale(props.width, width);
    const height = Math.round(props.height * scale);
    const isPlain = Boolean(props.plain);
    // Nothing reaches out of it, as in the browser.
    const inset = isPlain ? 0 : 1;
    const inside = { x: inset, y: inset, width: width - 2 * inset, height: height - 2 * inset };
    const clip: Clip = isPlain ? inside : { ...inside, round: { ...inside, radius: this.look.radius.sm - inset } };
    const shapes: Shape[] = isPlain
      ? []
      : [{ x: 0, y: 0, width, height, color: this.look.color.surface, border: this.look.color.border, radius: this.look.radius.sm }];
    shapes.push(...this.drawn(props.shapes, { width, height }, scale, clip));
    return { height, shapes };
  }

  /** The shapes of drawings in an area of this size, from its top left. */
  private drawn(drawings: readonly Drawing[], { width, height }: Size, scale: number, clip?: Clip): Shape[] {
    const shapes: Shape[] = [];
    for (const drawing of drawings) {
      if (isPackedBatch(drawing)) {
        if (drawing.count > 0) {
          const shm = scale === 1 ? drawing.shmRef() : undefined;
          shapes.push({
            x: 0,
            y: 0,
            width,
            height,
            batch: drawing.kind,
            ...(shm ? { shm } : { data: scale === 1 ? drawing.bytes() : drawing.scaledBytes(scale) }),
            count: drawing.count,
            palette: inksOf(this.look),
            ...(clip && { clip }),
          });
        }
        continue;
      }
      if ("points" in drawing && drawing.points.length < 2) continue;
      let known = this.drawings.get(this.look);
      if (!known) this.drawings.set(this.look, (known = new WeakMap()));
      let shape = known.get(drawing);
      if (!shape) known.set(drawing, (shape = this.drawing(drawing)));
      if (scale !== 1) shape = scaled(shape, scale);
      shapes.push(clip ? { ...shape, clip } : shape);
    }
    return shapes;
  }

  /** What is behind the content of a `Surface` or a `Stack`, above the fill and inside of the border. */
  private backdrop(block: Block, box: Box | undefined): Shape[] {
    const backdrop: unknown = block.element?.props.backdrop;
    if (!(backdrop instanceof Backdrop)) return [];
    const inset = box?.border === undefined ? 0 : (box.borderWidth ?? 1);
    const inside = { x: inset, y: inset, width: block.width - 2 * inset, height: block.height - 2 * inset };
    if (inside.width <= 0 || inside.height <= 0) return [];
    const radius = (box?.radius ?? 0) - inset;
    const clip: Clip = radius > 0 ? { ...inside, round: { ...inside, radius } } : inside;
    const size = { width: block.width, height: block.height };
    return this.drawn(backdrop.drawings(size, this.behind.isStill, this.behind.onBackdropError), size, 1, clip).map((shape) => ({ ...shape, backdrop: true }));
  }

  private resolveCanvasColor(c: CanvasColor): number {
    return typeof c === "number" ? c : colorOf(this.look, c);
  }

  private drawing(drawing: Exclude<Drawing, Rects | Circles | Lines>): Shape {
    const col = (c: CanvasColor) => this.resolveCanvasColor(c);
    if ("box" in drawing) {
      return {
        x: drawing.x,
        y: drawing.y,
        width: drawing.width,
        height: drawing.height,
        color: col(drawing.color ?? "surface"),
        ...(drawing.gradient && { gradient: { ...drawing.gradient, to: col(drawing.gradient.to) } }),
        ...(drawing.radius !== undefined && { radius: drawing.radius }),
        ...(drawing.border !== undefined && { border: col(drawing.border) }),
        ...(drawing.borderWidth !== undefined && { borderWidth: drawing.borderWidth }),
        ...(drawing.alpha !== undefined && { alpha: drawing.alpha }),
        ...(drawing.shadow && { shadow: drawing.shadow }),
      };
    }
    if ("circle" in drawing) {
      const r = drawing.radius;
      return {
        x: drawing.x - r,
        y: drawing.y - r,
        width: r * 2,
        height: r * 2,
        radius: r,
        color: col(drawing.color ?? "text"),
        ...(drawing.gradient && { gradient: { ...drawing.gradient, to: col(drawing.gradient.to) } }),
        ...(drawing.border !== undefined && { border: col(drawing.border) }),
        ...(drawing.borderWidth !== undefined && { borderWidth: drawing.borderWidth }),
        ...(drawing.alpha !== undefined && { alpha: drawing.alpha }),
        ...(drawing.shadow && { shadow: drawing.shadow }),
      };
    }
    if ("text" in drawing) {
      const { x, y, text, size: name = "md", bold = false, mono = false, serif = false, italic = false, align = "start", alpha } = drawing;
      const size = this.look.textSize[name];
      const w = this.metrics.width(text, size, bold, mono, serif, italic);
      const h = this.metrics.height(size, bold, mono, serif, italic);
      const tx = align === "center" ? Math.round(x - w / 2) : align === "end" ? Math.round(x - w) : x;
      return {
        x: tx,
        y,
        text,
        size,
        bold,
        ...(mono && { mono: true }),
        ...(serif && { serif: true }),
        ...(italic && { italic: true }),
        color: col(drawing.color ?? "text"),
        ...(alpha !== undefined && { alpha }),
        width: w,
        height: h,
      };
    }
    const { stroke = 2, fill, alpha } = drawing;
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    // A copy, because the window gets it.
    const points = [...drawing.points];
    for (let index = 0; index + 1 < points.length; index += 2) {
      [left, right] = [Math.min(left, points[index]!), Math.max(right, points[index]!)];
      [top, bottom] = [Math.min(top, points[index + 1]!), Math.max(bottom, points[index + 1]!)];
    }
    const [x, y] = [left - stroke / 2, top - stroke / 2];
    return {
      x,
      y,
      width: right - left + stroke,
      height: bottom - top + stroke,
      points: points.map((value, index) => value - (index % 2 === 0 ? x : y)),
      stroke,
      color: col(drawing.color ?? "text"),
      ...(fill != null && { fill: col(fill) }),
      ...(alpha !== undefined && { alpha }),
    };
  }

  /** One line, in the middle of a control. */
  private controlText(text: string, x: number, y: number, ink: number, clip: Area, boxHeight = this.controlHeight()): Shape {
    const height = this.metrics.height(this.look.textSize.md, false);
    const width = this.metrics.width(text, this.look.textSize.md, false);
    return { x, y: y + Math.round((boxHeight - height) / 2), width, height, text, size: this.look.textSize.md, bold: false, color: ink, clip };
  }
}
