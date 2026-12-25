// Layer 3: Built-in accessible, token-styled primitive component kit matching UI-SDK capabilities.
// Composed strictly from Layer 1 foundations + Layer 2 pure behaviors + defineInteraction.
// Written in plain .ts using jsx() so non-JSX apps build cleanly with zero runtime dependencies.
import { jsx } from "../jsx-runtime";
import {
  clampRange,
  computeVirtualWindow,
  defineInteraction,
  disclosureFields,
  isExpanded,
  isSelected,
  popupFields,
  rangeFromRatio,
  rangeKey,
  ratioFromRange,
  reorderByDrag,
  reorderKey,
  resizeByDelta,
  resizeFields,
  resizeKey,
  rovingFields,
  rovingKey,
  selectAll,
  selectionFields,
  selectItem,
  selectRange,
  stepRange,
  toggleDisclosure,
  toggleItem,
  toggleTreeNode,
  treeFields,
  treeKey,
  typeaheadFields,
  typeaheadKey,
  flattenTree,
  type RovingState,
  type TreeNode,
  type TypeaheadState,
} from "./behaviors";
import {
  Canvas,
  Divider,
  Icon,
  Grid,
  Input,
  Overlay,
  Press,
  Scroll,
  Stack,
  Surface,
  Text,
  type DragEvent,
  type Drawing,
  type Element,
  type KeyEvent,
  type Node,
  type Placement,
  type PressEvent,
} from "../feature";
import { flag, list, number, optional, text } from "@doomed/protocol/fields";
import type { PaletteToken, RadiusName } from "@doomed/protocol/tokens";
import { projectDistance } from "../motion/gesture";
import type { Signal, SurfaceTone } from "@doomed/protocol/tokens";
import { type IconName, iconDrawing } from "./icons";
import { Kbd } from "../kit";
import { RepeatPress } from "./pointer-controls";

// What `Tabs` and `ReorderList` share: during a drag the items show in the new order, and the app gets it at the release.
const draggedOrderFields = () => ({ order: list(text()) });
const draggedOrderTransitions = {
  arrange: (s: { order: string[] }, input: { order: string[] }) => {
    s.order = input.order;
  },
  settle: (s: { order: string[] }) => {
    s.order = [];
  },
};

function inDraggedOrder<T extends { id: string }>(items: readonly T[], order: readonly string[]): readonly T[] {
  if (order.length !== items.length || !items.every(({ id }) => order.includes(id))) return items;
  return order.map((id) => items.find((item) => item.id === id)!);
}

function reorderDrag<T extends { id: string }>({ id, items, order, prefix, axis, send, onReorder, onStart }: {
  id: string;
  items: readonly T[];
  order: readonly string[];
  prefix: string;
  axis: "x" | "y";
  send: { arrange: (input: { order: string[] }) => void; settle: (input?: {}) => void };
  onReorder: (items: T[]) => void;
  onStart?: () => void;
}) {
  const now = inDraggedOrder(items, order).map((item) => item.id);
  return {
    drag: axis,
    cursor: "grab" as const,
    onDragStart: () => onStart?.(),
    onDragMove: ({ over }: DragEvent) => {
      const next = reorderByDrag(now, id, over, { prefix, axis });
      if (next.some((each, index) => each !== now[index])) send.arrange({ order: next });
    },
    onDragEnd: ({ over, cancelled }: DragEvent & { cancelled: boolean }) => {
      send.settle({});
      if (cancelled) return;
      const next = reorderByDrag(now, id, over, { prefix, axis });
      if (next.some((each, index) => each !== items[index]!.id)) onReorder([...inDraggedOrder(items, next)]);
    },
  };
}

// ============================================================================
// 1. Tabs (tablist / tab / tabpanel + roving + single Tab stop)
// ============================================================================

export interface TabItem {
  id: string;
  label: string;
  disabled?: boolean;
  content: Node;
}

export interface TabsProps {
  id: string;
  key?: string | number;
  label: string;
  items: readonly TabItem[];
  value?: string;
  defaultValue?: string;
  orientation?: "horizontal" | "vertical";
  onChange?: (id: string) => void;
  /** Lets people reorder the tabs by dragging, or with Alt and an arrow. */
  onReorder?: (items: TabItem[]) => void;
}

export const Tabs = /* @__PURE__ */ (() =>
  defineInteraction("tabs", {
  description: "Tabbed interface with roving keyboard navigation and tabpanel switching.",
  state: {
    activeId: optional(text()),
    ...draggedOrderFields(),
  },
  transitions: {
    select: (s, input: { id: string }) => {
      s.activeId = input.id;
    },
    ...draggedOrderTransitions,
  },
  view: (s, send, given: TabsProps) => {
    const props = { ...given, items: inDraggedOrder(given.items, s.order) };
    const orientation = props.orientation ?? "horizontal";
    const { onReorder } = props;
    const firstEnabled = props.items.find((i) => !i.disabled)?.id ?? props.items[0]?.id ?? "";
    const current = props.value ?? s.activeId ?? props.defaultValue ?? firstEnabled;
    const activeItem = props.items.find((i) => i.id === current) ?? props.items[0];
    const selectTab = (id: string) => {
      send.select({ id });
      props.onChange?.(id);
    };
    const tabList = jsx(Stack, {
      id: `${props.id}-list`,
      label: props.label,
      direction: orientation === "vertical" ? "column" : "row",
      gap: "xs",
      roving: orientation,
      active: `${props.id}-tab-${current}`,
      a11y: { role: "tablist" },
      onKey: (e: KeyEvent) => {
        if (e.alt && onReorder) {
          const reordered = reorderKey(props.items, props.items.findIndex(({ id }) => id === current), e.key, true);
          if (reordered) onReorder(reordered.items);
          return reordered !== null;
        }
        const moved = rovingKey({ activeId: current }, e.key, props.items, { orientation, loop: true });
        if (moved?.activeId && moved.activeId !== current) {
          selectTab(moved.activeId);
          return true;
        }
      },
      children: props.items.map((item) => {
        const isActive = item.id === current;
        return jsx(Press, {
          key: item.id,
          id: `${props.id}-tab-${item.id}`,
          label: item.label,
          disabled: item.disabled,
          compact: true,
          selected: isActive,
          variant: isActive ? "outline" : "ghost",
          shadow: isActive ? "sm" : undefined,
          a11y: {
            role: "tab",
            ...(isActive && { controls: `${props.id}-panel-${item.id}` }),
          },
          onPress: () => selectTab(item.id),
          ...(onReorder &&
            !item.disabled &&
            reorderDrag({ id: item.id, items: given.items, order: s.order, prefix: `${props.id}-tab-`, axis: orientation === "vertical" ? "y" : "x", send, onReorder, onStart: () => selectTab(item.id) })),
          children: jsx(Text, {
            size: "sm",
            weight: isActive ? "medium" : "regular",
            color: isActive ? "text" : "muted",
            children: item.label,
          }),
        });
      }),
    });

    return jsx(Stack, {
      id: props.id,
      gap: "md",
      direction: orientation === "vertical" ? "row" : "column",
      children: [
        jsx(Surface, {
          color: "surfaceLow",
          border: "none",
          radius: "md",
          padding: "xs",
          children: tabList,
        }),
        activeItem
          ? jsx(Stack, {
              id: `${props.id}-panel-${activeItem.id}`,
              label: activeItem.label,
              width: orientation === "vertical" ? "fill" : undefined,
              a11y: { role: "tabpanel" },
              children: activeItem.content,
            })
          : null,
      ],
    });
  },
}))();

// ============================================================================
// 2. Select (anchored popover + roving + typeahead + Escape focus recovery)
// ============================================================================

export interface SelectOption {
  value: string;
  label: string;
  /** A small text at the end of the line in a `Select`, such as a price. */
  detail?: string;
  disabled?: boolean;
}

export interface SelectProps {
  id: string;
  key?: string | number;
  label: string;
  value?: string;
  defaultValue?: string;
  /** Enables multi-select mode; options toggle without closing the popover. */
  multiple?: boolean;
  /** Controlled multi-select values (used when `multiple` is true). */
  values?: readonly string[];
  /** Uncontrolled initial multi-select values. */
  defaultValues?: readonly string[];
  placeholder?: string;
  options: readonly SelectOption[];
  disabled?: boolean;
  placement?: Placement;
  onChange?: (value: string) => void;
  /** Called with updated selected values array in `multiple` mode. */
  onValuesChange?: (values: string[]) => void;
}

export const Select = /* @__PURE__ */ (() =>
  defineInteraction("select", {
  description: "Accessible dropdown select (single and multi-value) with anchored popover, roving focus, and typeahead.",
  state: {
    ...popupFields(),
    ...rovingFields(),
    ...typeaheadFields(),
    ...selectionFields(),
    selectedValue: optional(text()),
    initializedMulti: flag(false),
  },
  transitions: {
    toggle: (s, input: { initialId?: string }) => {
      s.open = !s.open;
      if (s.open && input.initialId) s.activeId = input.initialId;
    },
    open: (s, input: { initialId?: string }) => {
      s.open = true;
      if (input.initialId) s.activeId = input.initialId;
    },
    close: (s) => {
      s.open = false;
    },
    pick: (s, input: { value: string }) => {
      s.selectedValue = input.value;
      s.activeId = input.value;
      s.open = false;
    },
    toggleMulti: (s, input: { value: string; current: string[] }) => {
      const next = toggleItem({ selected: input.current, anchorId: s.anchorId }, input.value, { mode: "multiple" });
      s.selected = next.selected;
      s.anchorId = next.anchorId;
      s.activeId = input.value;
      s.initializedMulti = true;
    },
    key: (s, input: { key: string; text: string; items: { id: string; label: string; disabled?: boolean }[] }, ctx) => {
      const moved = rovingKey(s, input.key, input.items, { orientation: "vertical", loop: true });
      if (moved) {
        s.activeId = moved.activeId;
        return;
      }
      if (input.text.length === 1) {
        const matched = typeaheadKey(s, input.text, input.items, ctx.now, { activeId: s.activeId });
        if (matched) {
          s.buffer = matched.buffer;
          s.lastAt = matched.lastAt;
          if (matched.matchedId) s.activeId = matched.matchedId;
        }
      }
    },
  },
  view: (s, send, props: SelectProps) => {
    const isMulti = Boolean(props.multiple);
    const currentValue = props.value ?? s.selectedValue ?? props.defaultValue ?? "";
    const currentValues = props.values ?? (s.initializedMulti ? s.selected : (props.defaultValues ?? []));
    const currentOpt = props.options.find((o) => o.value === currentValue);
    const multiLabels = currentValues
      .map((v) => props.options.find((o) => o.value === v)?.label ?? v)
      .filter(Boolean);
    const display = isMulti
      ? (multiLabels.length > 0 ? multiLabels.join(", ") : (props.placeholder ?? props.label))
      : (currentOpt?.label ?? props.placeholder ?? props.label);
    const hasSelection = isMulti ? multiLabels.length > 0 : Boolean(currentOpt);
    const rovingItems = props.options.map((o) => ({ id: o.value, label: o.label, disabled: o.disabled }));
    const firstEnabled = props.options.find((o) => !o.disabled)?.value;
    const initialId = isMulti ? (currentValues[0] ?? firstEnabled) : (currentValue || firstEnabled);
    const activeVal = s.activeId ?? initialId ?? null;

    const commit = (val: string) => {
      const opt = props.options.find((o) => o.value === val);
      if (!opt || opt.disabled) return;
      if (isMulti) {
        const next = toggleItem({ selected: [...currentValues], anchorId: s.anchorId }, val, { mode: "multiple" });
        send.toggleMulti({ value: val, current: [...currentValues] });
        props.onValuesChange?.(next.selected);
      } else {
        send.pick({ value: val });
        props.onChange?.(val);
      }
    };

    const options = props.options.map((opt) => {
      const isChosen = isMulti ? currentValues.includes(opt.value) : opt.value === currentValue;
      return jsx(Press, {
        key: opt.value,
        id: `${props.id}-opt-${opt.value}`,
        label: opt.label,
        variant: "ghost",
        compact: true,
        width: "fill",
        selected: opt.value === activeVal,
        disabled: opt.disabled,
        a11y: { role: "option", ...(isMulti && { checked: isChosen }) },
        onPress: () => commit(opt.value),
        children: jsx(Stack, {
          direction: "row",
          gap: "md",
          align: "center",
          start: jsx(Text, { size: "sm", children: opt.label }),
          end: [opt.detail && jsx(Text, { key: "detail", size: "sm", color: "muted", children: opt.detail }), isChosen && jsx(Icon, { key: "check", name: "check", size: 16, color: "accent" })],
        }),
      });
    });

    return jsx(Stack, {
      id: props.id,
      gap: "xs",
      children: [
        jsx(Press, {
          id: `${props.id}-trigger`,
          label: props.label,
          disabled: props.disabled,
          variant: "outline",
          width: "fill",
          a11y: {
            role: "combobox",
            expanded: s.open,
            controls: `${props.id}-listbox`,
            ...(s.open && activeVal && { activeDescendant: `${props.id}-opt-${activeVal}` }),
          },
          onKey: (e: KeyEvent) => {
            if (!s.open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              send.open({ initialId });
              return true;
            }
          },
          onPress: () => send.toggle({ initialId }),
          children: jsx(Stack, {
            direction: "row",
            gap: "sm",
            align: "center",
            start: jsx(Text, { color: hasSelection ? "text" : "muted", children: display }),
            end: [!isMulti && currentOpt?.detail && jsx(Text, { key: "detail", color: "muted", children: currentOpt.detail }), jsx(Icon, { key: "arrow", name: s.open ? "chevronUp" : "chevronDown", size: 16, color: "muted" })],
          }),
        }),
        jsx(Overlay, {
          id: `${props.id}-overlay`,
          label: `${props.label} Options`,
          kind: "popover",
          open: s.open,
          anchor: `${props.id}-trigger`,
          placement: props.placement ?? "bottom-start",
          onDismiss: () => send.close({}),
          children: jsx(Surface, {
            id: `${props.id}-listbox`,
            label: props.label,
            color: "surfaceHigh",
            border: "strong",
            radius: "md",
            padding: "xs",
            shadow: "lg",
            roving: "vertical",
            active: activeVal && `${props.id}-opt-${activeVal}`,
            a11y: { role: "listbox" },
            onKey: (e: KeyEvent) => {
              if ((e.key === "Enter" || e.key === " ") && activeVal) {
                commit(activeVal);
                return true;
              }
              if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End" || e.text.length === 1) {
                send.key({ key: e.key, text: e.text, items: rovingItems });
                return true;
              }
            },
            children: props.options.length > 8 ? jsx(Scroll, { id: `${props.id}-scroll`, label: props.label, maxHeight: 260, gap: "xs", children: options }) : options,
          }),
        }),
      ],
    });
  },
}))();

