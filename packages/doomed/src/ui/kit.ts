// Built-in token-constrained UI kit composed purely from Doomed foundations.
// Written as plain .ts using jsx() directly so apps without JSX tsconfig (e.g. custom Canvas apps) build cleanly.
import { jsx } from "../jsx-runtime";
import { defineInteraction, popupFields } from "./behaviors";
import { Canvas, Divider, Overlay, Press, rects, Stack, Surface, Text, type Node, type Placement, type Point } from "./feature";
import { clamp } from "./motion";
import type { Signal, SurfaceTone } from "./tokens";

/** Compact semantic status tag inheriting M3 `on*Container` contrast automatically. */
export function Badge({ label, color = "accent" }: { label: string; color?: Signal }) {
  return jsx(Surface, {
    color,
    padding: "xs",
    radius: "full",
    children: jsx(Text, { size: "xs", children: label }),
  });
}

/** Inline status, warning, or error banner with an optional right-aligned action. */
export function Banner({
  title,
  message,
  color = "accent",
  action,
}: {
  title?: string;
  message: string;
  color?: Signal;
  action?: { label: string; onPress: () => void };
}) {
  const role = color === "danger" ? "alert" : "status";
  return jsx(Surface, {
    color,
    label: title ?? message,
    children: jsx(Stack, {
      direction: "row",
      align: "center",
      start: jsx(Stack, {
        gap: "xs",
        children: [
          title ? jsx(Text, { size: "md", role: "heading", children: title }) : null,
          jsx(Text, { size: "sm", role, children: message }),
        ],
      }),
      end: action ? jsx(Press, { label: action.label, color, onPress: action.onPress }) : null,
    }),
  });
}

/** Titled surface card with optional subtitle, header action slot, and body content. */
export function Card({
  title,
  subtitle,
  action,
  color = "surface",
  label,
  children,
}: {
  title?: string;
  subtitle?: string;
  action?: Node;
  color?: SurfaceTone | Signal;
  label?: string;
  children?: Node;
}) {
  const hasHeader = Boolean(title || subtitle || action);
  return jsx(Surface, {
    color,
    label: label ?? title,
    children: jsx(Stack, {
      gap: "sm",
      children: [
        hasHeader
          ? jsx(Stack, {
              direction: "row",
              align: "center",
              start: jsx(Stack, {
                gap: "xs",
                children: [
                  title ? jsx(Text, { size: "lg", role: "heading", children: title }) : null,
                  subtitle ? jsx(Text, { size: "sm", color: "muted", children: subtitle }) : null,
                ],
              }),
              end: action,
            })
          : null,
        children,
      ],
    }),
  });
}

/** Titled layout section with an optional right-aligned action slot. */
export function Section({
  title,
  subtitle,
  action,
  label,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: Node;
  label?: string;
  children?: Node;
}) {
  return jsx(Stack, {
    gap: "sm",
    label: label ?? title,
    children: [
      jsx(Stack, {
        direction: "row",
        align: "center",
        start: jsx(Stack, {
          gap: "xs",
          children: [
            jsx(Text, { size: "lg", role: "heading", children: title }),
            subtitle ? jsx(Text, { size: "sm", color: "muted", children: subtitle }) : null,
          ],
        }),
        end: action,
      }),
      children,
    ],
  });
}

