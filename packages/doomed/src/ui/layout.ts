// Turns the elements of a screen into shapes with positions.
import type { TextMetrics } from "../text";
import type { A11yNode, A11yRole, Area, Box, Shape, Size } from "../window";
import type { ActivePreset, AnimatedSegment } from "./animator";
import { INKS, isPackedBatch, type Circles, type Drawing, type Element, type Ink, type Lines, type Rects, type Space } from "./feature";
import { iconShapes } from "./icons";
import type { MotionPreset } from "./motion";
import { findControl, optionsOf, textOf } from "./screen";
import { mix, type Look, type RadiusName, type Signal, type SurfaceTone } from "./tokens";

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
}

/** What the person is doing, which isn't part of the app's state. */
export interface Attention {
  focused?: Element;
  /** The focus came from the keyboard, so show where it is. */
  ring?: boolean;
  /** The mouse button is down on this control. */
  pressed?: Element;
  /** The pointer is currently hovering over this control. */
  hovered?: Element;
  /** The selected part of the focused `Input`. `caret` is the end that moves. */
  anchor: number;
  caret: number;
  /** How far the text of the focused `Input` is moved left, because it's longer than the input. */
  offset?: number;
  /** The `Input` that an agent types in. The person can use another one at the same time. */
  typing?: Element;
}

/** An element with a size. It doesn't know where it is, so it stays the same when only something else changes. */
export interface Block {
  element?: Element;
  width: number;
  height: number;
  /** The color of text that doesn't have its own. */
  ink: number;
  /** Minimum height constraint when `height="fill"` is active. */
  minHeight?: number;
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
  /** Where the options of a `Choice` are. */
  options?: { value: string; label: string; x: number; y: number; width: number }[];
}
interface Placed {
  block: Block;
  x: number;
  y: number;
  /** Where the line above it is, if there is one. */
  line?: number;
}

/** Large text needs less room between its lines. */
const LINE_HEIGHT = { text: 1.45, heading: 1.25 };
const HEADING_SIZE = 20;
const lineHeight = (size: number) => Math.round(size * (size < HEADING_SIZE ? LINE_HEIGHT.text : LINE_HEIGHT.heading));
const CONTROL_PADDING_X = 13;
const CONTROL_PADDING_Y = 7;
const INPUT_WIDTH = 220;
const CARET_WIDTH = 2;
/** How much of its color the text of something that can't be used has. */
const DISABLED = 0.45;
const PRESSED = 0.1;
const HOVERED = 0.05;
/** Between a choice and its selected option. */
const INSET = 2;
const LINE = 1;
/** Text is a little wider or narrower than its characters one by one. */
const KERNING = 1.05;
/** In a longer list only this many of the widest items are measured. The list can then be a little wider than it has to be. */
const MEASURED_ITEMS = 20;

const moved = <T extends { x: number; y: number }>(item: T, x: number, y: number): T => ({ ...item, x: item.x + x, y: item.y + y });
const movedShape = (shape: Shape, x: number, y: number): Shape =>
  "clip" in shape && shape.clip ? { ...moved(shape, x, y), clip: moved(shape.clip, x, y) } : moved(shape, x, y);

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

export class Layout {
  /** An element that didn't change is the same object, and keeps its block. */
  private readonly blocks = new WeakMap<Element, Block>();
  /** What the last screen was made of. */
  private placed: Placed[] = [];
  private readonly naturalWidths = new WeakMap<Element, number>();
  private readonly estimates = new WeakMap<Element, Size>();
  /** For each size, the widths of single characters. */
  private readonly characters = new Map<number, number[]>();
  private readonly baselines = new Map<number, number>();
  private readonly palette: readonly number[];

  constructor(
    private readonly metrics: TextMetrics,
    private readonly attention: Attention,
    private readonly look: Look,
  ) {
    this.palette = INKS.map((name) => look.color[name]);
  }

  /** Lays out a whole screen below each other. */
  screen(elements: Element[], width: number, minHeight = 0): Block {
    const blocks = new Array<Block>(elements.length);
    const ink = this.look.color.text;
    const fillRoot = elements.length === 1 && elements[0]!.props?.height === "fill" ? minHeight : 0;
    for (let index = 0; index < elements.length; index++) {
      const element = elements[index]!;
      const mh = index === 0 ? fillRoot : 0;
      // Faster than looking it up, because most rows of a long list are at the same place as last time.
      const block = this.placed[index]?.block;
      blocks[index] =
        block?.element === element && block.width === width && block.ink === ink && (block.minHeight ?? 0) === mh
          ? block
          : this.place(element, width, ink, mh);
    }
    const content = column(blocks, this.look.space.sm, 0, 0, false, this.placed);
    this.placed = content.inside;
    return { width, height: content.height, ink, content };
  }

