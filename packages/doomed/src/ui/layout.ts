// Turns the elements of a screen into shapes with positions.
import type { TextMetrics } from "../text";
import type { Area, Box, Shape } from "../window";
import type { Element, Space } from "./feature";
import { optionsOf, textOf } from "./screen";
import { color, radius, space, textSize } from "./tokens";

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
  /** The selected part of the focused `Input`. `caret` is the end that moves. */
  anchor: number;
  caret: number;
}

/** An element with a size. It doesn't know where it is, so it stays the same when only something else changes. */
export interface Block {
  element?: Element;
  width: number;
  height: number;
  /** The color of text that doesn't have its own. */
  ink: number;
  /** What it always shows, from its own top left. How a control looks also depends on what the person is doing. */
  shapes: Shape[];
  inside: Placed[];
  /** Where the options of a `Choice` are. */
  options?: { value: string; label: string; x: number; y: number; width: number }[];
}
interface Placed {
  block: Block;
  x: number;
  y: number;
}

const LINE_HEIGHT = 1.45;
const CONTROL_PADDING_X = 13;
const CONTROL_PADDING_Y = 7;
const INPUT_WIDTH = 220;
const DISABLED = 0.45;

const mix = (from: number, to: number, amount: number) =>
  [16, 8, 0].reduce((result, shift) => {
    const [a, b] = [(from >> shift) & 0xff, (to >> shift) & 0xff];
    return result | (Math.round(a + (b - a) * amount) << shift);
  }, 0);

const moved = <T extends { x: number; y: number }>(item: T, x: number, y: number): T => ({ ...item, x: item.x + x, y: item.y + y });
const movedShape = (shape: Shape, x: number, y: number): Shape =>
  "text" in shape && shape.clip ? { ...moved(shape, x, y), clip: moved(shape.clip, x, y) } : moved(shape, x, y);

/** Puts one block below the other. */
function column(blocks: Block[], gap: number, x = 0, top = 0): { inside: Placed[]; height: number } {
  let y = top;
  const inside = blocks.map((block) => {
    const placed = { block, x, y };
    y += block.height + gap;
    return placed;
  });
  return { inside, height: Math.max(0, y - gap - top) };
}

export class Layout {
  /** An element that didn't change is the same object, and keeps its block. */
  private readonly blocks = new WeakMap<Element, Block>();
  private readonly naturalWidths = new WeakMap<Element, number>();

  constructor(
    private readonly metrics: TextMetrics,
    private readonly attention: Attention,
  ) {}

  /** Lays out a whole screen below each other. */
  screen(elements: Element[], width: number): Block {
    return { width, ink: color.text, shapes: [], ...column(elements.map((element) => this.place(element, width)), space.sm) };
  }

  /** The shapes of a block at a position, but only the parts that are between the top of the window and `bottom`. */
  draw(block: Block, x: number, y: number, bottom: number, shapes: Shape[] = []): Shape[] {
    if (y >= bottom || y + block.height <= 0) return shapes;
    const add = (shape: Shape) => {
      const at = movedShape(shape, x, y);
      if (at.y < bottom && at.y + ("text" in at ? at.size * 2 : at.height) > 0) shapes.push(at);
    };
    block.shapes.forEach(add);
    if (block.element) this.control(block, block.element).forEach(add);
    for (const inside of block.inside) this.draw(inside.block, x + inside.x, y + inside.y, bottom, shapes);
    return shapes;
  }

  /** Everything that can be used in a block at a position, in the order in which it is shown. */
  targets(block: Block, x: number, y: number, inArea = (_y: number, _height: number) => true, targets: Target[] = []): Target[] {
    if (!inArea(y, block.height)) return targets;
    const { element, width, height } = block;
    if (block.options) {
      const own = this.controlHeight();
      for (const option of block.options) targets.push({ element: element!, option: option.value, x: x + option.x, y: y + option.y, width: option.width, height: own });
    } else if (element?.type === "Press") targets.push({ element, x, y, width, height });
    else if (element?.type === "Input") targets.push({ element, x, y, width, height, textX: x + this.textX(element, width) });
    else for (const inside of block.inside) this.targets(inside.block, x + inside.x, y + inside.y, inArea, targets);
    return targets;
  }

  private control(block: Block, element: Element): Shape[] {
    switch (element.type) {
      case "Press":
        return [this.controlBox(element, block.width, block.height, Boolean(element.props.selected)).box];
      case "Choice":
        return this.choice(block, element);
      case "Input":
        return this.input(block, element);
      default:
        return [];
    }
  }

