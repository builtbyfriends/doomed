// Built-in token-constrained UI kit composed purely from Doomed foundations.
// Written as plain .ts using jsx() directly so apps without JSX tsconfig (e.g. custom Canvas apps) build cleanly.
import { jsx } from "../jsx-runtime";
import { Canvas, Divider, Press, rects, Stack, Surface, Text, type Node } from "./feature";
import { clamp } from "./motion";
import type { Signal } from "./tokens";

/** Compact semantic status tag. */
export function Badge({ label, color = "accent" }: { label: string; color?: Signal }) {
  return jsx(Surface, {
    color,
    children: jsx(Text, { size: "sm", color: color === "accent" ? "text" : color, children: label }),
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
  const textColor = color === "accent" ? "text" : color;
  return jsx(Surface, {
    color,
    label: title ?? message,
    children: jsx(Stack, {
      direction: "row",
      align: "center",
      start: jsx(Stack, {
        gap: "xs",
        children: [
          title ? jsx(Text, { size: "md", color: textColor, role: "heading", children: title }) : null,
          jsx(Text, { size: "sm", color: textColor, role, children: message }),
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
  color?: "surface" | Signal;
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
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return jsx(Press, {
    label,
    selected: checked,
    disabled,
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

export { Divider };
