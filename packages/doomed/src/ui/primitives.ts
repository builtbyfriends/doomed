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
  reorderKey,
  reorderList,
  resizeByDelta,
  resizeFields,
  resizeKey,
  rovingFields,
  rovingKey,
  selectAll,
  selectionFields,
  selectItem,
  selectRange,
  toggleDisclosure,
  toggleItem,
  toggleTreeNode,
  treeFields,
  treeKey,
  typeaheadFields,
  typeaheadKey,
  flattenTree,
  type TreeNode,
} from "./behaviors";
import {
  Divider,
  Input,
  Overlay,
  Press,
  Scroll,
  Stack,
  Surface,
  Text,
  type DragEvent,
  type KeyEvent,
  type Node,
  type Placement,
  type PressEvent,
} from "./feature";
import { flag, number, optional, text } from "./fields";
import type { Signal } from "./tokens";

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
}

export const Tabs = /* @__PURE__ */ (() =>
  defineInteraction("tabs", {
  description: "Tabbed interface with roving keyboard navigation and tabpanel switching.",
  state: {
    activeId: optional(text()),
  },
  transitions: {
    select: (s, input: { id: string }) => {
      s.activeId = input.id;
    },
  },
  view: (s, send, props: TabsProps) => {
    const orientation = props.orientation ?? "horizontal";
    const firstEnabled = props.items.find((i) => !i.disabled)?.id ?? props.items[0]?.id ?? "";
    const current = props.value ?? s.activeId ?? props.defaultValue ?? firstEnabled;
    const activeItem = props.items.find((i) => i.id === current) ?? props.items[0];
    const selectTab = (id: string) => {
      send.select({ id });
      props.onChange?.(id);
    };
    return jsx(Stack, {
      id: props.id,
      gap: "sm",
      direction: orientation === "vertical" ? "row" : "column",
      children: [
        jsx(Stack, {
          id: `${props.id}-list`,
          label: props.label,
          direction: orientation === "vertical" ? "column" : "row",
          gap: "xs",
          roving: orientation,
          a11y: { role: "tablist" },
          onKey: (e: KeyEvent) => {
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
              selected: isActive,
              variant: isActive ? "solid" : "ghost",
              color: isActive ? "accent" : undefined,
              a11y: {
                role: "tab",
                ...(isActive && { controls: `${props.id}-panel-${item.id}` }),
              },
              onPress: () => selectTab(item.id),
            });
          }),
        }),
        activeItem
          ? jsx(Surface, {
              id: `${props.id}-panel-${activeItem.id}`,
              label: activeItem.label,
              padding: "sm",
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
  disabled?: boolean;
}

export interface SelectProps {
  id: string;
  key?: string | number;
  label: string;
  value?: string;
  defaultValue?: string;
  placeholder?: string;
  options: readonly SelectOption[];
  disabled?: boolean;
  placement?: Placement;
  onChange?: (value: string) => void;
}

export const Select = /* @__PURE__ */ (() =>
  defineInteraction("select", {
  description: "Accessible dropdown select with anchored popover, roving focus, and typeahead.",
  state: {
    ...popupFields(),
    ...rovingFields(),
    ...typeaheadFields(),
    selectedValue: optional(text()),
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
    const currentValue = props.value ?? s.selectedValue ?? props.defaultValue ?? "";
    const currentOpt = props.options.find((o) => o.value === currentValue);
    const display = currentOpt?.label ?? props.placeholder ?? props.label;
    const rovingItems = props.options.map((o) => ({ id: o.value, label: o.label, disabled: o.disabled }));
    const firstEnabled = props.options.find((o) => !o.disabled)?.value;
    const activeVal = s.activeId ?? currentValue ?? firstEnabled ?? null;

    const commit = (val: string) => {
      const opt = props.options.find((o) => o.value === val);
      if (!opt || opt.disabled) return;
      send.pick({ value: val });
      props.onChange?.(val);
    };

    return jsx(Stack, {
      id: props.id,
      gap: "xs",
      children: [
        jsx(Press, {
          id: `${props.id}-trigger`,
          label: props.label,
          disabled: props.disabled,
          variant: "outline",
          a11y: {
            role: "combobox",
            expanded: s.open,
            controls: `${props.id}-listbox`,
            ...(s.open && activeVal && { activeDescendant: `${props.id}-opt-${activeVal}` }),
          },
          onKey: (e: KeyEvent) => {
            if (!s.open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              send.open({ initialId: currentValue || firstEnabled });
              return true;
            }
          },
          onPress: () => send.toggle({ initialId: currentValue || firstEnabled }),
          children: jsx(Stack, {
            direction: "row",
            gap: "sm",
            align: "center",
            children: [
              jsx(Text, { color: currentOpt ? "text" : "muted", children: display }),
              jsx(Text, { size: "xs", color: "muted", children: s.open ? "▴" : "▾" }),
            ],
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
            roving: "vertical",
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
            children: props.options.map((opt) =>
              jsx(Press, {
                key: opt.value,
                id: `${props.id}-opt-${opt.value}`,
                label: opt.label,
                variant: "ghost",
                selected: opt.value === activeVal,
                disabled: opt.disabled,
                a11y: { role: "option" },
                onPress: () => commit(opt.value),
              }),
            ),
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
    const isPopupOpen = s.open && filtered.length > 0;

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
            if (e.key === "Enter" && activeOpt) {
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
            a11y: { role: "listbox" },
            children: filtered.map((opt) =>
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
      color?: Signal;
      disabled?: boolean;
      onSelect: () => void;
    }
  | { divider: true };

export interface MenuProps {
  id: string;
  key?: string | number;
  label: string;
  triggerLabel?: string;
  items: readonly MenuItem[];
  placement?: Placement;
}

export const Menu = /* @__PURE__ */ (() =>
  defineInteraction("menu", {
  description: "Action menu popup with roving keyboard navigation and typeahead.",
  state: {
    ...popupFields(),
    ...rovingFields(),
    ...typeaheadFields(),
  },
  transitions: {
    toggle: (s, input: { initialId?: string }) => {
      s.open = !s.open;
      if (s.open && input.initialId) s.activeId = input.initialId;
    },
    close: (s) => {
      s.open = false;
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
  view: (s, send, props: MenuProps) => {
    const actionable = props.items.filter((it): it is Exclude<MenuItem, { divider: true }> => !("divider" in it));
    const firstEnabled = actionable.find((it) => !it.disabled)?.id;
    const rovingItems = actionable.map((it) => ({ id: it.id, label: it.label, disabled: it.disabled }));

    return jsx(Stack, {
      id: props.id,
      gap: "xs",
      children: [
        jsx(Press, {
          id: `${props.id}-trigger`,
          label: props.triggerLabel ?? props.label,
          a11y: {
            role: "button",
            expanded: s.open,
            controls: `${props.id}-menu`,
          },
          onPress: () => send.toggle({ initialId: firstEnabled }),
        }),
        jsx(Overlay, {
          id: `${props.id}-overlay`,
          label: props.label,
          kind: "popover",
          open: s.open,
          anchor: `${props.id}-trigger`,
          placement: props.placement ?? "bottom-start",
          onDismiss: () => send.close({}),
          children: jsx(Surface, {
            id: `${props.id}-menu`,
            label: props.label,
            color: "surfaceHigh",
            border: "strong",
            radius: "md",
            padding: "xs",
            roving: "vertical",
            a11y: { role: "menu" },
            onKey: (e: KeyEvent) => {
              if ((e.key === "Enter" || e.key === " ") && s.activeId) {
                const chosen = actionable.find((it) => it.id === s.activeId);
                if (chosen && !chosen.disabled) {
                  send.close({});
                  chosen.onSelect();
                  return true;
                }
              }
              if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End" || e.text.length === 1) {
                send.key({ key: e.key, text: e.text, items: rovingItems });
                return true;
              }
            },
            children: props.items.map((item, idx) => {
              if ("divider" in item) return jsx(Divider, { key: `div-${idx}` });
              return jsx(Press, {
                key: item.id,
                id: `${props.id}-item-${item.id}`,
                label: item.label,
                variant: "ghost",
                color: item.color,
                disabled: item.disabled,
                selected: s.activeId === item.id,
                a11y: { role: "menuitem" },
                onPress: () => {
                  send.close({});
                  item.onSelect();
                },
                children: item.shortcut
                  ? jsx(Stack, {
                      direction: "row",
                      gap: "md",
                      start: jsx(Text, { color: item.color, children: item.label }),
                      end: jsx(Text, { size: "xs", color: "muted", mono: true, children: item.shortcut }),
                    })
                  : undefined,
              });
            }),
          }),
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

    return jsx(Stack, {
      id: props.id,
      gap: "xs",
      roving: "vertical",
      onKey: (e: KeyEvent) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
          send.move({ key: e.key, items: rovingItems });
          return true;
        }
      },
      children: props.items.map((item) => {
        const open = isExpanded({ expanded }, item.id);
        return jsx(Stack, {
          key: item.id,
          gap: "xs",
          children: [
            jsx(Press, {
              id: `${props.id}-hdr-${item.id}`,
              label: item.title,
              variant: "ghost",
              disabled: item.disabled,
              selected: s.activeId === item.id,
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
                children: [
                  jsx(Text, { size: "xs", color: "muted", children: open ? "▾" : "▸" }),
                  jsx(Text, { weight: "medium", children: item.title }),
                ],
              }),
            }),
            open
              ? jsx(Surface, {
                  id: `${props.id}-panel-${item.id}`,
                  padding: "sm",
                  children: item.content,
                })
              : null,
          ],
        });
      }),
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
              jsx(Text, { size: "xs", color: "muted", children: isOpen ? "▾" : "▸" }),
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
}: {
  id?: string;
  key?: string | number;
  label: string;
  checked: boolean | "mixed";
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const glyph = checked === true ? "[✓]" : checked === "mixed" ? "[−]" : "[ ]";
  return jsx(Press, {
    id,
    label,
    variant: "ghost",
    disabled,
    a11y: { role: "checkbox", checked },
    onPress: () => onChange(checked !== true),
    children: jsx(Stack, {
      direction: "row",
      gap: "sm",
      align: "center",
      children: [
        jsx(Text, { mono: true, color: checked ? "accent" : "muted", children: glyph }),
        jsx(Text, { children: label }),
      ],
    }),
  });
}

export function Switch({
  id,
  label,
  checked,
  onChange,
  disabled,
}: {
  id?: string;
  key?: string | number;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return jsx(Press, {
    id,
    label,
    selected: checked,
    disabled,
    a11y: { role: "switch", checked },
    onPress: () => onChange(!checked),
    children: jsx(Stack, {
      direction: "row",
      gap: "sm",
      align: "center",
      children: [
        jsx(Text, { children: label }),
        jsx(Text, { size: "sm", color: checked ? undefined : "muted", children: checked ? "On" : "Off" }),
      ],
    }),
  });
}

export function Slider({
  id,
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  disabled,
  color = "accent",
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
  color?: Signal;
  onChange: (value: number) => void;
}) {
  const cfg = { min, max, step };
  const clamped = clampRange(value, cfg);
  const ratio = ratioFromRange(clamped, cfg);
  const slots = 12;
  const filled = Math.round(ratio * slots);
  const bar = `${"━".repeat(filled)}●${"─".repeat(Math.max(0, slots - filled))}`;

  const updateFromRatio = (r: number) => {
    const next = rangeFromRatio(r, cfg);
    if (next !== clamped) onChange(next);
  };

  return jsx(Press, {
    id,
    label,
    variant: "outline",
    disabled,
    cursor: "ew-resize",
    dragSlop: 0,
    a11y: { role: "slider", valueMin: min, valueMax: max, valueNow: clamped },
    onPress: () => {},
    onDragStart: (e: DragEvent) => updateFromRatio(e.ratioX),
    onDragMove: (e: DragEvent) => updateFromRatio(e.ratioX),
    onKey: (e: KeyEvent) => {
      const next = rangeKey(clamped, e.key, cfg);
      if (next !== clamped) {
        onChange(next);
        return true;
      }
    },
    children: jsx(Stack, {
      direction: "row",
      gap: "sm",
      align: "center",
      children: [
        jsx(Text, { size: "sm", children: label }),
        jsx(Text, { size: "sm", mono: true, color, children: bar }),
        jsx(Text, { size: "sm", mono: true, color: "muted", children: String(clamped) }),
      ],
    }),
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
        const prefix = `${"  ".repeat(row.level - 1)}${row.hasChildren ? (row.expanded ? "▾ " : "▸ ") : "  "}`;
        return jsx(Press, {
          key: row.id,
          id: `${props.id}-node-${row.id}`,
          label: row.label,
          variant: "ghost",
          disabled: row.disabled,
          selected: row.id === activeId || row.id === props.selectedId,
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
          children: jsx(Text, { mono: true, children: `${prefix}${row.label}` }),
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
          children: props.first,
        }),
        jsx(Press, {
          id: `${props.id}-handle`,
          label: props.label,
          compact: true,
          variant: "outline",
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
          children: jsx(Text, { size: "xs", color: "muted", children: isHoriz ? "⋮" : "⋯" }),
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
  items: readonly T[];
  onReorder: (items: T[]) => void;
  renderItem?: (item: T, index: number) => Node;
}

export function ReorderList<T extends ReorderItem>({
  id,
  label,
  items,
  onReorder,
  renderItem,
}: ReorderListProps<T>) {
  return jsx(Stack, {
    id,
    label,
    gap: "xs",
    children: items.map((item, idx) =>
      jsx(Press, {
        key: item.id,
        id: `${id}-item-${item.id}`,
        label: item.label,
        variant: "outline",
        disabled: item.disabled,
        cursor: "grab",
        dragSlop: 4,
        onPress: () => {},
        onDragEnd: (e: DragEvent & { cancelled: boolean }) => {
          if (e.cancelled) return;
          const stepH = Math.max(24, e.height);
          const delta = Math.round(e.dy / stepH);
          if (delta !== 0) {
            const toIdx = Math.max(0, Math.min(items.length - 1, idx + delta));
            if (toIdx !== idx) onReorder(reorderList(items, idx, toIdx));
          }
        },
        onKey: (e: KeyEvent) => {
          const moved = reorderKey(items, idx, e.key, e.alt);
          if (moved) {
            onReorder(moved.items);
            return true;
          }
        },
        children: renderItem
          ? renderItem(item, idx)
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
  renderItem: (index: number) => Node;
}

export function VirtualList({
  id,
  label,
  count,
  itemHeight,
  height,
  overscan = 3,
  scrollTop = 0,
  renderItem,
}: VirtualListProps) {
  const win = computeVirtualWindow({
    count,
    itemHeight,
    viewportHeight: height,
    scrollTop,
    overscan,
  });
  return jsx(Scroll, {
    id,
    label,
    maxHeight: height,
    gap: "xs",
    children: win.visibleIndices.map((idx) =>
      jsx(Stack, {
        key: idx,
        children: renderItem(idx),
      }),
    ),
  });
}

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
