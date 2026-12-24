// Layer 3 (Extended Catalog): Complete UI-SDK parity primitives — Form/Input, Navigation/Toolbars, Overlays/Media.
// Every stateful interaction export is wrapped in `/* @__PURE__ */ (() => defineInteraction(...))()` for 0-byte tree-shaking.
import { jsx } from "../../jsx-runtime";
import {
  clampRange,
  defineInteraction,
  popupFields,
  rovingFields,
  rovingKey,
  toggleItem,
} from "./behaviors";
import {
  Canvas,
  Divider,
  Icon,
  Image,
  Input,
  lines,
  Overlay,
  Press,
  rects,
  Stack,
  Surface,
  Text,
  type Drawing,
  type KeyEvent,
  type Node,
  type Placement,
  type Point,
} from "../feature";
import type { IconName } from "./icons";
import { flag, list, number, optional, record, text } from "../fields";
import { Checkbox, type MenuItem } from "./primitives";
import type { Signal, SurfaceTone } from "../tokens";

// Pure deterministic Gregorian calendar helpers (zero `new Date()` dependencies)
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
  const year = Math.max(1900, Math.min(2200, Number(m[1])));
  const month = Math.max(1, Math.min(12, Number(m[2])));
  const day = Math.max(1, Math.min(daysInMonth(year, month), Number(m[3])));
  return { year, month, day };
}

function formatIsoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseTime(hhmm?: string): { hour: number; minute: number } {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm ?? "");
  if (!m) return { hour: 9, minute: 0 };
  const hour = ((Number(m[1]) % 24) + 24) % 24;
  const minute = ((Number(m[2]) % 60) + 60) % 60;
  return { hour, minute };
}

function formatTime(hour: number, minute: number): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

// ============================================================================
// 1. Autocomplete (free-text Input + live anchored suggestions)
// ============================================================================

export interface AutocompleteProps {
  id: string;
  key?: string | number;
  label: string;
  value?: string;
  defaultValue?: string;
  placeholder?: string;
  suggestions: readonly string[];
  disabled?: boolean;
  placement?: Placement;
  onChange?: (value: string) => void;
}

export const Autocomplete = /* @__PURE__ */ (() =>
  defineInteraction("autocomplete", {
    description: "Free-text input with live filterable suggestion popup.",
    state: {
      ...popupFields(),
      ...rovingFields(),
      textValue: optional(text()),
    },
    transitions: {
      type: (s, input: { value: string; firstId: string | null }) => {
        s.textValue = input.value;
        s.open = input.value.trim().length > 0 && input.firstId !== null;
        s.activeId = input.firstId;
      },
      move: (s, input: { key: string; items: { id: string }[] }) => {
        s.open = true;
        const moved = rovingKey(s, input.key, input.items, { orientation: "vertical", loop: true });
        if (moved) s.activeId = moved.activeId;
      },
      pick: (s, input: { value: string }) => {
        s.textValue = input.value;
        s.activeId = input.value;
        s.open = false;
      },
      close: (s) => {
        s.open = false;
      },
    },
    view: (s, send, props: AutocompleteProps) => {
      const current = props.value ?? s.textValue ?? props.defaultValue ?? "";
      const q = current.trim().toLowerCase();
      const filtered = q
        ? props.suggestions.filter((item) => item.toLowerCase().includes(q))
        : [...props.suggestions];
      const rovingItems = filtered.map((item) => ({ id: item }));
      const activeItem = filtered.find((item) => item === s.activeId) ?? filtered[0] ?? null;
      const isOpen = s.open && filtered.length > 0;

      const choose = (item: string) => {
        send.pick({ value: item });
        props.onChange?.(item);
      };

      return jsx(Stack, {
        id: props.id,
        gap: "xs",
        children: [
          jsx(Input, {
            id: `${props.id}-input`,
            label: props.label,
            value: current,
            placeholder: props.placeholder ?? props.label,
            disabled: props.disabled,
            a11y: {
              role: "combobox",
              expanded: isOpen,
              controls: `${props.id}-listbox`,
              ...(isOpen && activeItem && { activeDescendant: `${props.id}-opt-${activeItem}` }),
            },
            onChange: (nextVal: string) => {
              const lq = nextVal.trim().toLowerCase();
              const first = lq ? props.suggestions.find((it) => it.toLowerCase().includes(lq)) ?? null : null;
              send.type({ value: nextVal, firstId: first });
              props.onChange?.(nextVal);
            },
            onKey: (e: KeyEvent) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
                send.move({ key: e.key, items: rovingItems });
                return true;
              }
              if (e.key === "Enter" && isOpen && activeItem) {
                choose(activeItem);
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
            open: isOpen,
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
              a11y: { role: "listbox" },
              children: filtered.map((item) =>
                jsx(Press, {
                  key: item,
                  id: `${props.id}-opt-${item}`,
                  label: item,
                  variant: "ghost",
                  selected: activeItem === item,
                  a11y: { role: "option" },
                  onPress: () => choose(item),
                }),
              ),
            }),
          }),
        ],
      });
    },
  }))();

// ============================================================================
// 2. Field (accessible form wrapper: label, required indicator, description, alert error)
// ============================================================================

export interface FieldProps {
  id?: string;
  key?: string | number;
  label: string;
  description?: string;
  error?: string;
  required?: boolean;
  children?: Node;
}

export function Field({ id, label, description, error, required, children }: FieldProps) {
  return jsx(Stack, {
    id,
    label,
    gap: "xs",
    children: [
      jsx(Text, {
        size: "sm",
        weight: "medium",
        children: required ? `${label} *` : label,
      }),
      children,
      description ? jsx(Text, { size: "xs", color: "muted", children: description }) : null,
      error ? jsx(Text, { size: "xs", color: "danger", role: "alert", children: error }) : null,
    ],
  });
}

// ============================================================================
// 3. OtpInput / PinInput (segmented code slots with multi-character paste distribution)
// ============================================================================

export interface OtpInputProps {
  id: string;
  key?: string | number;
  label: string;
  length?: number;
  value?: string;
  defaultValue?: string;
  masked?: boolean;
  disabled?: boolean;
  onChange?: (code: string) => void;
  onComplete?: (code: string) => void;
}

export const OtpInput = /* @__PURE__ */ (() =>
  defineInteraction("otp-input", {
    description: "Segmented OTP / PIN code input with paste distribution and completion callback.",
    state: {
      code: optional(text()),
    },
    transitions: {
      set: (s, input: { value: string }) => {
        s.code = input.value;
      },
    },
    view: (s, send, props: OtpInputProps) => {
      const len = Math.max(2, Math.min(12, props.length ?? 6));
      const current = props.value ?? s.code ?? props.defaultValue ?? "";
      const slots = Array.from({ length: len }, (_, i) => current[i] ?? "");

      const handleSlotChange = (index: number, raw: string) => {
        const nextSlots = [...slots];
        const cleaned = raw.replace(/\s+/g, "");
        if (cleaned.length === 0) {
          nextSlots[index] = "";
        } else if (cleaned.length === 1) {
          nextSlots[index] = cleaned;
        } else {
          for (let k = 0; k < cleaned.length && index + k < len; k++) {
            nextSlots[index + k] = cleaned[k]!;
          }
        }
        const nextCode = nextSlots.join("");
        send.set({ value: nextCode });
        props.onChange?.(nextCode);
        if (nextSlots.every((c) => c.length === 1)) {
          props.onComplete?.(nextCode);
        }
      };

      return jsx(Stack, {
        id: props.id,
        label: props.label,
        direction: "row",
        gap: "xs",
        align: "center",
        children: slots.map((digit, idx) =>
          jsx(Input, {
            key: `slot-${idx}`,
            id: `${props.id}-slot-${idx}`,
            label: `${props.label} digit ${idx + 1}`,
            value: digit,
            placeholder: "•",
            mask: props.masked,
            disabled: props.disabled,
            onChange: (raw: string) => handleSlotChange(idx, raw),
          }),
        ),
      });
    },
  }))();

export const PinInput = OtpInput;

// ============================================================================
// 4. DateInput (segmented YYYY-MM-DD spinbuttons with pure Gregorian leap-year clamping)
// ============================================================================

export interface DateInputProps {
  id: string;
  key?: string | number;
  label: string;
  value?: string;
  defaultValue?: string;
  disabled?: boolean;
  onChange?: (isoDate: string) => void;
}

