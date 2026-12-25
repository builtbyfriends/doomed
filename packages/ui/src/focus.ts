// Which control has the focus next: in groups with one Tab stop, and when something opens above the screen.
import type { Element, RovingOrientation } from "./feature";
import { isPart, partTowards } from "./parts";
import { controls, pathTo } from "./screen";

const isStop = ({ props }: Element): boolean => !props.disabled && !props.skipTab && !props.keepFocus;
const enabled = (elements: Element[]): Element[] => controls(elements).filter(isStop);

/** The outermost `roving` group around a control. All its controls are one Tab stop together. A submenu is a group of its own. */
export function groupOf(elements: Element[], control: Element): Element | undefined {
  const path = pathTo(elements, control);
  return path?.slice(path.findLastIndex(({ type }) => type === "Overlay") + 1).find((element) => element !== control && Boolean(element.props?.roving));
}

/** The controls of a group, without those of a submenu that is open in it. */
const membersOf = (group: Element): Element[] => controls(group.props.children ?? [], [], false).filter(isStop);

/** The control of a group that Tab goes to: the one with the focus, the `active` one, the selected one, or the first. */
export function tabStopOf(group: Element, focused?: Element): Element | undefined {
  const members = membersOf(group);
  const active = activeOf(group);
  return (
    members.find((member) => member === focused) ??
    members.find(({ props }) => active !== undefined && props.id === active) ??
    members.find(({ props }) => Boolean(props.selected)) ??
    members[0]
  );
}

/** Every place that Tab stops at, in order. */
export function tabStops(elements: Element[], focused?: Element): Element[] {
  // One walk for all, because a long list has thousands of controls.
  const groups = new Map<Element, Element>();
  const walk = (inside: Element[], group: Element | undefined) => {
    for (const element of inside) {
      if (group) groups.set(element, group);
      if (element.props.children) walk(element.props.children, element.type === "Overlay" ? undefined : (group ?? (element.props.roving ? element : undefined)));
    }
  };
  walk(elements, undefined);
  const seen = new Set<Element>();
  return enabled(elements).flatMap((control) => {
    const group = groups.get(control);
    if (!group) return [control];
    if (seen.has(group)) return [];
    seen.add(group);
    return tabStopOf(group, focused) ?? [];
  });
}

/** Groups can be inside groups, such as toggles in a toolbar. The outer one decides. */
function activeOf(group: Element): string | undefined {
  return typeof group.props.active === "string" ? group.props.active : undefined;
}

const STEPS: Record<RovingOrientation, Record<string, number>> = {
  horizontal: { ArrowRight: 1, ArrowLeft: -1 },
  vertical: { ArrowDown: 1, ArrowUp: -1 },
  both: { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 1, ArrowUp: -1 },
};

/** Where an arrow, Home or End moves the focus in a `roving` group, when nothing in it handled the key itself. */
export function moveInGroup(elements: Element[], from: Element, key: string): Element | undefined {
  const group = groupOf(elements, from);
  if (!group) return undefined;
  const members = membersOf(group);
  if (isPart(from) && key.startsWith("Arrow")) return partTowards(members, from, key);
  const at = members.indexOf(from);
  if (key === "Home") return members[0];
  if (key === "End") return members.at(-1);
  if (from.props.skipTab && key.startsWith("Arrow")) return tabStopOf(group);
  const step = STEPS[group.props.roving as RovingOrientation]?.[key];
  if (step === undefined || at < 0) return undefined;
  return members[(at + step + members.length) % members.length];
}

/** Whether an arrow key also chooses what it goes to, as in every radio group. */
export const choosesOnArrow = ({ type, props }: Element, key: string): boolean => type === "Press" && props.a11y?.role === "radio" && key.startsWith("Arrow");

export const overlayKey = ({ props }: Element): string => String(props.id ?? props.key ?? props.label);

/** What gets the focus when a modal or popover opens. In a popover without a group, only a field does. A popover for an input leaves it in the input. */
export function overlayFocus(overlay: Element, isTyping: boolean): Element | undefined {
  const isModal = (overlay.props.kind ?? "modal") === "modal";
  if (!isModal && isTyping) return undefined;
  const first = enabled([overlay])[0];
  const group = first && groupOf([overlay], first);
  if (group) return tabStopOf(group);
  return isModal ? first : enabled([overlay]).find(({ type }) => type === "Input" || type === "TextArea");
}
