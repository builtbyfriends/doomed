// The screen as an agent reads it.
import { isPackedBatch, type Drawing, type Element } from "./feature";
import type { ColorToken, Signal } from "@doomed/protocol/tokens";

const CONTROLS = ["Press", "Link", "Input", "TextArea", "Choice"];
/** A drawing isn't for the keyboard. */
const USABLE = [...CONTROLS, "Canvas"];
const CONTAINERS = new Set(["Stack", "Surface", "Scroll", "Grid", "Overlay"]);
const isContainer = (type: string) => CONTAINERS.has(type);

/** What a field has in its label if nobody but the person is meant to read it. */
const PRIVATE_LABEL = /\b(card number|cvc|cvv|security code|password|passcode|one-time code|verification code|pin)\b/i;

/** Whether an agent gets `[redacted]` instead of the value of this field. */
export const isPrivate = ({ secure, hideFromAgents, label }: Element["props"]): boolean => Boolean(secure || (hideFromAgents ?? PRIVATE_LABEL.test(label ?? "")));

export interface Option {
  value: string;
  label: string;
}

export const optionsOf = ({ props }: Element): Option[] =>
  props.options.map((option: string | Option) => (typeof option === "string" ? { value: option, label: option } : option));

/** What someone can use on the screen, in the order in which it is shown. */
export function controls(elements: Element[], found: Element[] = [], withOverlays = true): Element[] {
  // One list for all, because `explore` asks after every step, and a long list has thousands of elements.
  for (const element of elements) {
    if (CONTROLS.includes(element.type)) found.push(element);
    else if (element.props.children && (withOverlays || element.type !== "Overlay")) controls(element.props.children, found, withOverlays);
  }
  return found;
}

/** The first control or drawing that fits. Unlike `controls`, it stops there and makes no lists. */
export function findControl(elements: Element[], fits: (element: Element) => boolean): Element | undefined {
  for (const element of elements) {
    if (USABLE.includes(element.type)) {
      if (fits(element)) return element;
      continue;
    }
    const found = element.props.children && findControl(element.props.children, fits);
    if (found) return found;
  }
}

/** A name for something on the screen, as an agent gives it. */
export interface Where {
  type?: string;
  /** Only in the group with this label. */
  within?: string;
  /** Which one, if several have the name. 1 is the first. */
  nth?: number;
  /** An error if several have the name and nothing says which. */
  only?: boolean;
}

/** An error must not show a list of thousands. */
const MAX_LABELS = 30;

function visit(elements: Element[], see: (element: Element) => void): void {
  for (const element of elements) {
    see(element);
    // Text in a button or in a `Text` is part of it.
    if (isContainer(element.type)) visit(element.props.children ?? [], see);
  }
}

export function allIn(element: Element): Element[] {
  const all: Element[] = [];
  visit([element], (inside) => void all.push(inside));
  return all.slice(1);
}

/** The group with this label, or the only one that has the text in its label. */
export function findGroup(elements: Element[], label: string): Element {
  const isGroup = ({ type, props }: Element) => isContainer(type) && props.label !== undefined;
  const groups: Element[] = [];
  visit(elements, (element) => isGroup(element) && groups.push(element));
  const similar = groups.some(({ props }) => props.label === label) ? [] : groups.filter(({ props }) => isSimilar(props.label, label));
  return similar.length === 1 ? similar[0]! : find(elements, label, isGroup, {}, "group");
}

const isSimilar = (label: string, text: string): boolean => label.toLowerCase().includes(text.toLowerCase());
const inGroup = (elements: Element[], within: string | undefined): Element[] => (within === undefined ? elements : findGroup(elements, within).props.children);

function find(elements: Element[], label: string, fits: (element: Element) => boolean, { within, nth, only }: Where, kind: string): Element {
  const all: Element[] = [];
  visit(inGroup(elements, within), (element) => element.props.label !== undefined && fits(element) && all.push(element));
  const found = all.filter(({ props }) => props.label === label);
  const place = within === undefined ? "" : ` in "${within}"`;
  if (only && nth === undefined && found.length > 1) throw new Error(`${found.length} have the label "${label}"${place}. Say which with --in "Group", or --nth 1 for the first`);
  const match = found[(nth ?? 1) - 1];
  if (match) return match;
  if (found.length > 0) throw new Error(`Only ${found.length} with the label "${label}"${place}`);
  const known = [...new Set(all.map(({ props }) => props.label as string))];
  // The ones that can be meant come first.
  const labels = [...known.filter((other) => isSimilar(other, label)), ...known.filter((other) => !isSimilar(other, label))];
  const more = labels.length > MAX_LABELS ? ` and ${labels.length - MAX_LABELS} more` : "";
  throw new Error(`No ${kind} is labeled "${label}"${place}. Labels: ${labels.slice(0, MAX_LABELS).join(", ") || "none"}${more}`);
}

