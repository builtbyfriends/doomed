// Built-in token-constrained UI kit composed purely from Doomed foundations.
// Written as plain .ts using jsx() directly so apps without JSX tsconfig (e.g. custom Canvas apps) build cleanly.
import { jsx } from "./jsx-runtime";
import { defineInteraction, popupFields } from "./kit/behaviors";
import { BENTO_COLUMNS, BENTO_MIN_COLUMN, type TileSize } from "./bento";
import { Canvas, Divider, Grid, Overlay, Press, rects, Stack, Surface, Text, type Node, type Placement, type Point, type Space } from "./feature";
import { clamp, type MotionPreset } from "./motion";
import type { ColorToken, PaletteToken, Signal, SurfaceTone } from "@doomed/protocol/tokens";

/** Compact semantic status tag inheriting M3 `on*Container` contrast automatically. */
/** Compact pill badge for status labels, counts, or tags. Accepts `label` or `children`. */
export function Badge({
  label,
  children,
  color = "accent",
}: {
  key?: string | number;
  label?: string;
  children?: string | number;
  color?: Signal | ColorToken;
}) {
  const content = label ?? (children !== undefined ? String(children) : "");
  return jsx(Surface, {
    color,
    padding: "xs",
    radius: "full",
    children: jsx(Text, { size: "xs", children: content }),
  });
}

