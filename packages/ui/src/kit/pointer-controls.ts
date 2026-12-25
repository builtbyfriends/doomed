// Controls that people hold, drag, flick or pull. Each one also works with the keys, and is one Tab stop.
import { jsx } from "../jsx-runtime";
import { flag, number, text } from "@doomed/protocol/fields";
import { Canvas, Icon, Overlay, Press, Scroll, Stack, Surface, Text, type A11yProps, type Align, type DragEvent, type Drawing, type HoverPoint, type KeyEvent, type Node, type WheelMove } from "../feature";
import type { Signal } from "@doomed/protocol/tokens";
import type { A11yRole } from "@doomed/window";
import { partAt } from "../parts";
import { defineInteraction } from "./behaviors";
import type { IconName } from "./icons";

export interface PadPoint {
  /** In the units of the drawing. */
  x: number;
  y: number;
  /** The one of the `parts` that is there. */
  part?: string;
  shift: boolean;
  mod: boolean;
  /** How far it is from where the pointer went down. */
  dx: number;
  dy: number;
  /** Pixels per millisecond. */
  vx: number;
  vy: number;
}

/** Something in a drawing that someone can choose, such as a seat on a plan. The place is in the units of the drawing. */
export interface PadPart {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  disabled?: boolean;
  selected?: boolean;
  /** Where parts overlap, a press is for the highest one, or else the last one. Tab goes in the order of the list. */
  layer?: number;
  /** The corners of the focus ring. */
  radius?: "sm" | "md" | "lg" | "full";
  a11y?: A11yProps;
}

export interface PadHover {
  x: number;
  y: number;
  part?: string;
}

export interface PadWheel {
  x: number;
  y: number;
  dx: number;
  dy: number;
  zoom: number;
}

export interface PadProps {
  key?: string | number;
  id: string;
  label: string;
  width: number;
  height: number;
  shapes: readonly Drawing[];
  /** Cuts off what is outside of the drawing, and gives it a border. */
  framed?: boolean;
  disabled?: boolean;
  /** Makes it a slider for screen readers and agents. */
  value?: { min: number; max: number; now: number };
  /** Each one gets the focus, a label for screen readers and agents, and its own keys. */
  parts?: readonly PadPart[];
  /** `arrows`: one Tab stop, and the arrows go to the next part in that direction. `tab`: Tab stops at each part, so the arrows are free, such as to move it. */
  partKeys?: "arrows" | "tab";
  /** The part that Tab goes to. When it changes while a part has the focus, the focus moves there, also when the focused one goes away. */
  activePart?: string;
  /** What the parts are together, such as `listbox` for parts with the role `option`. */
  partsRole?: A11yRole;
  /** Tab also stops at the whole drawing, such as to move a map with the arrows. Without parts, it always does. Needs `partKeys: "tab"`. */
  tabStop?: boolean;
  onStart?: (point: PadPoint) => void;
  onMove?: (point: PadPoint) => void;
  onEnd?: (point: PadPoint, cancelled: boolean) => void;
  /** Where the pointer is while no button is down, to preview what a press would do. `null` when it leaves. */
  onHover?: (at: PadHover | null) => void;
  /** A pinch, or the wheel with Command or Control. While it has the focus, also the wheel alone. `wheelView` turns it into a new view. */
  onWheel?: (event: PadWheel) => void;
  /** Where it is in a wider place. In the middle without this. */
  align?: Align;
  /** Enter, Space, or a press without a pointer. */
  onPress?: () => void;
  /** Enter, Space, or a press without a pointer on a part. Without `onStart`, also a click. */
  onPartPress?: (part: string) => void;
  /** After a click, don't move what is under the pointer. */
  onPartFocus?: (part: string, from: "key" | "pointer") => void;
  /** `part` is the one with the focus. */
  onKey?: (event: KeyEvent, part?: string) => boolean | void;
}