// ============================================================================
// 3. Combobox (filterable search input + anchored listbox + Enter commit)
// ============================================================================

export interface ComboboxProps {
  id: string;
  key?: string | number;
  label: string;
  value?: string;
  placeholder?: string;
  options: readonly SelectOption[];
  disabled?: boolean;
  placement?: Placement;
  /** `plain` has no box, for a field inside another one. */
  variant?: "default" | "plain";
  /** What it says when nothing fits. */
  empty?: string;
  onChange?: (value: string) => void;
}

export const Combobox = /* @__PURE__ */ (() =>
  defineInteraction("combobox", {
  description: "Filterable search combobox with anchored option list and keyboard selection.",
  state: {
    ...popupFields(),
    ...rovingFields(),
    query: text(""),
  },
  transitions: {
    input: (s, input: { query: string; firstId: string | null }) => {
      s.query = input.query;
      s.open = true;
      s.activeId = input.firstId;
    },
    move: (s, input: { key: string; items: { id: string; disabled?: boolean }[] }) => {
      s.open = true;
      const moved = rovingKey(s, input.key, input.items, { orientation: "vertical", loop: true });
      if (moved) s.activeId = moved.activeId;
    },
    commit: (s, input: { label: string }) => {
      s.query = input.label;
      s.open = false;
    },
    close: (s) => {
      s.open = false;
    },
  },
  view: (s, send, props: ComboboxProps) => {
    const q = s.query.trim().toLowerCase();
    const filtered = props.options.filter(
      (o) => !q || o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q),
    );
    const rovingItems = filtered.map((o) => ({ id: o.value, disabled: o.disabled }));
    const currentOpt = props.options.find((o) => o.value === props.value);
    const activeOpt =
      filtered.find((o) => o.value === s.activeId && !o.disabled) ??
      filtered.find((o) => !o.disabled);
    const isEmpty = filtered.length === 0;
    const isPopupOpen = s.open && (!isEmpty || q !== "");

    const commitOpt = (opt: SelectOption) => {
      if (opt.disabled) return;
      send.commit({ label: opt.label });
      props.onChange?.(opt.value);
    };

    return jsx(Stack, {
      id: props.id,
      gap: "xs",
      children: [
        jsx(Input, {
          id: `${props.id}-input`,
          label: props.label,
          variant: props.variant,
          width: props.variant === "plain" ? "fill" : undefined,
          value: s.open ? s.query : (currentOpt?.label ?? s.query),
          placeholder: props.placeholder ?? props.label,
          disabled: props.disabled,
          a11y: {
            role: "combobox",
            expanded: isPopupOpen,
            controls: `${props.id}-listbox`,
            ...(isPopupOpen && activeOpt && { activeDescendant: `${props.id}-opt-${activeOpt.value}` }),
          },
          onChange: (nextQuery: string) => {
            const lq = nextQuery.trim().toLowerCase();
            const firstMatch = props.options.find(
              (o) => !o.disabled && (!lq || o.label.toLowerCase().includes(lq) || o.value.toLowerCase().includes(lq)),
            );
            send.input({ query: nextQuery, firstId: firstMatch?.value ?? null });
          },
          onKey: (e: KeyEvent) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
              send.move({ key: e.key, items: rovingItems });
              return true;
            }
            if (e.key === "Enter" && s.open && activeOpt) {
              commitOpt(activeOpt);
              return true;
            }
            if (e.key === "Escape" && s.open) {
              send.close({});
              return true;
            }
          },
        }),
        jsx(Overlay, {
          id: `${props.id}-overlay`,
          label: `${props.label} Suggestions`,
          kind: "popover",
          open: isPopupOpen,
          anchor: `${props.id}-input`,
          placement: props.placement ?? "bottom-start",
          onDismiss: () => send.close({}),
          children: jsx(Surface, {
            id: `${props.id}-listbox`,
            label: props.label,
            color: "surfaceHigh",
            border: "strong",
            radius: "md",
            padding: "xs",
            shadow: "lg",
            a11y: isEmpty ? undefined : { role: "listbox" },
            children: isEmpty ? jsx(Text, { size: "sm", color: "muted", role: "status", children: props.empty ?? "Nothing matches." }) : filtered.map((opt) =>
              jsx(Press, {
                key: opt.value,
                id: `${props.id}-opt-${opt.value}`,
                label: opt.label,
                variant: "ghost",
                selected: activeOpt?.value === opt.value,
                disabled: opt.disabled,
                a11y: { role: "option" },
                onPress: () => commitOpt(opt),
              }),
            ),
          }),
        }),
      ],
    });
  },
}))();

// ============================================================================
// 4. Menu (dropdown action menu with dividers, shortcuts, roving + typeahead)
// ============================================================================

export type MenuItem =
  | {
      id: string;
      label: string;
      shortcut?: string;
      /** An icon before the label. */
      icon?: string;
      /** Shown before the label instead of an icon, such as an `Avatar`. */
      picture?: Node;
      /** Muted text at the end, such as how many there are. */
      detail?: string;
      /** The menu stays open after a press, for checks of which someone can pick more than one. */
      keepOpen?: boolean;
      /** Shows a check mark, for a setting that is on or for the chosen one of a group. */
      checked?: boolean;
      color?: Signal;
      disabled?: boolean;
      onSelect: () => void;
      items?: undefined;
    }
  /** Opens another menu next to it, on hover, with a click or with ArrowRight. */
  | { id: string; label: string; icon?: string; picture?: Node; detail?: string; disabled?: boolean; items: readonly MenuItem[] }
  | { divider: true }
  /** A small title above a group of items. */
  | { heading: string };

export type MenuAction = Extract<MenuItem, { id: string }>;
export const isMenuAction = (item: MenuItem): item is MenuAction => "id" in item;

type MenuChoice = Extract<MenuItem, { onSelect: () => void }>;

/** What each kind of menu keeps: the line that the keys start from, the open submenus, and what someone types to find a line. */
export const menuFields = () => ({ ...rovingFields(), ...typeaheadFields(), path: list(text()) });
type MenuState = RovingState & TypeaheadState & { path: string[] };

export const menuTransitions = {
  /** To a line, which closes the submenus after it. With `opens`, into its own submenu. */
  point: (s: MenuState, { level, id, opens, first }: { level: number; id: string; opens: boolean; first?: string }) => {
    s.path = opens ? [...s.path.slice(0, level), id] : s.path.slice(0, level);
    s.activeId = opens ? (first ?? null) : id;
  },
  /** Back from a submenu to its line. */
  leave: (s: MenuState) => {
    const id = s.path.at(-1);
    s.path = s.path.slice(0, -1);
    if (id) s.activeId = id;
  },
  key: (s: MenuState, input: { key: string; text: string; items: { id: string; label: string; disabled?: boolean }[] }, ctx: { now: number }) => {
    const moved = rovingKey(s, input.key, input.items, { orientation: "vertical", loop: true });
    if (moved) {
      s.activeId = moved.activeId;
      return;
    }
    if (input.text.length !== 1) return;
    const matched = typeaheadKey(s, input.text, input.items, ctx.now, { activeId: s.activeId });
    if (!matched) return;
    s.buffer = matched.buffer;
    s.lastAt = matched.lastAt;
    if (matched.matchedId) s.activeId = matched.matchedId;
  },
};

export const firstLine = (items: readonly MenuItem[]): string | undefined => items.filter(isMenuAction).find(({ disabled }) => !disabled)?.id;

interface MenuCardOptions {
  /** Before the ids of the lines. */
  id: string;
  menuId: string;
  label: string;
  items: readonly MenuItem[];
  state: { activeId?: string | null; path: readonly string[] };
  send: {
    point(input: { level: number; id: string; opens: boolean; first?: string }): void;
    leave(input: Record<string, never>): void;
    key(input: { key: string; text: string; items: { id: string; label: string; disabled?: boolean }[] }): void;
  };
  close: () => void;
  palette?: MenuProps["palette"];
  /** Gets ArrowLeft and ArrowRight when they don't open or close a submenu. */
  onSide?: (key: string) => boolean;
}

/** The card with the lines of a menu, and with the submenus that are open. */
export function menuCard(options: MenuCardOptions, level = 0): Node {
  const { id, menuId, label, items, send, close, onSide } = options;
  // `s` changes at once.
  const { path, activeId } = { path: [...options.state.path], activeId: options.state.activeId };
  const actions = items.filter(isMenuAction);
  const active = path[level] ?? (level === path.length ? activeId : null);
  const open = actions.find((item) => item.id === path[level]);
  const enter = (item: MenuAction, byKey: boolean) => send.point({ level, id: item.id, opens: true, ...(byKey && { first: firstLine(item.items ?? []) }) });
  const choose = (item: MenuAction, byKey: boolean) => {
    if (item.items) return enter(item, byKey);
    if (!item.keepOpen) close();
    item.onSelect();
  };
  return jsx(Surface, {
    id: menuId,
    label,
    palette: options.palette,
    color: "surfaceHigh",
    border: "strong",
    radius: "md",
    padding: "xs",
    shadow: "lg",
    roving: "vertical",
    active: active && `${id}-item-${active}`,
    a11y: { role: "menu" },
    onKey: (e: KeyEvent) => {
      // The key goes from the innermost menu to the ones around it.
      if (level !== path.length) return;
      const at = actions.find((item) => item.id === activeId && !item.disabled);
      if (at && (e.key === "Enter" || e.key === " " || (e.key === "ArrowRight" && at.items))) {
        choose(at, true);
        return true;
      }
      if (e.key === "ArrowLeft" && level > 0) {
        send.leave({});
        return true;
      }
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") return onSide?.(e.key);
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End" || e.text.length === 1) {
        send.key({ key: e.key, text: e.text, items: actions.map(({ id, label, disabled }) => ({ id, label, disabled })) });
        return true;
      }
    },
    children: [
      ...items.map((item, index) =>
        menuLine(item, index, id, active, path[level], {
          onChoose: (chosen) => choose(chosen, false),
          onPoint: (pointed) => {
            if (pointed.items ? path[level] !== pointed.id : active !== pointed.id || path.length > level) send.point({ level, id: pointed.id, opens: Boolean(pointed.items) });
          },
        }),
      ),
      open?.items &&
        jsx(Overlay, {
          key: `sub-${open.id}`,
          id: `${id}-sub-${open.id}`,
          label: open.label,
          kind: "popover",
          open: true,
          attached: true,
          anchor: `${id}-item-${open.id}`,
          placement: "right-start",
          offset: 2,
          onDismiss: close,
          children: menuCard({ ...options, menuId: `${id}-menu-${open.id}`, label: open.label, items: open.items }, level + 1),
        }),
    ],
  });
}