export const DateInput = /* @__PURE__ */ (() =>
  defineInteraction("date-input", {
    description: "Segmented ISO date input with keyboard spinbutton year/month/day adjustment.",
    state: {
      iso: optional(text()),
    },
    transitions: {
      set: (s, input: { iso: string }) => {
        s.iso = input.iso;
      },
    },
    view: (s, send, props: DateInputProps) => {
      const raw = props.value ?? s.iso ?? props.defaultValue ?? "2026-01-01";
      const { year, month, day } = parseIsoDate(raw);
      const maxDay = daysInMonth(year, month);

      const commit = (y: number, m: number, d: number) => {
        const ny = Math.max(1900, Math.min(2200, y));
        const nm = ((m - 1 + 12) % 12) + 1;
        const limit = daysInMonth(ny, nm);
        const nd = Math.max(1, Math.min(limit, d));
        const nextIso = formatIsoDate(ny, nm, nd);
        send.set({ iso: nextIso });
        props.onChange?.(nextIso);
      };

      const spinSegment = (seg: "year" | "month" | "day", delta: number) => {
        if (seg === "year") commit(year + delta, month, day);
        else if (seg === "month") commit(year, month + delta, day);
        else {
          const nextDay = day + delta;
          const wrapped = nextDay > maxDay ? 1 : nextDay < 1 ? maxDay : nextDay;
          commit(year, month, wrapped);
        }
      };

      const segButton = (seg: "year" | "month" | "day", display: string, minVal: number, maxVal: number, nowVal: number) =>
        jsx(Press, {
          id: `${props.id}-${seg}`,
          label: `${props.label} ${seg}`,
          compact: true,
          variant: "outline",
          disabled: props.disabled,
          a11y: { role: "spinbutton", valueMin: minVal, valueMax: maxVal, valueNow: nowVal },
          onPress: () => spinSegment(seg, 1),
          onKey: (e: KeyEvent) => {
            if (e.key === "ArrowUp") {
              spinSegment(seg, 1);
              return true;
            }
            if (e.key === "ArrowDown") {
              spinSegment(seg, -1);
              return true;
            }
            if (e.key === "Home") {
              if (seg === "year") commit(1900, month, day);
              else if (seg === "month") commit(year, 1, day);
              else commit(year, month, 1);
              return true;
            }
            if (e.key === "End") {
              if (seg === "year") commit(2200, month, day);
              else if (seg === "month") commit(year, 12, day);
              else commit(year, month, maxDay);
              return true;
            }
          },
          children: jsx(Text, { size: "sm", mono: true, children: display }),
        });

      return jsx(Stack, {
        id: props.id,
        label: props.label,
        direction: "row",
        gap: "xs",
        align: "center",
        children: [
          segButton("year", String(year).padStart(4, "0"), 1900, 2200, year),
          jsx(Text, { color: "muted", mono: true, children: "-" }),
          segButton("month", String(month).padStart(2, "0"), 1, 12, month),
          jsx(Text, { color: "muted", mono: true, children: "-" }),
          segButton("day", String(day).padStart(2, "0"), 1, maxDay, day),
        ],
      });
    },
  }))();

// ============================================================================
// 5. TimeInput (segmented HH:MM spinbuttons with 24-hour clock wrapping)
// ============================================================================

export interface TimeInputProps {
  id: string;
  key?: string | number;
  label: string;
  value?: string;
  defaultValue?: string;
  stepMinutes?: number;
  disabled?: boolean;
  onChange?: (hhmm: string) => void;
}

export const TimeInput = /* @__PURE__ */ (() =>
  defineInteraction("time-input", {
    description: "Segmented 24-hour time input with keyboard spinbutton hour/minute wrapping.",
    state: {
      hhmm: optional(text()),
    },
    transitions: {
      set: (s, input: { hhmm: string }) => {
        s.hhmm = input.hhmm;
      },
    },
    view: (s, send, props: TimeInputProps) => {
      const raw = props.value ?? s.hhmm ?? props.defaultValue ?? "09:00";
      const { hour, minute } = parseTime(raw);
      const step = Math.max(1, props.stepMinutes ?? 1);

      const commit = (h: number, m: number) => {
        const nh = ((h % 24) + 24) % 24;
        const nm = ((m % 60) + 60) % 60;
        const next = formatTime(nh, nm);
        send.set({ hhmm: next });
        props.onChange?.(next);
      };

      const segBtn = (seg: "hour" | "minute", val: number, maxVal: number, deltaUnit: number) =>
        jsx(Press, {
          id: `${props.id}-${seg}`,
          label: `${props.label} ${seg}`,
          compact: true,
          variant: "outline",
          disabled: props.disabled,
          a11y: { role: "spinbutton", valueMin: 0, valueMax: maxVal, valueNow: val },
          onPress: () => (seg === "hour" ? commit(hour + deltaUnit, minute) : commit(hour, minute + deltaUnit)),
          onKey: (e: KeyEvent) => {
            if (e.key === "ArrowUp") {
              if (seg === "hour") commit(hour + deltaUnit, minute);
              else commit(hour, minute + deltaUnit);
              return true;
            }
            if (e.key === "ArrowDown") {
              if (seg === "hour") commit(hour - deltaUnit, minute);
              else commit(hour, minute - deltaUnit);
              return true;
            }
            if (e.key === "Home") {
              if (seg === "hour") commit(0, minute);
              else commit(hour, 0);
              return true;
            }
            if (e.key === "End") {
              if (seg === "hour") commit(23, minute);
              else commit(hour, 59);
              return true;
            }
          },
          children: jsx(Text, { size: "sm", mono: true, children: String(val).padStart(2, "0") }),
        });

      return jsx(Stack, {
        id: props.id,
        label: props.label,
        direction: "row",
        gap: "xs",
        align: "center",
        children: [
          segBtn("hour", hour, 23, 1),
          jsx(Text, { color: "muted", mono: true, children: ":" }),
          segBtn("minute", minute, 59, step),
        ],
      });
    },
  }))();

// ============================================================================
// 6. TagsInput (chip/pill list + Enter/comma creation + dedup + maxTags + removal)
// ============================================================================

export interface TagsInputProps {
  id: string;
  key?: string | number;
  label: string;
  values?: readonly string[];
  defaultValues?: readonly string[];
  placeholder?: string;
  maxTags?: number;
  disabled?: boolean;
  onChange?: (tags: string[]) => void;
}

export const TagsInput = /* @__PURE__ */ (() =>
  defineInteraction("tags-input", {
    description: "Tag pill editor supporting Enter/comma insertion, deduplication, maxTags, and Backspace removal.",
    state: {
      draft: text(""),
      items: list(text()),
      initialized: flag(false),
    },
    transitions: {
      setDraft: (s, input: { draft: string }) => {
        s.draft = input.draft;
      },
      commit: (s, input: { items: string[]; draft: string }) => {
        s.items = input.items;
        s.draft = input.draft;
        s.initialized = true;
      },
    },
    view: (s, send, props: TagsInputProps) => {
      const current = props.values !== undefined ? [...props.values] : (s.initialized ? s.items : [...(props.defaultValues ?? [])]);

      const appendTokens = (tokens: string[], remainingDraft: string) => {
        const next = [...current];
        let changed = false;
        for (const rawTok of tokens) {
          const tok = rawTok.trim();
          if (!tok) continue;
          if (next.includes(tok)) continue;
          if (props.maxTags !== undefined && next.length >= props.maxTags) break;
          next.push(tok);
          changed = true;
        }
        send.commit({ items: next, draft: remainingDraft });
        if (changed) props.onChange?.(next);
      };

      const removeTag = (tag: string) => {
        const next = current.filter((t) => t !== tag);
        send.commit({ items: next, draft: s.draft });
        props.onChange?.(next);
      };

      return jsx(Stack, {
        id: props.id,
        label: props.label,
        gap: "xs",
        children: [
          current.length > 0
            ? jsx(Stack, {
                direction: "row",
                gap: "xs",
                align: "center",
                children: current.map((tag) =>
                  jsx(Surface, {
                    key: tag,
                    color: "surfaceHigh",
                    radius: "full",
                    padding: "xs",
                    children: jsx(Stack, {
                      direction: "row",
                      gap: "xs",
                      align: "center",
                      children: [
                        jsx(Text, { size: "xs", children: tag }),
                        jsx(Press, {
                          id: `${props.id}-rm-${tag}`,
                          label: `Remove ${tag}`,
                          compact: true,
                          variant: "ghost",
                          disabled: props.disabled,
                          onPress: () => removeTag(tag),
                          children: jsx(Text, { size: "xs", color: "muted", children: "×" }),
                        }),
                      ],
                    }),
                  }),
                ),
              })
            : null,
          jsx(Input, {
            id: `${props.id}-input`,
            label: props.label,
            value: s.draft,
            placeholder: props.placeholder ?? `Add ${props.label.toLowerCase()}…`,
            disabled: props.disabled,
            onChange: (raw: string) => {
              if (raw.includes(",")) {
                const parts = raw.split(",");
                const trailing = parts.pop() ?? "";
                appendTokens(parts, trailing);
              } else {
                send.setDraft({ draft: raw });
              }
            },
            onSubmit: () => {
              if (s.draft.trim()) appendTokens([s.draft], "");
            },
            onKey: (e: KeyEvent) => {
              if (e.key === "Backspace" && s.draft === "" && current.length > 0) {
                removeTag(current[current.length - 1]!);
                return true;
              }
            },
          }),
        ],
      });
    },
  }))();

