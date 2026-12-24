// What an agent does with a control, in the same way in the running app, in commands and in tests.
import type { Element, Point } from "../feature";
import { optionsOf } from "../screen";

/** A person can't use something that is disabled, so an agent can't either. */
export function usable({ props }: Element, run: (props: any) => void): void {
  if (props.disabled) throw new Error(`"${props.label}" is disabled`);
  run(props);
}

/** The value of an option, from the value or from what the screen shows. */
export function optionValue(element: Element, name: string): string {
  const options = optionsOf(element);
  const found = options.find(({ value }) => value === name) ?? options.find(({ label }) => label === name);
  if (!found) throw new Error(`"${name}" isn't an option of "${element.props.label}". Options: ${options.map(({ label }) => label).join(", ")}`);
  return found.value;
}

/** The points of lines, one after the other. */
export const pointsOf = (lines: number[][]): { point: Point; isFirst: boolean }[] =>
  lines.flatMap((line) => Array.from({ length: line.length / 2 }, (_, index) => ({ point: { x: line[2 * index]!, y: line[2 * index + 1]! }, isFirst: index === 0 })));