/** One line of a menu. */
function menuLine(item: MenuItem, index: number, menuId: string, activeId: string | null | undefined, openId: string | undefined, { onChoose, onPoint }: { onChoose: (item: MenuAction) => void; onPoint: (item: MenuAction) => void }): Node {
  if ("divider" in item) return jsx(Divider, { key: `div-${index}` });
  if ("heading" in item) return jsx(Text, { key: `heading-${index}`, size: "xs", color: "muted", children: item.heading });
  const { shortcut, checked, color }: Partial<MenuChoice> = item.items ? {} : item;
  const { picture = item.icon && jsx(Icon, { name: item.icon, color }), detail } = item;
  const mark = item.items ? jsx(Icon, { name: "chevronRight", size: 12 }) : checked ? jsx(Icon, { name: "check", size: 12 }) : shortcut ? jsx(Text, { size: "xs", color: "muted", mono: true, children: shortcut }) : undefined;
  const plain = !picture && !detail && !shortcut && checked === undefined && !item.items;
  const label = jsx(Text, { size: "sm", color, children: item.label });
  return jsx(Press, {
    key: item.id,
    id: `${menuId}-item-${item.id}`,
    label: item.label,
    variant: "ghost",
    compact: true,
    width: "fill",
    color,
    disabled: item.disabled,
    selected: activeId === item.id,
    a11y: {
      role: "menuitem",
      ...(checked !== undefined && { checked }),
      ...(item.items && { expanded: openId === item.id, controls: `${menuId}-menu-${item.id}` }),
    },
    onPress: () => onChoose(item),
    onHoverChange: (over: boolean) => over && onPoint(item),
    children: plain
      ? label
      : jsx(Stack, {
          direction: "row",
          gap: "md",
          align: "center",
          start: picture ? jsx(Stack, { direction: "row", gap: item.picture ? "sm" : "xs", align: "center", children: [picture, label] }) : label,
          end: detail ? jsx(Stack, { direction: "row", gap: "sm", align: "center", children: [jsx(Text, { size: "xs", color: "muted", children: detail }), mark] }) : mark,
        }),
  });
}

export interface MenuProps {
  id: string;
  key?: string | number;
  label: string;
  triggerLabel?: string;
  /** Shows only this icon on the button. */
  triggerIcon?: string;
  /** What the button shows instead of its label, such as a face. */
  trigger?: Node;
  /** How the button looks. With `trigger` or `triggerIcon` it is a compact `ghost`, unless this says something else. */
  triggerLook?: { variant?: "default" | "ghost" | "solid" | "outline" | "line"; radius?: "none" | RadiusName; flush?: boolean; selected?: boolean };
  items: readonly MenuItem[];
  /** The colors of the menu, from `design.palettes`. Without it, the menu has those of the surface that its button is in. */
  palette?: string | PaletteToken;
  placement?: Placement;
  onOpenChange?: (open: boolean) => void;
}

export const Menu = /* @__PURE__ */ (() =>
  defineInteraction("menu", {
  description: "Action menu popup with roving keyboard navigation and typeahead.",
  state: {
    ...popupFields(),
    ...menuFields(),
  },
  transitions: {
    toggle: (s, input: { initialId?: string }) => {
      s.open = !s.open;
      s.path = [];
      if (s.open && input.initialId) s.activeId = input.initialId;
    },
    close: (s) => {
      s.open = false;
    },
    ...menuTransitions,
  },
  view: (s, send, props: MenuProps) => {
    const actionable = props.items.filter(isMenuAction);
    const firstEnabled = firstLine(props.items);

    const close = () => {
      send.close({});
      props.onOpenChange?.(false);
    };

    return jsx(Stack, {
      id: props.id,
      gap: "xs",
      children: [
        jsx(Press, {
          id: `${props.id}-trigger`,
          label: props.triggerLabel ?? props.label,
          ...((props.trigger || props.triggerIcon) && { compact: true, variant: "ghost", children: props.trigger ?? jsx(Icon, { name: props.triggerIcon! }) }),
          ...props.triggerLook,
          a11y: {
            role: "button",
            expanded: s.open,
            controls: `${props.id}-menu`,
          },
          onPress: () => {
            // `s` changes at once.
            const open = !s.open;
            send.toggle({ initialId: firstEnabled });
            props.onOpenChange?.(open);
          },
          onKey: (e: KeyEvent) => {
            if (s.open || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
            send.toggle({ initialId: e.key === "ArrowDown" ? firstEnabled : actionable.findLast((it) => !it.disabled)?.id });
            props.onOpenChange?.(true);
            return true;
          },
        }),
        jsx(Overlay, {
          id: `${props.id}-overlay`,
          label: props.label,
          kind: "popover",
          open: s.open,
          anchor: `${props.id}-trigger`,
          placement: props.placement ?? "bottom-start",
          onDismiss: close,
          children: menuCard({ id: props.id, menuId: `${props.id}-menu`, label: props.label, items: props.items, palette: props.palette, state: s, send, close }),
        }),
      ],
    });
  },
}))();

// ============================================================================
// 5. Accordion & Collapsible (disclosure + roving headers)
// ============================================================================

export interface AccordionItem {
  id: string;
  title: string;
  /** A small text at the end of the title's line. */
  detail?: string;
  content: Node;
  disabled?: boolean;
}

export interface AccordionProps {
  id: string;
  key?: string | number;
  items: readonly AccordionItem[];
  multiple?: boolean;
  defaultExpanded?: string[];
}

export const Accordion = /* @__PURE__ */ (() =>
  defineInteraction("accordion", {
  description: "Expandable accordion supporting single and multi-panel disclosure.",
  state: {
    ...disclosureFields(),
    ...rovingFields(),
    initialized: flag(false),
  },
  transitions: {
    toggle: (s, input: { id: string; multiple: boolean; defaultExpanded?: string[] }) => {
      const base = s.initialized ? s.expanded : (input.defaultExpanded ?? []);
      const next = toggleDisclosure({ expanded: base }, input.id, { multiple: input.multiple });
      s.expanded = next.expanded;
      s.activeId = input.id;
      s.initialized = true;
    },
    move: (s, input: { key: string; items: { id: string; disabled?: boolean }[] }) => {
      const moved = rovingKey(s, input.key, input.items, { orientation: "vertical", loop: true });
      if (moved) s.activeId = moved.activeId;
    },
  },
  view: (s, send, props: AccordionProps) => {
    const expanded = s.initialized ? s.expanded : (props.defaultExpanded ?? []);
    const rovingItems = props.items.map((it) => ({ id: it.id, disabled: it.disabled }));

    return jsx(Surface, {
      id: props.id,
      radius: "md",
      padding: "none",
      roving: "vertical",
      active: s.activeId && `${props.id}-hdr-${s.activeId}`,
      onKey: (e: KeyEvent) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
          send.move({ key: e.key, items: rovingItems });
          return true;
        }
      },
      children: jsx(Stack, { gap: "none", divided: true, children: props.items.map((item) => {
        const open = isExpanded({ expanded }, item.id);
        return jsx(Stack, {
          key: item.id,
          gap: "none",
          children: [
            jsx(Press, {
              id: `${props.id}-hdr-${item.id}`,
              label: item.title,
              variant: "ghost",
              width: "fill",
              disabled: item.disabled,
              a11y: {
                role: "button",
                expanded: open,
                ...(open && { controls: `${props.id}-panel-${item.id}` }),
              },
              onPress: () =>
                send.toggle({
                  id: item.id,
                  multiple: Boolean(props.multiple),
                  defaultExpanded: props.defaultExpanded,
                }),
              children: jsx(Stack, {
                direction: "row",
                gap: "sm",
                align: "center",
                start: jsx(Text, { size: "sm", weight: "medium", children: item.title }),
                end: [item.detail && jsx(Text, { key: "detail", size: "xs", color: "muted", children: item.detail }), jsx(Icon, { key: "arrow", name: open ? "chevronUp" : "chevronDown", size: 12, color: "muted" })],
              }),
            }),
            open
              ? jsx(Surface, {
                  id: `${props.id}-panel-${item.id}`,
                  border: "none",
                  padding: "sm",
                  children: item.content,
                })
              : null,
          ],
        });
      }) }),
    });
  },
}))();

export interface CollapsibleProps {
  id: string;
  key?: string | number;
  label: string;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: Node;
}

export const Collapsible = /* @__PURE__ */ (() =>
  defineInteraction("collapsible", {
  description: "Standalone expandable disclosure section.",
  state: {
    open: flag(false),
    touched: flag(false),
  },
  transitions: {
    set: (s, input: { open: boolean }) => {
      s.open = input.open;
      s.touched = true;
    },
  },
  view: (s, send, props: CollapsibleProps) => {
    const isOpen = props.open !== undefined ? props.open : s.touched ? s.open : Boolean(props.defaultOpen);
    return jsx(Stack, {
      id: props.id,
      gap: "xs",
      children: [
        jsx(Press, {
          id: `${props.id}-trigger`,
          label: props.label,
          variant: "ghost",
          a11y: {
            role: "button",
            expanded: isOpen,
            ...(isOpen && { controls: `${props.id}-body` }),
          },
          onPress: () => {
            const next = !isOpen;
            send.set({ open: next });
            props.onOpenChange?.(next);
          },
          children: jsx(Stack, {
            direction: "row",
            gap: "sm",
            align: "center",
            children: [
              jsx(Icon, { name: isOpen ? "chevronDown" : "chevronRight", size: 12, color: "muted" }),
              jsx(Text, { children: props.label }),
            ],
          }),
        }),
        isOpen
          ? jsx(Stack, {
              id: `${props.id}-body`,
              gap: "xs",
              children: props.children,
            })
          : null,
      ],
    });
  },
}))();

// ============================================================================
// 6. Checkbox, Switch, and Slider (range + dragSlop=0 + keyboard)
// ============================================================================

export function Checkbox({
  id,
  label,
  checked,
  onChange,
  disabled,
  bare,
  size = "md",
}: {
  id?: string;
  key?: string | number;
  label: string;
  checked: boolean | "mixed";
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Shows only the control. The label is still there for agents and screen readers. */
  bare?: boolean;
  /** How large the label is. */
  size?: "sm" | "md";
}) {
  const box = { box: true as const, x: 1, y: 3, width: 18, height: 18, radius: 5 };
  const shapes: Drawing[] = checked
    ? [
        { ...box, color: "accent" },
        { points: checked === "mixed" ? [5.5, 12, 14.5, 12] : [5, 12, 8.5, 15.5, 15, 8.5], stroke: 2, color: "onAccent" },
      ]
    : [{ ...box, color: "surface", border: "borderStrong", borderWidth: 1.5 }];

  return jsx(Press, {
    id,
    label,
    variant: "ghost",
    flush: true,
    disabled,
    a11y: { role: "checkbox", checked },
    onPress: () => onChange(checked !== true),
    children: jsx(Stack, {
      direction: "row",
      gap: "sm",
      align: "center",
      children: [
        jsx(Canvas, { plain: true, label: `${label} checkbox`, width: bare ? 24 : 20, height: 24, shapes }),
        bare ? null : jsx(Text, { size, children: label }),
      ],
    }),
  });
}

/** The track, and the thumb with its icon. The larger ones are square enough for an icon. */
const SWITCHES = {
  md: { width: 36, height: 20, radius: 10, thumb: 15 },
  lg: { width: 46, height: 28, radius: 8, thumb: 22 },
  xl: { width: 72, height: 40, radius: 12, thumb: 32 },
} as const;

