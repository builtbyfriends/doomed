// What an agent does with a control, in the same way in the running app, in commands and in tests.
import type { Element, Point } from "./feature";
import { optionsOf } from "./screen";

/** A person can't use something that is disabled, so an agent can't either. */
export function usable({ props }: Element, run: (props: any) => void): void {
  if (props.disabled) throw new Error(`"${props.label}" is disabled`);
  run(props);
}

export function checkOption(element: Element, value: string): void {
  const options = optionsOf(element).map((option) => option.value);
  if (!options.includes(value)) throw new Error(`"${value}" isn't an option of "${element.props.label}". Options: ${options.join(", ")}`);
}

/** The points of lines, one after the other. */
export const pointsOf = (lines: number[][]): { point: Point; isFirst: boolean }[] =>
  lines.flatMap((line) => Array.from({ length: line.length / 2 }, (_, index) => ({ point: { x: line[2 * index]!, y: line[2 * index + 1]! }, isFirst: index === 0 })));
