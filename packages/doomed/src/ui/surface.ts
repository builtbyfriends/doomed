// The part of an app that a person sees and uses: draws the screen, and turns clicks and keys into what elements do.
import type { TextMetrics } from "../text";
import type { InputEvent, Shape } from "../window";
import type { Element } from "./feature";
import { Layout, type Attention, type Target } from "./layout";
import { controls, optionsOf } from "./screen";
import { page, textSize } from "./tokens";

/** What an update keeps, so that someone can go on typing. */
export interface SurfaceState {
  attention: Attention;
  scroll: number;
}

export interface SurfaceOptions {
  metrics: TextMetrics;
  width: number;
  height: number;
  state?: SurfaceState;
  render(): Element[];
  draw(shapes: Shape[]): void;
  copy(text: string): void;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
/** The positions between characters. An emoji can be several units of a string, but it's one character. */
const boundaries = (text: string) => [...[...graphemes.segment(text)].map(({ index }) => index), text.length];

const before = (text: string, index: number) => boundaries(text).findLast((at) => at < index) ?? 0;
const after = (text: string, index: number) => boundaries(text).find((at) => at > index) ?? text.length;
const wordBefore = (text: string, index: number) => /\S*\s*$/.exec(text.slice(0, index))!.index;
const wordAfter = (text: string, index: number) => index + /^\s*\S*/.exec(text.slice(index))![0].length;

export class Surface {
  private readonly attention: Attention;
  private readonly layout: Layout;
  private scroll: number;
  private width: number;
  private height: number;
  /** The height of the whole screen, also the part that doesn't fit in the window. */
  contentHeight = 0;
  private targets: Target[] = [];
  private stale = true;
  private drawing = false;
  /** The input whose text the mouse is selecting. */
  private selecting: string | undefined;

  constructor(private readonly options: SurfaceOptions) {
    this.attention = { anchor: 0, caret: 0, ...options.state?.attention, pressed: undefined };
    this.scroll = options.state?.scroll ?? 0;
    this.width = options.width;
    this.height = options.height;
    this.layout = new Layout(options.metrics, this.attention);
  }

  get state(): SurfaceState {
    return { attention: { ...this.attention }, scroll: this.scroll };
  }

  /** Draws soon. Several changes in a row are drawn once. */
  changed(): void {
    this.stale = true;
    if (this.drawing) return;
    this.drawing = true;
    queueMicrotask(() => {
      this.drawing = false;
      this.draw();
    });
  }

  draw(): void {
    const elements = this.options.render();
    this.keepAttention(elements);
    const width = this.width - 2 * page;
    const { shapes, targets, height } = this.layout.screen(elements, width);
    this.contentHeight = height + 2 * page;
    this.scroll = Math.max(0, Math.min(this.scroll, this.contentHeight - this.height));
    const [x, y] = [page, page - this.scroll];
    const shift = <T extends { x: number; y: number }>(item: T): T => ({ ...item, x: item.x + x, y: item.y + y });
    this.targets = targets.map((target) => ({ ...shift(target), textX: target.textX === undefined ? undefined : target.textX + x }));
    this.stale = false;
    this.options.draw(
      shapes
        .map((shape) => ("text" in shape && shape.clip ? { ...shift(shape), clip: shift(shape.clip) } : shift(shape)))
        // What is outside the window doesn't have to go to the other process.
        .filter((shape) => shape.y < this.height && shape.y + ("text" in shape ? shape.size * 2 : shape.height) > 0),
    );
  }

  /** The app can change or remove what someone was using. */
  private keepAttention(elements: Element[]): void {
    const { focused } = this.attention;
    if (focused === undefined) return;
    const counts = new Map<string, number>();
    const element = controls(elements).find(({ type, props }) => {
      const name = `${type} ${props.label}`;
      const count = counts.get(name) ?? 0;
      counts.set(name, count + 1);
      return `${name} ${count}` === focused;
    });
    if (!element) this.attention.focused = undefined;
    else if (element.type === "Input") {
      const { length } = element.props.value;
      this.attention.caret = Math.min(this.attention.caret, length);
      this.attention.anchor = Math.min(this.attention.anchor, length);
    }
  }