export function Switch({
  id,
  label,
  checked,
  onChange,
  disabled,
  bare,
  size = "md",
  color = "accent",
  icon,
}: {
  id?: string;
  key?: string | number;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Shows only the control. The label is still there for agents and screen readers. */
  bare?: boolean;
  /** `lg` and `xl` are for the one switch that a card is about, and have room for an `icon`. */
  size?: "md" | "lg" | "xl";
  /** The track when it's on. */
  color?: Signal | "contrast";
  /** On the thumb while it's on, with `lg` or `xl`. */
  icon?: IconName | (string & {});
}) {
  const { width, height, radius, thumb } = SWITCHES[size];
  const inset = (height - thumb) / 2;
  const top = Math.max(0, (24 - height) / 2);
  const x = 1 + (checked ? width - inset - thumb : inset);
  // An accent or a contrast that is light needs a dark thumb.
  const onTrack = !checked ? 0xffffff : color === "accent" ? "onAccent" : color === "contrast" ? "onContrast" : 0xffffff;
  const glyph = icon && size !== "md" && checked ? iconDrawing(icon, x + thumb * 0.22, top + inset + thumb * 0.22, thumb * 0.56, onTrack === 0xffffff ? 0x201914 : color) : [];
  return jsx(Press, {
    id,
    label,
    variant: "ghost",
    flush: true,
    disabled,
    a11y: { role: "switch", checked },
    onPress: () => onChange(!checked),
    children: jsx(Stack, {
      direction: "row",
      gap: "sm",
      align: "center",
      children: [
        jsx(Canvas, {
          plain: true,
          label: `${label} switch`,
          width: width + 2,
          height: Math.max(24, height),
          shapes: [
            { box: true, x: 1, y: top, width, height, radius, color: checked ? color : "borderStrong" },
            { box: true, x, y: top + inset, width: thumb, height: thumb, radius: size === "md" ? thumb / 2 : radius - inset / 2, color: onTrack, shadow: "sm" },
            ...glyph,
          ],
        }),
        bare ? null : jsx(Text, { children: label }),
      ],
    }),
  });
}

/** The thumb's middle is 9 px from the ends of a slider's drawing. */
const trackRatio = (ratio: number, width: number): number => (ratio * width - 9) / (width - 18);

export function Slider({
  id,
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  width = 160,
  disabled,
  bare,
  color = "accent",
  format = String,
  onChange,
}: {
  id?: string;
  key?: string | number;
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  width?: number;
  disabled?: boolean;
  /** Shows only the control. The label is still there for agents and screen readers. */
  bare?: boolean;
  /** `contrast` is dark on light, and light on dark. */
  color?: Signal | "contrast";
  /** What the value says next to the track, such as `1:04` for 64 seconds. */
  format?: (value: number) => string;
  onChange: (value: number) => void;
}) {
  const cfg = { min, max, step };
  const clamped = clampRange(value, cfg);
  const ratio = ratioFromRange(clamped, cfg);
  const trackW = Math.max(80, width);
  const usable = trackW - 18;
  const thumbX = 9 + Math.round(usable * ratio);
  const fillW = Math.max(4, thumbX - 9);

  const track = `${id ?? `slider-${label}`}-track`;
  const follow = ({ ratioX }: DragEvent) => {
    const next = rangeFromRatio(trackRatio(ratioX, trackW), cfg);
    if (next !== clamped) onChange(next);
  };

  return jsx(Stack, {
    direction: "row",
    gap: "sm",
    align: "center",
    children: [
      bare ? null : jsx(Text, { size: "sm", children: label }),
      jsx(Press, {
        id,
        label,
        variant: "ghost",
        flush: true,
        disabled,
        cursor: "ew-resize",
        dragSlop: 0,
        dragTrack: track,
        a11y: { role: "slider", valueMin: min, valueMax: max, valueNow: clamped },
        onPress: () => {},
        onDragStart: follow,
        onDragMove: follow,
        onKey: (e: KeyEvent) => {
          const next = rangeKey(clamped, e.key, cfg);
          if (next !== clamped) {
            onChange(next);
            return true;
          }
        },
        children: jsx(Canvas, {
          id: track,
          plain: true,
          label: `${label} track`,
          width: trackW,
          height: 24,
          shapes: [
            { box: true, x: 9, y: 10, width: usable, height: 4, radius: 2, color: "control" },
            { box: true, x: 9, y: 10, width: fillW, height: 4, radius: 2, color },
            { circle: true, x: thumbX, y: 12, radius: 7.5, color: color === "contrast" ? color : "surface", border: color, borderWidth: 2, shadow: "sm" },
          ],
        }),
      }),
      bare ? null : jsx(Text, { size: "sm", mono: true, color: "muted", children: format(clamped) }),
    ],
  });
}

export interface RangeSliderProps {
  id?: string;
  key?: string | number;
  label: string;
  value: readonly [number, number];
  min?: number;
  max?: number;
  step?: number;
  width?: number;
  disabled?: boolean;
  /** Shows only the control. The label is still there for agents and screen readers. */
  bare?: boolean;
  color?: Signal;
  onChange: (value: [number, number]) => void;
}

export function RangeSlider({
  id,
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  width = 160,
  disabled,
  bare,
  color = "accent",
  onChange,
}: RangeSliderProps) {
  const cfg = { min, max, step };
  const lo = clampRange(Math.min(value[0], value[1]), cfg);
  const hi = clampRange(Math.max(value[0], value[1]), cfg);
  const loCfg = { min, max: hi, step };
  const hiCfg = { min: lo, max, step };
  const trackW = Math.max(80, width);
  const usable = trackW - 18;
  const loX = 9 + Math.round(usable * ratioFromRange(lo, cfg));
  const hiX = 9 + Math.round(usable * ratioFromRange(hi, cfg));

  const setLo = (next: number) => {
    const clamped = clampRange(next, loCfg);
    if (clamped !== lo) onChange([clamped, hi]);
  };
  const setHi = (next: number) => {
    const clamped = clampRange(next, hiCfg);
    if (clamped !== hi) onChange([lo, clamped]);
  };

  /** The closest thumb follows the pointer. */
  const follow = ({ ratioX }: DragEvent) => {
    const at = rangeFromRatio(trackRatio(ratioX, trackW), cfg);
    if (at <= lo || (at < hi && at - lo < hi - at)) setLo(at);
    else setHi(at);
  };

  /** A thumb has the focus, and the arrow keys move it. The pointer goes to the track. */
  const thumb = (end: "min" | "max", x: number, now: number, limits: { min: number; max: number; step: number }, set: (next: number) => void) =>
    jsx(Press, {
      id: id ? `${id}-${end}` : undefined,
      label: `${label} ${end === "min" ? "minimum" : "maximum"}`,
      at: { x: (x - 12) / trackW, y: 0, width: 24 / trackW, height: 1 },
      variant: "ghost",
      flush: true,
      radius: "full",
      disabled,
      a11y: { role: "slider", valueMin: limits.min, valueMax: limits.max, valueNow: now },
      onPress: () => {},
      onKey: (e: KeyEvent) => {
        const next = rangeKey(now, e.key, limits);
        if (next === now) return false;
        set(next);
        return true;
      },
    });
  const track = `${id ?? `range-${label}`}-track`;

  return jsx(Stack, {
    id,
    label,
    direction: "row",
    gap: "sm",
    align: "center",
    children: [
      bare ? null : jsx(Text, { size: "sm", children: label }),
      jsx(Stack, {
        children: [
          jsx(Press, {
            label: `${label} track`,
            variant: "ghost",
            flush: true,
            skipTab: true,
            cursor: "ew-resize",
            dragSlop: 0,
            dragTrack: track,
            disabled,
            onPress: () => {},
            onDragStart: follow,
            onDragMove: follow,
            children: jsx(Canvas, {
              id: track,
              plain: true,
              label: `${label} range`,
              width: trackW,
              height: 24,
              shapes: [
                { box: true, x: 9, y: 10, width: usable, height: 4, radius: 2, color: "control" },
                { box: true, x: loX, y: 10, width: Math.max(4, hiX - loX), height: 4, radius: 2, color },
                { circle: true, x: loX, y: 12, radius: 7.5, color: "surface", border: color, borderWidth: 2, shadow: "sm" },
                { circle: true, x: hiX, y: 12, radius: 7.5, color: "surface", border: color, borderWidth: 2, shadow: "sm" },
              ],
            }),
          }),
          thumb("min", loX, lo, loCfg, setLo),
          thumb("max", hiX, hi, hiCfg, setHi),
        ],
      }),
      bare ? null : jsx(Text, { size: "sm", mono: true, color: "muted", children: `${lo} – ${hi}` }),
    ],
  });
}

// ============================================================================
// 7. TreeView (WAI-ARIA tree / treeitem + ArrowRight/ArrowLeft hierarchy)
// ============================================================================

export interface TreeViewProps {
  id: string;
  key?: string | number;
  label: string;
  nodes: readonly TreeNode[];
  defaultExpanded?: string[];
  selectedId?: string;
  /** The color of the selected row. */
  color?: Signal;
  onSelect?: (id: string) => void;
}

export const TreeView = /* @__PURE__ */ (() =>
  defineInteraction("tree-view", {
  description: "Hierarchical tree view with WAI-ARIA ArrowRight/ArrowLeft expand and navigation.",
  state: {
    ...treeFields(),
    initialized: flag(false),
  },
  transitions: {
    applyTree: (s, input: { activeId: string | null; expanded: string[] }) => {
      s.activeId = input.activeId;
      s.expanded = input.expanded;
      s.initialized = true;
    },
    toggle: (s, input: { id: string; defaultExpanded?: string[] }) => {
      const base = s.initialized ? s.expanded : (input.defaultExpanded ?? []);
      const next = toggleTreeNode({ activeId: input.id, expanded: base }, input.id);
      s.activeId = next.activeId;
      s.expanded = next.expanded;
      s.initialized = true;
    },
    focus: (s, input: { id: string; defaultExpanded?: string[] }) => {
      if (!s.initialized) {
        s.expanded = [...(input.defaultExpanded ?? [])];
        s.initialized = true;
      }
      s.activeId = input.id;
    },
  },
  view: (s, send, props: TreeViewProps) => {
    const expanded = s.initialized ? s.expanded : (props.defaultExpanded ?? []);
    const flat = flattenTree(props.nodes, expanded);
    const activeId = s.activeId ?? props.selectedId ?? flat[0]?.id ?? null;

    return jsx(Stack, {
      id: props.id,
      label: props.label,
      gap: "xs",
      roving: "vertical",
      active: activeId && `${props.id}-node-${activeId}`,
      a11y: { role: "tree" },
      onKey: (e: KeyEvent) => {
        if (e.key === "Enter" || e.key === " ") {
          if (activeId) {
            props.onSelect?.(activeId);
            return true;
          }
        }
        const next = treeKey({ activeId, expanded }, e.key, props.nodes);
        if (next) {
          send.applyTree(next);
          return true;
        }
      },
      children: flat.map((row) => {
        return jsx(Press, {
          key: row.id,
          id: `${props.id}-node-${row.id}`,
          label: row.label,
          variant: "ghost",
          compact: true,
          width: "fill",
          disabled: row.disabled,
          selected: row.id === activeId || row.id === props.selectedId,
          color: row.id === props.selectedId ? props.color : undefined,
          a11y: {
            role: "treeitem",
            level: row.level,
            ...(row.hasChildren && { expanded: row.expanded }),
          },
          onPress: () => {
            if (row.hasChildren) send.toggle({ id: row.id, defaultExpanded: props.defaultExpanded });
            else send.focus({ id: row.id, defaultExpanded: props.defaultExpanded });
            props.onSelect?.(row.id);
          },
          children: jsx(Stack, {
            direction: "row",
            gap: "xs",
            align: "center",
            start: jsx(Stack, {
              direction: "row",
              gap: "xs",
              align: "center",
              children: [
                // The space before a row of a lower level, and in place of the arrow.
                jsx(Canvas, { plain: true, label: "", width: (row.level - 1) * 16 + (row.hasChildren ? 1 : 13), height: 1, shapes: [] }),
                row.hasChildren && jsx(Icon, { name: row.expanded ? "chevronDown" : "chevronRight", size: 12, color: "muted" }),
                row.icon && jsx(Icon, { name: row.icon, color: "muted" }),
                jsx(Text, { size: "sm", children: row.label }),
              ],
            }),
            end: row.detail ? jsx(Text, { size: "xs", color: "muted", children: row.detail }) : undefined,
          }),
        });
      }),
    });
  },
}))();

// ============================================================================
// 8. SplitPane (resize behavior + drag handle + keyboard resizing)
// ============================================================================

export interface SplitPaneProps {
  id: string;
  key?: string | number;
  label: string;
  direction?: "horizontal" | "vertical";
  size?: number;
  defaultSize?: number;
  min?: number;
  max?: number;
  step?: number;
  onResize?: (size: number) => void;
  first: Node;
  second: Node;
}