/** Accessible boolean switch built on Press so keyboard, VoiceOver, and agents drive it uniformly. */
export function Toggle({
  id,
  label,
  checked,
  onChange,
  disabled,
}: {
  id?: string;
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

/** Token-styled progress bar backed by packed rectangles so animations stay 120 FPS. */
export function Progress({
  label,
  value,
  max = 100,
  width = 240,
  color = "accent",
}: {
  label: string;
  value: number;
  max?: number;
  width?: number;
  color?: Signal;
}) {
  const ratio = max > 0 ? clamp(value / max, 0, 1) : 0;
  const pct = Math.round(ratio * 100);
  const fillW = Math.round((width - 4) * ratio);
  const bar = rects(1);
  if (fillW > 0) bar.add(2, 2, fillW, 8, color);
  return jsx(Stack, {
    gap: "xs",
    label,
    children: [
      jsx(Stack, {
        direction: "row",
        start: jsx(Text, { size: "sm", children: label }),
        end: jsx(Text, { size: "sm", color: "muted", children: `${pct}%` }),
      }),
      jsx(Canvas, { label: `${label} (${pct}%)`, width, height: 12, shapes: [bar] }),
    ],
  });
}

/** Centered empty-state placeholder with optional call-to-action button. */
export function EmptyState({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string;
  action?: { label: string; onPress: () => void };
}) {
  return jsx(Surface, {
    label: title,
    children: jsx(Stack, {
      gap: "sm",
      align: "center",
      children: [
        jsx(Text, { size: "lg", role: "heading", children: title }),
        detail ? jsx(Text, { color: "muted", children: detail }) : null,
        action ? jsx(Press, { label: action.label, color: "accent", onPress: action.onPress }) : null,
      ],
    }),
  });
}

/** Key-value metadata row placing the label at the start and value at the end. */
export function FieldRow({ label, value, muted = false }: { label: string; value: string; muted?: boolean }) {
  return jsx(Stack, {
    direction: "row",
    start: jsx(Text, { color: "muted", children: label }),
    end: jsx(Text, { color: muted ? "muted" : "text", children: value }),
  });
}

/** Centered modal dialog with backdrop scrim, Escape dismissal, and trapped keyboard focus. */
export function Modal({
  open,
  title,
  onDismiss,
  footer,
  children,
}: {
  open: boolean;
  title: string;
  onDismiss?: () => void;
  footer?: Node;
  children?: Node;
}) {
  return jsx(Overlay, {
    open,
    label: title,
    kind: "modal",
    onDismiss,
    children: jsx(Surface, {
      color: "surface",
      border: "strong",
      radius: "lg",
      padding: "md",
      label: title,
      children: jsx(Stack, {
        gap: "md",
        children: [
          jsx(Text, { size: "lg", role: "heading", children: title }),
          children,
          footer,
        ],
      }),
    }),
  });
}

export interface PopoverProps {
  id?: string;
  key?: string | number;
  open?: boolean;
  trigger?: string;
  label: string;
  anchor?: string;
  anchorPoint?: Point;
  placement?: Placement;
  offset?: number;
  onDismiss?: () => void;
  onOpenChange?: (open: boolean) => void;
  children?: Node;
}

const ManagedPopover = /* @__PURE__ */ (() =>
  defineInteraction("popover", {
  description: "Anchored popover with trigger toggle and Escape dismissal.",
  state: {
    ...popupFields(),
  },
  transitions: {
    toggle: (s) => { s.open = !s.open; },
    close: (s) => { s.open = false; },
  },
  view: (s, send, props: PopoverProps & { id: string; trigger: string }) =>
    jsx(Stack, {
      id: props.id,
      gap: "xs",
      children: [
        jsx(Press, {
          id: `${props.id}-trigger`,
          label: props.trigger,
          a11y: { role: "button", expanded: s.open, ...(s.open && { controls: `${props.id}-content` }) },
          onPress: () => {
            const next = !s.open;
            send.toggle({});
            props.onOpenChange?.(next);
          },
        }),
        jsx(Overlay, {
          id: `${props.id}-overlay`,
          open: s.open,
          label: props.label,
          kind: "popover",
          anchor: props.anchor ?? `${props.id}-trigger`,
          anchorPoint: props.anchorPoint,
          placement: props.placement ?? "bottom-start",
          offset: props.offset,
          onDismiss: () => {
            send.close({});
            props.onDismiss?.();
            props.onOpenChange?.(false);
          },
          children: jsx(Surface, {
            id: `${props.id}-content`,
            color: "surfaceHigh",
            border: "strong",
            radius: "md",
            padding: "sm",
            label: props.label,
            children: props.children,
          }),
        }),
      ],
    }),
}))();

/** Floating popover menu or panel dismissed by clicking outside or pressing Escape. Supports controlled or self-triggered anchored usage. */
export function Popover(props: PopoverProps) {
  if (props.trigger !== undefined && props.open === undefined) {
    return jsx(ManagedPopover, { ...props, id: props.id ?? props.label, trigger: props.trigger });
  }
  return jsx(Overlay, {
    id: props.id,
    open: Boolean(props.open),
    label: props.label,
    kind: "popover",
    anchor: props.anchor,
    anchorPoint: props.anchorPoint,
    placement: props.placement,
    offset: props.offset,
    onDismiss: () => {
      props.onDismiss?.();
      props.onOpenChange?.(false);
    },
    children: jsx(Surface, {
      color: "surfaceHigh",
      border: "strong",
      radius: "md",
      padding: "sm",
      label: props.label,
      children: props.children,
    }),
  });
}

/** Non-blocking floating notification toast pinned to the corner of the viewport. */
export function Toast({
  open,
  message,
  color = "surfaceHigh",
  action,
  onDismiss,
}: {
  open: boolean;
  message: string;
  color?: SurfaceTone | Signal;
  action?: { label: string; onPress: () => void };
  onDismiss?: () => void;
}) {
  const role = color === "danger" ? "alert" : "status";
  return jsx(Overlay, {
    open,
    label: message,
    kind: "toast",
    onDismiss,
    children: jsx(Surface, {
      color,
      border: "strong",
      radius: "md",
      padding: "sm",
      label: message,
      children: jsx(Stack, {
        direction: "row",
        gap: "sm",
        align: "center",
        children: [
          jsx(Text, { size: "sm", role, children: message }),
          action ? jsx(Press, { label: action.label, compact: true, onPress: action.onPress }) : null,
          onDismiss ? jsx(Press, { label: "Dismiss", variant: "ghost", compact: true, onPress: onDismiss }) : null,
        ],
      }),
    }),
  });
}

export { Divider };
export {
  Accordion,
  Calendar,
  Checkbox,
  Collapsible,
  Combobox,
  CommandPalette,
  ContextMenu,
  DataTable,
  DatePicker,
  Dialog,
  Drawer,
  Listbox,
  Menu,
  NumberInput,
  ReorderList,
  Select,
  Slider,
  SplitPane,
  Switch,
  Tabs,
  Toaster,
  Tooltip,
  TreeView,
  VirtualList,
} from "./primitives";
export type {
  AccordionItem,
  AccordionProps,
  CalendarProps,
  CollapsibleProps,
  ComboboxProps,
  CommandGroup,
  CommandItem,
  CommandPaletteProps,
  ContextMenuProps,
  DataTableColumn,
  DataTableProps,
  DataTableRow,
  DatePickerProps,
  DialogProps,
  DrawerProps,
  ListboxOption,
  ListboxProps,
  MenuItem,
  MenuProps,
  NumberInputProps,
  ReorderItem,
  ReorderListProps,
  SelectOption,
  SelectProps,
  SplitPaneProps,
  TabItem,
  TabsProps,
  ToastEntry,
  ToasterProps,
  TooltipProps,
  TreeViewProps,
  VirtualListProps,
} from "./primitives";
