// The part of an app that a person sees and uses: draws the screen, and turns clicks and keys into what elements do.
import type { TextMetrics } from "../text";
import type { InputEvent, Page, Shape, Size } from "../window";
import type { Element } from "./feature";
import { Layout, type Attention, type Block, type Target } from "./layout";
import { controls, findControl, optionsOf } from "./screen";
import { page, textSize } from "./tokens";

/** Finds a control again after a change or an update: the `nth` one of its type with its label. */
interface Name {
  type: string;
  label: string;
  nth: number;
}

/** What an update keeps, so that someone can go on typing. */
export interface SurfaceState {
  attention: Pick<Attention, "ring" | "anchor" | "caret"> & { focused?: Name };
  scroll: number;
}

export interface SurfaceOptions {
  metrics: TextMetrics;
  width: number;
  height: number;
  state?: SurfaceState;
  render(): Element[];
  draw(shapes: Shape[], page: Page): void;
  copy(text: string): void;
}

/** How many windows full of rows the window gets above and below what it shows, to scroll without this process. */
const EXTRA = 1;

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
  /** The window decides this, except when something here has to show. */
  private scroll: number;
  private jump = false;
  private width: number;
  private height: number;
  /** The height of the whole screen, also the part that doesn't fit in the window. */
  contentHeight = 0;
  private elements: Element[] = [];
  private block: Block | undefined;
  /** The elements that `block` is made of. */
  private laidOut: Element[] | undefined;
  private shown: { shapes: Shape[]; page: Page } | undefined;
  private names: { focused?: Name; pressed?: Name };
  private stale = true;
  private drawing = false;
  /** The mouse is selecting text in the input that has the focus. */
  private selecting = false;

  constructor(private readonly options: SurfaceOptions) {
    const { focused, ...attention } = options.state?.attention ?? { anchor: 0, caret: 0 };
    this.attention = attention;
    this.names = { focused };
    this.scroll = options.state?.scroll ?? 0;
    this.width = options.width;
    this.height = options.height;
    this.layout = new Layout(options.metrics, this.attention);
  }

  get state(): SurfaceState {
    const { ring, anchor, caret } = this.attention;
    return { attention: { ring, anchor, caret, focused: this.names.focused }, scroll: this.scroll };
  }

  get size(): Size {
    return { width: this.width, height: this.height };
  }

  /** Where the screen starts in the window, which only shows it at whole pixels. */
  private get top(): number {
    return page - Math.round(this.scroll * 2) / 2;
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
    if (elements !== this.elements) {
      this.elements = elements;
      this.keepAttention();
    }
    const width = this.width - 2 * page;
    if (this.block?.width !== width || this.laidOut !== elements) this.block = this.layout.screen(elements, width);
    this.laidOut = elements;
    this.contentHeight = this.block.height + 2 * page;
    this.scroll = Math.max(0, Math.min(this.scroll, this.contentHeight - this.height));
    this.stale = false;
    const { contentHeight: height, scroll: position, jump } = this;
    const from = Math.max(0, position - EXTRA * this.height);
    const to = Math.min(height, position + (1 + EXTRA) * this.height);
    const shapes = this.layout.draw(this.block, page, page, from, to);
    this.jump = false;
    // The window has the same content already.
    const known = this.shown?.page;
    if (!jump && known?.height === height && known.from === from && known.to === to && Bun.deepEquals(shapes, this.shown!.shapes)) return;
    this.shown = { shapes, page: { height, from, to, position, jump } };
    this.options.draw(shapes, this.shown.page);
  }

  /** The app can change or remove what someone was using. */
  private keepAttention(): void {
    const { focused, pressed } = this.names;
    this.attention.pressed = this.find(pressed);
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
    switch (event.type) {
      case "resize":
        this.width = event.width;
        this.height = event.height;
        break;
      case "scroll":
        this.scrollTo(this.scroll + event.by);
        break;
      case "scrolled":
        this.scroll = event.to;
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

  private scrollTo(position: number): void {
    this.scroll = position;
    this.jump = true;
  }

  private targetAt({ x, y }: { x: number; y: number }): Target | undefined {
    const near = (top: number, height: number) => y >= top && y < top + height;
    return this.layout
      .targets(this.block!, page, this.top, (block, top) => near(top, block.height))
      .find((target) => x >= target.x && x < target.x + target.width && near(target.y, target.height));
  }

  /** The control with the focus, unless it can't be used. */
  private get focused(): Element | undefined {
    const { focused } = this.attention;
    return focused?.props.disabled ? undefined : focused;
  }

  private focus(element: Element | undefined, ring: boolean): void {
    this.attention.focused = element;
    this.names.focused = element && this.nameOf(element);
    this.attention.ring = ring;
  }

  private press(element: Element | undefined): void {
    this.attention.pressed = element;
    this.names.pressed = element && this.nameOf(element);
  }

  private down(event: Extract<InputEvent, { type: "down" }>): void {
    const target = this.targetAt(event);
    if (!target || target.element.props.disabled) {
      this.focus(undefined, false);
      return;
    }
    const { element } = target;
    // Before the focus changes, because the text can move when it does.
    const index = element.type === "Input" ? this.indexAt(target, event.x) : 0;
    const wasFocused = this.attention.focused === element;
    this.focus(element, false);
    if (element.type !== "Input") {
      this.press(element);
      return;
    }
    const text: string = element.props.value;
    this.selecting = true;
    if (event.clicks === 2) this.select(wordBefore(text, after(text, index)), wordAfter(text, index));
    else if (event.clicks > 2) this.select(0, text.length);
    else this.select(event.shift && wasFocused ? this.attention.anchor : index, index);
  }

  private dragTo(x: number): void {
    if (!this.selecting || this.focused?.type !== "Input") return;
    const target = this.locate(this.focused);
    if (target) this.attention.caret = this.indexAt(target, x);
  }

  private up(event: Extract<InputEvent, { type: "up" }>): void {
    const { pressed } = this.attention;
    this.press(undefined);
    this.selecting = false;
    const target = this.targetAt(event);
    // Moving away before letting go is how a person changes their mind.
    if (target && target.element === pressed) this.use(target);
  }

  private locate(control: Element): Target | undefined {
    return this.layout.locate(control, this.block!, page, this.top);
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

  /** The position in an input's text that is closest to a click. */
  private indexAt({ element, textX = 0 }: Target, x: number): number {
    const { value } = element.props;
    const distance = (index: number) => Math.abs(textX + this.options.metrics.width(value.slice(0, index), textSize.md, false) - x);
    return boundaries(value).reduce((best, index) => (distance(index) < distance(best) ? index : best), 0);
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
    const next = element && this.locate(element);
    if (!next) return;
    this.focus(element, true);
    if (element.type === "Input") this.select(0, element.props.value.length);
    if (next.y < 0) this.scrollTo(this.scroll + next.y - page);
    if (next.y + next.height > this.height) this.scrollTo(this.scroll + next.y + next.height - this.height + page);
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
