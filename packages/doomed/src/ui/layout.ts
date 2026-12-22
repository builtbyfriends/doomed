// Turns the elements of a screen into shapes with positions.
import type { TextMetrics } from "../text";
import type { Box, Shape } from "../window";
import type { Element, Space } from "./feature";
import { optionsOf, textOf } from "./screen";
import { color, radius, space, textSize } from "./tokens";

/** Somewhere to click. A `Choice` has one for each option. */
export interface Target {
  id: string;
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
  focused?: string;
  /** The focus came from the keyboard, so show where it is. */
  ring?: boolean;
  /** The mouse button is down on this target. */
  pressed?: string;
  /** The selected part of the focused `Input`. `caret` is the end that moves. */
  anchor: number;
  caret: number;
}

interface Block {
  height: number;
  shapes: Shape[];
  targets: Target[];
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

function move(block: Block, x: number, y: number): Block {
  const shift = <T extends { x: number; y: number }>(item: T): T => ({ ...item, x: item.x + x, y: item.y + y });
  return {
    height: block.height,
    shapes: block.shapes.map((shape) => ("text" in shape && shape.clip ? { ...shift(shape), clip: shift(shape.clip) } : shift(shape))),
    targets: block.targets.map((target) => ({ ...shift(target), textX: target.textX === undefined ? undefined : target.textX + x })),
  };
}

/** Puts one block below the other. */
function column(blocks: Block[], gap: number): Block {
  let y = 0;
  const placed = blocks.map((block) => {
    const at = move(block, 0, y);
    y += block.height + gap;
    return at;
  });
  return { height: Math.max(0, y - gap), shapes: placed.flatMap(({ shapes }) => shapes), targets: placed.flatMap(({ targets }) => targets) };
}

export class Layout {
  private readonly ids = new Map<string, number>();

  constructor(
    private readonly metrics: TextMetrics,
    private readonly attention: Attention,
  ) {}

  /** Lays out a whole screen below each other. */
  screen(elements: Element[], width: number): Block {
    this.ids.clear();
    return column(elements.map((element) => this.place(element, width)), space.sm);
  }

  /** The same control has the same id after a change, and after an update. */
  private idOf({ type, props }: Element): string {
    const name = `${type} ${props.label}`;
    const count = this.ids.get(name) ?? 0;
    this.ids.set(name, count + 1);
    return `${name} ${count}`;
  }

