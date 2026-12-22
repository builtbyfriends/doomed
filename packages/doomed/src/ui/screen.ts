// The screen as an agent reads it.
import type { Element } from "./feature";

const CONTROLS = ["Press", "Input", "Choice"];

export interface Option {
  value: string;
  label: string;
}

export const optionsOf = ({ props }: Element): Option[] =>
  props.options.map((option: string | Option) => (typeof option === "string" ? { value: option, label: option } : option));

/** What someone can use on the screen, in the order in which it is shown. */
export const controls = (elements: Element[]): Element[] =>
  elements.flatMap((element) => (CONTROLS.includes(element.type) ? [element] : controls(element.props.children ?? [])));

export const textOf = ({ type, props }: Element): string => (type === "text" ? props.value : props.children.map(textOf).join(""));

export function toText(elements: Element[], depth = 0): string {
  const indent = "  ".repeat(depth);
  return elements
    .map((element) => {
      const { type, props } = element;
      const disabled = props.disabled ? " (disabled)" : "";
      switch (type) {
        case "text":
          return indent + props.value;
        case "Text":
          return `${indent}${props.role === "heading" ? "# " : props.role ? `[${props.role}] ` : ""}${textOf(element)}`;
        case "Press":
          return `${indent}[${props.label}]${props.selected ? " (selected)" : ""}${disabled}`;
        case "Input":
          return `${indent}${props.label}: "${props.value}"${disabled}`;
        case "Choice":
          return `${indent}${props.label}: ${props.value} (of ${optionsOf(element).map(({ value }) => value).join(", ")})${disabled}`;
        default:
          return props.label ? `${indent}${props.label}:\n${toText(props.children, depth + 1)}` : toText(props.children, depth);
      }
    })
    .filter(Boolean)
    .join("\n");
}