// ============================================================================
// 7. RadioGroup (radiogroup/radio ARIA + roving Arrow navigation skipping disabled)
// ============================================================================

export interface RadioGroupOption {
  value: string;
  label: string;
  description?: string;
  /** Prominent secondary value shown in `"cards"` variant (e.g. `"$412"`). */
  meta?: string;
  icon?: IconName;
  disabled?: boolean;
}

export interface RadioGroupProps {
  id: string;
  key?: string | number;
  label: string;
  value?: string;
  defaultValue?: string;
  options: readonly RadioGroupOption[];
  orientation?: "vertical" | "horizontal";
  /** Visual layout: `"default"` inline rows or `"cards"` tactile selectable option cards. */
  variant?: "default" | "cards";
  disabled?: boolean;
  onChange?: (value: string) => void;
}

function radioIndicator(checked: boolean, label: string) {
  const shapes: Drawing[] = checked
    ? [
        { circle: true, x: 10, y: 10, radius: 8.5, color: "surface", border: "accent", borderWidth: 2 },
        { circle: true, x: 10, y: 10, radius: 4.5, color: "accent" },
      ]
    : [{ circle: true, x: 10, y: 10, radius: 8.5, color: "surface", border: "borderStrong", borderWidth: 1.5 }];
  return jsx(Canvas, { plain: true, label: `${label} radio`, width: 20, height: 20, shapes });
}

export const RadioGroup = /* @__PURE__ */ (() =>
  defineInteraction("radio-group", {
    description: "WAI-ARIA radiogroup with vector circular indicators, selectable cards variant, and roving arrow navigation.",
    state: {
      selectedValue: optional(text()),
    },
    transitions: {
      select: (s, input: { value: string }) => {
        s.selectedValue = input.value;
      },
    },
    view: (s, send, props: RadioGroupProps) => {
      const orientation = props.orientation ?? "vertical";
      const isCards = props.variant === "cards";
      const firstEnabled = props.options.find((o) => !o.disabled)?.value ?? props.options[0]?.value ?? "";
      const current = props.value ?? s.selectedValue ?? props.defaultValue ?? firstEnabled;
      const rovingItems = props.options.map((o) => ({ id: o.value, disabled: props.disabled || o.disabled }));

      const choose = (val: string) => {
        send.select({ value: val });
        props.onChange?.(val);
      };

      return jsx(Stack, {
        id: props.id,
        label: props.label,
        direction: orientation === "horizontal" ? "row" : "column",
        gap: isCards ? "sm" : "xs",
        roving: orientation,
        active: `${props.id}-opt-${current}`,
        a11y: { role: "radiogroup" },
        onKey: (e: KeyEvent) => {
          const moved = rovingKey({ activeId: current }, e.key, rovingItems, { orientation, loop: true });
          if (moved?.activeId && moved.activeId !== current) {
            choose(moved.activeId);
            return true;
          }
        },
        children: props.options.map((opt) => {
          const isChecked = opt.value === current;
          if (isCards) {
            return jsx(Press, {
              key: opt.value,
              id: `${props.id}-opt-${opt.value}`,
              label: opt.label,
              variant: "outline",
              radius: "md",
              selected: isChecked,
              color: isChecked ? "accent" : undefined,
              shadow: isChecked ? "sm" : undefined,
              width: orientation === "horizontal" ? "fill" : undefined,
              disabled: props.disabled || opt.disabled,
              a11y: { role: "radio", checked: isChecked },
              onPress: () => choose(opt.value),
              children: jsx(Stack, {
                gap: "xs",
                children: [
                  jsx(Stack, {
                    direction: "row",
                    align: "center",
                    start: opt.icon ? jsx(Icon, { name: opt.icon, size: 16, color: isChecked ? "accent" : "muted" }) : jsx(Text, { size: "xs", color: "muted", children: " " }),
                    end: radioIndicator(isChecked, opt.label),
                  }),
                  jsx(Text, { size: "xs", color: isChecked ? "accent" : "muted", weight: "medium", children: opt.label }),
                  opt.meta ? jsx(Text, { size: "lg", serif: true, children: opt.meta }) : null,
                  opt.description ? jsx(Text, { size: "xs", color: "muted", children: opt.description }) : null,
                ],
              }),
            });
          }
          return jsx(Press, {
            key: opt.value,
            id: `${props.id}-opt-${opt.value}`,
            label: opt.label,
            variant: "ghost",
            compact: true,
            disabled: props.disabled || opt.disabled,
            a11y: { role: "radio", checked: isChecked },
            onPress: () => choose(opt.value),
            children: jsx(Stack, {
              direction: "row",
              gap: "sm",
              align: "center",
              children: [
                radioIndicator(isChecked, opt.label),
                jsx(Stack, {
                  gap: "xs",
                  children: [
                    jsx(Text, { children: opt.label }),
                    opt.description ? jsx(Text, { size: "xs", color: "muted", children: opt.description }) : null,
                  ],
                }),
              ],
            }),
          });
        }),
      });
    },
  }))();

// ============================================================================
// 8. CheckboxGroup (coordinated multi-checkbox group)
// ============================================================================

export interface CheckboxGroupOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface CheckboxGroupProps {
  id: string;
  key?: string | number;
  label: string;
  values?: readonly string[];
  defaultValues?: readonly string[];
  options: readonly CheckboxGroupOption[];
  orientation?: "vertical" | "horizontal";
  disabled?: boolean;
  onChange?: (values: string[]) => void;
}

export const CheckboxGroup = /* @__PURE__ */ (() =>
  defineInteraction("checkbox-group", {
    description: "Coordinated multi-select checkbox group.",
    state: {
      selected: list(text()),
      initialized: flag(false),
    },
    transitions: {
      set: (s, input: { values: string[] }) => {
        s.selected = input.values;
        s.initialized = true;
      },
    },
    view: (s, send, props: CheckboxGroupProps) => {
      const current = props.values !== undefined ? [...props.values] : (s.initialized ? s.selected : [...(props.defaultValues ?? [])]);
      const orientation = props.orientation ?? "vertical";

      return jsx(Stack, {
        id: props.id,
        label: props.label,
        direction: orientation === "horizontal" ? "row" : "column",
        gap: "xs",
        children: props.options.map((opt) =>
          jsx(Checkbox, {
            key: opt.value,
            id: `${props.id}-opt-${opt.value}`,
            label: opt.label,
            checked: current.includes(opt.value),
            disabled: props.disabled || opt.disabled,
            onChange: () => {
              const next = toggleItem({ selected: current, anchorId: null }, opt.value, { mode: "multiple" }).selected;
              send.set({ values: next });
              props.onChange?.(next);
            },
          }),
        ),
      });
    },
  }))();

// ============================================================================
// 9. Rating (interactive star rating with slider ARIA + ArrowLeft/ArrowRight)
// ============================================================================

export interface RatingProps {
  id: string;
  key?: string | number;
  label: string;
  value?: number;
  defaultValue?: number;
  max?: number;
  disabled?: boolean;
  onChange?: (value: number) => void;
}

const STAR_POINTS: readonly number[] = [
  9, 1.5, 11.2, 6.2, 16.4, 6.8, 12.6, 10.4, 13.6, 15.6,
  9, 13.0, 4.4, 15.6, 5.4, 10.4, 1.6, 6.8, 6.8, 6.2, 9, 1.5,
];