export const SplitPane = /* @__PURE__ */ (() =>
  defineInteraction("split-pane", {
  description: "Resizable split pane with draggable divider and keyboard Arrow support.",
  state: {
    ...resizeFields(240),
    dragOrigin: number(240),
    dragging: flag(false),
    initialized: flag(false),
  },
  transitions: {
    beginDrag: (s, input: { origin: number }) => {
      s.dragOrigin = input.origin;
      s.dragging = true;
      s.size = input.origin;
      s.initialized = true;
    },
    set: (s, input: { size: number }) => {
      s.size = input.size;
      s.initialized = true;
    },
    endDrag: (s) => {
      s.dragging = false;
    },
  },
  view: (s, send, props: SplitPaneProps) => {
    const isHoriz = (props.direction ?? "horizontal") === "horizontal";
    const min = props.min ?? 120;
    const max = props.max ?? 600;
    const step = props.step ?? 16;
    const current = props.size ?? (s.initialized ? s.size : (props.defaultSize ?? 240));

    return jsx(Stack, {
      id: props.id,
      direction: isHoriz ? "row" : "column",
      gap: "xs",
      children: [
        jsx(Stack, {
          id: `${props.id}-first`,
          maxWidth: isHoriz ? current : undefined,
          gap: "none",
          // Keeps the pane as wide as its size when what is in it is narrower.
          children: isHoriz ? [props.first, jsx(Canvas, { plain: true, label: "", width: current, height: 1, shapes: [] })] : props.first,
        }),
        jsx(Stack, {
          height: isHoriz ? "fill" : undefined,
          maxWidth: isHoriz ? 24 : undefined,
          justify: "center",
          gap: "none",
          children: jsx(Press, {
            id: `${props.id}-handle`,
            label: props.label,
            flush: true,
            variant: "ghost",
            cursor: isHoriz ? "ew-resize" : "ns-resize",
            dragSlop: 0,
            a11y: { role: "slider", valueMin: min, valueMax: max, valueNow: current },
            onPress: () => {},
            onDragStart: () => send.beginDrag({ origin: current }),
            onDragMove: (e: DragEvent) => {
              const base = s.dragging ? s.dragOrigin : current;
              const next = resizeByDelta(base, isHoriz ? e.dx : e.dy, { min, max });
              send.set({ size: next });
              props.onResize?.(next);
            },
            onDragEnd: () => send.endDrag({}),
            onKey: (e: KeyEvent) => {
              const next = resizeKey(current, e.key, { min, max, step });
              if (next !== current) {
                send.set({ size: next });
                props.onResize?.(next);
                return true;
              }
            },
            children: jsx(Canvas, {
              plain: true,
              label: "",
              width: isHoriz ? 24 : 36,
              height: isHoriz ? 36 : 24,
              shapes: [{ box: true, x: isHoriz ? 9 : 0, y: isHoriz ? 0 : 9, width: isHoriz ? 6 : 36, height: isHoriz ? 36 : 6, radius: 3, color: s.dragging ? "accent" : "surface", border: s.dragging ? "accent" : "borderStrong" }],
            }),
          }),
        }),
        jsx(Stack, {
          id: `${props.id}-second`,
          width: isHoriz ? "fill" : undefined,
          children: props.second,
        }),
      ],
    });
  },
}))();

// ============================================================================
// 9. ReorderList (pointer drag + Alt+Arrow keyboard reordering)
// ============================================================================

export interface ReorderItem {
  id: string;
  label: string;
  disabled?: boolean;
}

export interface ReorderListProps<T extends ReorderItem = ReorderItem> {
  id: string;
  key?: string | number;
  label: string;
  orientation?: "horizontal" | "vertical";
  items: readonly T[];
  onReorder: (items: T[]) => void;
  renderItem?: (item: T, index: number) => Node;
}

const ReorderWidget = /* @__PURE__ */ (() =>
  defineInteraction("reorder-list", {
    description: "List that people reorder by dragging, with Alt and an arrow, or by picking an item up with Space.",
    state: { ...draggedOrderFields(), held: optional(text()) },
    transitions: {
      ...draggedOrderTransitions,
      /** Space picks an item up. The app gets the new order when it's put down. */
      pickUp: (s, input: { id: string }) => {
        s.held = input.id;
        s.order = [];
      },
      putDown: (s) => {
        s.held = null;
        s.order = [];
      },
    },
    view: (s, send, props: ReorderListProps) => {
      const items = inDraggedOrder(props.items, s.order);
      const isRow = props.orientation === "horizontal";
      return jsx(Stack, {
        id: props.id,
        label: props.label,
        direction: isRow ? "row" : "column",
        gap: "xs",
        children: items.map((item, idx) =>
          jsx(Press, {
            key: item.id,
            id: `${props.id}-item-${item.id}`,
            label: item.label,
            variant: "outline",
            disabled: item.disabled,
            selected: s.held === item.id || undefined,
            shadow: s.held === item.id ? "lg" : undefined,
            onPress: () => {},
            onBlur: () => s.held === item.id && send.putDown({}),
            ...(!item.disabled &&
              reorderDrag({ id: item.id, items: props.items, order: s.order, prefix: `${props.id}-item-`, axis: isRow ? "x" : "y", send, onReorder: props.onReorder })),
            onKey: (e: KeyEvent) => {
              const isHeld = s.held === item.id;
              if (e.key === " " || (isHeld && e.key === "Enter")) {
                if (isHeld && items.some(({ id }, index) => id !== props.items[index]!.id)) props.onReorder([...items]);
                if (isHeld) send.putDown({});
                else send.pickUp({ id: item.id });
                return true;
              }
              if (isHeld && e.key === "Escape") {
                send.putDown({});
                return true;
              }
              const moved = reorderKey(items, idx, e.key, e.alt || isHeld);
              if (isHeld && (moved || e.key.startsWith("Arrow"))) {
                if (moved) send.arrange({ order: moved.items.map(({ id }) => id) });
                return true;
              }
              if (moved) {
                props.onReorder(moved.items);
                return true;
              }
            },
            children: props.renderItem
              ? props.renderItem(item, idx)
              : jsx(Stack, {
                  direction: "row",
                  gap: "sm",
                  align: "center",
                  children: [
                    jsx(Text, { size: "xs", color: "muted", children: "⋮⋮" }),
                    jsx(Text, { children: item.label }),
                  ],
                }),
          }),
        ),
      });
    },
  }))();

/** The dragged item follows the pointer, and the others make room. `onReorder` gets the new order at the release. */
export function ReorderList<T extends ReorderItem>(props: ReorderListProps<T>) {
  return jsx(ReorderWidget, props as unknown as ReorderListProps);
}

// ============================================================================
// 10. VirtualList (windowed scrolling rendering only visible slice + overscan)
// ============================================================================

export interface VirtualListProps {
  id: string;
  key?: string | number;
  label: string;
  count: number;
  itemHeight: number;
  height: number;
  overscan?: number;
  scrollTop?: number;
  onScroll?: (scrollTop: number, atEnd: boolean) => void;
  renderItem: (index: number) => Node;
}

export const VirtualList = /* @__PURE__ */ (() =>
  defineInteraction("virtual-list", {
    description: "Windowed scrolling list that dynamically re-windows on Native and Web scroll events.",
    state: {
      scrollTop: number(0),
    },
    transitions: {
      scroll: (s, input: { top: number }) => {
        s.scrollTop = Math.max(0, input.top);
      },
    },
    view: (s, send, props: VirtualListProps) => {
      const effectiveTop = props.scrollTop ?? s.scrollTop;
      const win = computeVirtualWindow({
        count: props.count,
        itemHeight: props.itemHeight,
        viewportHeight: props.height,
        scrollTop: effectiveTop,
        overscan: props.overscan ?? 3,
      });
      return jsx(Scroll, {
        id: props.id,
        label: props.label,
        maxHeight: props.height,
        gap: "none",
        contentHeight: win.totalHeight,
        contentOffset: win.offsetTop,
        scrollTop: props.scrollTop,
        onScroll: (top: number, atEnd: boolean) => {
          send.scroll({ top });
          props.onScroll?.(top, atEnd);
        },
        children: win.visibleIndices.map((idx) =>
          jsx(Stack, {
            key: idx,
            children: props.renderItem(idx),
          }),
        ),
      });
    },
  }))();

// ============================================================================
// 11. Listbox (single/multi selection + Shift+Click range + Cmd toggle + typeahead)
// ============================================================================

export interface ListboxOption {
  id: string;
  label: string;
  disabled?: boolean;
}

export interface ListboxProps {
  id: string;
  key?: string | number;
  label: string;
  options: readonly ListboxOption[];
  mode?: "single" | "multiple";
  selected?: string[];
  defaultSelected?: string[];
  disallowEmpty?: boolean;
  onSelectionChange?: (ids: string[]) => void;
}

export const Listbox = /* @__PURE__ */ (() =>
  defineInteraction("listbox", {
  description: "Selectable list supporting single/multi selection, Shift+Click ranges, and typeahead.",
  state: {
    ...selectionFields(),
    ...rovingFields(),
    ...typeaheadFields(),
    initialized: flag(false),
  },
  transitions: {
    applySelection: (s, input: { selected: string[]; anchorId: string | null; activeId?: string | null }) => {
      s.selected = input.selected;
      s.anchorId = input.anchorId;
      if (input.activeId !== undefined) s.activeId = input.activeId;
      s.initialized = true;
    },
    key: (s, input: { key: string; text: string; items: { id: string; label: string; disabled?: boolean }[] }, ctx) => {
      const moved = rovingKey(s, input.key, input.items, { orientation: "vertical", loop: true });
      if (moved) {
        s.activeId = moved.activeId;
        return;
      }
      if (input.text.length === 1) {
        const matched = typeaheadKey(s, input.text, input.items, ctx.now, { activeId: s.activeId });
        if (matched) {
          s.buffer = matched.buffer;
          s.lastAt = matched.lastAt;
          if (matched.matchedId) s.activeId = matched.matchedId;
        }
      }
    },
  },
  view: (s, send, props: ListboxProps) => {
    const mode = props.mode ?? "single";
    const curSelected = props.selected ?? (s.initialized ? s.selected : (props.defaultSelected ?? []));
    const curState = { selected: curSelected, anchorId: s.anchorId };
    const orderedIds = props.options.filter((o) => !o.disabled).map((o) => o.id);
    const rovingItems = props.options.map((o) => ({ id: o.id, label: o.label, disabled: o.disabled }));

    const commitSelection = (next: { selected: string[]; anchorId: string | null }, activeId?: string | null) => {
      send.applySelection({ ...next, activeId });
      props.onSelectionChange?.(next.selected);
    };

    return jsx(Surface, {
      id: props.id,
      label: props.label,
      padding: "xs",
      roving: "vertical",
      active: s.activeId && `${props.id}-opt-${s.activeId}`,
      a11y: { role: "listbox" },
      onKey: (e: KeyEvent) => {
        if (e.mod && e.key.toLowerCase() === "a" && mode === "multiple") {
          commitSelection(selectAll(orderedIds, { mode }), s.activeId);
          return true;
        }
        if ((e.key === " " || e.key === "Enter") && s.activeId) {
          const next = mode === "multiple"
            ? toggleItem(curState, s.activeId, { mode, disallowEmpty: props.disallowEmpty })
            : selectItem(curState, s.activeId, { mode, disallowEmpty: props.disallowEmpty });
          commitSelection(next, s.activeId);
          return true;
        }
        if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End" || e.text.length === 1) {
          send.key({ key: e.key, text: e.text, items: rovingItems });
          return true;
        }
      },
      children: props.options.map((opt) =>
        jsx(Press, {
          key: opt.id,
          id: `${props.id}-opt-${opt.id}`,
          label: opt.label,
          variant: "ghost",
          disabled: opt.disabled,
          selected: isSelected(curState, opt.id),
          a11y: { role: "option" },
          onPress: (ev?: PressEvent) => {
            let next;
            if (mode === "multiple" && ev?.shift) {
              next = selectRange(curState, opt.id, orderedIds, { mode });
            } else if (mode === "multiple" && ev?.mod) {
              next = toggleItem(curState, opt.id, { mode, disallowEmpty: props.disallowEmpty });
            } else {
              next = selectItem(curState, opt.id, { mode, disallowEmpty: props.disallowEmpty });
            }
            commitSelection(next, opt.id);
          },
        }),
      ),
    });
  },
}))();

// ============================================================================
// 12. Dialog (self-managed or controlled Modal) & Tooltip (hover-anchored)
// ============================================================================

export interface DialogProps {
  id?: string;
  key?: string | number;
  title: string;
  open?: boolean;
  trigger?: string;
  onOpenChange?: (open: boolean) => void;
  onDismiss?: () => void;
  footer?: Node;
  children?: Node;
}