/** The control with a label. */
export const findLabeled = (elements: Element[], label: string, where: Where = {}): Element =>
  find(
    elements,
    label,
    ({ type }) =>
      where.type
        ? where.type === "Input"
          ? type === "Input" || type === "TextArea"
          : type === where.type
        : USABLE.includes(type),
    where,
    where.type ?? "control",
  );

/** Its label, or its text if it only shows that. */
export const nameOf = (element: Element): string | undefined => element.props.label ?? (element.type === "text" || element.type === "Text" ? textOf(element) : undefined);

/** Everything with this name. If there is nothing, everything that has the text in its name. */
export function search(elements: Element[], name: string, { within }: Where = {}): Element[] {
  const [same, similar]: [Element[], Element[]] = [[], []];
  visit(inGroup(elements, within), (element) => {
    const own = nameOf(element);
    if (own === name) same.push(element);
    else if (own !== undefined && isSimilar(own, name)) similar.push(element);
  });
  // A group often has its label as text too.
  return same.length > 0 ? same : similar;
}

/** Finds an element again after the screen changed: the `nth` one of its type with its name, in the closest group with a label. */
export interface Name {
  type: string;
  name: string;
  within?: string;
  nth: number;
}

/** Calls `see` for every element, with what it's in, and with the label of the closest group. */
function walk(elements: Element[], see: (element: Element, path: Element[], within?: string) => void, path: Element[] = [], within?: string): void {
  for (const element of elements) {
    path.push(element);
    see(element, path, within);
    if (isContainer(element.type)) walk(element.props.children ?? [], see, path, element.props.label ?? within);
    path.pop();
  }
}

/** Where elements are now, each with what it's in. Looks at the screen once, however many there are. */
export function locate(elements: Element[], names: Name[]): (Element[] | undefined)[] {
  const found: (Element[] | undefined)[] = names.map(() => undefined);
  const wanted = Map.groupBy(names.map((name, index) => ({ ...name, index, seen: 0 })), ({ type }) => type);
  if (names.length === 0) return found;
  walk(elements, (element, path, within) => {
    const sameType = wanted.get(element.type);
    if (!sameType) return;
    const own = nameOf(element) ?? "";
    for (const name of sameType) if (name.name === own && name.within === within && name.seen++ === name.nth) found[name.index] = [...path];
  });
  return found;
}

/** Everything of the same type in the same group, whatever its name, each with what it's in. */
export function peersOf(elements: Element[], { type, within: place }: Pick<Name, "type" | "within">): Element[][] {
  const found: Element[][] = [];
  walk(elements, (element, path, within) => element.type === type && within === place && found.push([...path]));
  return found;
}

export function lastingName(elements: Element[], element: Element): Name {
  const [type, name] = [element.type, nameOf(element) ?? ""];
  let place: string | undefined;
  walk(elements, (other, _, within) => other === element && (place = within));
  let nth = 0;
  let passed = false;
  walk(elements, (other, _, within) => {
    if (other === element) passed = true;
    else if (!passed && other.type === type && within === place && nameOf(other) === name) nth++;
  });
  return { type, name, within: place, nth };
}

/** What an element is in, from the outside in, and the element itself. */
export function pathTo(elements: Element[], target: Element): Element[] | undefined {
  for (const element of elements) {
    if (element === target) return [element];
    const inside = element.props.children && pathTo(element.props.children, target);
    if (inside) return [element, ...inside];
  }
}

/** A part of a `Text` that looks the same from start to end. Without a color, it has the one around the text. */
export interface TextRun {
  text: string;
  color?: string | ColorToken;
  weight?: string;
  mono?: boolean;
  serif?: boolean;
  italic?: boolean;
  mark?: Signal | ColorToken;
  /** Only the first part of a `Text` with a `bar` has it. */
  bar?: Signal | ColorToken;
}