export const Rating = /* @__PURE__ */ (() =>
  defineInteraction("rating", {
    description: "Accessible vector star rating control with keyboard arrow stepping.",
    state: {
      rating: number(0),
      touched: flag(false),
    },
    transitions: {
      set: (s, input: { value: number }) => {
        s.rating = input.value;
        s.touched = true;
      },
    },
    view: (s, send, props: RatingProps) => {
      const max = Math.max(1, Math.min(10, props.max ?? 5));
      const raw = props.value !== undefined ? props.value : (s.touched ? s.rating : (props.defaultValue ?? 0));
      const current = clampRange(raw, { min: 0, max, step: 1 });

      const commit = (next: number) => {
        const c = clampRange(next, { min: 0, max, step: 1 });
        send.set({ value: c });
        props.onChange?.(c);
      };

      return jsx(Stack, {
        id: props.id,
        label: props.label,
        direction: "row",
        gap: "xs",
        align: "center",
        roving: "horizontal",
        active: `${props.id}-star-${Math.max(1, current)}`,
        children: Array.from({ length: max }, (_, idx) => {
          const n = idx + 1;
          const filled = n <= current;
          return jsx(Press, {
            key: `star-${n}`,
            id: `${props.id}-star-${n}`,
            label: `${props.label} ${n} of ${max}`,
            compact: true,
            variant: "ghost",
            disabled: props.disabled,
            a11y: { role: "slider", valueMin: 0, valueMax: max, valueNow: current },
            onPress: () => commit(n),
            onKey: (e: KeyEvent) => {
              if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                commit(current + 1);
                return true;
              }
              if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                commit(current - 1);
                return true;
              }
              if (e.key === "Home") {
                commit(0);
                return true;
              }
              if (e.key === "End") {
                commit(max);
                return true;
              }
            },
            children: jsx(Canvas, {
              plain: true,
              label: `${props.label} star ${n}`,
              width: 18,
              height: 18,
              shapes: [
                {
                  points: STAR_POINTS,
                  stroke: 1.3,
                  color: filled ? "accent" : "borderStrong",
                  fill: filled ? "accent" : "surface",
                },
              ],
            }),
          });
        }),
      });
    },
  }))();

// ============================================================================
// 10. ColorPicker (preset hex swatches + editable hex input)
// ============================================================================

export interface ColorPickerProps {
  id: string;
  key?: string | number;
  label: string;
  value?: string;
  defaultValue?: string;
  presets?: readonly string[];
  disabled?: boolean;
  onChange?: (hex: string) => void;
}

const DEFAULT_PRESETS = ["#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#06b6d4"];

export const ColorPicker = /* @__PURE__ */ (() =>
  defineInteraction("color-picker", {
    description: "Color picker combining preset hex swatches with validated hex input.",
    state: {
      hex: optional(text()),
    },
    transitions: {
      set: (s, input: { hex: string }) => {
        s.hex = input.hex;
      },
    },
    view: (s, send, props: ColorPickerProps) => {
      const presets = props.presets ?? DEFAULT_PRESETS;
      const current = props.value ?? s.hex ?? props.defaultValue ?? presets[0] ?? "#3b82f6";

      const pick = (hex: string) => {
        send.set({ hex });
        props.onChange?.(hex);
      };

      return jsx(Stack, {
        id: props.id,
        label: props.label,
        gap: "xs",
        children: [
          jsx(Stack, {
            direction: "row",
            gap: "xs",
            align: "center",
            children: presets.map((hex) => {
              const active = current.toLowerCase() === hex.toLowerCase();
              return jsx(Press, {
                key: hex,
                id: `${props.id}-swatch-${hex}`,
                label: `${props.label} ${hex}`,
                compact: true,
                variant: active ? "solid" : "outline",
                color: active ? "accent" : undefined,
                disabled: props.disabled,
                onPress: () => pick(hex),
                children: jsx(Text, { size: "xs", mono: true, children: hex }),
              });
            }),
          }),
          jsx(Input, {
            id: `${props.id}-hex`,
            label: props.label,
            value: current,
            placeholder: "#3b82f6",
            disabled: props.disabled,
            onChange: (raw: string) => {
              send.set({ hex: raw });
              if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(raw.trim())) {
                props.onChange?.(raw.trim());
              }
            },
          }),
        ],
      });
    },
  }))();

// ============================================================================
// 11. FileInput (deterministic validation for accept extensions/MIME + maxBytes)
// ============================================================================

export interface FileEntry {
  name: string;
  size: number;
  type?: string;
}

export interface FileInputProps {
  id: string;
  key?: string | number;
  label: string;
  accept?: readonly string[];
  maxBytes?: number;
  multiple?: boolean;
  files?: readonly FileEntry[];
  disabled?: boolean;
  onFilesChange?: (files: FileEntry[]) => void;
}

function matchesAccept(file: FileEntry, accept?: readonly string[]): boolean {
  if (!accept || accept.length === 0) return true;
  const lowerName = file.name.toLowerCase();
  const lowerType = (file.type ?? "").toLowerCase();
  return accept.some((rule) => {
    const r = rule.trim().toLowerCase();
    if (!r) return true;
    if (r.startsWith(".")) return lowerName.endsWith(r);
    if (r.endsWith("/*")) return lowerType.startsWith(r.slice(0, -1));
    return lowerType === r || lowerName.endsWith(r);
  });
}

export const FileInput = /* @__PURE__ */ (() =>
  defineInteraction("file-input", {
    description: "Accessible file input with deterministic accept-type and maxBytes validation.",
    state: {
      accepted: list(record({ name: text(), size: number(0) })),
      error: optional(text()),
    },
    transitions: {
      select: (
        s,
        input: { files: readonly FileEntry[]; accept?: readonly string[]; maxBytes?: number; multiple?: boolean },
      ) => {
        const valid: { name: string; size: number }[] = [];
        const rejected: string[] = [];
        for (const f of input.files) {
          if (!matchesAccept(f, input.accept)) {
            rejected.push(`${f.name} (unsupported type)`);
            continue;
          }
          if (input.maxBytes !== undefined && f.size > input.maxBytes) {
            rejected.push(`${f.name} (exceeds ${input.maxBytes} B)`);
            continue;
          }
          valid.push({ name: f.name, size: f.size });
        }
        s.accepted = input.multiple === false ? valid.slice(0, 1) : valid;
        s.error = rejected.length > 0 ? `Rejected: ${rejected.join(", ")}` : null;
      },
      clear: (s) => {
        s.accepted = [];
        s.error = null;
      },
    },
    view: (s, send, props: FileInputProps) => {
      const shownFiles = s.accepted.length > 0 ? s.accepted : (props.files ?? []);
      const hint = [
        props.accept?.length ? `Accepts ${props.accept.join(", ")}` : null,
        props.maxBytes !== undefined ? `Max ${props.maxBytes} B` : null,
      ]
        .filter(Boolean)
        .join(" · ");

      return jsx(Surface, {
        id: props.id,
        label: props.label,
        padding: "sm",
        children: jsx(Stack, {
          gap: "xs",
          children: [
            jsx(Stack, {
              direction: "row",
              gap: "sm",
              align: "center",
              start: jsx(Stack, {
                gap: "xs",
                children: [
                  jsx(Text, { size: "sm", weight: "medium", children: props.label }),
                  hint ? jsx(Text, { size: "xs", color: "muted", children: hint }) : null,
                ],
              }),
              end: shownFiles.length > 0
                ? jsx(Press, {
                    id: `${props.id}-clear`,
                    label: `Clear ${props.label}`,
                    compact: true,
                    variant: "ghost",
                    disabled: props.disabled,
                    onPress: () => {
                      send.clear({});
                      props.onFilesChange?.([]);
                    },
                    children: jsx(Text, { size: "xs", children: "Clear" }),
                  })
                : null,
            }),
            shownFiles.length > 0
              ? jsx(Stack, {
                  gap: "xs",
                  children: shownFiles.map((f) =>
                    jsx(Text, { key: f.name, size: "xs", mono: true, children: `${f.name} (${f.size} B)` }),
                  ),
                })
              : jsx(Text, { size: "xs", color: "muted", children: "No files selected" }),
            s.error ? jsx(Text, { size: "xs", color: "danger", role: "alert", children: s.error }) : null,
          ],
        }),
      });
    },
  }))();

// ============================================================================
// 12. Menubar (horizontal WAI-ARIA menubar with ArrowRight/ArrowLeft menu switching)
// ============================================================================

export interface MenubarMenu {
  id: string;
  label: string;
  disabled?: boolean;
  items: readonly MenuItem[];
}

export interface MenubarProps {
  id: string;
  key?: string | number;
  label: string;
  menus: readonly MenubarMenu[];
}

