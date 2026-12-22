// Finds what stayed the same between two versions of the screen. An element that is the same object needs no new layout.
import type { Element } from "./feature";

/** The new elements, but with the old object for each one that didn't change. */
export function reuse(old: Element[], fresh: Element[]): Element[] {
  if (old === fresh) return old;
  let start = 0;
  while (start < old.length && start < fresh.length && same(old[start]!, fresh[start]!)) start++;
  let end = 0;
  // From the end too, so that one more or one less in a long list doesn't move all of the others out of step.
  while (end < old.length - start && end < fresh.length - start && same(old[old.length - 1 - end]!, fresh[fresh.length - 1 - end]!)) end++;
  const unchanged = start + end === old.length && old.length === fresh.length;
  const elements = fresh.map((element, index) => {
    if (index < start) return adopt(old[index]!, element);
    if (index >= fresh.length - end) return adopt(old[old.length - fresh.length + index]!, element);
    return index < old.length - end ? reuseInside(old[index]!, element) : element;
  });
  return unchanged ? old : elements;
}

/** The element changed, but not all that is in it has to be different. */
function reuseInside(old: Element, fresh: Element): Element {
  if (old.type !== fresh.type || old.by !== fresh.by || !fresh.props.children) return fresh;
  return { ...fresh, props: { ...fresh.props, children: reuse(old.props.children, fresh.props.children) } };
}

/** Functions don't show, and each time a view runs they are new. */
function same(a: Element, b: Element): boolean {
  if (a === b) return true;
  if (a.type !== b.type || a.by !== b.by) return false;
  // Loops, because this runs for every element of a view that changed.
  let count = 0;
  for (const name in a.props) {
    count++;
    const [one, other] = [a.props[name], b.props[name]];
    if (one === other) continue;
    if (name === "children") {
      if (one.length !== other?.length) return false;
      for (let index = 0; index < one.length; index++) if (!same(one[index], other[index])) return false;
    } else if (typeof one === "function") {
      if (typeof other !== "function") return false;
      // The options of a `Choice`.
    } else if (typeof one !== "object" || JSON.stringify(one) !== JSON.stringify(other)) return false;
  }
  for (const _ in b.props) count--;
  return count === 0;
}

/** Keeps the old element, which must now do what the new one does. */
function adopt(old: Element, fresh: Element): Element {
  if (old === fresh) return old;
  for (const name in fresh.props) if (typeof fresh.props[name] === "function") old.props[name] = fresh.props[name];
  const children: Element[] = fresh.props.children ?? [];
  children.forEach((child, index) => adopt(old.props.children[index], child));
  return old;
}