const ManagedDialog = /* @__PURE__ */ (() =>
  defineInteraction("dialog", {
  description: "Modal dialog with trigger button, focus trap, and Escape dismissal.",
  state: {
    ...popupFields(),
  },
  transitions: {
    open: (s) => { s.open = true; },
    close: (s) => { s.open = false; },
  },
  view: (s, send, props: DialogProps & { id: string; trigger: string }) =>
    jsx(Stack, {
      id: props.id,
      gap: "xs",
      children: [
        jsx(Press, {
          id: `${props.id}-trigger`,
          label: props.trigger,
          a11y: { role: "button", expanded: s.open },
          onPress: () => {
            send.open({});
            props.onOpenChange?.(true);
          },
        }),
        jsx(Overlay, {
          id: `${props.id}-modal`,
          open: s.open,
          label: props.title,
          kind: "modal",
          onDismiss: () => {
            send.close({});
            props.onDismiss?.();
            props.onOpenChange?.(false);
          },
          children: jsx(Surface, {
            color: "surface",
            border: "strong",
            radius: "lg",
            padding: "md",
            shadow: "lg",
            label: props.title,
            children: jsx(Stack, {
              gap: "md",
              children: [
                jsx(Text, { size: "lg", role: "heading", children: props.title }),
                props.children,
                props.footer,
              ],
            }),
          }),
        }),
      ],
    }),
}))();

export function Dialog(props: DialogProps) {
  if (props.trigger !== undefined && props.open === undefined) {
    return jsx(ManagedDialog, { ...props, id: props.id ?? props.title, trigger: props.trigger });
  }
  return jsx(Overlay, {
    id: props.id,
    open: Boolean(props.open),
    label: props.title,
    kind: "modal",
    onDismiss: () => {
      props.onDismiss?.();
      props.onOpenChange?.(false);
    },
    children: jsx(Surface, {
      color: "surface",
      border: "strong",
      radius: "lg",
      padding: "md",
      shadow: "lg",
      label: props.title,
      children: jsx(Stack, {
        gap: "md",
        children: [
          jsx(Text, { size: "lg", role: "heading", children: props.title }),
          props.children,
          props.footer,
        ],
      }),
    }),
  });
}

export interface TooltipProps {
  id: string;
  key?: string | number;
  content: string;
  placement?: Placement;
  children: Node;
}

export const Tooltip = /* @__PURE__ */ (() =>
  defineInteraction("tooltip", {
  description: "Hover-triggered anchored tooltip.",
  state: {
    open: flag(false),
  },
  transitions: {
    hover: (s, input: { hovered: boolean }) => {
      s.open = input.hovered;
    },
  },
  view: (s, send, props: TooltipProps) =>
    jsx(Stack, {
      id: props.id,
      gap: "xs",
      children: [
        jsx(Stack, {
          id: `${props.id}-anchor`,
          onHoverChange: (hovered: boolean) => send.hover({ hovered }),
          children: props.children,
        }),
        jsx(Overlay, {
          id: `${props.id}-tip`,
          label: props.content,
          kind: "toast",
          open: s.open,
          anchor: `${props.id}-anchor`,
          placement: props.placement ?? "top",
          children: jsx(Surface, {
            color: "contrast",
            padding: "xs",
            radius: "sm",
            children: jsx(Text, { size: "xs", children: props.content }),
          }),
        }),
      ],
    }),
}))();

// ============================================================================
// 13. CommandPalette (modal + live search + grouped commands + shortcuts)
// ============================================================================

export interface CommandItem {
  id: string;
  label: string;
  icon?: IconName | (string & {});
  /** Shown before the label instead of an icon, such as an `Avatar`. */
  picture?: Node;
  /** Muted text at the end. */
  detail?: string;
  shortcut?: string;
  disabled?: boolean;
  /** Opens another list instead of running something. */
  page?: CommandPage;
  onSelect?: () => void;
}

/** A list that an item opens. Its last item, Escape, and Backspace in the empty field go back. */
export interface CommandPage {
  title: string;
  placeholder?: string;
  groups: readonly CommandGroup[];
}

export interface CommandGroup {
  heading?: string;
  items: readonly CommandItem[];
}

export interface CommandPaletteProps {
  id: string;
  key?: string | number;
  /** Not needed with `inline`. */
  open?: boolean;
  /** Always there, as a part of the page. It stays open after a command. */
  inline?: boolean;
  label?: string;
  inputLabel?: string;
  placeholder?: string;
  groups: readonly CommandGroup[];
  /** More items for what was typed, such as search results. `page` is the `id` of the item that opened the list. */
  extraItems?: (query: string, page?: string) => readonly CommandItem[];
  /** What the last command did, below the list. */
  status?: Node;
  onDismiss?: () => void;
}

const COMMAND_BACK = "go-back";

/** The list that shows: the first one, or that of the item that was opened. */
function commandPage(props: CommandPaletteProps, page: string | null): CommandPage | undefined {
  return page === null ? undefined : props.groups.flatMap(({ items }) => items).find(({ id }) => id === page)?.page;
}

function commandGroups(props: CommandPaletteProps, page: string | null, query: string): CommandGroup[] {
  const typed = query.trim().toLowerCase();
  const isLike = (label = "") => label.toLowerCase().includes(typed);
  const shown = commandPage(props, page);
  const back: CommandGroup[] = shown ? [{ items: [{ id: COMMAND_BACK, label: "Go back", icon: "arrow-left" }] }] : [];
  const extra = props.extraItems?.(query, shown ? page! : undefined) ?? [];
  const found = [...(shown?.groups ?? props.groups), ...back].map(({ heading, items }) => ({ heading, items: items.filter(({ label }) => !typed || isLike(label) || isLike(heading)) }));
  return [...found, { items: extra }].filter(({ items }) => items.length > 0);
}

export const CommandPalette = /* @__PURE__ */ (() =>
  defineInteraction("command-palette", {
    description: "Command palette with live search, groups, and pages, in a modal or in the page.",
    state: {
      query: text(""),
      /** The item whose list is open. */
      page: optional(text()),
      ...rovingFields(),
    },
    transitions: {
      search: (s, input: { query: string; firstId: string | null }) => {
        s.query = input.query;
        s.activeId = input.firstId;
      },
      move: (s, input: { key: string; items: { id: string; disabled?: boolean }[] }) => {
        const moved = rovingKey(s, input.key, input.items, { orientation: "vertical", loop: true });
        if (moved) s.activeId = moved.activeId;
      },
      show: (s, { page }: { page: string | null }) => {
        s.page = page;
        s.query = "";
        s.activeId = null;
      },
    },
    view: (s, send, props: CommandPaletteProps) => {
      const page = commandPage(props, s.page);
      const groups = commandGroups(props, s.page, s.query);
      const flat = groups.flatMap((g) => g.items);
      const rovingItems = flat.map((it) => ({ id: it.id, disabled: it.disabled }));
      const activeItem = flat.find((it) => it.id === s.activeId && !it.disabled) ?? flat.find((it) => !it.disabled);
      const label = props.label ?? "Command Palette";

      const close = () => {
        send.show({ page: null });
        props.onDismiss?.();
      };
      const execute = (it: CommandItem) => {
        if (it.disabled) return;
        if (it.page) return send.show({ page: it.id });
        if (page && it.id === COMMAND_BACK) return send.show({ page: null });
        if (props.inline) send.show({ page: null });
        else close();
        it.onSelect?.();
      };
      const row = (item: CommandItem) => {
        const start = item.picture ?? (item.icon && jsx(Icon, { name: item.icon, color: activeItem?.id === item.id ? "accent" : "muted" }));
        const hasEnd = Boolean(item.shortcut || item.detail || item.page);
        if (!start && !hasEnd) return jsx(Text, { children: item.label });
        return jsx(Stack, {
          direction: "row",
          gap: "md",
          align: "center",
          start: jsx(Stack, { direction: "row", gap: "sm", align: "center", children: [start, jsx(Text, { color: "text", children: item.label })] }),
          end:
            hasEnd &&
            jsx(Stack, {
              direction: "row",
              gap: "xs",
              align: "center",
              children: [
                item.detail && jsx(Text, { size: "xs", color: "muted", children: item.detail }),
                item.shortcut && jsx(Kbd, { children: item.shortcut }),
                item.page && jsx(Icon, { name: "chevronRight", size: 12, color: "muted" }),
              ],
            }),
        });
      };

      const band = (padding: "sm" | "md", children: Node) => jsx(Surface, { color: "surface", border: "none", radius: "lg", padding, children });
      const card = jsx(Surface, {
        color: "surface",
        border: props.inline ? undefined : "strong",
        radius: "lg",
        padding: "none",
        shadow: props.inline ? "md" : "lg",
        label,
        children: jsx(Stack, {
          gap: "none",
          divided: true,
          children: [
            band("md", jsx(Stack, {
              direction: "row",
              gap: "xs",
              align: "center",
              children: [
                jsx(Icon, { name: "search", color: "muted" }),
                page && jsx(Surface, { color: "control", border: "none", radius: "sm", padding: "xs", children: jsx(Text, { size: "xs", children: page.title }) }),
                jsx(Input, {
                  id: `${props.id}-search`,
                  label: props.inputLabel ?? "Command Search",
                  placeholder: page ? (page.placeholder ?? "Filter...") : (props.placeholder ?? "Type a command..."),
                  value: s.query,
                  width: "fill",
                  variant: "plain",
                  a11y: {
                    role: "combobox",
                    expanded: flat.length > 0,
                    ...(flat.length > 0 && { controls: `${props.id}-listbox` }),
                    ...(activeItem && { activeDescendant: `${props.id}-cmd-${activeItem.id}` }),
                  },
                  onChange: (query: string) => {
                    const first = commandGroups(props, s.page, query)
                      .flatMap(({ items }) => items)
                      .find((it) => !it.disabled);
                    send.search({ query, firstId: first?.id ?? null });
                  },
                  onKey: (e: KeyEvent) => {
                    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") send.move({ key: e.key, items: rovingItems });
                    else if (e.key === "Enter" && activeItem) execute(activeItem);
                    else if (page && (e.key === "Escape" || (e.key === "Backspace" && !s.query))) send.show({ page: null });
                    else return;
                    return true;
                  },
                }),
              ],
            })),
            band("sm", flat.length === 0
              ? jsx(Text, { size: "sm", color: "muted", align: "center", children: "No matching commands" })
              : jsx(Scroll, {
                  id: `${props.id}-listbox`,
                  label: props.label ?? "Command Results",
                  maxHeight: 340,
                  gap: "sm",
                  a11y: { role: "listbox" },
                  children: groups.map((group, index) =>
                    jsx(Stack, {
                      key: group.heading ?? `group-${index}`,
                      gap: props.inline ? "none" : "xs",
                      children: [
                        group.heading && jsx(Stack, { indent: "sm", children: jsx(Text, { size: "xs", color: "muted", children: group.heading }) }),
                        ...group.items.map((item) =>
                          jsx(Press, {
                            key: item.id,
                            id: `${props.id}-cmd-${item.id}`,
                            label: item.label,
                            variant: "ghost",
                            keepFocus: true,
                            width: "fill",
                            disabled: item.disabled,
                            selected: activeItem?.id === item.id,
                            color: activeItem?.id === item.id ? "accent" : undefined,
                            a11y: { role: "option" },
                            onPress: () => execute(item),
                            children: row(item),
                          }),
                        ),
                      ],
                    }),
                  ),
                })),
            props.status && band("sm", props.status),
          ],
        }),
      });
      if (props.inline) return card;
      return jsx(Overlay, { id: `${props.id}-overlay`, open: Boolean(props.open), kind: "modal", label, dismissOnEscape: !page, onDismiss: close, children: card });
    },
  }))();

// ============================================================================
// 14. ContextMenu (right-click anchorPoint menu with roving + typeahead)
// ============================================================================

export interface ContextMenuProps {
  id: string;
  key?: string | number;
  label: string;
  items: readonly MenuItem[];
  children: Node;
}

export const ContextMenu = /* @__PURE__ */ (() =>
  defineInteraction("context-menu", {
    description: "Right-click context menu anchored at cursor coordinates.",
    state: {
      ...popupFields(),
      ...menuFields(),
      anchorX: number(0),
      anchorY: number(0),
    },
    transitions: {
      openAt: (s, input: { x: number; y: number; initialId?: string }) => {
        s.open = true;
        s.path = [];
        s.anchorX = Math.round(input.x);
        s.anchorY = Math.round(input.y);
        if (input.initialId) s.activeId = input.initialId;
      },
      close: (s) => {
        s.open = false;
      },
      ...menuTransitions,
    },
    view: (s, send, props: ContextMenuProps) => {
      return jsx(Stack, {
        id: props.id,
        children: [
          jsx(Stack, {
            id: `${props.id}-target`,
            onContextMenu: (pt: { x: number; y: number }) => send.openAt({ x: pt.x, y: pt.y, initialId: firstLine(props.items) }),
            children: props.children,
          }),
          jsx(Overlay, {
            id: `${props.id}-overlay`,
            label: props.label,
            kind: "popover",
            open: s.open,
            anchorPoint: { x: s.anchorX, y: s.anchorY },
            placement: "bottom-start",
            onDismiss: () => send.close({}),
            children: menuCard({ id: props.id, menuId: `${props.id}-menu`, label: props.label, items: props.items, state: s, send, close: () => send.close({}) }),
          }),
        ],
      });
    },
  }))();