/** A drawing that takes the pointer and the keys, for a control that no other element fits. Its `parts` can each have the focus. */
export function Pad(props: PadProps) {
  const { id, label, width, height, shapes, framed = false, disabled, value, parts, partKeys = "arrows", activePart, partsRole, tabStop, align = "center" } = props;
  const { onStart, onMove, onEnd, onHover, onWheel, onPress, onPartPress, onPartFocus, onKey } = props;
  const partElements = (parts ?? []).map((part) =>
    jsx(Press, {
      key: part.id,
      id: `${id}-${part.id}`,
      label: part.label,
      at: { x: part.x / width, y: part.y / height, width: part.width / width, height: part.height / height, layer: part.layer },
      variant: "ghost",
      flush: true,
      motion: "none",
      radius: part.radius,
      disabled: disabled || part.disabled,
      selected: part.selected,
      a11y: part.a11y,
      onPress: () => onPartPress?.(part.id),
      onFocus: onPartFocus && ((from: "key" | "pointer") => onPartFocus(part.id, from)),
      onKey: (e: KeyEvent) => onKey?.(e, part.id),
    }),
  );
  const partOf = (x: number, y: number): string | undefined => partAt(partElements, x / width, y / height)?.props.key;
  const at = (e: DragEvent): PadPoint => {
    const [x, y] = [e.ratioX * width, e.ratioY * height];
    return { x, y, part: partOf(x, y), shift: e.shift, mod: e.mod, dx: e.dx, dy: e.dy, vx: e.vx, vy: e.vy };
  };
  const drawing = jsx(Press, {
    id,
    label,
    variant: "ghost",
    flush: true,
    radius: framed ? "lg" : "sm",
    disabled,
    dragSlop: 0,
    dragTrack: `${id}-picture`,
    skipTab: Boolean(parts?.length) && !tabStop,
    a11y: value ? { role: "slider", valueMin: value.min, valueMax: value.max, valueNow: value.now } : partsRole && !tabStop ? { hidden: true } : undefined,
    onPress: () => onPress?.(),
    onKey: (e: KeyEvent) => onKey?.(e),
    onHoverMove:
      onHover &&
      ((point: HoverPoint | null) => {
        if (!point) return onHover(null);
        const [x, y] = [point.ratioX * width, point.ratioY * height];
        onHover({ x, y, part: partOf(x, y) });
      }),
    onWheel: onWheel && (({ ratioX, ratioY, dx, dy, zoom }: WheelMove) => onWheel({ x: ratioX * width, y: ratioY * height, dx, dy, zoom })),
    onDragStart: (e: DragEvent) => onStart?.(at(e)),
    onDragMove: (e: DragEvent) => onMove?.(at(e)),
    onDragEnd: (e: DragEvent & { cancelled: boolean }) => {
      const point = at(e);
      onEnd?.(point, e.cancelled);
      if (!onStart && point.part !== undefined && !e.cancelled && Math.hypot(e.dx, e.dy) < 4) onPartPress?.(point.part);
    },
    children: jsx(Canvas, { id: `${id}-picture`, plain: !framed, label, width, height, shapes }),
  });
  // In a column, "start" makes the drawing's target as wide as the column. In a row it stays as wide as the drawing.
  const around = align === "start" ? { direction: "row" } : { align };
  if (!parts) return jsx(Stack, { ...around, children: drawing });
  return jsx(Stack, {
    ...around,
    children: jsx(Stack, {
      id: `${id}-parts`,
      gap: "none",
      roving: partKeys === "arrows" ? "both" : undefined,
      active: activePart && `${id}-${activePart}`,
      a11y: partsRole && { role: partsRole, label },
      children: [drawing, ...partElements],
    }),
  });
}

export interface SegmentedControlProps<Value extends string = string> {
  key?: string | number;
  id: string;
  label: string;
  options: readonly { value: Value; label: string; disabled?: boolean }[];
  value: Value;
  onChange: (value: Value) => void;
}

