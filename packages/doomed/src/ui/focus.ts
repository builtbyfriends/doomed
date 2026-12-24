// Which control has the focus next: in groups with one Tab stop, and when something opens above the screen.
import type { Element, RovingOrientation } from "./feature";
import { controls, pathTo } from "./screen";

const enabled = (elements: Element[]): Element[] => controls(elements).filter(({ props }) => !props.disabled);

/** The outermost `roving` group around a control. All its controls are one Tab stop together. */
export function groupOf(elements: Element[], control: Element): Element | undefined {
  return pathTo(elements, control)?.find((element) => element !== control && Boolean(element.props?.roving));
}

/** The control of a group that Tab goes to: the one with the focus, the `active` one, the selected one, or the first. */
export function tabStopOf(group: Element, focused?: Element): Element | undefined {
  const members = enabled([group]);
  const active = activeOf(group);
  return (
    members.find((member) => member === focused) ??
    members.find(({ props }) => active !== undefined && props.id === active) ??
    members.find(({ props }) => Boolean(props.selected)) ??
    members[0]
  );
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
  const members = enabled([group]);
  const at = members.indexOf(from);
  if (key === "Home") return members[0];
  if (key === "End") return members.at(-1);
  const step = STEPS[group.props.roving as RovingOrientation]?.[key];
  if (step === undefined || at < 0) return undefined;
  return members[(at + step + members.length) % members.length];
}

export const overlayKey = ({ props }: Element): string => String(props.id ?? props.key ?? props.label);

/** What gets the focus when a modal or popover opens. A popover for an input leaves it in the input. */
export function overlayFocus(overlay: Element, isTyping: boolean): Element | undefined {
  const isModal = (overlay.props.kind ?? "modal") === "modal";
  if (!isModal && isTyping) return undefined;
  const first = enabled([overlay])[0];
  const group = first && groupOf([overlay], first);
  if (group) return tabStopOf(group);
  return isModal ? first : undefined;
}