export const Menubar = /* @__PURE__ */ (() =>
  defineInteraction("menubar", {
    description: "Desktop/web application menubar with horizontal roving and instant ArrowLeft/ArrowRight menu switching.",
    state: {
      openMenuId: optional(text()),
      activeMenuId: optional(text()),
      activeItemId: optional(text()),
    },
    transitions: {
      toggleMenu: (s, input: { menuId: string; firstItemId?: string }) => {
        if (s.openMenuId === input.menuId) {
          s.openMenuId = null;
        } else {
          s.openMenuId = input.menuId;
          s.activeMenuId = input.menuId;
          s.activeItemId = input.firstItemId ?? null;
        }
      },
      switchMenu: (s, input: { menuId: string; open: boolean; firstItemId?: string }) => {
        s.activeMenuId = input.menuId;
        if (input.open) {
          s.openMenuId = input.menuId;
          s.activeItemId = input.firstItemId ?? null;
        }
      },
      moveItem: (s, input: { itemId: string | null }) => {
        s.activeItemId = input.itemId;
      },
      close: (s) => {
        s.openMenuId = null;
      },
    },
    view: (s, send, props: MenubarProps) => {
      const menuRoving = props.menus.map((m) => ({ id: m.id, disabled: m.disabled }));
      const openMenu = props.menus.find((m) => m.id === s.openMenuId);
      const currentMenuId = s.openMenuId ?? s.activeMenuId ?? props.menus[0]?.id ?? null;

      const firstItemOf = (menu: MenubarMenu | undefined) => {
        if (!menu) return undefined;
        const act = menu.items.find((it): it is Exclude<MenuItem, { divider: true }> => !("divider" in it) && !it.disabled);
        return act?.id;
      };

      const switchHorizontal = (key: string): boolean => {
        if (key !== "ArrowRight" && key !== "ArrowLeft") return false;
        const moved = rovingKey({ activeId: currentMenuId }, key, menuRoving, { orientation: "horizontal", loop: true });
        if (moved?.activeId) {
          const target = props.menus.find((m) => m.id === moved.activeId);
          send.switchMenu({ menuId: moved.activeId, open: Boolean(s.openMenuId), firstItemId: firstItemOf(target) });
          return true;
        }
        return false;
      };

      const actionable = openMenu
        ? openMenu.items.filter((it): it is Exclude<MenuItem, { divider: true }> => !("divider" in it))
        : [];
      const itemRoving = actionable.map((it) => ({ id: it.id, disabled: it.disabled }));

      return jsx(Stack, {
        id: props.id,
        gap: "xs",
        children: [
          jsx(Stack, {
            id: `${props.id}-bar`,
            label: props.label,
            direction: "row",
            gap: "xs",
            roving: "horizontal",
            active: currentMenuId && `${props.id}-trigger-${currentMenuId}`,
            a11y: { role: "menubar" },
            onKey: (e: KeyEvent) => switchHorizontal(e.key),
            children: props.menus.map((menu) => {
              const isOpen = s.openMenuId === menu.id;
              return jsx(Press, {
                key: menu.id,
                id: `${props.id}-trigger-${menu.id}`,
                label: menu.label,
                compact: true,
                variant: isOpen ? "solid" : "ghost",
                color: isOpen ? "accent" : undefined,
                disabled: menu.disabled,
                selected: isOpen || s.activeMenuId === menu.id,
                a11y: {
                  role: "menuitem",
                  expanded: isOpen,
                  ...(isOpen && { controls: `${props.id}-menu-${menu.id}` }),
                },
                onPress: () => send.toggleMenu({ menuId: menu.id, firstItemId: firstItemOf(menu) }),
              });
            }),
          }),
          openMenu
            ? jsx(Overlay, {
                id: `${props.id}-overlay-${openMenu.id}`,
                label: openMenu.label,
                kind: "popover",
                open: true,
                anchor: `${props.id}-trigger-${openMenu.id}`,
                placement: "bottom-start",
                onDismiss: () => send.close({}),
                children: jsx(Surface, {
                  id: `${props.id}-menu-${openMenu.id}`,
                  label: openMenu.label,
                  color: "surfaceHigh",
                  border: "strong",
                  radius: "md",
                  padding: "xs",
                  shadow: "lg",
                  roving: "vertical",
                  active: s.activeItemId && `${props.id}-item-${s.activeItemId}`,
                  a11y: { role: "menu" },
                  onKey: (e: KeyEvent) => {
                    if (switchHorizontal(e.key)) return true;
                    if ((e.key === "Enter" || e.key === " ") && s.activeItemId) {
                      const chosen = actionable.find((it) => it.id === s.activeItemId);
                      if (chosen && !chosen.disabled) {
                        send.close({});
                        chosen.onSelect();
                        return true;
                      }
                    }
                    const moved = rovingKey({ activeId: s.activeItemId }, e.key, itemRoving, { orientation: "vertical", loop: true });
                    if (moved) {
                      send.moveItem({ itemId: moved.activeId });
                      return true;
                    }
                  },
                  children: openMenu.items.map((item, idx) => {
                    if ("divider" in item) return jsx(Divider, { key: `div-${idx}` });
                    return jsx(Press, {
                      key: item.id,
                      id: `${props.id}-item-${item.id}`,
                      label: item.label,
                      variant: "ghost",
                      color: item.color,
                      disabled: item.disabled,
                      selected: s.activeItemId === item.id,
                      a11y: { role: "menuitem" },
                      onPress: () => {
                        send.close({});
                        item.onSelect();
                      },
                    });
                  }),
                }),
              })
            : null,
        ],
      });
    },
  }))();

// ============================================================================
// 13. NavigationMenu (navigation landmark with expandable rich content panels)
// ============================================================================

export interface NavigationMenuItem {
  id: string;
  label: string;
  disabled?: boolean;
  content?: Node;
  onSelect?: () => void;
}

export interface NavigationMenuProps {
  id: string;
  key?: string | number;
  label: string;
  items: readonly NavigationMenuItem[];
}

export const NavigationMenu = /* @__PURE__ */ (() =>
  defineInteraction("navigation-menu", {
    description: "Site/app navigation bar with expandable rich popover panels.",
    state: {
      openId: optional(text()),
    },
    transitions: {
      toggle: (s, input: { id: string }) => {
        s.openId = s.openId === input.id ? null : input.id;
      },
      close: (s) => {
        s.openId = null;
      },
    },
    view: (s, send, props: NavigationMenuProps) => {
      const openItem = props.items.find((it) => it.id === s.openId && it.content !== undefined);
      return jsx(Stack, {
        id: props.id,
        gap: "xs",
        children: [
          jsx(Stack, {
            id: `${props.id}-nav`,
            label: props.label,
            direction: "row",
            gap: "xs",
            roving: "horizontal",
            a11y: { role: "navigation" },
            onKey: (e: KeyEvent) => {
              if (e.key === "Escape" && s.openId) {
                send.close({});
                return true;
              }
            },
            children: props.items.map((item) => {
              const hasPanel = item.content !== undefined;
              const isOpen = hasPanel && s.openId === item.id;
              return jsx(Press, {
                key: item.id,
                id: `${props.id}-item-${item.id}`,
                label: item.label,
                compact: true,
                variant: isOpen ? "solid" : "ghost",
                color: isOpen ? "accent" : undefined,
                disabled: item.disabled,
                a11y: hasPanel
                  ? { role: "button", expanded: isOpen, ...(isOpen && { controls: `${props.id}-panel-${item.id}` }) }
                  : { role: "button" },
                onPress: () => {
                  if (hasPanel) {
                    send.toggle({ id: item.id });
                  } else {
                    send.close({});
                    item.onSelect?.();
                  }
                },
              });
            }),
          }),
          openItem
            ? jsx(Overlay, {
                id: `${props.id}-overlay`,
                label: openItem.label,
                kind: "toast",
                open: true,
                anchor: `${props.id}-item-${openItem.id}`,
                placement: "bottom-start",
                onDismiss: () => send.close({}),
                children: jsx(Surface, {
                  id: `${props.id}-panel-${openItem.id}`,
                  label: openItem.label,
                  color: "surfaceHigh",
                  border: "strong",
                  radius: "md",
                  padding: "sm",
                  shadow: "lg",
                  children: openItem.content,
                }),
              })
            : null,
        ],
      });
    },
  }))();

// ============================================================================
// 14. Toolbar (single-Tab-stop roving toolbar container)
// ============================================================================

export interface ToolbarProps {
  id?: string;
  key?: string | number;
  label: string;
  orientation?: "horizontal" | "vertical";
  children?: Node;
}

export function Toolbar({ id, label, orientation = "horizontal", children }: ToolbarProps) {
  return jsx(Stack, {
    id,
    label,
    direction: orientation === "vertical" ? "column" : "row",
    gap: "xs",
    align: "center",
    roving: orientation,
    a11y: { role: "toolbar" },
    children,
  });
}

// ============================================================================
// ConfirmPress (press twice: the first press arms it, and it disarms itself)
// ============================================================================

export interface ConfirmPressProps {
  id: string;
  key?: string | number;
  label: string;
  /** What it says while it waits for the second press. */
  confirmLabel?: string;
  /** How long it waits, in milliseconds. */
  timeout?: number;
  color?: Signal;
  width?: "fill";
  disabled?: boolean;
  onConfirm: () => void;
}