/** A few choices next to each other. The chosen one is raised, and the arrows choose too. */
export function SegmentedControl<Value extends string>({ id, label, options, value, onChange }: SegmentedControlProps<Value>) {
  return jsx(Surface, {
    id,
    label,
    color: "control",
    border: "none",
    radius: "md",
    padding: "none",
    roving: "horizontal",
    active: `${id}-${value}`,
    a11y: { role: "radiogroup" },
    children: jsx(Stack, {
      direction: "row",
      gap: "none",
      children: options.map((option) =>
        jsx(Press, {
          key: option.value,
          id: `${id}-${option.value}`,
          label: option.label,
          compact: true,
          disabled: option.disabled,
          variant: option.value === value ? "outline" : "ghost",
          a11y: { role: "radio", checked: option.value === value },
          onPress: () => onChange(option.value),
          children: jsx(Text, { size: "sm", children: option.label }),
        }),
      ),
    }),
  });
}

export interface RepeatPressProps {
  key?: string | number;
  id: string;
  label: string;
  icon?: IconName | (string & {});
  variant?: "default" | "ghost" | "solid" | "outline";
  radius?: "sm" | "md" | "lg" | "full";
  disabled?: boolean;
  /** Runs at once, and again and again while it's held. */
  onStep: () => void;
  children?: Node;
}

/** A button that repeats while it's held, and gets faster. */
export const RepeatPress = /* @__PURE__ */ (() =>
  defineInteraction("repeat-press", {
    description: "Button that repeats while it's held, and gets faster.",
    state: { held: flag(false), count: number(0) },
    transitions: {
      hold: (s) => {
        s.held = true;
        s.count = 0;
      },
      repeat: (s) => {
        s.count++;
      },
      release: (s) => {
        s.held = false;
      },
    },
    timers: {
      repeat: {
        every: (s) => (!s.held ? null : s.count === 0 ? 400 : s.count < 4 ? 160 : s.count < 16 ? 80 : 40),
        send: "repeat",
        tell: (_s, props: RepeatPressProps) => {
          if (!props.disabled) props.onStep();
        },
      },
    },
    view: (_s, send, { id, label, icon, variant = "outline", radius, disabled, onStep, children }: RepeatPressProps) =>
      jsx(Press, {
        id,
        label,
        compact: !radius,
        variant,
        radius,
        disabled,
        dragSlop: 0,
        // The pointer steps when it goes down. This is for the keys and for agents.
        onPress: () => onStep(),
        onDragStart: () => {
          onStep();
          send.hold({});
        },
        onDragEnd: () => send.release({}),
        children: children ?? (icon ? jsx(Icon, { name: icon, size: 16 }) : jsx(Text, { children: label })),
      }),
  }))();

export interface HoldPressProps {
  key?: string | number;
  id: string;
  label: string;
  /** How long to hold it, in milliseconds. */
  time?: number;
  width?: number;
  color?: Signal;
  disabled?: boolean;
  onHold: () => void;
  /** It was let go too early. */
  onEarly?: () => void;
}

/** A button for something that can't be undone: it only works after it was held for a while. */
export const HoldPress = /* @__PURE__ */ (() =>
  defineInteraction("hold-press", {
    description: "Button that works after it was held for a while. Escape cancels.",
    state: { holding: flag(false), byKey: flag(false), held: number(0), time: number(1200), last: number(0), seen: number(0), done: flag(false), early: flag(false) },
    transitions: {
      hold: (s, { byKey, time }: { byKey: boolean; time: number }, { now }) => {
        if (!s.holding) Object.assign(s, { holding: true, held: 0, last: now, done: false, early: false, time });
        s.byKey = byKey;
        s.seen = now;
      },
      grow: (s, _: {}, { now }) => {
        s.held += now - s.last;
        s.last = now;
        s.done = s.held >= s.time;
        // A key has no release here, but it repeats while it's down.
        s.early = !s.done && s.byKey && now - s.seen > 700;
        if (s.done || s.early) Object.assign(s, { holding: false, held: 0 });
      },
      release: (s) => {
        Object.assign(s, { holding: false, held: 0 });
      },
    },
    timers: {
      grow: {
        every: (s) => (s.holding ? "frame" : null),
        send: "grow",
        tell: (s, props: HoldPressProps) => {
          if (s.done) props.onHold();
          else if (s.early) props.onEarly?.();
        },
      },
    },
    view: (s, send, { id, label, time = 1200, width = 260, color = "danger", disabled, onEarly }: HoldPressProps) => {
      const part = s.holding ? Math.min(1, s.held / time) : 0;
      return jsx(Pad, {
        id,
        label,
        framed: true,
        disabled,
        width,
        height: 42,
        shapes: [
          { box: true, x: 0, y: 0, width, height: 42, radius: 10, color: "surface", border: color },
          { box: true, x: 0, y: 0, width: part * width, height: 42, color },
          { x: width / 2, y: 11, text: label, size: "sm", bold: true, align: "center", color: part >= 0.5 ? "onAccent" : color },
        ],
        onStart: () => send.hold({ byKey: false, time }),
        onEnd: (_at: PadPoint, cancelled: boolean) => {
          if (!s.holding) return;
          send.release({});
          if (!cancelled) onEarly?.();
        },
        onKey: (e: KeyEvent) => {
          if (e.key === "Enter" || e.key === " ") send.hold({ byKey: true, time });
          else if (e.key === "Escape" && s.holding) send.release({});
          else return false;
          return true;
        },
      });
    },
  }))();