  private naturalWidth(element: Element): number {
    let width = this.naturalWidths.get(element);
    if (width === undefined) this.naturalWidths.set(element, (width = this.measure(element)));
    return width;
  }

  private measure(element: Element): number {
    const { type, props } = element;
    switch (type) {
      case "text":
        return this.metrics.width(props.value, textSize.md, false);
      case "Text":
        return this.metrics.width(textOf(element), textSize[(props.size ?? "md") as keyof typeof textSize], props.role === "heading");
      case "Input":
        return INPUT_WIDTH;
      case "Choice":
        return optionsOf(element).reduce((sum, { label }) => sum + this.labelWidth(label) + space.xs, -space.xs);
      case "Press":
        return props.children.length > 0 ? this.widest(props.children) + 2 * CONTROL_PADDING_X : this.labelWidth(props.label);
      case "Surface":
        return this.widest(props.children) + 2 * space.md;
      default: {
        if (props.direction !== "row") return this.widest(props.children);
        const gap = space[(props.gap ?? "sm") as Space];
        return props.children.reduce((sum: number, child: Element) => sum + this.naturalWidth(child) + gap, -gap);
      }
    }
  }

  private widest = (elements: Element[]) => Math.max(0, ...elements.map((element) => this.naturalWidth(element)));
  private labelWidth = (label: string) => this.metrics.width(label, textSize.md, false) + 2 * CONTROL_PADDING_X;
  private controlHeight = () => Math.round(textSize.md * LINE_HEIGHT) + 2 * CONTROL_PADDING_Y;

  private place(element: Element, width: number, ink = color.text): Block {
    const known = this.blocks.get(element);
    if (known && known.width === width && known.ink === ink) return known;
    const block: Block = { element, width, ink, shapes: [], inside: [], ...this.contents(element, width, ink) };
    this.blocks.set(element, block);
    return block;
  }

  private contents(element: Element, width: number, ink: number): Partial<Block> & { height: number } {
    const { type, props } = element;
    const below = (children: Element[], inner: number, gap: number, x = 0, y = 0, inherited = ink) =>
      column(children.map((child) => this.place(child, inner, inherited)), gap, x, y);
    switch (type) {
      case "text":
        return this.text(props.value, width, textSize.md, false, ink);
      case "Text": {
        const own = props.color ? color[props.color as keyof typeof color] : ink;
        return this.text(textOf(element), width, textSize[(props.size ?? "md") as keyof typeof textSize], props.role === "heading", own);
      }
      case "Press": {
        const content: Element[] = props.children.length > 0 ? props.children : [{ type: "text", props: { value: props.label } }];
        const own = this.controlBox(element, 0, 0, Boolean(props.selected)).ink;
        const { inside, height } = below(content, width - 2 * CONTROL_PADDING_X, space.xs, CONTROL_PADDING_X, CONTROL_PADDING_Y, own);
        return { inside, height: height + 2 * CONTROL_PADDING_Y };
      }
      case "Input":
        return { height: this.controlHeight() };
      case "Choice":
        return this.options(element, width);
      case "Surface": {
        const { inside, height: inner } = below(props.children, width - 2 * space.md, space.sm, space.md, space.md);
        const height = inner + 2 * space.md;
        const [fill, border] = props.color === "accent" ? [color.accentSurface, color.accentBorder] : [color.surface, color.border];
        return { height, inside, shapes: [{ x: 0, y: 0, width, height, color: fill, border, radius: radius.md }] };
      }
      default: {
        const gap = space[(props.gap ?? "sm") as Space];
        return props.direction === "row" ? this.row(props.children, width, gap, ink) : below(props.children, width, gap);
      }
    }
  }

  /** Next to each other, and on another line when there is no more room. */
  private row(children: Element[], width: number, gap: number, ink: number): { inside: Placed[]; height: number } {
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
    let y = 0;
    const inside = lines.flatMap((line) => {
      const height = Math.max(...line.map(({ block }) => block.height));
      const top = y;
      y += height + gap;
      return line.map((placed) => ({ ...placed, y: top + (height - placed.block.height) / 2 }));
    });
    return { inside, height: Math.max(0, y - gap) };
  }