export const ConfirmPress = /* @__PURE__ */ (() =>
  defineInteraction("confirm-press", {
    description: "Button for something that can't be undone: press it twice.",
    state: { armed: flag(false), waits: number(3000) },
    transitions: {
      arm: (s, input: { waits: number }) => {
        s.armed = true;
        s.waits = input.waits;
      },
      disarm: (s) => {
        s.armed = false;
      },
    },
    timers: { disarm: { every: (s) => (s.armed ? s.waits : null), send: "disarm" } },
    view: (s, send, props: ConfirmPressProps) =>
      jsx(Press, {
        id: props.id,
        label: s.armed ? (props.confirmLabel ?? `Press again to ${props.label.toLowerCase()}`) : props.label,
        color: props.color ?? "danger",
        variant: s.armed ? "solid" : "default",
        width: props.width,
        disabled: props.disabled,
        onKey: (e: KeyEvent) => {
          if (e.key !== "Escape" || !s.armed) return;
          send.disarm({});
          return true;
        },
        onPress: () => {
          if (!s.armed) return send.arm({ waits: props.timeout ?? 3000 });
          send.disarm({});
          props.onConfirm();
        },
      }),
  }))();

// ============================================================================
// 15. ToggleGroup (single or multiple pressed toggle button group)
// ============================================================================

export interface ToggleGroupItem {
  id: string;
  label: string;
  disabled?: boolean;
}

export interface ToggleGroupProps {
  id: string;
  key?: string | number;
  label: string;
  mode?: "single" | "multiple";
  value?: string;
  values?: readonly string[];
  defaultValues?: readonly string[];
  items: readonly ToggleGroupItem[];
  orientation?: "horizontal" | "vertical";
  disabled?: boolean;
  onChange?: (values: string[]) => void;
}

export const ToggleGroup = /* @__PURE__ */ (() =>
  defineInteraction("toggle-group", {
    description: "Single or multi-selection toggle button group with roving focus.",
    state: {
      selected: list(text()),
      initialized: flag(false),
    },
    transitions: {
      set: (s, input: { values: string[] }) => {
        s.selected = input.values;
        s.initialized = true;
      },
    },
    view: (s, send, props: ToggleGroupProps) => {
      const mode = props.mode ?? "single";
      const orientation = props.orientation ?? "horizontal";
      const current =
        props.values !== undefined
          ? [...props.values]
          : props.value !== undefined
            ? (props.value ? [props.value] : [])
            : (s.initialized ? s.selected : [...(props.defaultValues ?? [])]);

      const toggle = (itemId: string) => {
        const next =
          mode === "multiple"
            ? toggleItem({ selected: current, anchorId: null }, itemId, { mode: "multiple" }).selected
            : current.includes(itemId)
              ? []
              : [itemId];
        send.set({ values: next });
        props.onChange?.(next);
      };

      return jsx(Stack, {
        id: props.id,
        label: props.label,
        direction: orientation === "vertical" ? "column" : "row",
        gap: "xs",
        align: "center",
        roving: orientation,
        children: props.items.map((item) => {
          const active = current.includes(item.id);
          return jsx(Press, {
            key: item.id,
            id: `${props.id}-btn-${item.id}`,
            label: item.label,
            compact: true,
            variant: active ? "solid" : "outline",
            color: active ? "accent" : undefined,
            selected: active,
            disabled: props.disabled || item.disabled,
            a11y: { role: "button", checked: active },
            onPress: () => toggle(item.id),
          });
        }),
      });
    },
  }))();

// ============================================================================
// 16. Breadcrumb (hierarchical trail navigation landmark)
// ============================================================================

export interface BreadcrumbItem {
  label: string;
  onPress?: () => void;
}

export interface BreadcrumbProps {
  id?: string;
  key?: string | number;
  label?: string;
  separator?: string;
  items: readonly BreadcrumbItem[];
}

export function Breadcrumb({ id, label = "Breadcrumb", separator = "/", items }: BreadcrumbProps) {
  const children: Node[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const isLast = i === items.length - 1;
    if (i > 0) {
      children.push(jsx(Text, { key: `sep-${i}`, size: "xs", color: "muted", children: separator }));
    }
    if (!isLast && item.onPress) {
      children.push(
        jsx(Press, {
          key: `crumb-${i}`,
          id: id ? `${id}-crumb-${i}` : undefined,
          label: item.label,
          compact: true,
          variant: "ghost",
          onPress: item.onPress,
        }),
      );
    } else {
      children.push(
        jsx(Text, {
          key: `crumb-${i}`,
          size: "sm",
          weight: isLast ? "bold" : "regular",
          color: isLast ? "text" : "muted",
          children: item.label,
        }),
      );
    }
  }
  return jsx(Stack, {
    id,
    label,
    direction: "row",
    gap: "xs",
    align: "center",
    a11y: { role: "navigation" },
    children,
  });
}

// ============================================================================
// 17. Pagination (smart ellipsis window + Previous/Next + direct page buttons)
// ============================================================================

export interface PaginationProps {
  id: string;
  key?: string | number;
  label?: string;
  page: number;
  totalPages: number;
  siblings?: number;
  onPageChange: (page: number) => void;
}

function buildPageSlots(page: number, total: number, siblings: number): (number | "ellipsis")[] {
  if (total <= 2 * siblings + 5) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const left = Math.max(2, page - siblings);
  const right = Math.min(total - 1, page + siblings);
  const out: (number | "ellipsis")[] = [1];
  if (left > 2) out.push("ellipsis");
  for (let p = left; p <= right; p++) out.push(p);
  if (right < total - 1) out.push("ellipsis");
  out.push(total);
  return out;
}

export function Pagination({
  id,
  label = "Pagination",
  page,
  totalPages,
  siblings = 1,
  onPageChange,
}: PaginationProps) {
  const total = Math.max(1, totalPages);
  const cur = Math.max(1, Math.min(total, page));
  const slots = buildPageSlots(cur, total, siblings);

  return jsx(Stack, {
    id,
    label,
    direction: "row",
    gap: "xs",
    align: "center",
    a11y: { role: "navigation" },
    children: [
      jsx(Press, {
        id: `${id}-prev`,
        label: "Previous Page",
        compact: true,
        variant: "outline",
        disabled: cur <= 1,
        onPress: () => onPageChange(Math.max(1, cur - 1)),
        children: jsx(Text, { children: "‹" }),
      }),
      ...slots.map((slot, idx) =>
        slot === "ellipsis"
          ? jsx(Text, { key: `el-${idx}`, size: "xs", color: "muted", children: "…" })
          : jsx(Press, {
              key: `p-${slot}`,
              id: `${id}-page-${slot}`,
              label: `Page ${slot}`,
              compact: true,
              variant: slot === cur ? "solid" : "ghost",
              color: slot === cur ? "accent" : undefined,
              selected: slot === cur,
              onPress: () => onPageChange(slot),
              children: jsx(Text, { size: "xs", mono: true, children: String(slot) }),
            }),
      ),
      jsx(Press, {
        id: `${id}-next`,
        label: "Next Page",
        compact: true,
        variant: "outline",
        disabled: cur >= total,
        onPress: () => onPageChange(Math.min(total, cur + 1)),
        children: jsx(Text, { children: "›" }),
      }),
    ],
  });
}

// ============================================================================
// 18. Stepper / Steps (multi-step progress wizard)
// ============================================================================

export interface StepperItem {
  id: string;
  title: string;
  description?: string;
  content?: Node;
}

export interface StepperProps {
  id: string;
  key?: string | number;
  label: string;
  step?: number;
  defaultStep?: number;
  steps: readonly StepperItem[];
  onStepChange?: (step: number) => void;
}

export const Stepper = /* @__PURE__ */ (() =>
  defineInteraction("stepper", {
    description: "Multi-step guided wizard with step indicator bar and Previous/Next navigation.",
    state: {
      currentStep: number(0),
      touched: flag(false),
    },
    transitions: {
      go: (s, input: { step: number }) => {
        s.currentStep = input.step;
        s.touched = true;
      },
    },
    view: (s, send, props: StepperProps) => {
      const maxIdx = Math.max(0, props.steps.length - 1);
      const raw = props.step !== undefined ? props.step : (s.touched ? s.currentStep : (props.defaultStep ?? 0));
      const cur = Math.max(0, Math.min(maxIdx, raw));
      const active = props.steps[cur];

      const go = (next: number) => {
        const clamped = Math.max(0, Math.min(maxIdx, next));
        send.go({ step: clamped });
        props.onStepChange?.(clamped);
      };

      return jsx(Stack, {
        id: props.id,
        label: props.label,
        gap: "sm",
        a11y: { role: "navigation" },
        children: [
          jsx(Stack, {
            direction: "row",
            gap: "xs",
            align: "center",
            children: props.steps.map((st, idx) => {
              const isCur = idx === cur;
              const isDone = idx < cur;
              return jsx(Press, {
                key: st.id,
                id: `${props.id}-step-${st.id}`,
                label: `Step ${idx + 1}: ${st.title}`,
                compact: true,
                variant: isCur ? "solid" : "ghost",
                color: isCur ? "accent" : isDone ? "success" : undefined,
                selected: isCur,
                onPress: () => go(idx),
                children: jsx(Text, { size: "xs", children: `${idx + 1}. ${st.title}` }),
              });
            }),
          }),
          active?.content !== undefined
            ? jsx(Surface, {
                id: `${props.id}-panel-${active.id}`,
                padding: "sm",
                children: jsx(Stack, {
                  gap: "xs",
                  children: [
                    active.description ? jsx(Text, { size: "xs", color: "muted", children: active.description }) : null,
                    active.content,
                  ],
                }),
              })
            : null,
          jsx(Stack, {
            direction: "row",
            gap: "sm",
            children: [
              jsx(Press, {
                id: `${props.id}-prev`,
                label: "Previous Step",
                compact: true,
                variant: "outline",
                disabled: cur <= 0,
                onPress: () => go(cur - 1),
              }),
              jsx(Press, {
                id: `${props.id}-next`,
                label: "Next Step",
                compact: true,
                color: "accent",
                disabled: cur >= maxIdx,
                onPress: () => go(cur + 1),
              }),
            ],
          }),
        ],
      });
    },
  }))();