const WHEEL_ROW = 32;
const WHEEL_ROWS = 4;
const WHEEL_ROOM = (WHEEL_ROW * (WHEEL_ROWS - 1)) / 2;

export interface WheelPickerProps {
  key?: string | number;
  id: string;
  label: string;
  options: readonly string[];
  /** The index of the chosen option. */
  value: number;
  width?: number;
  onChange: (index: number) => void;
}

/** A wheel of values. It stops on a value after a scroll, a drag or a flick, and the arrows step it. */
export const WheelPicker = /* @__PURE__ */ (() =>
  defineInteraction("wheel-picker", {
    description: "Wheel of values to scroll, drag, flick or step with the arrows.",
    // `top` is how far it's scrolled, or -1 before that. `goal` is where it rolls to, or -1.
    state: { top: number(-1), goal: number(-1), from: number(0), last: number(0), loose: flag(false), held: flag(false) },
    transitions: {
      scroll: (s, { top }: { top: number }, { now }) => {
        Object.assign(s, { top, last: now, loose: true });
      },
      grab: (s, { top }: { top: number }) => {
        Object.assign(s, { held: true, from: top, top, goal: -1, loose: false });
      },
      drag: (s, { top }: { top: number }) => {
        s.top = top;
      },
      roll: (s, { from, to }: { from: number; to: number }) => {
        Object.assign(s, { top: from, goal: to * WHEEL_ROW, held: false, loose: false });
      },
      settle: (s, _: {}, { now }) => {
        if (now - s.last < 140) return;
        s.loose = false;
        s.goal = Math.round(s.top / WHEEL_ROW) * WHEEL_ROW;
      },
      turn: (s) => {
        const left = s.goal - s.top;
        s.top = Math.abs(left) < 0.5 ? s.goal : s.top + left * 0.25;
        if (Math.abs(left) < 0.5) s.goal = -1;
      },
    },
    timers: {
      settle: { every: (s) => (s.loose && !s.held ? 60 : null), send: "settle" },
      turn: { every: (s) => (s.goal >= 0 ? "frame" : null), send: "turn" },
    },
    view: (s, send, { id, label, options, value, width = 60, onChange }: WheelPickerProps) => {
      const most = options.length - 1;
      const at = (top: number) => Math.max(0, Math.min(most, Math.round(top / WHEEL_ROW)));
      const isMoving = s.held || s.loose || s.goal >= 0;
      // The app can also change the value.
      const top = isMoving ? s.top : value * WHEEL_ROW;
      const report = (to: number) => {
        if (to !== value) onChange(to);
      };
      const roll = (to: number) => {
        const index = Math.max(0, Math.min(most, to));
        send.roll({ from: top, to: index });
        report(index);
      };
      const now = at(top);
      return jsx(Scroll, {
        id: `${id}-window`,
        label,
        maxHeight: WHEEL_ROW * WHEEL_ROWS,
        gap: "none",
        scrollTop: top,
        onScroll: (to: number) => {
          if (s.goal >= 0 || s.held || Math.abs(to - top) < 1.5) return;
          send.scroll({ top: to });
          report(at(to));
        },
        children: jsx(Pad, {
          id,
          label,
          width,
          height: options.length * WHEEL_ROW + WHEEL_ROOM * 2,
          value: { min: 0, max: most, now: value },
          shapes: [
            { box: true, x: 0, y: top + WHEEL_ROOM, width, height: WHEEL_ROW, radius: 8, color: "surfaceHigh" },
            ...options.map((option, i): Drawing => ({ x: width / 2, y: WHEEL_ROOM + i * WHEEL_ROW + 4, text: option, size: "md", bold: i === now, align: "center", color: i === now ? "text" : "muted", alpha: Math.max(0.25, 1 - Math.abs(i * WHEEL_ROW - top) / 110) })),
          ],
          onStart: () => send.grab({ top }),
          onMove: ({ dy }: PadPoint) => {
            if (Math.abs(dy) <= 3) return;
            const to = Math.max(0, Math.min(most * WHEEL_ROW, s.from - dy));
            send.drag({ top: to });
            report(at(to));
          },
          onEnd: ({ y, dy, vy }: PadPoint) => roll(Math.abs(dy) > 3 ? Math.round((s.top - vy * 160) / WHEEL_ROW) : Math.floor((y - WHEEL_ROOM) / WHEEL_ROW)),
          onKey: (e: KeyEvent) => {
            const to = { ArrowUp: value - 1, ArrowDown: value + 1, Home: 0, End: most }[e.key];
            if (to === undefined) return false;
            roll(to);
            return true;
          },
        }),
      });
    },
  }))();

