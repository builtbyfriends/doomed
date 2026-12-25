// Buttons with an icon, and the rows of a list, a sidebar or a menu.
import { jsx } from "../jsx-runtime";
import { Icon, Press, Stack, Surface, Text, type A11yProps, type Ink, type Node, type TokenPadding, type WidthRole } from "../feature";
import type { IconName } from "./icons";
import type { MotionPreset } from "../motion";
import type { ColorToken, Signal } from "@doomed/protocol/tokens";

type AnyIcon = IconName | (string & {});
type ButtonVariant = "default" | "ghost" | "solid" | "outline";

export interface IconButtonProps {
  key?: string | number;
  id?: string;
  icon: AnyIcon;
  /** What it does, for agents and screen readers. */
  label: string;
  size?: 16 | 20;
  /** `ghost` by default: only the icon, until someone points at it. */
  variant?: ButtonVariant;
  color?: Signal | ColorToken;
  /** The color of the icon alone, such as `muted`. */
  ink?: Ink | ColorToken;
  /** What it stands for is on, such as bold text. */
  selected?: boolean;
  /** A circle, with more room around the icon. */
  round?: boolean;
  /** Space inside, such as `{ x: "lg", y: "sm" }`. */
  padding?: TokenPadding;
  disabled?: boolean;
  a11y?: A11yProps;
  onPress: () => void;
}

/** A button with only an icon. */
export function IconButton({ id, icon, label, size = 16, variant = "ghost", color, ink, selected, round, padding, disabled, a11y, onPress }: IconButtonProps) {
  return jsx(Press, {
    id,
    label,
    compact: !round,
    padding,
    radius: round ? "full" : undefined,
    variant: selected ? "solid" : variant,
    color,
    disabled,
    a11y: selected ? { checked: true, ...a11y } : a11y,
    onPress: () => onPress(),
    children: jsx(Icon, { name: icon, size, color: selected ? undefined : ink }),
  });
}

export interface ButtonProps {
  key?: string | number;
  id?: string;
  label: string;
  /** What it says, if that isn't its name. */
  text?: string;
  icon?: AnyIcon;
  variant?: ButtonVariant;
  /** `accent` is for the main action of a screen; accepts built-in signals or typed `ColorToken`s. */
  color?: Signal | ColorToken;
  compact?: boolean;
  /** Round ends. */
  round?: boolean;
  /** Space inside, such as `{ x: "lg", y: "sm" }`. */
  padding?: TokenPadding;
  width?: WidthRole;
  /** Where the icon and the text are in a wide button. */
  align?: "start" | "center";
  disabled?: boolean;
  onPress: () => void;
}

/** A button with an icon in front of its text. */
export function Button({ id, label, text = label, icon, variant, color, compact, round, padding, width, align = "center", disabled, onPress }: ButtonProps) {
  const button = jsx(Press, {
    id,
    label,
    variant,
    color,
    compact,
    padding,
    radius: round ? "full" : undefined,
    width,
    disabled,
    onPress: () => onPress(),
    children: jsx(Stack, {
      align,
      children: jsx(Stack, {
        direction: "row",
        gap: "xs",
        align: "center",
        children: [icon ? jsx(Icon, { name: icon, size: 16 }) : null, jsx(Text, { size: "sm", weight: "medium", children: text })],
      }),
    }),
  });
  // In a column, only the row around it keeps it as wide as its text.
  return width ? button : jsx(Stack, { direction: "row", children: button });
}

export interface ListRowProps {
  key?: string | number;
  id?: string;
  /** Its name, and what it says unless there is a `title`. */
  label: string;
  title?: string;
  /** A smaller line below the title. */
  detail?: string;
  icon?: AnyIcon;
  iconColor?: Ink | ColorToken;
  /** What is in front of the title in place of an icon, such as an `Avatar`. */
  start?: Node;
  /** What is at the end of the row. A text is small and muted. */
  end?: Node;
  /** How many new things there are. It doesn't show 0. */
  count?: number;
  /** For something unread. */
  bold?: boolean;
  selected?: boolean;
  /** The color of a selected row. */
  color?: Signal | ColorToken;
  /** Space inside, such as `{ x: "lg", y: "sm" }`. */
  padding?: TokenPadding;
  disabled?: boolean;
  motion?: MotionPreset;
  a11y?: A11yProps;
  /** Without this, it isn't a button. */
  onPress?: () => void;
}

/** One row of a list, a sidebar or a menu: an icon or picture, a title, and something at the end. */
export function ListRow(props: ListRowProps) {
  const { id, label, title = label, detail, icon, iconColor = "muted", start, end, count, bold, selected, color, padding, disabled, motion, a11y, onPress } = props;
  const isTinted = selected && color !== undefined;
  const line = jsx(Stack, {
    direction: "row",
    gap: "sm",
    align: "center",
    children: [
      icon ? jsx(Icon, { name: icon, size: 16, color: isTinted ? color : iconColor }) : null,
      start,
      jsx(Stack, {
        width: "fill",
        gap: "none",
        children: [
          jsx(Text, { size: "sm", weight: bold || selected ? "medium" : undefined, truncate: true, children: title }),
          detail ? jsx(Text, { size: "xs", color: "muted", truncate: true, children: detail }) : null,
        ],
      }),
      typeof end === "string" ? jsx(Text, { size: "xs", color: isTinted ? color : "muted", children: end }) : end,
      count ? jsx(Surface, { color: "contrast", border: "none", padding: "xs", radius: "full", children: jsx(Text, { size: "xs", children: String(count) }) }) : null,
    ],
  });
  if (!onPress) return id || padding ? jsx(Stack, { id, label, padding, children: line }) : line;
  return jsx(Press, { id, label, variant: "ghost", compact: true, padding, selected, color: isTinted ? color : undefined, disabled, motion, a11y, onPress: () => onPress(), children: line });
}