/** Crisp keyboard shortcut keycap badge (e.g. `<Kbd>⌘K</Kbd>`). */
export function Kbd({ children }: { key?: string | number; children: string | number }) {
  return jsx(Surface, {
    color: "surface",
    border: "default",
    radius: "sm",
    padding: "xs",
    shadow: "sm",
    children: jsx(Text, { size: "xs", mono: true, color: "muted", children: String(children) }),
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
  color?: Signal | ColorToken;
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
  color?: SurfaceTone | Signal | ColorToken;
  label?: string;
  children?: Node;
}) {
  const hasHeader = Boolean(title || subtitle || action);
  return jsx(Surface, {
    color,
    radius: "lg",
    shadow: color === "surface" ? "sm" : undefined,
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

/**
 * Cards of different sizes in one grid without gaps. It has up to `columns` columns, and fewer in a narrow window.
 * All rows have the same height, but a card that is as wide as the grid is only as high as what's in it.
 */
export function Bento({
  columns = BENTO_COLUMNS,
  minColumnWidth = BENTO_MIN_COLUMN,
  gap = "md",
  label,
  children,
}: {
  key?: string | number;
  /** The most columns (default 4). */
  columns?: number;
  /** The narrowest that a column gets before there is one less (default 240). */
  minColumnWidth?: number;
  gap?: "none" | Space;
  /** Names the group for agents and screen readers. */
  label?: string;
  children?: Node;
}) {
  return jsx(Grid, { layout: "bento", columns, minColumnWidth, gap, label, children });
}

/** A card in a `Bento`: what it shows, with a caption at the bottom. */
export function BentoCard({
  id,
  size = "small",
  title,
  detail,
  tags = [],
  color = "surface",
  palette,
  motion,
  label,
  children,
}: {
  key?: string | number;
  id?: string;
  /** Columns × rows: `small` 1×1, `wide` 2×1, `tall` 1×2, `large` 2×2, `full` the whole width. A card grows if there is a gap next to it. */
  size?: TileSize;
  title?: string;
  /** More about the title, next to it. */
  detail?: string;
  tags?: readonly string[];
  color?: SurfaceTone | Signal | "control" | "contrast" | ColorToken;
  /** Other colors for the card and everything in it: a palette name or `PaletteToken`. */
  palette?: string | PaletteToken;
  motion?: MotionPreset;
  /** Names the card for agents and screen readers (default `title`). */
  label?: string;
  children?: Node;
}) {
  // Muted text is only easy to read on the plain colors.
  const isPlain = color === "surface" || color === "surfaceLow" || color === "surfaceHigh";
  return jsx(Surface, {
    id,
    tile: size,
    color,
    palette,
    radius: "lg",
    shadow: color === "surface" ? "sm" : undefined,
    motion,
    label: label ?? title,
    children: jsx(Stack, {
      height: "fill",
      gap: "md",
      children: [
        jsx(Stack, { height: "fill", justify: "center", gap: "sm", children }),
        title || detail || tags.length > 0
          ? jsx(Stack, {
              gap: "sm",
              children: [
                title || detail
                  ? jsx(Stack, {
                      direction: "row",
                      gap: "xs",
                      children: [
                        title ? jsx(Text, { size: "sm", role: "heading", children: title }) : null,
                        detail ? jsx(Text, { size: "sm", color: isPlain ? "muted" : undefined, children: detail }) : null,
                      ],
                    })
                  : null,
                tags.length > 0 ? jsx(Stack, { direction: "row", gap: "xs", children: tags.map((tag) => jsx(Kbd, { key: tag, children: tag })) }) : null,
              ],
            })
          : null,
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

/** Accessible boolean switch rendered as a crisp tactile vector pill toggle. */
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
    variant: "ghost",
    compact: true,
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
          width: 38,
          height: 22,
          shapes: [
            { box: true, x: 1, y: 1, width: 36, height: 20, radius: 10, color: checked ? "accent" : "borderStrong" },
            { circle: true, x: checked ? 27 : 11, y: 11, radius: 7.5, color: 0xffffff, shadow: "sm" },
          ],
        }),
        jsx(Text, { children: label }),
      ],
    }),
  });
}

/** Sleek borderless rounded pill progress bar backed by vector shapes. */
export function Progress({
  label,
  value,
  max = 100,
  width = 240,
  color = "accent",
  showLabel = true,
}: {
  label: string;
  value: number;
  max?: number;
  width?: number;
  color?: Signal;
  showLabel?: boolean;
}) {
  const ratio = max > 0 ? clamp(value / max, 0, 1) : 0;
  const pct = Math.round(ratio * 100);
  const fillW = Math.round(width * ratio);
  const shapes: any[] = [{ box: true, x: 0, y: 1, width, height: 6, radius: 3, color: "control" }];
  if (fillW > 0) shapes.push({ box: true, x: 0, y: 1, width: Math.max(6, fillW), height: 6, radius: 3, color });
  return jsx(Stack, {
    gap: "xs",
    label,
    a11y: { role: "progressbar", valueMin: 0, valueMax: max, valueNow: clamp(value, 0, max) },
    children: [
      showLabel
        ? jsx(Stack, {
            direction: "row",
            start: jsx(Text, { size: "sm", children: label }),
            end: jsx(Text, { size: "sm", mono: true, color: "muted", children: `${pct}%` }),
          })
        : null,
      jsx(Canvas, { plain: true, label: `${label} (${pct}%)`, width, height: 8, shapes }),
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

/** A name at the start of a row, and at its end the value, or what changes it, such as a `Switch`. */
export function FieldRow({ label, value, muted = false }: { key?: string | number; label: string; value: Node; muted?: boolean }) {
  return jsx(Stack, {
    direction: "row",
    ...(typeof value !== "string" && { align: "center" }),
    start: jsx(Text, { color: "muted", children: label }),
    end: typeof value === "string" ? jsx(Text, { color: muted ? "muted" : "text", children: value }) : value,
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
      shadow: "lg",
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
            shadow: "lg",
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
      shadow: "lg",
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
      shadow: "lg",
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
export { Button, IconButton, ListRow } from "./kit/buttons";
export type { ButtonProps, IconButtonProps, ListRowProps } from "./kit/buttons";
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
  RangeSlider,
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
} from "./kit/primitives";
export type {
  AccordionItem,
  AccordionProps,
  CalendarProps,
  CollapsibleProps,
  ComboboxProps,
  CommandGroup,
  CommandItem,
  CommandPage,
  CommandPaletteProps,
  ContextMenuProps,
  DataTableColumn,
  DataTableProps,
  DataTableRow,
  DatePickerProps,
  DateRange,
  DialogProps,
  DrawerProps,
  ListboxOption,
  ListboxProps,
  MenuItem,
  MenuProps,
  NumberInputProps,
  RangeSliderProps,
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
} from "./kit/primitives";
export {
  AlertDialog,
  Autocomplete,
  Avatar,
  Breadcrumb,
  Carousel,
  ConfirmPress,
  CheckboxGroup,
  ColorPicker,
  DateInput,
  Field,
  FileInput,
  HoverCard,
  ImageCropper,
  Menubar,
  Meter,
  NavigationMenu,
  OtpInput,
  Pagination,
  PinInput,
  RadioGroup,
  Rating,
  Stepper,
  Steps,
  TagsInput,
  TimeInput,
  ToggleGroup,
  Toolbar,
} from "./kit/primitives-extra";
export type {
  AlertDialogProps,
  AutocompleteProps,
  AvatarProps,
  BreadcrumbItem,
  BreadcrumbProps,
  CarouselProps,
  ConfirmPressProps,
  CarouselSlide,
  CheckboxGroupOption,
  CheckboxGroupProps,
  ColorPickerProps,
  CropRect,
  DateInputProps,
  FieldProps,
  FileEntry,
  FileInputProps,
  HoverCardProps,
  ImageCropperProps,
  MenubarMenu,
  MenubarProps,
  MeterProps,
  NavigationMenuItem,
  NavigationMenuProps,
  OtpInputProps,
  PaginationProps,
  RadioGroupOption,
  RadioGroupProps,
  RatingProps,
  StepperItem,
  StepperProps,
  TagsInputProps,
  TimeInputProps,
  ToggleGroupItem,
  ToggleGroupProps,
  ToolbarProps,
} from "./kit/primitives-extra";