export interface BoardItem {
  id: string;
  label: string;
}

export interface BoardProps<Item extends BoardItem = BoardItem> {
  key?: string | number;
  id: string;
  label: string;
  columns: readonly { id: string; label: string; items: readonly Item[] }[];
  /** What an empty column says. */
  empty?: string;
  renderItem?: (item: Item) => Node;
  onPress?: (item: Item) => void;
  /** Take the item out, and put it in the column at the index. Runs during a drag too, when it goes to another place in its column. */
  onMove: (move: { item: string; column: string; index: number }) => void;
}

const BoardWidget = /* @__PURE__ */ (() =>
  defineInteraction("board", {
    description: "Cards in columns. Drag them, or move them with Alt and an arrow.",
    state: { over: text("") },
    transitions: {
      hover: (s, { column }: { column: string }) => {
        s.over = column;
      },
    },
    view: (s, send, { id, label, columns, empty = "Drop a card here", renderItem, onPress, onMove }: BoardProps) => {
      const target = (item: string, over: DragEvent["over"]) => {
        const column = columns.find((each) => over.some((hit) => hit.id === `${id}-column-${each.id}`));
        if (!column) return undefined;
        const others = column.items.filter((other) => other.id !== item);
        const hit = over.find((each) => others.some((other) => each.id === `${id}-item-${other.id}`));
        const at = hit ? others.findIndex((other) => hit.id === `${id}-item-${other.id}`) : -1;
        return { item, column: column.id, index: at < 0 ? others.length : at + (hit!.ratioY > 0.5 ? 1 : 0) };
      };
      return jsx(Stack, {
        id,
        label,
        direction: "row",
        gap: "md",
        children: columns.map((column, c) =>
          jsx(Surface, {
            key: column.id,
            id: `${id}-column-${column.id}`,
            label: column.label,
            width: "fill",
            height: "fill",
            color: "control",
            border: s.over === column.id ? "strong" : "none",
            radius: "md",
            padding: "sm",
            children: jsx(Stack, {
              gap: "sm",
              children: [
                jsx(Stack, { direction: "row", align: "center", start: jsx(Text, { size: "xs", weight: "medium", color: "muted", children: column.label }), end: jsx(Text, { size: "xs", mono: true, color: "muted", children: String(column.items.length) }) }),
                jsx(Stack, {
                  gap: "xs",
                  children: [
                    ...column.items.map((item, at) =>
                      jsx(Press, {
                        key: item.id,
                        id: `${id}-item-${item.id}`,
                        label: item.label,
                        variant: "outline",
                        width: "fill",
                        drag: "both",
                        onPress: () => onPress?.(item),
                        onDragMove: ({ over }: DragEvent) => {
                          const to = target(item.id, over);
                          if ((to?.column ?? "") !== s.over) send.hover({ column: to?.column ?? "" });
                          if (to?.column === column.id && to.index !== at) onMove(to);
                        },
                        onDragEnd: ({ over, cancelled }: DragEvent & { cancelled: boolean }) => {
                          send.hover({ column: "" });
                          const to = cancelled ? undefined : target(item.id, over);
                          if (to && (to.column !== column.id || to.index !== at)) onMove(to);
                        },
                        onKey: (e: KeyEvent) => {
                          if (!e.alt) return false;
                          const next = columns[c + (e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0)];
                          if (e.key === "ArrowUp" && at > 0) onMove({ item: item.id, column: column.id, index: at - 1 });
                          else if (e.key === "ArrowDown" && at < column.items.length - 1) onMove({ item: item.id, column: column.id, index: at + 1 });
                          else if (next && next !== column) onMove({ item: item.id, column: next.id, index: Math.min(at, next.items.length) });
                          else return false;
                          return true;
                        },
                        children: renderItem ? renderItem(item) : jsx(Text, { size: "sm", children: item.label }),
                      }),
                    ),
                    column.items.length === 0 && jsx(Text, { size: "xs", color: "muted", children: empty }),
                  ],
                }),
              ],
            }),
          }),
        ),
      });
    },
  }))();