  handle(event: InputEvent): void {
    // The screen must show what earlier events did, because this one is about that.
    if (this.stale) this.draw();
    switch (event.type) {
      case "resize":
        this.width = event.width;
        this.height = event.height;
        break;
      case "scroll":
        this.scroll += event.by;
        break;
      case "down":
        this.down(event);
        break;
      case "move":
        this.dragTo(event.x);
        break;
      case "up":
        this.up(event);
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

  private targetAt({ x, y }: { x: number; y: number }): Target | undefined {
    return this.targets.find((target) => x >= target.x && x < target.x + target.width && y >= target.y && y < target.y + target.height);
  }

  private get focusedTarget(): Target | undefined {
    const target = this.targets.find(({ id }) => id === this.attention.focused);
    return target?.element.props.disabled ? undefined : target;
  }

  private focus(target: Target | undefined, ring: boolean): void {
    this.attention.focused = target?.id;
    this.attention.ring = ring;
  }

  private down(event: Extract<InputEvent, { type: "down" }>): void {
    const target = this.targetAt(event);
    if (!target || target.element.props.disabled) {
      this.focus(undefined, false);
      return;
    }
    const wasFocused = this.attention.focused === target.id;
    this.focus(target, false);
    if (target.element.type !== "Input") {
      this.attention.pressed = target.id;
      return;
    }
    const text: string = target.element.props.value;
    const index = this.indexAt(target, event.x);
    this.selecting = target.id;
    if (event.clicks === 2) this.select(wordBefore(text, after(text, index)), wordAfter(text, index));
    else if (event.clicks > 2) this.select(0, text.length);
    else this.select(event.shift && wasFocused ? this.attention.anchor : index, index);
  }

  private dragTo(x: number): void {
    const target = this.selecting === undefined ? undefined : this.focusedTarget;
    if (target?.id === this.selecting && target) this.attention.caret = this.indexAt(target, x);
  }

  private up(event: Extract<InputEvent, { type: "up" }>): void {
    const { pressed } = this.attention;
    this.attention.pressed = undefined;
    this.selecting = undefined;
    const target = this.targetAt(event);
    // Moving away before letting go is how a person changes their mind.
    if (target && target.id === pressed) this.use(target);
  }

  private use({ element: { type, props }, option }: Target): void {
    if (props.disabled) return;
    if (type === "Press") props.onPress();
    if (type === "Choice" && option !== props.value) props.onChange(option);
  }

  private select(anchor: number, caret: number): void {
    this.attention.anchor = anchor;
    this.attention.caret = caret;
  }

  /** The position in an input's text that is closest to a click. */
  private indexAt({ element, textX = 0 }: Target, x: number): number {
    const { value } = element.props;
    const distance = (index: number) => Math.abs(textX + this.options.metrics.width(value.slice(0, index), textSize.md, false) - x);
    return boundaries(value).reduce((best, index) => (distance(index) < distance(best) ? index : best), 0);
  }

  private key(event: Extract<InputEvent, { type: "key" }>): void {
    if (event.key === "Tab") return this.focusNext(event.shift ? -1 : 1);
    const target = this.focusedTarget;
    if (!target) return;
    const { type, props } = target.element;
    if (type === "Input") return this.edit(event, props);
    if (type === "Press" && (event.key === "Enter" || event.key === " ")) return this.use(target);
    if (type === "Choice" && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      const values = optionsOf(target.element).map(({ value }) => value);
      const next = values[values.indexOf(props.value) + (event.key === "ArrowLeft" ? -1 : 1)];
      if (next !== undefined) props.onChange(next);
    }
  }

  private focusNext(step: 1 | -1): void {
    // A `Choice` has several targets, but is one stop.
    const stops = this.targets.filter(({ id, element }, index) => !element.props.disabled && this.targets.findIndex((other) => other.id === id) === index);
    const current = stops.findIndex(({ id }) => id === this.attention.focused);
    const next = stops.at(current === -1 && step === -1 ? -1 : (current + step) % stops.length);
    if (!next) return;
    this.focus(next, true);
    if (next.element.type === "Input") this.select(0, next.element.props.value.length);
    if (next.y < 0) this.scroll += next.y - page;
    if (next.y + next.height > this.height) this.scroll += next.y + next.height - this.height + page;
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
    const target = this.focusedTarget;
    if (target?.element.type !== "Input") return;
    const { value, onChange } = target.element.props;
    const from = Math.min(this.attention.anchor, this.attention.caret);
    const to = Math.max(this.attention.anchor, this.attention.caret);
    if (from === to && !added) return;
    this.select(from + added.length, from + added.length);
    onChange(value.slice(0, from) + added + value.slice(to));
  }
}