  private naturalWidth(element: Element): number {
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

  private place(element: Element, width: number, inherited = color.text): Block {
    const { type, props } = element;
    switch (type) {
      case "text":
        return this.text(props.value, width, textSize.md, false, inherited);
      case "Text": {
        const own = props.color ? color[props.color as keyof typeof color] : inherited;
        return this.text(textOf(element), width, textSize[(props.size ?? "md") as keyof typeof textSize], props.role === "heading", own);
      }
      case "Press":
        return this.press(element, width);
      case "Input":
        return this.input(element, width);
      case "Choice":
        return this.choice(element, width);
      case "Surface": {
        const inside = column(props.children.map((child: Element) => this.place(child, width - 2 * space.md, inherited)), space.sm);
        const height = inside.height + 2 * space.md;
        const [fill, border] = props.color === "accent" ? [color.accentSurface, color.accentBorder] : [color.surface, color.border];
        const { shapes, targets } = move(inside, space.md, space.md);
        return { height, shapes: [{ x: 0, y: 0, width, height, color: fill, border, radius: radius.md }, ...shapes], targets };
      }
      default: {
        const gap = space[(props.gap ?? "sm") as Space];
        if (props.direction === "row") return this.row(props.children, width, gap, inherited);
        return column(props.children.map((child: Element) => this.place(child, width, inherited)), gap);
      }
    }
  }

  /** Next to each other, and on another line when there is no more room. */
  private row(children: Element[], width: number, gap: number, inherited: number): Block {
    const lines: { x: number; block: Block }[][] = [];
    let x = Infinity;
    for (const child of children) {
      const own = Math.min(width, this.naturalWidth(child));
      if (x + own > width + 0.5) {
        lines.push([]);
        x = 0;
      }
      lines.at(-1)!.push({ x, block: this.place(child, own, inherited) });
      x += own + gap;
    }
    return column(
      lines.map((line) => {
        const height = Math.max(...line.map(({ block }) => block.height));
        const placed = line.map(({ x, block }) => move(block, x, (height - block.height) / 2));
        return { height, shapes: placed.flatMap(({ shapes }) => shapes), targets: placed.flatMap(({ targets }) => targets) };
      }),
      gap,
    );
  }

  private text(text: string, width: number, size: number, bold: boolean, fill: number): Block {
    const height = Math.round(size * LINE_HEIGHT);
    const top = (height - this.metrics.height(size, bold)) / 2;
    const lines = this.wrap(text, width, size, bold);
    return {
      height: lines.length * height,
      shapes: lines.map((line, index) => ({ x: 0, y: index * height + top, text: line, size, bold, color: fill })),
      targets: [],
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
  private controlBox(id: string, width: number, height: number, { type, props }: Element, selected = false): { box: Box; ink: number } {
    const shown = (value: number) => (props.disabled ? mix(value, color.background, 1 - DISABLED) : value);
    const fill = selected ? color.accent : color.surface;
    const pressed = this.attention.pressed === id && !props.disabled;
    const ringed = this.attention.focused === id && !props.disabled && (type === "Input" || (this.attention.ring && (type === "Press" || selected)));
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

  private press(element: Element, width: number): Block {
    const { props } = element;
    const id = this.idOf(element);
    const selected = Boolean(props.selected);
    const { ink } = this.controlBox(id, 0, 0, element, selected);
    const inner = width - 2 * CONTROL_PADDING_X;
    const content: Element[] = props.children.length > 0 ? props.children : [{ type: "text", props: { value: props.label } }];
    const inside = column(content.map((child) => this.place(child, inner, ink)), space.xs);
    const height = inside.height + 2 * CONTROL_PADDING_Y;
    return {
      height,
      shapes: [this.controlBox(id, width, height, element, selected).box, ...move(inside, CONTROL_PADDING_X, CONTROL_PADDING_Y).shapes],
      targets: [{ id, element, x: 0, y: 0, width, height }],
    };
  }

  private choice(element: Element, width: number): Block {
    const { props } = element;
    const id = this.idOf(element);
    const height = this.controlHeight();
    const shapes: Shape[] = [];
    const targets: Target[] = [];
    let [x, y] = [0, 0];
    for (const { value, label } of optionsOf(element)) {
      const own = Math.min(width, this.labelWidth(label));
      if (x > 0 && x + own > width + 0.5) [x, y] = [0, y + height + space.xs];
      const { box, ink } = this.controlBox(id, own, height, element, value === props.value);
      const target: Target = { id, element, option: value, x, y, width: own, height };
      shapes.push({ ...box, x, y }, this.controlText(label, x + CONTROL_PADDING_X, y, ink, target));
      targets.push(target);
      x += own + space.xs;
    }
    return { height: y + height, shapes, targets };
  }

  private input(element: Element, width: number): Block {
    const { props } = element;
    const id = this.idOf(element);
    const height = this.controlHeight();
    const { box, ink } = this.controlBox(id, width, height, element);
    const focused = this.attention.focused === id && !props.disabled;
    const inner = width - 2 * CONTROL_PADDING_X;
    const at = (index: number) => this.metrics.width(props.value.slice(0, index), textSize.md, false);
    // Keeps the caret in view when the text is longer than the input.
    const scroll = focused ? Math.max(0, at(this.attention.caret) - inner) : 0;
    const textX = CONTROL_PADDING_X - scroll;
    const clip = { x: CONTROL_PADDING_X - 1, y: 0, width: inner + 2, height };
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
    return { height, shapes, targets: [{ id, element, x: 0, y: 0, width, height, textX }] };
  }

  /** One line, in the middle of a control. */
  private controlText(text: string, x: number, y: number, ink: number, { x: clipX, y: clipY, width, height }: Omit<Target, "id" | "element">): Shape {
    const top = (this.controlHeight() - this.metrics.height(textSize.md, false)) / 2;
    return { x, y: y + top, text, size: textSize.md, bold: false, color: ink, clip: { x: clipX, y: clipY, width, height } };
  }
}