/** Cards that go from one column to the other, by dragging or with Alt and an arrow. The focus stays on the card. */
export function Board<Item extends BoardItem>(props: BoardProps<Item>) {
  return jsx(BoardWidget, props as unknown as BoardProps);
}

export interface Suggestion {
  id: string;
  label: string;
  detail?: string;
  /** A picture before the label. */
  picture?: Node;
  chosen?: boolean;
}

export interface SuggestListProps {
  key?: string | number;
  id: string;
  label: string;
  /** The `id` of the field. */
  anchor: string;
  open: boolean;
  options: readonly Suggestion[];
  /** Which one Enter picks. */
  at: number;
  /** A line above the list, or in place of an empty one. */
  status?: string;
  onPick: (id: string) => void;
  onDismiss: () => void;
}

/** A list under a text field, such as for mentions. The focus stays in the field: give its `onKey` to `suggestKey`. */
export function SuggestList({ id, label, anchor, open, options, at, status, onPick, onDismiss }: SuggestListProps) {
  return jsx(Overlay, {
    id,
    label,
    open,
    kind: "popover",
    anchor,
    onDismiss,
    children: jsx(Surface, {
      radius: "lg",
      padding: "xs",
      shadow: "lg",
      a11y: { role: "listbox" },
      label,
      children: jsx(Stack, {
        gap: "none",
        children: [
          status && jsx(Text, { size: "xs", color: "muted", role: "status", children: status }),
          ...options.map((option, i) =>
            jsx(Press, {
              key: option.id,
              id: `${id}-${option.id}`,
              label: option.label,
              variant: "ghost",
              compact: true,
              width: "fill",
              selected: i === at,
              a11y: { role: "option" },
              onPress: () => onPick(option.id),
              children: jsx(Stack, {
                direction: "row",
                gap: "sm",
                align: "center",
                start: jsx(Stack, { direction: "row", gap: "xs", align: "center", children: [option.picture, jsx(Text, { size: "sm", children: option.label })] }),
                end: jsx(Text, { size: "xs", color: "muted", children: option.chosen ? "✓" : (option.detail ?? "") }),
              }),
            }),
          ),
        ],
      }),
    }),
  });
}

/** What the keys of the field do while a `SuggestList` is open. Gives true for a key that it used. */
export function suggestKey(e: KeyEvent, { open, count, move, pick, close }: { open: boolean; count: number; move: (by: number) => void; pick: () => void; close: () => void }): boolean {
  if (!open) return false;
  if (e.key === "ArrowDown") move(1);
  else if (e.key === "ArrowUp") move(-1);
  else if (e.key === "Escape") close();
  else if ((e.key === "Enter" || e.key === "Tab") && count) pick();
  else return false;
  return true;
}