// ============================================================================
// 15. Calendar & DatePicker (deterministic zero-Date Gregorian grid + Popover)
// ============================================================================

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

function parseIsoDate(iso?: string): { year: number; month: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
  if (!m) return { year: 2026, month: 1, day: 1 };
  const year = Number(m[1]);
  const month = Math.max(1, Math.min(12, Number(m[2])));
  const day = Math.max(1, Math.min(daysInMonth(year, month), Number(m[3])));
  return { year, month, day };
}

function formatIsoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export interface DateRange {
  start: string | null;
  end: string | null;
}

export interface CalendarProps {
  id: string;
  key?: string | number;
  label: string;
  mode?: "single" | "multiple" | "range";
  value?: string;
  defaultValue?: string;
  range?: DateRange;
  dates?: readonly string[];
  onChange?: (isoDate: string) => void;
  onRangeChange?: (range: DateRange) => void;
  onDatesChange?: (dates: string[]) => void;
}

export const Calendar = /* @__PURE__ */ (() =>
  defineInteraction("calendar", {
    description: "Deterministic Gregorian calendar supporting single, range, and multi-date selection with 2D grid navigation.",
    state: {
      viewYear: number(0),
      viewMonth: number(0),
      selectedDate: optional(text()),
      focusedDate: optional(text()),
      rangeStart: optional(text()),
      rangeEnd: optional(text()),
      multiDates: list(text()),
      initializedMulti: flag(false),
    },
    transitions: {
      shiftMonth: (s, input: { delta: number; baseYear: number; baseMonth: number }) => {
        let y = input.baseYear;
        let m = input.baseMonth + input.delta;
        while (m < 1) {
          m += 12;
          y -= 1;
        }
        while (m > 12) {
          m -= 12;
          y += 1;
        }
        s.viewYear = y;
        s.viewMonth = m;
      },
      pick: (s, input: { date: string }) => {
        s.selectedDate = input.date;
        s.focusedDate = input.date;
      },
      pickRange: (s, input: { start: string | null; end: string | null; focus: string }) => {
        s.rangeStart = input.start;
        s.rangeEnd = input.end;
        s.focusedDate = input.focus;
      },
      pickMulti: (s, input: { dates: string[]; focus: string }) => {
        s.multiDates = input.dates;
        s.focusedDate = input.focus;
        s.initializedMulti = true;
      },
      focus: (s, input: { date: string }) => {
        s.focusedDate = input.date;
      },
    },
    view: (s, send, props: CalendarProps) => {
      const mode = props.mode ?? "single";
      const curRange: DateRange = props.range !== undefined ? props.range : { start: s.rangeStart, end: s.rangeEnd };
      const curDates: string[] = props.dates !== undefined ? [...props.dates] : (s.initializedMulti ? s.multiDates : []);
      const selected = props.value ?? s.selectedDate ?? props.defaultValue ?? "2026-01-01";
      const seedIso =
        mode === "range"
          ? (curRange.start ?? props.defaultValue ?? "2026-01-01")
          : mode === "multiple"
            ? (curDates[0] ?? props.defaultValue ?? "2026-01-01")
            : selected;
      const parsed = parseIsoDate(seedIso);
      const year = s.viewYear > 0 ? s.viewYear : parsed.year;
      const month = s.viewMonth >= 1 && s.viewMonth <= 12 ? s.viewMonth : parsed.month;
      const totalDays = daysInMonth(year, month);
      const dayList = Array.from({ length: totalDays }, (_, i) => {
        const day = i + 1;
        return { id: formatIsoDate(year, month, day), day };
      });
      const focused = s.focusedDate ?? seedIso;

      const handlePick = (iso: string) => {
        if (mode === "range") {
          let next: DateRange;
          if (!curRange.start || (curRange.start && curRange.end)) {
            next = { start: iso, end: null };
          } else if (iso < curRange.start) {
            next = { start: iso, end: curRange.start };
          } else {
            next = { start: curRange.start, end: iso };
          }
          send.pickRange({ start: next.start, end: next.end, focus: iso });
          props.onRangeChange?.(next);
          return;
        }
        if (mode === "multiple") {
          const exists = curDates.includes(iso);
          const next = exists ? curDates.filter((d) => d !== iso) : [...curDates, iso];
          send.pickMulti({ dates: next, focus: iso });
          props.onDatesChange?.(next);
          return;
        }
        send.pick({ date: iso });
        props.onChange?.(iso);
      };

      const isDateSelected = (iso: string): boolean => {
        if (mode === "range") {
          if (iso === curRange.start || iso === curRange.end) return true;
          return Boolean(curRange.start && curRange.end && iso >= curRange.start && iso <= curRange.end);
        }
        if (mode === "multiple") return curDates.includes(iso);
        return iso === selected;
      };

      return jsx(Surface, {
        id: props.id,
        label: props.label,
        padding: "sm",
        children: jsx(Stack, {
          gap: "sm",
          children: [
            jsx(Stack, {
              direction: "row",
              align: "center",
              gap: "sm",
              start: jsx(Press, {
                id: `${props.id}-prev`,
                label: "Previous Month",
                compact: true,
                variant: "ghost",
                onPress: () => send.shiftMonth({ delta: -1, baseYear: year, baseMonth: month }),
                children: jsx(Text, { children: "‹" }),
              }),
              end: jsx(Press, {
                id: `${props.id}-next`,
                label: "Next Month",
                compact: true,
                variant: "ghost",
                onPress: () => send.shiftMonth({ delta: 1, baseYear: year, baseMonth: month }),
                children: jsx(Text, { children: "›" }),
              }),
              children: jsx(Text, { weight: "bold", children: `${MONTH_NAMES[month - 1]} ${year}` }),
            }),
            jsx(Grid, {
              id: `${props.id}-grid`,
              label: props.label,
              columns: 7,
              gap: "xs",
              roving: "both",
              active: focused && `${props.id}-day-${focused}`,
              a11y: { role: "grid" },
              onKey: (e: KeyEvent) => {
                if ((e.key === "Enter" || e.key === " ") && focused) {
                  handlePick(focused);
                  return true;
                }
                const moved = rovingKey({ activeId: focused }, e.key, dayList, { orientation: "grid", columns: 7, loop: false });
                if (moved?.activeId) {
                  send.focus({ date: moved.activeId });
                  return true;
                }
              },
              children: dayList.map(({ id: iso, day }) => {
                const isSel = isDateSelected(iso);
                return jsx(Press, {
                  key: iso,
                  id: `${props.id}-day-${iso}`,
                  label: iso,
                  compact: true,
                  variant: isSel ? "solid" : "ghost",
                  color: isSel ? "accent" : undefined,
                  selected: isSel || iso === focused,
                  a11y: { role: "gridcell" },
                  onPress: () => handlePick(iso),
                  children: jsx(Text, { size: "xs", mono: true, children: String(day) }),
                });
              }),
            }),
          ],
        }),
      });
    },
  }))();

export interface DatePickerProps {
  id: string;
  key?: string | number;
  label: string;
  mode?: "single" | "multiple" | "range";
  value?: string;
  defaultValue?: string;
  range?: DateRange;
  dates?: readonly string[];
  placeholder?: string;
  disabled?: boolean;
  placement?: Placement;
  onChange?: (isoDate: string) => void;
  onRangeChange?: (range: DateRange) => void;
  onDatesChange?: (dates: string[]) => void;
}

export const DatePicker = /* @__PURE__ */ (() =>
  defineInteraction("date-picker", {
    description: "Anchored calendar date picker supporting single, range, and multi-date modes with Escape focus recovery.",
    state: {
      ...popupFields(),
      selectedDate: optional(text()),
      rangeStart: optional(text()),
      rangeEnd: optional(text()),
      multiDates: list(text()),
      initializedMulti: flag(false),
    },
    transitions: {
      toggle: (s) => { s.open = !s.open; },
      close: (s) => { s.open = false; },
      pick: (s, input: { date: string }) => {
        s.selectedDate = input.date;
        s.open = false;
      },
      pickRange: (s, input: { start: string | null; end: string | null }) => {
        s.rangeStart = input.start;
        s.rangeEnd = input.end;
        if (input.start && input.end) s.open = false;
      },
      pickMulti: (s, input: { dates: string[] }) => {
        s.multiDates = input.dates;
        s.initializedMulti = true;
      },
    },
    view: (s, send, props: DatePickerProps) => {
      const mode = props.mode ?? "single";
      const current = props.value ?? s.selectedDate ?? "";
      const curRange: DateRange = props.range !== undefined ? props.range : { start: s.rangeStart, end: s.rangeEnd };
      const curDates: string[] = props.dates !== undefined ? [...props.dates] : (s.initializedMulti ? s.multiDates : []);
      const displayText =
        mode === "range"
          ? (curRange.start && curRange.end ? `${curRange.start} → ${curRange.end}` : curRange.start ? `${curRange.start} → …` : "")
          : mode === "multiple"
            ? (curDates.length > 0 ? `${curDates.length} date${curDates.length === 1 ? "" : "s"}` : "")
            : current;

      return jsx(Stack, {
        id: props.id,
        gap: "xs",
        children: [
          jsx(Press, {
            id: `${props.id}-trigger`,
            label: props.label,
            variant: "outline",
            disabled: props.disabled,
            a11y: {
              role: "combobox",
              expanded: s.open,
              ...(s.open && { controls: `${props.id}-cal` }),
            },
            onPress: () => send.toggle({}),
            children: jsx(Stack, {
              direction: "row",
              gap: "sm",
              align: "center",
              children: [
                jsx(Text, { mono: true, color: displayText ? "text" : "muted", children: displayText || (props.placeholder ?? "Select date") }),
                jsx(Icon, { name: "chevronDown", size: 16, color: "muted" }),
              ],
            }),
          }),
          jsx(Overlay, {
            id: `${props.id}-overlay`,
            label: `${props.label} Calendar`,
            kind: "popover",
            open: s.open,
            anchor: `${props.id}-trigger`,
            placement: props.placement ?? "bottom-start",
            onDismiss: () => send.close({}),
            children: jsx(Calendar, {
              id: `${props.id}-cal`,
              label: props.label,
              mode,
              value: current || undefined,
              defaultValue: props.defaultValue ?? "2026-01-01",
              range: mode === "range" ? curRange : undefined,
              dates: mode === "multiple" ? curDates : undefined,
              onChange: (date: string) => {
                send.pick({ date });
                props.onChange?.(date);
              },
              onRangeChange: (r: DateRange) => {
                send.pickRange(r);
                props.onRangeChange?.(r);
              },
              onDatesChange: (ds: string[]) => {
                send.pickMulti({ dates: ds });
                props.onDatesChange?.(ds);
              },
            }),
          }),
        ],
      });
    },
  }))();

// ============================================================================
// 16. DataTable (sortable columns + multi-row selection + optional virtualization)
// ============================================================================

export interface DataTableColumn {
  key: string;
  label: string;
  sortable?: boolean;
  /** In pixels, for a short value such as a status. The other columns share the rest. */
  width?: number;
  /** Numbers are at the end by default, and everything else at the start. */
  align?: "start" | "end";
  /** What it says for a value, such as "Jun 12" for a date. Rows are sorted by the value itself. */
  format?: (value: any) => string;
}

export interface DataTableRow {
  id: string;
  [key: string]: any;
}

export interface DataTableProps {
  id: string;
  key?: string | number;
  label: string;
  columns: readonly DataTableColumn[];
  rows: readonly DataTableRow[];
  selectable?: "none" | "single" | "multiple";
  selected?: string[];
  onSelectionChange?: (ids: string[]) => void;
  onRowPress?: (id: string) => void;
  maxHeight?: number;
  itemHeight?: number;
}

