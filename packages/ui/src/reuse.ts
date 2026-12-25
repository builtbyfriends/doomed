// Finds what stayed the same between two versions of the screen. An element that is the same object needs no new layout.
import { Backdrop } from "./backdrop";
import { isPackedBatch, type Element } from "./feature";
import { isReadOnly } from "@doomed/protocol/recorder";

/** Extracts an element's explicit reconciliation key (`props.key` or `props.id`), if present. */
function keyOf(el: Element): string | number | undefined {
  const k = el.props?.key;
  if (k !== undefined && k !== null) return k;
  const id = el.props?.id;
  if (id !== undefined && id !== null) return `id:${String(id)}`;
  return undefined;
}

/** The new elements, but with the old object for each one that didn't change (with O(M) keyed middle reconciliation). */
export function reuse(old: Element[], fresh: Element[]): Element[] {
  if (old === fresh) return old;
  let start = 0;
  while (start < old.length && start < fresh.length && same(old[start]!, fresh[start]!)) start++;
  let end = 0;
  // From the end too, so that one more or one less in a long list doesn't move all of the others out of step.
  while (end < old.length - start && end < fresh.length - start && same(old[old.length - 1 - end]!, fresh[fresh.length - 1 - end]!)) end++;
  const unchanged = start + end === old.length && old.length === fresh.length;
  if (unchanged) {
    for (let index = 0; index < old.length; index++) adopt(old[index]!, fresh[index]!);
    return old;
  }

  const out = new Array<Element>(fresh.length);
  const tailStart = fresh.length - end;
  const oldTailOffset = old.length - fresh.length;
  const middleLimit = old.length - end;

  // Build keyed lookup over the unmatched middle slice of `old` so filtered/reordered keyed lists reuse exact elements!
  let oldByKey: Map<string | number, Element> | undefined;
  if (middleLimit > start && tailStart > start) {
    for (let i = start; i < middleLimit; i++) {
      const el = old[i]!;
      const k = keyOf(el);
      if (k !== undefined) {
        oldByKey ??= new Map();
        if (!oldByKey.has(k)) oldByKey.set(k, el);
      }
    }
  }

  for (let index = 0; index < fresh.length; index++) {
    const element = fresh[index]!;
    if (index < start) {
      out[index] = adopt(old[index]!, element);
    } else if (index >= tailStart) {
      out[index] = adopt(old[oldTailOffset + index]!, element);
    } else {
      const k = oldByKey ? keyOf(element) : undefined;
      const keyedOld = k !== undefined ? oldByKey!.get(k) : undefined;
      if (keyedOld !== undefined) {
        oldByKey!.delete(k!);
        out[index] = same(keyedOld, element) ? adopt(keyedOld, element) : reuseInside(keyedOld, element);
      } else {
        out[index] = index < middleLimit ? reuseInside(old[index]!, element) : element;
      }
    }
  }
  return out;
}

/** The element changed, but not all that is in it has to be different. */
function reuseInside(old: Element, fresh: Element): Element {
  if (old.type !== fresh.type || old.by !== fresh.by || !fresh.props.children) return fresh;
  const { backdrop } = fresh.props;
  const kept = backdrop instanceof Backdrop && old.props.backdrop instanceof Backdrop && { backdrop: old.props.backdrop.follow(backdrop) };
  return { ...fresh, props: { ...fresh.props, ...kept, children: reuse(old.props.children, fresh.props.children) } };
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
    } else if (one instanceof Backdrop) {
      if (!(other instanceof Backdrop)) return false;
    } else if (!sameValue(one, other)) return false;
  }
  for (const _ in b.props) count--;
  return count === 0;
}

/** For the options of a `Choice` and the shapes of a `Canvas`. */
export function sameValue(one: any, other: any): boolean {
  if (one === other) return true;
  if (typeof one !== "object" || typeof other !== "object" || one === null || other === null) return false;
  // State changes in place, so the old object has the new values too. It only is another object after a change.
  if (isReadOnly(one) || isReadOnly(other)) return false;
  if (isPackedBatch(one) || isPackedBatch(other)) return isPackedBatch(one) && isPackedBatch(other) && one.equals(other);
  // Without a list of its indexes, which is slow to make for a drawing with thousands of shapes.
  if (Array.isArray(one) && Array.isArray(other)) return one.length === other.length && one.every((value, index) => sameValue(value, other[index]));
  const names = Object.keys(one);
  return names.length === Object.keys(other).length && names.every((name) => sameValue(one[name], other[name]));
}

/** Keeps the old element, which must now do what the new one does. */
function adopt(old: Element, fresh: Element): Element {
  if (old === fresh) return old;
  for (const name in fresh.props) {
    const value = fresh.props[name];
    if (typeof value === "function") old.props[name] = value;
    else if (value instanceof Backdrop) old.props[name].follow(value);
  }
  const children: Element[] | undefined = fresh.props.children;
  if (children) {
    const oldChildren: Element[] = old.props.children;
    for (let index = 0; index < children.length; index++) adopt(oldChildren[index]!, children[index]!);
  }
  return old;
}