  /** The shapes of a block at a position, but only the parts that are between `top` and `bottom`. */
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
  ): Shape[] {
    if (y >= bottom || y + block.height <= top) return shapes;
    const el = block.element;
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
      const motion = el.props?.motion as MotionPreset | undefined;
      const hasMotion = motion !== undefined && motion !== "none";
      if (hasMotion) {
        const keyVal = el.props.key ?? el.props.label;
        const id = keyVal !== undefined ? uniqueId(`k:${String(keyVal)}`) : uniqueId(`m:${group}:${el.type}`);
        elementSeg = {
          id,
          kind: "element",
          preset: motion as ActivePreset,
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
      const at = movedShape(shape, x, y);
      if (at.y < bottom && at.y + ("text" in at ? at.size * 2 : at.height) > top) {
        shapes.push(at);
        return shapes.length - 1;
      }
      return -1;
    };
    const { shapes: own, inside: blocks, ordered } = this.contentOf(block);
    if (own) {
      for (let i = 0; i < own.length; i++) {
        const idx = add(own[i]!);
        if (i === 0 && idx >= 0 && elementSeg && el?.type === "Surface") elementSeg.boxIndex = idx;
      }
    }
    if (el) {
      const ctrl = this.control(block, el);
      for (let i = 0; i < ctrl.length; i++) {
        const idx = add(ctrl[i]!);
        if (idx >= 0 && pressSeg && i === 0 && !("text" in ctrl[i]!) && !("points" in ctrl[i]!) && !("batch" in ctrl[i]!)) {
          pressSeg.boxIndex = idx;
          if (elementSeg && el.type === "Press") elementSeg.boxIndex = idx;
        }
        if (idx >= 0 && choiceSeg && i > 0 && !("text" in ctrl[i]!) && !("points" in ctrl[i]!) && !("batch" in ctrl[i]!)) {
          const pill = shapes[idx] as Box;
          choiceSeg.boxIndex = idx;
          choiceSeg.area = { x: pill.x, y: pill.y, width: pill.width, height: pill.height };
        }
      }
    }
    const nextGroup = el?.props?.label ? `${group}/${el.props.label}` : group;
    if (blocks) {
      const start = ordered && blocks.length > 32 ? firstVisible(blocks, y, top) : 0;
      for (let i = start; i < blocks.length; i++) {
        const { block: inner, x: left, y: down, line } = blocks[i]!;
        if (ordered && y + (line ?? down) >= bottom) break;
        if (line !== undefined && y + line < bottom && y + line + LINE > top) {
          shapes.push({ x: x + left, y: y + line, width: inner.width, height: LINE, color: this.look.color.border });
        }
        this.draw(inner, x + left, y + down, top, bottom, shapes, segments, nextGroup, ids);
      }
    }
    const endIdx = shapes.length;
    if (elementSeg) elementSeg.end = endIdx;
    if (pressSeg) pressSeg.end = endIdx;
    if (choiceSeg) choiceSeg.end = endIdx;
    return shapes;
  }

  /** Where a control is in a block at a position. A `Choice` gives its first option. */
  locate(control: Element, block: Block, x: number, y: number): Target | undefined {
    const isAround = ({ element }: Block) => !element || findControl([element], (other) => other === control) !== undefined;
    return this.targets(block, x, y, isAround)[0];
  }

  /** Where an element is. `path` has everything that it's in. */
  areaOf(path: Element[], block: Block, x: number, y: number): Area {
    for (const element of path) {
      const next = this.contentOf(block).inside?.find((placed) => placed.block.element === element);
      if (!next) break;
      ({ block, x, y } = { block: next.block, x: x + next.x, y: y + next.y });
    }
    return { x, y, width: this.ownWidth(block), height: block.height };
  }

  /** The elements of a block that are at least partly between `top` and `bottom`. */
  visible(block: Block, y: number, top: number, bottom: number): Element[] {
    const { inside: blocks, ordered } = this.contentOf(block);
    if (!blocks) return [];
    const start = ordered && blocks.length > 32 ? firstVisible(blocks, y, top) : 0;
    const out: Element[] = [];
    for (let i = start; i < blocks.length; i++) {
      const placed = blocks[i]!;
      if (ordered && y + placed.y >= bottom) break;
      if (y + placed.y >= bottom || y + placed.y + placed.block.height <= top) continue;
      const element = placed.block.element!;
      if (element.type !== "Stack" && element.type !== "Surface") out.push(element);
      else out.push({ ...element, props: { label: element.props.label, direction: element.props.direction, children: this.visible(placed.block, y + placed.y, top, bottom) } });
    }
    return out;
  }

  /** What can be used in a block at a position, in the order in which it is shown, but only in the blocks that fit. */
  targets(block: Block, x: number, y: number, fits: (block: Block, y: number) => boolean, targets: Target[] = []): Target[] {
    if (!fits(block, y)) return targets;
    const { element, width, height } = block;
    const { options, inside: blocks = [] } = this.contentOf(block);
    if (options) {
      const own = this.controlHeight();
      for (const option of options) targets.push({ element: element!, option: option.value, x: x + option.x, y: y + option.y, width: option.width, height: own });
    } else if (element?.type === "Press" || element?.type === "Canvas") targets.push({ element, x, y, width: this.ownWidth(block), height });
    else if (element?.type === "Input") targets.push({ element, x, y, width, height, textX: x + this.textX(element, width) });
    else for (const inside of blocks) this.targets(inside.block, x + inside.x, y + inside.y, fits, targets);
    return targets;
  }

  /** Accessible nodes derived from the semantic UI tree, clipped to `[top, bottom]`. */
  a11y(block: Block, x: number, y: number, top: number, bottom: number, nodes: A11yNode[] = [], group?: string): A11yNode[] {
    if (y >= bottom || y + block.height <= top) return nodes;
    const { element, width, height } = block;
    if (element) {
      const { type, props } = element;
      switch (type) {
        case "Divider":
          return nodes;
        case "Icon": {
          if (props.label) nodes.push({ role: "text", label: String(props.label), group, x, y, width, height });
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
          nodes.push(node);
          return nodes;
        }
        case "Input": {
          const node: A11yNode = { role: "input", label: props.label || props.placeholder || "", value: props.value ?? "", x, y, width, height };
          if (group) node.group = group;
          if (props.disabled) node.disabled = true;
          if (this.attention.focused === element) node.focused = true;
          nodes.push(node);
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
          const node: A11yNode = { role: "canvas", label: props.label || "Canvas", x, y, width, height };
          if (group) node.group = group;
          if (props.disabled) node.disabled = true;
          nodes.push(node);
          return nodes;
        }
      }
    }
    const { inside: blocks, ordered } = this.contentOf(block);
    if (!blocks) return nodes;
    const nextGroup = element?.props.label || group;
    const start = ordered && blocks.length > 32 ? firstVisible(blocks, y, top) : 0;
    for (let i = start; i < blocks.length; i++) {
      const placed = blocks[i]!;
      if (ordered && y + placed.y >= bottom) break;
      this.a11y(placed.block, x + placed.x, y + placed.y, top, bottom, nodes, nextGroup);
    }
    return nodes;
  }

  private control(block: Block, element: Element): Shape[] {
    switch (element.type) {
      case "Press": {
        const box = this.button(element, this.ownWidth(block), block.height).box;
        return box ? [box] : [];
      }
      case "Choice":
        return this.choice(block, element);
      case "Input":
        return this.input(block, element);
      default:
        return [];
    }
  }

  /** A button is only as wide as its text, also where there is more room. Measured when it shows. */
  private ownWidth({ element, width }: Block): number {
    return element?.type === "Press" && buttonText(element) !== undefined ? Math.min(width, this.naturalWidth(element)) : width;
  }

  private naturalWidth(element: Element): number {
    let width = this.naturalWidths.get(element);
    if (width === undefined) this.naturalWidths.set(element, (width = this.measure(element)));
    return width;
  }

  private gapPx(gap: "none" | Space | undefined): number {
    return gap === "none" ? 0 : this.look.space[(gap ?? "sm") as Space];
  }

  private indentPx(indent: "sm" | "md" | undefined): number {
    return indent === "sm" ? 16 : indent === "md" ? 28 : 0;
  }

  private pressPadding({ props }: Element): { x: number; y: number } {
    const isIconOnly = props.children.length === 1 && props.children[0]!.type === "Icon";
    if (isIconOnly && props.radius === "full") {
      const p = props.compact ? 6 : 8;
      return { x: p, y: p };
    }
    if (isIconOnly && props.compact) return { x: 5, y: 5 };
    return props.compact ? { x: 8, y: 4 } : { x: CONTROL_PADDING_X, y: CONTROL_PADDING_Y };
  }

  private measure(element: Element): number {
    const { type, props } = element;
    switch (type) {
      case "text":
        return this.wholeWidth(props.value, this.look.textSize.md, false);
      case "Text":
        return this.wholeWidth(textOf(element), this.look.textSize[(props.size ?? "md") as keyof Look["textSize"]], props.role === "heading");
      case "Divider":
        return 0;
      case "Icon":
        return props.size ?? 16;
      case "Input":
        return INPUT_WIDTH;
      case "Canvas":
        return props.width;
      case "Choice":
        return optionsOf(element).reduce((sum, { label }) => sum + this.labelWidth(label), 0);
      case "Press": {
        const pad = this.pressPadding(element);
        const label = buttonText(element);
        return label === undefined ? this.widest(props.children) + 2 * pad.x : this.wholeWidth(label, this.look.textSize.md, false) + 2 * pad.x;
      }
      case "Surface": {
        const pad = this.surfacePadding(props.padding);
        return this.widest(props.children) + 2 * pad.x;
      }
      default: {
        const indent = this.indentPx(props.indent);
        if (props.direction !== "row") return this.widest(props.children) + indent;
        const gap = this.gapPx(props.gap);
        return props.children.reduce((sum: number, child: Element) => sum + this.naturalWidth(child) + gap, -gap) + indent;
      }
    }
  }

  private widest(elements: Element[]): number {
    if (elements.length <= MEASURED_ITEMS) return Math.max(0, ...elements.map((element) => this.naturalWidth(element)));
    const widths = elements.map((element) => ({ element, estimate: this.estimate(element).width })).sort((a, b) => (a.estimate === b.estimate ? 0 : b.estimate - a.estimate));
    let widest = 0;
    for (const [index, { element, estimate }] of widths.entries()) {
      if (estimate <= widest) break;
      if (index >= MEASURED_ITEMS && estimate < Infinity) return estimate;
      widest = Math.max(widest, this.naturalWidth(element));
    }
    return widest;
  }
  /** The room for a text in whole pixels, so that the edges of what comes after it are sharp. */
  private wholeWidth = (text: string, size: number, bold: boolean) => Math.ceil(this.metrics.width(text, size, bold));
  private labelWidth = (label: string) => this.wholeWidth(label, this.look.textSize.md, false) + 2 * CONTROL_PADDING_X;
  private controlHeight = () => lineHeight(this.look.textSize.md) + 2 * CONTROL_PADDING_Y;

  private place(element: Element, room: number, ink = this.look.color.text, minHeight = 0): Block {
    // Its positions are in pixels, so it doesn't get wider like other elements.
    const width = element.type === "Canvas" ? Math.min(room, element.props.width) : room;
    const mh = element.props?.height === "fill" ? minHeight : 0;
    const known = this.blocks.get(element);
    if (known && known.width === width && known.ink === ink && (known.minHeight ?? 0) === mh) return known;
    const estimate = this.estimate(element);
    // When it surely fits and has no minHeight fill constraint, its height is known without measuring text.
    const content = mh === 0 && estimate.width <= width ? undefined : this.contents(element, width, ink, mh);
    const block: Block = { element, width, height: content?.height ?? estimate.height, ink, ...(mh > 0 && { minHeight: mh }), content };
    this.blocks.set(element, block);
    return block;
  }

  private contentOf(block: Block): Content {
    return (block.content ??= this.contents(block.element!, block.width, block.ink, block.minHeight ?? 0));
  }

  /** A width in which nothing needs another line, and the height it then has. The exact width can be a little smaller. */
  private estimate(element: Element): Size {
    let size = this.estimates.get(element);
    if (!size) this.estimates.set(element, (size = this.unwrapped(element)));
    return size;
  }

  private unwrapped(element: Element): Size {
    const { type, props } = element;
    const below = (children: Element[], gap: number, padding = { x: 0, y: 0 }): Size => {
      let [width, height] = [0, -gap];
      for (const child of children) {
        const size = this.estimate(child);
        width = Math.max(width, size.width);
        height += size.height + gap;
      }
      return { width: width + 2 * padding.x, height: Math.max(0, height) + 2 * padding.y };
    };
    switch (type) {
      case "text":
        return this.oneLine(props.value, this.look.textSize.md, false);
      case "Text":
        return this.oneLine(textOf(element), this.look.textSize[(props.size ?? "md") as keyof Look["textSize"]], props.role === "heading");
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
      case "Input":
        return { width: INPUT_WIDTH, height: this.controlHeight() };
      case "Canvas":
        return { width: props.width, height: props.height };
      case "Choice":
        return {
          width: optionsOf(element).reduce((sum, { label }) => sum + this.oneLine(label, this.look.textSize.md, false).width + 2 * CONTROL_PADDING_X, 0),
          height: this.controlHeight(),
        };
      case "Surface":
        if (props.height === "fill") return { width: Infinity, height: 0 };
        return below(props.children, this.look.space.sm, this.surfacePadding(props.padding));
      default: {
        if (props.height === "fill" || props.indent || props.guide) return { width: Infinity, height: 0 };
        const gap = this.gapPx(props.gap);
        if (props.direction !== "row") return below(props.children, gapOf(gap, props.divided));
        if (props.children.some((child: Element) => child.props?.width === "fill" || child.props?.width === "sidebar")) {
          return { width: Infinity, height: 0 };
        }
        const sizes: Size[] = props.children.map((child: Element) => this.estimate(child));
        return { width: sizes.reduce((sum, { width }) => sum + width + gap, 0), height: this.sideBySide(props.children, sizes).height };
      }
    }
  }

  /** Adds up the characters, because measuring each text that doesn't show takes most of the time of a long list. */
  private oneLine(text: string, size: number, bold: boolean): Size {
    const font = bold ? -size : size;
    let widths = this.characters.get(font);
    if (!widths) this.characters.set(font, (widths = []));
    let width = 0;
    for (let index = 0; index < text.length; index++) {
      const code = text.charCodeAt(index);
      if (!isSimple(code)) return { width: Infinity, height: 0 };
      width += widths[code] ??= this.metrics.width(text[index]!, size, bold);
    }
    return { width: Math.ceil(width * KERNING), height: lineHeight(size) };
  }

  private contents(element: Element, width: number, ink: number, minHeight = 0): Content {
    const { type, props } = element;
    const below = (
      children: Element[],
      inner: number,
      gap: number,
      x = 0,
      y = 0,
      inherited = ink,
      isDivided = false,
      align?: "start" | "center" | "end",
      endCount = 0,
      targetMinHeight = 0,
    ) => {
      const between = gapOf(gap, isDivided);
      let cursor = y;
      const inside = new Array<Placed>(children.length);
      const customAlign = align === "center" || align === "end";
      const singleFill = children.length === 1 && targetMinHeight > 0 && children[0]!.props?.height === "fill" ? targetMinHeight : 0;
      for (let index = 0; index < children.length; index++) {
        const child = children[index]!;
        const childWidth = customAlign ? Math.min(inner, this.naturalWidth(child)) : inner;
        const block = this.place(child, childWidth, inherited, index === 0 ? singleFill : 0);
        const cx = align === "center" ? x + Math.round((inner - block.width) / 2) : align === "end" ? x + (inner - block.width) : x;
        const line = isDivided && index > 0 ? cursor - gap - LINE : undefined;
        inside[index] = { block, x: cx, y: cursor, line };
        cursor += block.height + between;
      }
      const used = Math.max(0, cursor - between - y);
      const height = Math.max(used, targetMinHeight);
      const free = height - used;
      if (free > 0 && endCount > 0 && endCount <= inside.length) {
        for (let i = inside.length - endCount; i < inside.length; i++) {
          inside[i] = { ...inside[i]!, y: inside[i]!.y + free };
        }
      }
      return { inside, height, ordered: true as const };
    };
    switch (type) {
      case "Divider":
        return { height: LINE, shapes: [{ x: 0, y: 0, width, height: LINE, color: this.look.color.border }] };
      case "Icon": {
        const s = props.size ?? 16;
        return { height: s, shapes: iconShapes(props.name, s, props.color, ink, this.look) };
      }
      case "text":
        return this.text(props.value, width, this.look.textSize.md, false, ink);
      case "Text": {
        const name = props.color as ("text" | "muted" | Signal) | undefined;
        const own =
          name === undefined
            ? ink
            : name === "text" || name === "muted"
              ? this.look.color[name]
              : this.look.tint[name].ink;
        return this.text(textOf(element), width, this.look.textSize[(props.size ?? "md") as keyof Look["textSize"]], props.role === "heading", own);
      }
      case "Press": {
        const pad = this.pressPadding(element);
        const label = buttonText(element);
        const content: Element[] = label === undefined ? props.children : [{ type: "text", props: { value: label } }];
        const own = this.button(element, 0, 0).ink;
        const { inside, height } = below(content, width - 2 * pad.x, this.look.space.xs, pad.x, pad.y, own);
        return { inside, height: height + 2 * pad.y };
      }
      case "Input":
        return { height: this.controlHeight() };
      case "Canvas":
        return { height: props.height, shapes: this.canvas(element, width) };
      case "Choice":
        return this.options(element, width);
      case "Surface": {
        const pad = this.surfacePadding(props.padding);
        const [fill, defaultBorder, surfaceInk] = this.boxColors(props.color);
        const border =
          props.border === "none" ? undefined : props.border === "strong" ? this.look.color.borderStrong : defaultBorder;
        const innerMinH = minHeight > 0 ? Math.max(0, minHeight - 2 * pad.y) : 0;
        const { inside, height: inner } = below(props.children, width - 2 * pad.x, this.look.space.sm, pad.x, pad.y, surfaceInk, false, undefined, 0, innerMinH);
        const height = Math.max(inner + 2 * pad.y, minHeight);
        const corner = props.radius === "none" ? 0 : this.look.radius[(props.radius ?? "md") as RadiusName];
        const radius = corner > 0 ? Math.min(corner, Math.floor(height / 2)) : 0;
        return {
          height,
          inside,
          shapes: [{ x: 0, y: 0, width, height, color: fill, ...(border !== undefined && { border }), ...(radius > 0 && { radius }) }],
        };
      }
      default: {
        const gap = this.gapPx(props.gap);
        if (props.direction === "row") {
          return this.row(props.children, width, gap, ink, props.spread, props.endCount, props.align, props.divided, minHeight);
        }
        const indent = this.indentPx(props.indent);
        const res = below(props.children, Math.max(0, width - indent), gap, indent, 0, ink, props.divided, props.align, props.endCount ?? 0, minHeight);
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
  ): Content {
    const hasFlex = children.some((child) => child.props?.width === "fill" || child.props?.width === "sidebar");
    if (hasFlex && children.length > 0) {
      let fixed = 0;
      let fills = 0;
      const widths = children.map((child) => {
        const role = child.props?.width as "sidebar" | "fill" | undefined;
        if (role === "fill") {
          fills++;
          return -1;
        }
        const w = role === "sidebar" ? Math.min(width, this.look.layout.sidebar) : Math.min(width, this.naturalWidth(child));
        fixed += w;
        return w;
      });
      const dividerGap = isDivided ? LINE : 0;
      const totalGap = (gap + dividerGap) * Math.max(0, children.length - 1);
      const remaining = Math.max(0, width - fixed - totalGap);
      const eachFill = fills > 0 ? Math.max(120, Math.floor(remaining / fills)) : 0;
      let fillLeft = remaining - eachFill * fills;
      let cursor = 0;
      const line: Placed[] = [];
      const dividerXs: number[] = [];
      for (let i = 0; i < children.length; i++) {
        if (isDivided && i > 0) {
          dividerXs.push(cursor);
          cursor += LINE;
        }
        const child = children[i]!;
        let w = widths[i]!;
        if (w < 0) {
          w = eachFill + (fillLeft > 0 ? 1 : 0);
          if (fillLeft > 0) fillLeft--;
        }
        const block = this.place(child, w, ink, minHeight);
        line.push({ block, x: cursor, y: 0 });
        cursor += w + gap;
      }
      const { height: naturalH, tops } = this.sideBySide(
        line.map(({ block }) => block.element!),
        line.map(({ block }) => block),
        align ?? "start",
      );
      const height = Math.max(naturalH, minHeight);
      const shapes: Shape[] | undefined =
        dividerXs.length > 0 ? dividerXs.map((dx) => ({ x: dx, y: 0, width: LINE, height, color: this.look.color.border })) : undefined;
      return {
        inside: line.map((placed, index) => ({ ...placed, y: tops[index]! })),
        height,
        ...(shapes && { shapes }),
      };
    }

    const lines: Placed[][] = [];
    let x = Infinity;
    for (const child of children) {
      const own = Math.min(width, this.naturalWidth(child));
      if (x + own > width + 0.5) {
        lines.push([]);
        x = 0;
      }
      lines.at(-1)!.push({ block: this.place(child, own, ink), x, y: 0 });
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
      const { height, tops } = this.sideBySide(line.map(({ block }) => block.element!), line.map(({ block }) => block), align);
      const top = y;
      y += height + gap;
      return line.map((placed, index) => ({ ...placed, y: top + tops[index]! }));
    });
    return { inside, height: Math.max(0, y - gap) };
  }

  /** Where things on one line go. Single lines of text stand on the same line, whatever their size, unless `align` overrides it. */
  private sideBySide(elements: Element[], sizes: Pick<Size, "height">[], align?: "start" | "center" | "end"): { height: number; tops: number[] } {
    if (align) {
      let height = 0;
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
      const line = lineHeight(size);
      return height === line ? this.baselineIn(line, size, props.role === "heading") : undefined;
    }
    const isControl = type === "Input" || type === "Choice" || (type === "Press" && buttonText({ type, props }) !== undefined);
    return isControl && height === this.controlHeight() ? this.baselineIn(height, this.look.textSize.md, false) : undefined;
  }

  private baselineIn(height: number, size: number, bold: boolean): number {
    const key = (height * 100 + size) * (bold ? -1 : 1);
    let baseline = this.baselines.get(key);
    if (baseline === undefined) this.baselines.set(key, (baseline = Math.round((height - this.metrics.height(size, bold)) / 2) + this.metrics.ascent(size, bold)));
    return baseline;
  }

  private text(text: string, width: number, size: number, bold: boolean, fill: number): { shapes: Shape[]; height: number } {
    const height = lineHeight(size);
    const own = this.metrics.height(size, bold);
    const lines = this.wrap(text, width, size, bold);
    return {
      height: lines.length * height,
      shapes: lines.map((line, index) => ({
        x: 0,
        // On a whole pixel, like the line that the letters stand on.
        y: index * height + Math.round((height - own) / 2),
        width: this.metrics.width(line, size, bold),
        height: own,
        text: line,
        size,
        bold,
        color: fill,
      })),
    };
  }

  private wrap(text: string, width: number, size: number, bold: boolean): string[] {
    const fits = (line: string) => this.metrics.width(line, size, bold) <= width + 0.5;
    return text.split("\n").flatMap((paragraph) => {
      if (fits(paragraph)) return [paragraph];
      const lines: string[] = [];
      let line = "";
      for (const word of paragraph.split(" ")) {
        const longer = line ? `${line} ${word}` : word;
        if (line && !fits(longer)) {
          lines.push(line);
          line = word;
        } else line = longer;
      }
      return [...lines, line];
    });
  }

  private surfacePadding(size: "none" | "xs" | "sm" | "md" = "md"): { x: number; y: number } {
    if (size === "none") return { x: 0, y: 0 };
    if (size === "xs") return { x: 7, y: 2 };
    if (size === "sm") return { x: 10, y: 8 };
    return { x: this.look.space.md, y: this.look.space.md };
  }

  private boxColors(name: SurfaceTone | Signal | "control" | "contrast" = "surface"): [fill: number, border: number | undefined, ink: number] {
    const { color, tint } = this.look;
    if (name === "surface") return [color.surface, color.border, color.text];
    if (name === "surfaceLow") return [color.surfaceLow, color.border, color.text];
    if (name === "surfaceHigh") return [color.surfaceHigh, color.borderStrong, color.text];
    if (name === "control") return [color.control, undefined, color.text];
    if (name === "contrast") return [color.contrast, undefined, color.onContrast];
    return [tint[name].fill, tint[name].border, tint[name].ink];
  }

  private button(element: Element, width: number, height: number): { box: Box | undefined; ink: number } {
    const { props } = element;
    const { color, tint, radius } = this.look;
    const signal: Signal | undefined = props.color;
    const variant: "default" | "ghost" | "solid" | "outline" = props.variant ?? "default";
    const isGhost = variant === "ghost";
    const isSolid = variant === "solid";
    const isOutline = variant === "outline";
    const isMain = (signal === "accent" && !isGhost && !isOutline && !props.selected && !props.disabled) || (isSolid && !props.disabled);

    let [fill, border, ink]: [number | undefined, number | undefined, number] = isGhost
      ? [undefined, undefined, signal ? tint[signal].ink : color.text]
      : isOutline
        ? [color.surface, color.borderStrong, signal ? tint[signal].ink : color.text]
        : [color.control, undefined, color.text];

    if (props.selected) {
      if (isGhost) {
        [fill, border, ink] = signal ? [tint[signal].fill, undefined, tint[signal].ink] : [color.control, undefined, color.text];
      } else {
        [fill, border, ink] = [tint[signal ?? "accent"].fill, tint[signal ?? "accent"].border, tint[signal ?? "accent"].ink];
      }
    } else if (isSolid && !props.disabled) {
      [fill, border, ink] = signal ? [color[signal], undefined, color.onAccent] : [color.contrast, undefined, color.onContrast];
    } else if (isSolid && props.disabled) {
      [fill, border, ink] = [mix(color.surface, color.contrast, 0.48), undefined, color.onContrast];
    } else if (isMain) {
      [fill, ink] = [color.accent, color.onAccent];
    } else if (signal && !props.disabled && !isGhost && !isOutline) {
      [fill, border, ink] = [tint[signal].fill, tint[signal].border, tint[signal].ink];
    } else if (!isGhost && !isOutline && buttonText(element) === undefined) {
      [fill, border] = [color.surface, color.border];
    }

    const isRinged = this.attention.focused === element && this.attention.ring && !props.disabled;
    if (isRinged) border = isMain ? color.text : color.focusRing;
    if (this.attention.pressed === element && !props.disabled) {
      fill = fill !== undefined ? mix(fill, color.text, PRESSED) : color.control;
    } else if (this.attention.hovered === element && !props.disabled) {
      if (fill === undefined) fill = mix(color.surface, color.control, 0.72);
      else if (isSolid || isMain) fill = mix(fill, color.surface, 0.12);
      else fill = mix(fill, color.text, HOVERED);
    }
    if (props.disabled && !isSolid) ink = mix(fill ?? color.surface, ink, DISABLED);
    if (fill === undefined && border === undefined) return { box: undefined, ink };
    const corner = radius[(props.radius ?? "sm") as RadiusName];
    const r = height > 0 ? Math.min(corner, Math.floor(height / 2)) : corner;
    return {
      box: { x: 0, y: 0, width, height, color: fill ?? color.surface, radius: r, ...(border !== undefined && { border, borderWidth: isRinged ? 2 : 1 }) },
      ink,
    };
  }

  private options(element: Element, width: number): Content {
    const height = this.controlHeight();
    let [x, y] = [0, 0];
    const options = optionsOf(element).map((option) => {
      const own = Math.min(width, this.labelWidth(option.label));
      if (x > 0 && x + own > width + 0.5) [x, y] = [0, y + height];
      const placed = { ...option, x, y, width: own };
      x += own;
      return placed;
    });
    return { height: y + height, options };
  }

  private choice(block: Block, element: Element): Shape[] {
    const { props } = element;
    const { color, radius } = this.look;
    const height = this.controlHeight();
    const options = this.contentOf(block).options!;
    const isRinged = this.attention.focused === element && this.attention.ring && !props.disabled;
    const track: Box = { x: 0, y: 0, width: Math.max(0, ...options.map(({ x, width }) => x + width)), height: block.height, color: color.control, radius: radius.sm };
    return [
      track,
      ...options.flatMap(({ value, label, x, y, width }) => {
        const isSelected = value === props.value;
        const fill = isSelected ? color.raised : color.control;
        const ink = isSelected ? color.text : color.muted;
        const text = this.controlText(label, x + CONTROL_PADDING_X, y, props.disabled ? mix(fill, ink, DISABLED) : ink, { x, y, width, height });
        if (!isSelected) return [text];
        const box: Box = { x: x + INSET, y: y + INSET, width: width - 2 * INSET, height: height - 2 * INSET, color: fill, radius: radius.sm - INSET };
        return [isRinged ? { ...box, border: color.focusRing, borderWidth: 2 } : box, text];
      }),
    ];
  }

  private widthBefore = (element: Element, index: number) => this.metrics.widthBefore(element.props.value, index, this.look.textSize.md, false);

  /**
   * Where the text of an input starts. Text that is longer than the input only moves when the caret would go out of view.
   * Otherwise it would move away under the mouse of someone who clicks or selects.
   */
  private textX(element: Element, width: number): number {
    const caret = this.caretIn(element);
    if (caret === undefined) return CONTROL_PADDING_X;
    const { attention } = this;
    const room = width - 2 * CONTROL_PADDING_X;
    const at = this.widthBefore(element, caret);
    if (attention.typing === element) return CONTROL_PADDING_X - Math.ceil(Math.max(0, at - room));
    const end = Math.ceil(Math.max(0, this.widthBefore(element, element.props.value.length) - room));
    const offset = Math.min(attention.offset ?? 0, Math.floor(at), end);
    attention.offset = Math.max(offset, Math.ceil(at - room), 0);
    return CONTROL_PADDING_X - attention.offset;
  }

  private caretIn(element: Element): number | undefined {
    if (element.props.disabled) return undefined;
    if (this.attention.typing === element) return element.props.value.length;
    return this.attention.focused === element ? this.attention.caret : undefined;
  }

  private input({ width, height }: Block, element: Element): Shape[] {
    const { props } = element;
    const { color, radius } = this.look;
    const focused = this.attention.focused === element && !props.disabled;
    const isPlain = props.variant === "plain";
    const fill = props.disabled ? color.background : color.surface;
    const ink = props.disabled ? mix(fill, color.text, DISABLED) : color.text;
    const at = (index: number) => this.widthBefore(element, index);
    const textX = this.textX(element, width);
    const clip = { x: CONTROL_PADDING_X - 1, y: 0, width: width - 2 * CONTROL_PADDING_X + 2, height };
    const shapes: Shape[] = isPlain
      ? []
      : [{ x: 0, y: 0, width, height, color: fill, border: focused ? color.focusRing : color.borderStrong, borderWidth: focused ? 2 : 1, radius: radius.sm }];
    const typing = this.attention.typing === element;
    const caret = this.caretIn(element);
    // As high as the letters can be, like the text in it.
    const line = Math.round(this.metrics.height(this.look.textSize.md, false));
    const top = Math.round((height - line) / 2);
    let selected = false;
    if (focused && !typing) {
      const [from, to] = [this.attention.anchor, this.attention.caret].map(at).sort((a, b) => a - b) as [number, number];
      if (to > from) {
        selected = true;
        const left = Math.max(clip.x, textX + from);
        const right = Math.min(clip.x + clip.width, textX + to);
        shapes.push({ x: left, y: top, width: right - left, height: line, color: color.selection });
      }
    }
    // The label is the placeholder, because every input has one.
    shapes.push(props.value ? this.controlText(props.value, textX, 0, ink, clip) : this.controlText(props.label, CONTROL_PADDING_X, 0, props.disabled ? mix(fill, color.muted, DISABLED) : color.muted, clip));
    // Between two letters, not on the second one. Selected text shows where typing goes without it.
    if (caret !== undefined && !selected) {
      shapes.push({ x: textX + at(caret) - CARET_WIDTH / 2, y: top, width: CARET_WIDTH, height: line, color: typing ? color.agent : color.accent });
    }
    return shapes;
  }

  /** Someone who draws adds to one shape at a time, so the others are kept. */
  private readonly drawings = new WeakMap<Drawing, Shape>();

  private canvas({ props }: Element, width: number): Shape[] {
    const clip = { x: 1, y: 1, width: width - 2, height: props.height - 2 };
    const box: Shape = { x: 0, y: 0, width, height: props.height, color: this.look.color.surface, border: this.look.color.border, radius: this.look.radius.sm };
    const shapes: Shape[] = [box];
    for (const drawing of props.shapes as readonly Drawing[]) {
      if (isPackedBatch(drawing)) {
        if (drawing.count > 0) {
          const shm = drawing.shmRef();
          shapes.push({
            x: 0,
            y: 0,
            width,
            height: props.height,
            batch: drawing.kind,
            ...(shm ? { shm } : { data: drawing.bytes() }),
            count: drawing.count,
            palette: this.palette,
            clip,
          });
        }
        continue;
      }
      if ("points" in drawing && drawing.points.length < 2) continue;
      let shape = this.drawings.get(drawing);
      if (!shape) this.drawings.set(drawing, (shape = this.drawing(drawing)));
      shapes.push({ ...shape, clip });
    }
    return shapes;
  }

  private drawing(drawing: Exclude<Drawing, Rects | Circles | Lines>): Shape {
    const ink = (name: Ink) => this.look.color[name];
    if ("text" in drawing) {
      const { x, y, text, size: name = "md" } = drawing;
      const size = this.look.textSize[name];
      return { x, y, text, size, bold: false, color: ink(drawing.color ?? "text"), width: this.metrics.width(text, size, false), height: this.metrics.height(size, false) };
    }
    const { stroke = 2, fill } = drawing;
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
      color: ink(drawing.color ?? "text"),
      ...(fill && { fill: ink(fill) }),
    };
  }

  /** One line, in the middle of a control. */
  private controlText(text: string, x: number, y: number, ink: number, clip: Area): Shape {
    const height = this.metrics.height(this.look.textSize.md, false);
    const width = this.metrics.width(text, this.look.textSize.md, false);
    return { x, y: y + Math.round((this.controlHeight() - height) / 2), width, height, text, size: this.look.textSize.md, bold: false, color: ink, clip };
  }
}