  private text(text: string, width: number, size: number, bold: boolean, fill: number): { shapes: Shape[]; height: number } {
    const height = Math.round(size * LINE_HEIGHT);
    const own = this.metrics.height(size, bold);
    const lines = this.wrap(text, width, size, bold);
    return {
      height: lines.length * height,
      shapes: lines.map((line, index) => ({
        x: 0,
        y: index * height + (height - own) / 2,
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

  /** The box of something that can be used, with its state shown the same way everywhere. */
  private controlBox(element: Element, width: number, height: number, selected = false): { box: Box; ink: number } {
    const { type, props } = element;
    const shown = (value: number) => (props.disabled ? mix(value, color.background, 1 - DISABLED) : value);
    const fill = selected ? color.accent : color.surface;
    const pressed = this.attention.pressed === element && !props.disabled;
    const ringed = this.attention.focused === element && !props.disabled && (type === "Input" || (this.attention.ring && (type === "Press" || selected)));
    return {
      box: {
        x: 0,
        y: 0,
        width,
        height,
        color: shown(pressed ? mix(fill, color.text, 0.1) : fill),
        border: shown(ringed || selected ? color.accent : color.border),
        borderWidth: ringed ? 2 : 1,
        radius: radius.sm,
      },
      ink: shown(selected ? color.onAccent : color.text),
    };
  }

  private options(element: Element, width: number): Partial<Block> & { height: number } {
    const height = this.controlHeight();
    let [x, y] = [0, 0];
    const options = optionsOf(element).map((option) => {
      const own = Math.min(width, this.labelWidth(option.label));
      if (x > 0 && x + own > width + 0.5) [x, y] = [0, y + height + space.xs];
      const placed = { ...option, x, y, width: own };
      x += own + space.xs;
      return placed;
    });
    return { height: y + height, options };
  }

  private choice({ options }: Block, element: Element): Shape[] {
    const height = this.controlHeight();
    return options!.flatMap(({ value, label, x, y, width }) => {
      const { box, ink } = this.controlBox(element, width, height, value === element.props.value);
      return [{ ...box, x, y }, this.controlText(label, x + CONTROL_PADDING_X, y, ink, { x, y, width, height })];
    });
  }

  private widthBefore = (element: Element, index: number) => this.metrics.width(element.props.value.slice(0, index), textSize.md, false);

  /** Where the text of an input starts. This keeps the caret in view when the text is longer than the input. */
  private textX(element: Element, width: number): number {
    if (this.attention.focused !== element || element.props.disabled) return CONTROL_PADDING_X;
    return CONTROL_PADDING_X - Math.max(0, this.widthBefore(element, this.attention.caret) - (width - 2 * CONTROL_PADDING_X));
  }

  private input({ width, height }: Block, element: Element): Shape[] {
    const { props } = element;
    const { box, ink } = this.controlBox(element, width, height);
    const focused = this.attention.focused === element && !props.disabled;
    const at = (index: number) => this.widthBefore(element, index);
    const textX = this.textX(element, width);
    const clip = { x: CONTROL_PADDING_X - 1, y: 0, width: width - 2 * CONTROL_PADDING_X + 2, height };
    const shapes: Shape[] = [box];
    if (focused) {
      const [from, to] = [this.attention.anchor, this.attention.caret].map(at).sort((a, b) => a - b) as [number, number];
      if (to > from) {
        const left = Math.max(clip.x, textX + from);
        const right = Math.min(clip.x + clip.width, textX + to);
        shapes.push({ x: left, y: CONTROL_PADDING_Y, width: right - left, height: height - 2 * CONTROL_PADDING_Y, color: color.accentBorder });
      }
    }
    // The label is the placeholder, because every input has one.
    shapes.push(props.value ? this.controlText(props.value, textX, 0, ink, clip) : this.controlText(props.label, CONTROL_PADDING_X, 0, color.muted, clip));
    if (focused) {
      shapes.push({ x: textX + at(this.attention.caret), y: CONTROL_PADDING_Y, width: 1.5, height: height - 2 * CONTROL_PADDING_Y, color: color.accent });
    }
    return shapes;
  }

  /** One line, in the middle of a control. */
  private controlText(text: string, x: number, y: number, ink: number, clip: Area): Shape {
    const height = this.metrics.height(textSize.md, false);
    const width = this.metrics.width(text, textSize.md, false);
    return { x, y: y + (this.controlHeight() - height) / 2, width, height, text, size: textSize.md, bold: false, color: ink, clip };
  }
}