export const Steps = Stepper;

// ============================================================================
// 19. AlertDialog (non-backdrop-dismissable confirmation dialog with role="alertdialog")
// ============================================================================

export interface AlertDialogProps {
  id?: string;
  key?: string | number;
  open?: boolean;
  trigger?: string;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  color?: Signal;
  onConfirm?: () => void;
  onCancel?: () => void;
  onOpenChange?: (open: boolean) => void;
  children?: Node;
}

function renderAlertCard(
  props: AlertDialogProps,
  close: () => void,
) {
  const cancelText = props.cancelLabel ?? "Cancel";
  const confirmText = props.confirmLabel ?? "Confirm";
  return jsx(Surface, {
    color: "surface",
    border: "strong",
    radius: "lg",
    padding: "md",
    shadow: "lg",
    label: props.title,
    a11y: { role: "alertdialog" },
    children: jsx(Stack, {
      gap: "md",
      children: [
        jsx(Stack, {
          gap: "xs",
          children: [
            jsx(Text, { size: "lg", role: "heading", children: props.title }),
            props.description ? jsx(Text, { size: "sm", color: "muted", children: props.description }) : null,
          ],
        }),
        props.children,
        jsx(Stack, {
          direction: "row",
          gap: "sm",
          end: jsx(Stack, {
            direction: "row",
            gap: "sm",
            children: [
              jsx(Press, {
                id: props.id ? `${props.id}-cancel` : undefined,
                label: cancelText,
                variant: "outline",
                onPress: () => {
                  close();
                  props.onCancel?.();
                },
              }),
              jsx(Press, {
                id: props.id ? `${props.id}-confirm` : undefined,
                label: confirmText,
                color: props.color ?? "danger",
                onPress: () => {
                  close();
                  props.onConfirm?.();
                },
              }),
            ],
          }),
        }),
      ],
    }),
  });
}

const ManagedAlertDialog = /* @__PURE__ */ (() =>
  defineInteraction("alert-dialog", {
    description: "Urgent confirmation dialog that blocks backdrop dismissal until explicit Cancel or Confirm.",
    state: {
      ...popupFields(),
    },
    transitions: {
      open: (s) => { s.open = true; },
      close: (s) => { s.open = false; },
    },
    view: (s, send, props: AlertDialogProps & { id: string; trigger: string }) => {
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
            label: props.trigger,
            color: props.color ?? "danger",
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
            dismissOnOutsidePress: false,
            dismissOnEscape: false,
            a11y: { role: "alertdialog" },
            children: renderAlertCard(props, close),
          }),
        ],
      });
    },
  }))();

export function AlertDialog(props: AlertDialogProps) {
  if (props.trigger !== undefined && props.open === undefined) {
    return jsx(ManagedAlertDialog, { ...props, id: props.id ?? props.title, trigger: props.trigger });
  }
  const close = () => {
    props.onOpenChange?.(false);
  };
  return jsx(Overlay, {
    id: props.id,
    open: Boolean(props.open),
    label: props.title,
    kind: "modal",
    dismissOnOutsidePress: false,
    dismissOnEscape: false,
    a11y: { role: "alertdialog" },
    children: renderAlertCard(props, close),
  });
}

// ============================================================================
// 20. HoverCard (rich hover-triggered anchored non-blocking card)
// ============================================================================

export interface HoverCardProps {
  id: string;
  key?: string | number;
  label: string;
  content: Node;
  placement?: Placement;
  children: Node;
}

export const HoverCard = /* @__PURE__ */ (() =>
  defineInteraction("hover-card", {
    description: "Non-blocking rich preview card anchored to a hovered trigger.",
    state: {
      open: flag(false),
    },
    transitions: {
      hover: (s, input: { hovered: boolean }) => {
        s.open = input.hovered;
      },
    },
    view: (s, send, props: HoverCardProps) =>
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
            id: `${props.id}-card`,
            label: props.label,
            kind: "toast",
            open: s.open,
            anchor: `${props.id}-anchor`,
            placement: props.placement ?? "bottom-start",
            children: jsx(Surface, {
              color: "surfaceHigh",
              border: "strong",
              radius: "md",
              padding: "sm",
              shadow: "lg",
              label: props.label,
              children: props.content,
            }),
          }),
        ],
      }),
  }))();

// ============================================================================
// 21. Avatar (image with automatic computed initials fallback)
// ============================================================================

export interface AvatarProps {
  id?: string;
  key?: string | number;
  name: string;
  src?: string;
  size?: number;
  color?: SurfaceTone | Signal | "control";
}

function computeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]!}${parts[parts.length - 1]![0]!}`.toUpperCase();
}

export function Avatar({ id, name, src, size = 36, color = "accent" }: AvatarProps) {
  if (src) {
    return jsx(Image, {
      id,
      src,
      label: name,
      width: size,
      height: size,
      radius: "full",
      fit: "cover",
    });
  }
  const initials = computeInitials(name);
  const isNeutral = color === "surface" || color === "surfaceLow" || color === "surfaceHigh" || color === "control";
  const textSize = size <= 30 ? "xs" : "sm";
  const fontPx = size <= 30 ? 12 : 13;
  const textY = Math.round((size - fontPx * 1.2) / 2);
  const canvas = jsx(Canvas, {
    plain: true,
    label: name,
    width: size,
    height: size,
    shapes: [
      {
        circle: true,
        x: size / 2,
        y: size / 2,
        radius: size / 2,
        color,
        ...(isNeutral && { border: "border", borderWidth: 1 }),
      },
      {
        x: size / 2,
        y: textY,
        text: initials,
        size: textSize,
        bold: true,
        align: "center",
        color: isNeutral ? "text" : "onAccent",
      },
    ],
  });
  return id ? jsx(Stack, { id, label: name, children: canvas }) : canvas;
}

// ============================================================================
// 22. Carousel (multi-slide viewer with Previous/Next, loop, and slide dots)
// ============================================================================

export interface CarouselSlide {
  id: string;
  label: string;
  content: Node;
}

export interface CarouselProps {
  id: string;
  key?: string | number;
  label: string;
  slides: readonly CarouselSlide[];
  index?: number;
  defaultIndex?: number;
  loop?: boolean;
  onIndexChange?: (index: number) => void;
}

export const Carousel = /* @__PURE__ */ (() =>
  defineInteraction("carousel", {
    description: "Accessible slide carousel with Previous/Next controls, optional looping, and dot indicators.",
    state: {
      activeIndex: number(0),
      touched: flag(false),
    },
    transitions: {
      go: (s, input: { index: number }) => {
        s.activeIndex = input.index;
        s.touched = true;
      },
    },
    view: (s, send, props: CarouselProps) => {
      const count = props.slides.length;
      if (count === 0) return null;
      const raw = props.index !== undefined ? props.index : (s.touched ? s.activeIndex : (props.defaultIndex ?? 0));
      const cur = Math.max(0, Math.min(count - 1, raw));
      const slide = props.slides[cur]!;

      const go = (next: number) => {
        let target = next;
        if (props.loop) {
          target = ((next % count) + count) % count;
        } else {
          target = Math.max(0, Math.min(count - 1, next));
        }
        send.go({ index: target });
        props.onIndexChange?.(target);
      };

      return jsx(Surface, {
        id: props.id,
        label: props.label,
        padding: "sm",
        children: jsx(Stack, {
          gap: "sm",
          children: [
            jsx(Surface, {
              id: `${props.id}-slide-${slide.id}`,
              label: slide.label,
              color: "surfaceHigh",
              padding: "sm",
              children: slide.content,
            }),
            jsx(Stack, {
              direction: "row",
              gap: "xs",
              align: "center",
              start: jsx(Press, {
                id: `${props.id}-prev`,
                label: "Previous Slide",
                compact: true,
                variant: "outline",
                disabled: !props.loop && cur <= 0,
                onPress: () => go(cur - 1),
                children: jsx(Text, { children: "‹" }),
              }),
              end: jsx(Press, {
                id: `${props.id}-next`,
                label: "Next Slide",
                compact: true,
                variant: "outline",
                disabled: !props.loop && cur >= count - 1,
                onPress: () => go(cur + 1),
                children: jsx(Text, { children: "›" }),
              }),
              children: jsx(Stack, {
                direction: "row",
                gap: "xs",
                align: "center",
                children: props.slides.map((sl, idx) =>
                  jsx(Press, {
                    key: sl.id,
                    id: `${props.id}-dot-${sl.id}`,
                    label: sl.label,
                    compact: true,
                    variant: idx === cur ? "solid" : "ghost",
                    color: idx === cur ? "accent" : undefined,
                    selected: idx === cur,
                    onPress: () => go(idx),
                    children: jsx(Text, { size: "xs", mono: true, children: idx === cur ? "●" : "○" }),
                  }),
                ),
              }),
            }),
          ],
        }),
      });
    },
  }))();

// ============================================================================
// 23. Meter (semantic gauge with low/high/optimum threshold coloring & role="meter")
// ============================================================================

export interface MeterProps {
  id?: string;
  key?: string | number;
  label: string;
  value: number;
  min?: number;
  max?: number;
  low?: number;
  high?: number;
  optimum?: number;
  width?: number;
}

function meterColor(value: number, min: number, max: number, low?: number, high?: number, optimum?: number): Signal {
  if (low === undefined && high === undefined) return "accent";
  const lo = low ?? min;
  const hi = high ?? max;
  const opt = optimum ?? (lo + hi) / 2;
  const inLow = value < lo;
  const inHigh = value > hi;
  const optLow = opt < lo;
  const optHigh = opt > hi;

  if (optLow) {
    if (inLow) return "success";
    if (inHigh) return "danger";
    return "warning";
  }
  if (optHigh) {
    if (inHigh) return "success";
    if (inLow) return "danger";
    return "warning";
  }
  return inLow || inHigh ? "warning" : "success";
}

export function Meter({
  id,
  label,
  value,
  min = 0,
  max = 100,
  low,
  high,
  optimum,
  width = 220,
}: MeterProps) {
  const clamped = Math.max(min, Math.min(max, value));
  const span = Math.max(1e-9, max - min);
  const ratio = Math.max(0, Math.min(1, (clamped - min) / span));
  const pct = Math.round(ratio * 100);
  const tone = meterColor(clamped, min, max, low, high, optimum);
  const fillW = Math.round(width * ratio);
  const shapes: Drawing[] = [{ box: true, x: 0, y: 1, width, height: 6, radius: 3, color: "control" }];
  if (fillW > 0) shapes.push({ box: true, x: 0, y: 1, width: Math.max(6, fillW), height: 6, radius: 3, color: tone });

  return jsx(Stack, {
    id,
    label,
    gap: "xs",
    a11y: { role: "meter", valueMin: min, valueMax: max, valueNow: clamped },
    children: [
      jsx(Stack, {
        direction: "row",
        start: jsx(Text, { size: "sm", children: label }),
        end: jsx(Text, { size: "sm", mono: true, color: tone, children: `${pct}%` }),
      }),
      jsx(Canvas, { plain: true, label: `${label} gauge`, width, height: 8, shapes }),
    ],
  });
}

// ============================================================================
// 24. ImageCropper (interactive crop viewport with zoom + pan + rule-of-thirds overlay)
// ============================================================================

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
  zoom: number;
}

export interface ImageCropperProps {
  id: string;
  key?: string | number;
  label: string;
  width?: number;
  height?: number;
  minZoom?: number;
  maxZoom?: number;
  onCropChange?: (crop: CropRect) => void;
}

export const ImageCropper = /* @__PURE__ */ (() =>
  defineInteraction("image-cropper", {
    description: "Interactive image cropper canvas with zoom controls, pan dragging, and rule-of-thirds guides.",
    state: {
      panX: number(0),
      panY: number(0),
      zoom: number(1),
      grabX: number(0),
      grabY: number(0),
    },
    transitions: {
      grab: (s, input: { x: number; y: number }) => {
        s.grabX = input.x;
        s.grabY = input.y;
      },
      setCrop: (s, input: { panX: number; panY: number; zoom: number }) => {
        s.panX = input.panX;
        s.panY = input.panY;
        s.zoom = input.zoom;
      },
      reset: (s) => {
        s.panX = 0;
        s.panY = 0;
        s.zoom = 1;
      },
    },
    view: (s, send, props: ImageCropperProps) => {
      const w = props.width ?? 240;
      const h = props.height ?? 160;
      const minZ = props.minZoom ?? 1;
      const maxZ = props.maxZoom ?? 3;
      const zoom = Math.max(minZ, Math.min(maxZ, s.zoom));

      const cropBoxW = Math.round(w / zoom);
      const cropBoxH = Math.round(h / zoom);
      const maxPanX = Math.max(0, w - cropBoxW);
      const maxPanY = Math.max(0, h - cropBoxH);
      const cx = Math.max(0, Math.min(maxPanX, Math.round((maxPanX / 2) + s.panX)));
      const cy = Math.max(0, Math.min(maxPanY, Math.round((maxPanY / 2) + s.panY)));

      const emit = (panX: number, panY: number, nextZoom: number) => {
        const z = Math.round(Math.max(minZ, Math.min(maxZ, nextZoom)) * 100) / 100;
        const bw = Math.round(w / z);
        const bh = Math.round(h / z);
        const mx = Math.max(0, w - bw);
        const my = Math.max(0, h - bh);
        const rx = Math.max(0, Math.min(mx, Math.round((mx / 2) + panX)));
        const ry = Math.max(0, Math.min(my, Math.round((my / 2) + panY)));
        send.setCrop({ panX, panY, zoom: z });
        props.onCropChange?.({ x: rx, y: ry, width: bw, height: bh, zoom: z });
      };

      const bgRects = rects(2);
      bgRects.add(cx, cy, cropBoxW, cropBoxH, "accent");
      const guides = lines(6);
      guides.add(cx, cy, cx + cropBoxW, cy, 2, "text");
      guides.add(cx + cropBoxW, cy, cx + cropBoxW, cy + cropBoxH, 2, "text");
      guides.add(cx + cropBoxW, cy + cropBoxH, cx, cy + cropBoxH, 2, "text");
      guides.add(cx, cy + cropBoxH, cx, cy, 2, "text");
      guides.add(cx + cropBoxW / 3, cy, cx + cropBoxW / 3, cy + cropBoxH, 1, "muted");
      guides.add(cx + (2 * cropBoxW) / 3, cy, cx + (2 * cropBoxW) / 3, cy + cropBoxH, 1, "muted");

      return jsx(Surface, {
        id: props.id,
        label: props.label,
        padding: "sm",
        children: jsx(Stack, {
          gap: "xs",
          children: [
            jsx(Canvas, {
              label: props.label,
              width: w,
              height: h,
              shapes: [bgRects, guides],
              onStart: (at: Point) => send.grab({ x: at.x - s.panX, y: at.y - s.panY }),
              onMove: (at: Point) => {
                const within = (pan: number, room: number) => Math.max(-room / 2, Math.min(room / 2, pan));
                emit(within(at.x - s.grabX, maxPanX), within(at.y - s.grabY, maxPanY), zoom);
              },
            }),
            jsx(Stack, {
              direction: "row",
              gap: "xs",
              align: "center",
              children: [
                jsx(Press, {
                  id: `${props.id}-zoom-out`,
                  label: "Zoom Out",
                  compact: true,
                  variant: "outline",
                  disabled: zoom <= minZ,
                  onPress: () => emit(s.panX, s.panY, zoom - 0.25),
                }),
                jsx(Text, { size: "xs", mono: true, color: "muted", children: `${Math.round(zoom * 100)}%` }),
                jsx(Press, {
                  id: `${props.id}-zoom-in`,
                  label: "Zoom In",
                  compact: true,
                  variant: "outline",
                  disabled: zoom >= maxZ,
                  onPress: () => emit(s.panX, s.panY, zoom + 0.25),
                }),
                jsx(Press, {
                  id: `${props.id}-reset`,
                  label: "Reset Crop",
                  compact: true,
                  variant: "ghost",
                  onPress: () => {
                    send.reset({});
                    props.onCropChange?.({ x: 0, y: 0, width: w, height: h, zoom: 1 });
                  },
                }),
              ],
            }),
          ],
        }),
      });
    },
  }))();