export const DataTable = /* @__PURE__ */ (() =>
  defineInteraction("data-table", {
    description: "Sortable, selectable data table with WAI-ARIA grid/gridcell semantics.",
    state: {
      sortKey: optional(text()),
      sortDir: text("asc"),
      ...selectionFields(),
      ...rovingFields(),
      scrollTop: number(0),
      initialized: flag(false),
    },
    transitions: {
      sort: (s, input: { key: string }) => {
        if (s.sortKey === input.key) {
          s.sortDir = s.sortDir === "asc" ? "desc" : "asc";
        } else {
          s.sortKey = input.key;
          s.sortDir = "asc";
        }
      },
      applySelection: (s, input: { selected: string[]; anchorId: string | null; activeId?: string | null }) => {
        s.selected = input.selected;
        s.anchorId = input.anchorId;
        if (input.activeId !== undefined) s.activeId = input.activeId;
        s.initialized = true;
      },
      scroll: (s, input: { top: number }) => {
        s.scrollTop = Math.max(0, input.top);
      },
    },
    view: (s, send, props: DataTableProps) => {
      const mode = props.selectable ?? "none";
      const sorted = [...props.rows];
      if (s.sortKey) {
        const k = s.sortKey;
        const dir = s.sortDir === "desc" ? -1 : 1;
        sorted.sort((a, b) => {
          const av = a[k];
          const bv = b[k];
          if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
          return String(av ?? "").localeCompare(String(bv ?? "")) * dir;
        });
      }
      const orderedIds = sorted.map((r) => r.id);
      const curSelected = props.selected ?? (s.initialized ? s.selected : []);
      const curSelState = { selected: curSelected, anchorId: s.anchorId };

      const useVirtual = props.maxHeight !== undefined && props.itemHeight !== undefined && sorted.length > 50;
      const win = useVirtual
        ? computeVirtualWindow({
            count: sorted.length,
            itemHeight: props.itemHeight!,
            viewportHeight: props.maxHeight!,
            scrollTop: s.scrollTop,
            overscan: 3,
          })
        : null;
      const visibleRows = win ? win.visibleIndices.map((idx) => sorted[idx]!) : sorted;

      const isAtEnd = (col: DataTableColumn) => (col.align ?? (typeof props.rows[0]?.[col.key] === "number" ? "end" : "start")) === "end";
      const line = (cell: (col: DataTableColumn) => Element) =>
        jsx(Stack, {
          direction: "row",
          gap: "md",
          align: "center",
          children: props.columns.map((col) =>
            jsx(Stack, { key: col.key, width: "fill", maxWidth: col.width, align: isAtEnd(col) ? "end" : "start", children: cell(col) }),
          ),
        });

      const says = (col: DataTableColumn, row: DataTableRow) => (col.format ? col.format(row[col.key]) : String(row[col.key] ?? ""));
      const renderRow = (row: DataTableRow) =>
        jsx(Press, {
          key: row.id,
          id: `${props.id}-row-${row.id}`,
          label: props.columns.map((col) => says(col, row)).filter(Boolean).join(", "),
          variant: "ghost",
          selected: mode !== "none" && isSelected(curSelState, row.id),
compact: true,
                    a11y: { role: "gridcell" },
          onPress: (ev?: PressEvent) => {
            if (mode !== "none") {
              const next =
                mode === "multiple" && ev?.shift
                  ? selectRange(curSelState, row.id, orderedIds, { mode })
                  : mode === "multiple" && ev?.mod
                    ? toggleItem(curSelState, row.id, { mode })
                    : selectItem(curSelState, row.id, { mode });
              send.applySelection({ ...next, activeId: row.id });
              props.onSelectionChange?.(next.selected);
            }
            props.onRowPress?.(row.id);
          },
          children: line((col) => jsx(Text, { size: "sm", truncate: true, children: says(col, row) })),
        });

      // The same inset as a row, so that each label is above its values.
      const labels = jsx(Surface, {
        padding: { x: "sm", y: "none" },
        border: "none",
        children: line((col) => {
          const arrow = s.sortKey === col.key ? (s.sortDir === "asc" ? "↑" : "↓") : "";
          const words = isAtEnd(col) ? [arrow, col.label] : [col.label, arrow];
          const label = jsx(Surface, {
            padding: { x: "none", y: "xs" },
            border: "none",
            radius: "none",
            children: jsx(Text, { size: "xs", weight: "bold", color: "muted", truncate: true, children: words.filter(Boolean).join(" ") }),
          });
          return col.sortable
            ? jsx(Press, {
                id: `${props.id}-col-${col.key}`,
                label: col.label,
                flush: true,
                variant: "ghost",
                onPress: () => send.sort({ key: col.key }),
                children: label,
              })
            : label;
        }),
      });
      // Rows that scroll leave room for the scroll bar, so the labels have to do that too.
      const header = useVirtual ? jsx(Scroll, { gap: "none", children: labels }) : labels;

      const body = useVirtual
        ? jsx(Scroll, {
            id: `${props.id}-scroll`,
            label: props.label,
            maxHeight: props.maxHeight,
            gap: "none",
            contentHeight: win!.totalHeight,
            contentOffset: win!.offsetTop,
            onScroll: (top: number) => send.scroll({ top }),
            children: visibleRows.map(renderRow),
          })
        : jsx(Stack, {
            gap: "xs",
            children: visibleRows.map(renderRow),
          });

      return jsx(Surface, {
        id: props.id,
        label: props.label,
        padding: "sm",
        roving: "vertical",
        a11y: { role: "grid" },
        children: jsx(Stack, {
          gap: "xs",
          children: [header, jsx(Divider, {}), body],
        }),
      });
    },
  }))();

// ============================================================================
// 17. NumberInput (clamped range input + stepper buttons + Arrow keys)
// ============================================================================

export interface NumberInputProps {
  id?: string;
  key?: string | number;
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}

export function NumberInput({
  id,
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  disabled,
  onChange,
}: NumberInputProps) {
  const cfg = { min, max, step };
  const clamped = clampRange(value, cfg);
  const commit = (next: number) => {
    const c = clampRange(next, cfg);
    if (c !== clamped) onChange(c);
  };
  return jsx(Stack, {
    id,
    direction: "row",
    gap: "xs",
    align: "center",
    label,
    children: [
      jsx(RepeatPress, {
        id: `${id ?? label}-dec`,
        label: `Decrease ${label}`,
        disabled: disabled || clamped <= min,
        onStep: () => commit(stepRange(clamped, -1, cfg)),
        children: jsx(Text, { mono: true, children: "−" }),
      }),
      jsx(Stack, { width: "fill", maxWidth: 72, children: jsx(Input, {
        id: id ? `${id}-input` : undefined,
        label,
        value: String(clamped),
        width: "fill",
        disabled,
        a11y: { role: "slider", valueMin: min, valueMax: max, valueNow: clamped },
        onChange: (raw: string) => {
          const parsed = Number(raw);
          if (raw.trim() !== "" && Number.isFinite(parsed)) commit(parsed);
        },
        onKey: (e: KeyEvent) => {
          const next = rangeKey(clamped, e.key, cfg);
          if (next !== clamped) {
            commit(next);
            return true;
          }
        },
      }) }),
      jsx(RepeatPress, {
        id: `${id ?? label}-inc`,
        label: `Increase ${label}`,
        disabled: disabled || clamped >= max,
        onStep: () => commit(stepRange(clamped, 1, cfg)),
        children: jsx(Text, { mono: true, children: "+" }),
      }),
    ],
  });
}

// ============================================================================
// 18. Drawer (Sheet) & Toaster (stacked multi-toast notification queue)
// ============================================================================

export interface DrawerProps {
  id?: string;
  key?: string | number;
  title: string;
  description?: string;
  side?: "left" | "right" | "bottom";
  open?: boolean;
  trigger?: string;
  onOpenChange?: (open: boolean) => void;
  onDismiss?: () => void;
  footer?: Node;
  children?: Node;
}

/** What a drawer's sheet needs so that it can be pulled away to its side. */
function pullAway(side: "left" | "right" | "bottom", close: () => void) {
  return {
    drag: side === "bottom" ? ("y" as const) : ("x" as const),
    dragSlop: 8,
    onDragEnd: ({ dx, dy, vx, vy, width, height, cancelled }: DragEvent & { cancelled: boolean }) => {
      const [moved, speed, size] = side === "bottom" ? [dy, vy, height] : side === "right" ? [dx, vx, width] : [-dx, -vx, width];
      if (!cancelled && moved > 0 && moved + projectDistance(speed) > size * 0.45) close();
    },
  };
}

const ManagedDrawer = /* @__PURE__ */ (() =>
  defineInteraction("drawer", {
    description: "Slide-over drawer sheet with trigger button, focus trap, and Escape dismissal.",
    state: {
      ...popupFields(),
    },
    transitions: {
      open: (s) => { s.open = true; },
      close: (s) => { s.open = false; },
    },
    view: (s, send, props: DrawerProps & { id: string; trigger: string }) => {
      const side = props.side ?? "right";
      const isVerticalSheet = side === "left" || side === "right";
      const close = () => {
        send.close({});
        props.onDismiss?.();
        props.onOpenChange?.(false);
      };
      return jsx(Stack, {
        id: props.id,
        gap: "xs",
        children: [
          jsx(Press, {
            id: `${props.id}-trigger`,
            label: props.trigger,
            a11y: { role: "button", expanded: s.open },
            onPress: () => {
              send.open({});
              props.onOpenChange?.(true);
            },
          }),
          jsx(Overlay, {
            open: s.open,
            label: props.title,
            kind: "modal",
            side,
            onDismiss: close,
            children: jsx(Surface, {
              id: props.id && `${props.id}-sheet`,
              ...pullAway(side, close),
              color: "surface",
              border: "strong",
              radius: isVerticalSheet ? "none" : "lg",
              height: isVerticalSheet ? "fill" : undefined,
              padding: "md",
              label: props.title,
              children: jsx(Stack, {
                gap: "md",
                height: isVerticalSheet ? "fill" : undefined,
                end: props.footer,
                children: [
                  jsx(Stack, {
                    gap: "xs",
                    children: [
                      jsx(Text, { size: "lg", role: "heading", children: props.title }),
                      props.description ? jsx(Text, { size: "sm", color: "muted", children: props.description }) : null,
                    ],
                  }),
                  props.children,
                ],
              }),
            }),
          }),
        ],
      });
    },
  }))();

export function Drawer(props: DrawerProps) {
  if (props.trigger !== undefined && props.open === undefined) {
    return jsx(ManagedDrawer, { ...props, id: props.id ?? props.title, trigger: props.trigger });
  }
  const side = props.side ?? "right";
  const isVerticalSheet = side === "left" || side === "right";
  const close = () => {
    props.onDismiss?.();
    props.onOpenChange?.(false);
  };
  return jsx(Overlay, {
    id: props.id,
    open: Boolean(props.open),
    label: props.title,
    kind: "modal",
    side,
    onDismiss: close,
    children: jsx(Surface, {
      id: props.id && `${props.id}-sheet`,
      ...pullAway(side, close),
      color: "surface",
      border: "strong",
      radius: isVerticalSheet ? "none" : "lg",
      height: isVerticalSheet ? "fill" : undefined,
      padding: "md",
      label: props.title,
      children: jsx(Stack, {
        gap: "md",
        height: isVerticalSheet ? "fill" : undefined,
        end: props.footer,
        children: [
          jsx(Stack, {
            gap: "xs",
            children: [
              jsx(Text, { size: "lg", role: "heading", children: props.title }),
              props.description ? jsx(Text, { size: "sm", color: "muted", children: props.description }) : null,
            ],
          }),
          props.children,
        ],
      }),
    }),
  });
}

export interface ToastEntry {
  id: string;
  message: string;
  color?: SurfaceTone | Signal;
  action?: { label: string; onPress: () => void };
}

export interface ToasterProps {
  id?: string;
  key?: string | number;
  toasts: readonly ToastEntry[];
  onDismiss?: (id: string) => void;
}

export function Toaster({ id, toasts, onDismiss }: ToasterProps) {
  if (toasts.length === 0) return null;
  return jsx(Overlay, {
    id,
    open: true,
    kind: "toast",
    label: "Notifications",
    children: jsx(Stack, {
      gap: "xs",
      children: toasts.map((t) => {
        const role = t.color === "danger" ? "alert" : "status";
        return jsx(Surface, {
          key: t.id,
          color: t.color ?? "surfaceHigh",
          border: "strong",
          radius: "md",
          padding: "sm",
          label: t.message,
          drag: onDismiss ? "x" : undefined,
          onDragEnd: ({ dx, vx, cancelled }: DragEvent & { cancelled: boolean }) => {
            if (!cancelled && Math.abs(dx + projectDistance(vx)) > 120) onDismiss?.(t.id);
          },
          children: jsx(Stack, {
            direction: "row",
            gap: "sm",
            align: "center",
            children: [
              jsx(Text, { size: "sm", role, children: t.message }),
              t.action ? jsx(Press, { label: t.action.label, compact: true, onPress: t.action.onPress }) : null,
              onDismiss
                ? jsx(Press, {
                    label: `Dismiss ${t.message}`,
                    variant: "ghost",
                    compact: true,
                    onPress: () => onDismiss(t.id),
                    children: jsx(Text, { size: "xs", children: "Dismiss" }),
                  })
                : null,
            ],
          }),
        });
      }),
    }),
  });
}