/** The parts of a `Text`, or nothing if all of it looks the same. */
export function runsOf(element: Element): TextRun[] | undefined {
  const { mark, bar, children } = element.props;
  let hasNestedText = false;
  for (let i = 0; i < children.length; i++) {
    if (children[i]!.type === "Text") {
      hasNestedText = true;
      break;
    }
  }
  if (!mark && !bar && !hasNestedText) return undefined;
  const runs: TextRun[] = [];
  let nextBar: Signal | ColorToken | undefined;
  const add = (
    el: Element,
    color: string | ColorToken | undefined,
    weight: string | undefined,
    mono: boolean | undefined,
    serif: boolean | undefined,
    italic: boolean | undefined,
    fromMark: Signal | ColorToken | undefined,
  ): void => {
    const props = el.props;
    if (el.type !== "Text") {
      const text = textOf(el);
      if (!text) return;
      const last = runs.length > 0 ? runs[runs.length - 1] : undefined;
      if (
        last !== undefined &&
        nextBar === undefined &&
        last.color === color &&
        last.weight === weight &&
        last.mono === mono &&
        last.serif === serif &&
        last.italic === italic &&
        last.mark === fromMark
      ) {
        last.text += text;
      } else {
        runs.push({ text, color, weight, mono, serif, italic, mark: fromMark, bar: nextBar });
      }
      nextBar = undefined;
      return;
    }
    const outerBar = nextBar;
    nextBar = props.bar ?? nextBar;
    const ownColor: string | ColorToken | undefined = props.color ?? color;
    const ownWeight: string | undefined = props.weight ?? weight;
    const ownMono: boolean | undefined = props.mono ?? mono;
    const ownSerif: boolean | undefined = props.serif ?? serif;
    const ownItalic: boolean | undefined = props.italic ?? italic;
    const ownMark: Signal | ColorToken | undefined = props.mark ?? fromMark;
    const kids: Element[] = props.children;
    for (let i = 0; i < kids.length; i++) {
      add(kids[i]!, ownColor, ownWeight, ownMono, ownSerif, ownItalic, ownMark);
    }
    // Without text there was nothing to put it before, and it isn't for the words after.
    if (nextBar) nextBar = outerBar;
  };
  add(element, undefined, element.props.role === "heading" ? "bold" : undefined, undefined, undefined, undefined, undefined);
  return runs;
}

export const textOf = ({ type, props }: Element): string => (type === "text" ? props.value : props.children.map(textOf).join(""));

/** The same with a line for each row, and a line for each group that has only one. That is less to read. */
export function toShortText(elements: Element[], depth = 0): string {
  const indent = "  ".repeat(depth);
  return elements
    .flatMap((element) => {
      const { type, props } = element;
      if (!isContainer(type)) return toText([element], depth) || [];
      const inside: Element[] = props.children ?? [];
      const isRow = props.direction === "row" && inside.every((child) => !isContainer(child.type));
      const text = isRow ? indent + inside.map((child) => toText([child])).join(" · ") : toShortText(inside, props.label || element.style ? depth + 1 : depth);
      if (!text.trim()) return [];
      const name = `${props.label ?? ""}${styleText(element)}`.trim();
      if (!name) return text;
      return text.includes("\n") ? `${indent}${name}:\n${text}` : `${indent}${name}: ${text.trim()}`;
    })
    .join("\n");
}

/** What an agent changed in how this looks. */
const styleText = ({ style }: Element): string =>
  style ? ` (style ${Object.entries(style).map(([name, value]) => `${name}=${value}`).join(" ")})` : "";

/** How many shapes a drawing has, counting each item in a packed batch. */
function shapeCount(shapes: readonly Drawing[]): number {
  let total = 0;
  for (const shape of shapes) total += isPackedBatch(shape) ? shape.count : 1;
  return total;
}

/** The texts in a drawing. */
function wordsIn(shapes: readonly Drawing[]): string {
  const texts = shapes.flatMap((shape) => ("text" in shape ? [JSON.stringify(shape.text)] : []));
  if (texts.length === 0) return "";
  const more = texts.length > MAX_LABELS ? ` and ${texts.length - MAX_LABELS} more` : "";
  return ` and the text ${texts.slice(0, MAX_LABELS).join(", ")}${more}`;
}

export function toText(elements: Element[], depth = 0): string {
  const indent = "  ".repeat(depth);
  return elements
    .map((element) => {
      const { type, props } = element;
      const after = (props.disabled ? " (disabled)" : "") + styleText(element);
      switch (type) {
        case "Divider":
        case "Sound":
          return "";
        case "Icon":
          return props.label ? indent + props.label : "";
        case "Image":
          return `${indent}[Image: ${props.label}]${after}`;
        case "Link":
          return `${indent}[${props.label}] (${props.href})${after}`;
        case "text":
          return indent + props.value;
        case "Text":
          return `${indent}${props.role === "heading" ? "# " : props.role ? `[${props.role}] ` : ""}${textOf(element)}${after}`;
        case "Press":
          return `${indent}[${props.label}]${props.selected ? " (selected)" : ""}${after}`;
        case "Input":
        case "TextArea":
          return `${indent}${props.label}: "${isPrivate(props) ? (props.value ? "[redacted]" : "") : props.value}"${after}`;
        case "Choice":
          return `${indent}${props.label}: ${optionsOf(element).find(({ value }) => value === props.value)?.label ?? props.value} (of ${optionsOf(element).map(({ label }) => label).join(", ")})${after}`;
        case "Canvas":
          return `${indent}${props.label}: a drawing of ${props.width} by ${props.height}, with ${shapeCount(props.shapes)} shapes${wordsIn(props.shapes)}${after}`;
        default:
          return props.label ? `${indent}${props.label}:\n${toText(props.children, depth + 1)}` : toText(props.children, depth);
      }
    })
    .filter(Boolean)
    .join("\n");
}
