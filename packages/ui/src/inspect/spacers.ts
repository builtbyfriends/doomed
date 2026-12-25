// Finds drawings that show nothing and are only there to hold others apart.
import type { Element } from "../feature";

/** One or two can be drawings that have nothing to show yet. */
const MIN_SPACERS = 3;
const MAX_SIZES = 5;

const isSpacer = ({ type, props }: Element) =>
  type === "Canvas" &&
  Array.isArray(props?.shapes) &&
  props.shapes.length === 0 &&
  (props.plain || !String(props.label ?? "").trim()) &&
  !Object.keys(props).some((prop) => /^on[A-Z]/.test(prop) && props[prop]);

/** How many there are, and their sizes, the most frequent first. */
export function emptySpacers(elements: Element[]): { count: number; sizes: string } | undefined {
  const bySize = new Map<string, number>();
  let count = 0;
  const look = (children: Element[]) => {
    for (const element of children) {
      if (element.type === "Overlay" && !element.props?.open) continue;
      if (isSpacer(element)) {
        const size = `${Math.round(element.props.width)}×${Math.round(element.props.height)}`;
        bySize.set(size, (bySize.get(size) ?? 0) + 1);
        count++;
      }
      if (Array.isArray(element.props?.children)) look(element.props.children);
    }
  };
  look(elements);
  if (count < MIN_SPACERS) return undefined;
  const sizes = [...bySize].sort(([, a], [, b]) => b - a);
  const shown = sizes.slice(0, MAX_SIZES).map(([size, times]) => (times === 1 ? size : times === 2 ? `${size} twice` : `${size} ${times} times`));
  return { count, sizes: [...shown, ...(sizes.length > MAX_SIZES ? ["and others"] : [])].join(", ") };
}
