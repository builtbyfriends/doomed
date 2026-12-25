// Layer 2: Pure, deterministic, zero-DOM, zero-timer composable interaction behaviors
// and `defineInteraction` (UI-SDK-style headless primitives backed by Doomed's serializable Engine).
import type { Element, Node, UiControls } from "../feature";
import { flag, list, number, optional, text, type Infer, type Shape } from "@doomed/protocol/fields";

// ============================================================================
// 1. Selection Behavior (single, multiple, Shift+Click range, Cmd+Click toggle)
// ============================================================================

export interface SelectionState {
  selected: string[];
  anchorId: string | null;
}

export interface SelectionOptions {
  mode?: "single" | "multiple" | "none";
  disallowEmpty?: boolean;
}

export const selectionFields = (initial: string[] = []) => ({
  selected: { ...list(text()), first: [...initial] },
  anchorId: { ...optional(text()), first: initial[0] ?? null },
});

export const isSelected = (state: Pick<SelectionState, "selected">, id: string): boolean => state.selected.includes(id);

export function selectItem(state: SelectionState, id: string, options: SelectionOptions = {}): SelectionState {
  const mode = options.mode ?? "single";
  if (mode === "none") return state;
  return { selected: [id], anchorId: id };
}

export function toggleItem(state: SelectionState, id: string, options: SelectionOptions = {}): SelectionState {
  const mode = options.mode ?? "single";
  if (mode === "none") return state;
  const exists = state.selected.includes(id);
  if (mode === "single") {
    if (exists) return options.disallowEmpty ? state : { selected: [], anchorId: null };
    return { selected: [id], anchorId: id };
  }
  if (exists) {
    if (options.disallowEmpty && state.selected.length <= 1) return state;
    return { selected: state.selected.filter((x) => x !== id), anchorId: id };
  }
  return { selected: [...state.selected, id], anchorId: id };
}

export function selectRange(
  state: SelectionState,
  targetId: string,
  orderedIds: readonly string[],
  options: SelectionOptions = {},
): SelectionState {
  const mode = options.mode ?? "multiple";
  if (mode !== "multiple") return selectItem(state, targetId, options);
  const anchor = state.anchorId ?? targetId;
  const aIdx = orderedIds.indexOf(anchor);
  const bIdx = orderedIds.indexOf(targetId);
  if (aIdx === -1 || bIdx === -1) return selectItem(state, targetId, options);
  const [from, to] = aIdx <= bIdx ? [aIdx, bIdx] : [bIdx, aIdx];
  return { selected: orderedIds.slice(from, to + 1), anchorId: anchor };
}

export function selectAll(orderedIds: readonly string[], options: SelectionOptions = {}): SelectionState {
  if ((options.mode ?? "multiple") !== "multiple") {
    return orderedIds[0] ? { selected: [orderedIds[0]], anchorId: orderedIds[0] } : { selected: [], anchorId: null };
  }
  return { selected: [...orderedIds], anchorId: orderedIds[0] ?? null };
}

export function clearSelection(state: SelectionState, options: SelectionOptions = {}): SelectionState {
  if (options.disallowEmpty && state.selected.length > 0) return state;
  return { selected: [], anchorId: null };
}

// ============================================================================
// 2. Roving Focus Behavior (horizontal, vertical, 2D grid, loop, disabled skip)
// ============================================================================

export interface RovingItem {
  id: string;
  disabled?: boolean;
}

export interface RovingState {
  activeId: string | null;
}

export interface RovingOptions {
  orientation?: "horizontal" | "vertical" | "grid";
  columns?: number;
  loop?: boolean;
  pageSize?: number;
}

export const rovingFields = (initialId: string | null = null) => ({
  activeId: { ...optional(text()), first: initialId },
});

export function rovingFocusItem(_state: RovingState, id: string | null): RovingState {
  return { activeId: id };
}

export function rovingMove(
  state: RovingState,
  delta: number,
  items: readonly RovingItem[],
  options: Pick<RovingOptions, "loop"> = {},
): RovingState | null {
  const enabled = items.filter((item) => !item.disabled);
  if (enabled.length === 0) return null;
  const curIdx = enabled.findIndex((item) => item.id === state.activeId);
  if (curIdx === -1) return { activeId: delta >= 0 ? enabled[0]!.id : enabled[enabled.length - 1]!.id };
  let nextIdx = curIdx + delta;
  if (options.loop) {
    nextIdx = ((nextIdx % enabled.length) + enabled.length) % enabled.length;
  } else {
    nextIdx = Math.max(0, Math.min(enabled.length - 1, nextIdx));
  }
  return { activeId: enabled[nextIdx]!.id };
}

export function rovingKey(
  state: RovingState,
  key: string,
  items: readonly RovingItem[],
  options: RovingOptions = {},
): RovingState | null {
  const orientation = options.orientation ?? "vertical";
  const loop = options.loop ?? true;
  const pageSize = options.pageSize ?? 10;
  const enabled = items.filter((item) => !item.disabled);
  if (enabled.length === 0) return null;

  if (key === "Home") return { activeId: enabled[0]!.id };
  if (key === "End") return { activeId: enabled[enabled.length - 1]!.id };
  if (key === "PageUp") return rovingMove(state, -pageSize, items, { loop: false });
  if (key === "PageDown") return rovingMove(state, pageSize, items, { loop: false });

  if (orientation === "grid") {
    const cols = Math.max(1, options.columns ?? 1);
    const curAllIdx = items.findIndex((item) => item.id === state.activeId);
    const startIdx = curAllIdx === -1 ? 0 : curAllIdx;
    const stepGrid = (delta: number): RovingState | null => {
      let idx = startIdx + delta;
      while (idx >= 0 && idx < items.length) {
        if (!items[idx]!.disabled) return { activeId: items[idx]!.id };
        idx += delta;
      }
      if (loop && items.length > 0) {
        const wrapped = ((startIdx + delta) % items.length + items.length) % items.length;
        if (!items[wrapped]!.disabled) return { activeId: items[wrapped]!.id };
      }
      return null;
    };
    if (key === "ArrowRight") return stepGrid(1);
    if (key === "ArrowLeft") return stepGrid(-1);
    if (key === "ArrowDown") return stepGrid(cols);
    if (key === "ArrowUp") return stepGrid(-cols);
    return null;
  }

  if (orientation === "horizontal") {
    if (key === "ArrowRight") return rovingMove(state, 1, items, { loop });
    if (key === "ArrowLeft") return rovingMove(state, -1, items, { loop });
    return null;
  }

  if (key === "ArrowDown") return rovingMove(state, 1, items, { loop });
  if (key === "ArrowUp") return rovingMove(state, -1, items, { loop });
  return null;
}

// ============================================================================
// 3. Typeahead Behavior (pure deterministic `now` buffer matching — zero timers)
// ============================================================================

export interface TypeaheadItem {
  id: string;
  label: string;
  disabled?: boolean;
}

export interface TypeaheadState {
  buffer: string;
  lastAt: number;
}

export interface TypeaheadResult extends TypeaheadState {
  matchedId: string | null;
}

export const typeaheadFields = () => ({
  buffer: text(""),
  lastAt: number(0),
});

export function typeaheadKey(
  state: TypeaheadState,
  char: string,
  items: readonly TypeaheadItem[],
  now: number,
  options: { activeId?: string | null; timeoutMs?: number } = {},
): TypeaheadResult | null {
  if (!char || char.length !== 1 || /\s/.test(char)) return null;
  const timeoutMs = options.timeoutMs ?? 500;
  const expired = now - state.lastAt > timeoutMs;
  const lower = char.toLowerCase();
  const nextBuffer = expired ? lower : state.buffer + lower;
  const enabled = items.filter((item) => !item.disabled);
  if (enabled.length === 0) return { buffer: nextBuffer, lastAt: now, matchedId: null };

  const curIdx = options.activeId ? enabled.findIndex((item) => item.id === options.activeId) : -1;
  // When continuing a multi-char prefix, include current item first; on single fresh char, search after current item!
  const start = nextBuffer.length === 1 && curIdx >= 0 ? (curIdx + 1) % enabled.length : Math.max(0, curIdx);
  for (let i = 0; i < enabled.length; i++) {
    const candidate = enabled[(start + i) % enabled.length]!;
    if (candidate.label.toLowerCase().startsWith(nextBuffer)) {
      return { buffer: nextBuffer, lastAt: now, matchedId: candidate.id };
    }
  }
  // If repeated same character (e.g. "a", "a"), cycle through items starting with that character.
  if (nextBuffer.length > 1 && [...nextBuffer].every((c) => c === lower)) {
    const cycleStart = curIdx >= 0 ? (curIdx + 1) % enabled.length : 0;
    for (let i = 0; i < enabled.length; i++) {
      const candidate = enabled[(cycleStart + i) % enabled.length]!;
      if (candidate.label.toLowerCase().startsWith(lower)) {
        return { buffer: lower, lastAt: now, matchedId: candidate.id };
      }
    }
  }
  return { buffer: nextBuffer, lastAt: now, matchedId: null };
}

// ============================================================================
// 4. Popup Behavior (anchored open/close/toggle + focus recovery target)
// ============================================================================

export interface PopupState {
  open: boolean;
}

export const popupFields = (initialOpen = false) => ({
  open: flag(initialOpen),
});

export const openPopup = (): PopupState => ({ open: true });
export const closePopup = (): PopupState => ({ open: false });
export const togglePopup = (state: PopupState): PopupState => ({ open: !state.open });

// ============================================================================
// 5. Disclosure / Accordion Behavior
// ============================================================================

export interface DisclosureState {
  expanded: string[];
}

export const disclosureFields = (initial: string[] = []) => ({
  expanded: { ...list(text()), first: [...initial] },
});

export const isExpanded = (state: Pick<DisclosureState, "expanded">, id: string): boolean => state.expanded.includes(id);

export function toggleDisclosure(
  state: DisclosureState,
  id: string,
  options: { multiple?: boolean; collapsible?: boolean } = {},
): DisclosureState {
  const multiple = options.multiple ?? false;
  const collapsible = options.collapsible !== false;
  const open = state.expanded.includes(id);
  if (open) {
    if (!collapsible && state.expanded.length <= 1) return state;
    return { expanded: state.expanded.filter((x) => x !== id) };
  }
  return { expanded: multiple ? [...state.expanded, id] : [id] };
}

export function expandDisclosure(state: DisclosureState, id: string, multiple = false): DisclosureState {
  if (state.expanded.includes(id)) return state;
  return { expanded: multiple ? [...state.expanded, id] : [id] };
}

export function collapseDisclosure(state: DisclosureState, id: string): DisclosureState {
  return { expanded: state.expanded.filter((x) => x !== id) };
}

// ============================================================================
// 6. Tree Behavior (hierarchical flatten + WAI-ARIA TreeView arrow navigation)
// ============================================================================

export interface TreeNode {
  id: string;
  label: string;
  /** An icon before the label. */
  icon?: string;
  /** A small text at the end of the row. */
  detail?: string;
  disabled?: boolean;
  children?: readonly TreeNode[];
}

export interface FlatTreeRow {
  id: string;
  label: string;
  icon?: string;
  detail?: string;
  level: number;
  parentId: string | null;
  hasChildren: boolean;
  expanded: boolean;
  disabled?: boolean;
}

export interface TreeState {
  activeId: string | null;
  expanded: string[];
}

export const treeFields = (initialExpanded: string[] = [], initialActive: string | null = null) => ({
  activeId: { ...optional(text()), first: initialActive },
  expanded: { ...list(text()), first: [...initialExpanded] },
});

export function flattenTree(nodes: readonly TreeNode[], expandedIds: readonly string[], level = 1, parentId: string | null = null, out: FlatTreeRow[] = []): FlatTreeRow[] {
  const expandedSet = new Set(expandedIds);
  const walk = (listNodes: readonly TreeNode[], depth: number, parent: string | null) => {
    for (const node of listNodes) {
      const hasChildren = Boolean(node.children && node.children.length > 0);
      const expanded = hasChildren && expandedSet.has(node.id);
      out.push({ id: node.id, label: node.label, level: depth, parentId: parent, hasChildren, expanded, ...(node.icon && { icon: node.icon }), ...(node.detail && { detail: node.detail }), ...(node.disabled && { disabled: true }) });
      if (expanded && node.children) walk(node.children, depth + 1, node.id);
    }
  };
  walk(nodes, level, parentId);
  return out;
}

export function toggleTreeNode(state: TreeState, id: string): TreeState {
  const exists = state.expanded.includes(id);
  return {
    ...state,
    expanded: exists ? state.expanded.filter((x) => x !== id) : [...state.expanded, id],
  };
}

export function treeKey(state: TreeState, key: string, nodes: readonly TreeNode[]): TreeState | null {
  const rows = flattenTree(nodes, state.expanded);
  const enabled = rows.filter((r) => !r.disabled);
  if (enabled.length === 0) return null;

  if (key === "Home") return { ...state, activeId: enabled[0]!.id };
  if (key === "End") return { ...state, activeId: enabled[enabled.length - 1]!.id };

  const curIdx = enabled.findIndex((r) => r.id === state.activeId);
  if (curIdx === -1) return { ...state, activeId: enabled[0]!.id };
  const cur = enabled[curIdx]!;

  if (key === "ArrowDown") {
    const next = enabled[Math.min(enabled.length - 1, curIdx + 1)]!;
    return { ...state, activeId: next.id };
  }
  if (key === "ArrowUp") {
    const prev = enabled[Math.max(0, curIdx - 1)]!;
    return { ...state, activeId: prev.id };
  }
  if (key === "ArrowRight") {
    if (cur.hasChildren && !cur.expanded) {
      return { ...state, expanded: [...state.expanded, cur.id] };
    }
    if (cur.hasChildren && cur.expanded) {
      const firstChild = enabled.find((r) => r.parentId === cur.id);
      if (firstChild) return { ...state, activeId: firstChild.id };
    }
    return state;
  }
  if (key === "ArrowLeft") {
    if (cur.hasChildren && cur.expanded) {
      return { ...state, expanded: state.expanded.filter((x) => x !== cur.id) };
    }
    if (cur.parentId) {
      return { ...state, activeId: cur.parentId };
    }
    return state;
  }
  return null;
}

// ============================================================================
// 7. Range / Slider / NumberInput Behavior (quantized without float drift)
// ============================================================================

export interface RangeOptions {
  min: number;
  max: number;
  step?: number;
  largeStep?: number;
}

export const rangeFields = (initial = 0) => ({
  value: number(initial),
});

function decimalPlaces(n: number): number {
  const str = String(n);
  const dot = str.indexOf(".");
  return dot === -1 ? 0 : str.length - dot - 1;
}

export function clampRange(value: number, options: RangeOptions): number {
  const { min, max, step = 1 } = options;
  const clamped = Math.max(min, Math.min(max, value));
  if (step <= 0) return clamped;
  const steps = Math.round((clamped - min) / step);
  const precision = Math.max(decimalPlaces(step), decimalPlaces(min));
  const quantized = Number((min + steps * step).toFixed(precision));
  return Math.max(min, Math.min(max, quantized));
}

export function stepRange(value: number, deltaSteps: number, options: RangeOptions): number {
  return clampRange(value + deltaSteps * (options.step ?? 1), options);
}

export function rangeFromRatio(ratio: number, options: RangeOptions): number {
  const clampedRatio = Math.max(0, Math.min(1, ratio));
  return clampRange(options.min + clampedRatio * (options.max - options.min), options);
}

export function ratioFromRange(value: number, options: RangeOptions): number {
  const span = options.max - options.min;
  if (span <= 0) return 0;
  return Math.max(0, Math.min(1, (value - options.min) / span));
}

export function rangeKey(value: number, key: string, options: RangeOptions): number {
  const large = options.largeStep ?? (options.step ?? 1) * 10;
  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      return stepRange(value, 1, options);
    case "ArrowLeft":
    case "ArrowDown":
      return stepRange(value, -1, options);
    case "PageUp":
      return clampRange(value + large, options);
    case "PageDown":
      return clampRange(value - large, options);
    case "Home":
      return options.min;
    case "End":
      return options.max;
    default:
      return value;
  }
}

// ============================================================================
// 8. Reorder & Cross-Container Transfer Behaviors (List & Kanban)
// ============================================================================

export function reorderList<T>(items: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (fromIndex < 0 || fromIndex >= items.length) return [...items];
  const clampedTo = Math.max(0, Math.min(items.length - 1, toIndex));
  if (fromIndex === clampedTo) return [...items];
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(clampedTo, 0, moved!);
  return next;
}

export function reorderKey<T>(
  items: readonly T[],
  index: number,
  key: string,
  altOrGrabbed = true,
): { items: T[]; index: number } | null {
  if (!altOrGrabbed || index < 0 || index >= items.length) return null;
  if (key === "ArrowUp" || key === "ArrowLeft") {
    if (index === 0) return null;
    return { items: reorderList(items, index, index - 1), index: index - 1 };
  }
  if (key === "ArrowDown" || key === "ArrowRight") {
    if (index >= items.length - 1) return null;
    return { items: reorderList(items, index, index + 1), index: index + 1 };
  }
  return null;
}

/**
 * The order after dragging `id` to where `DragEvent.over` says it is: before or after the item under the pointer.
 * `prefix` is what the element ids have in front of the item ids.
 */
export function reorderByDrag(
  ids: readonly string[],
  id: string,
  over: readonly { id: string; ratioX: number; ratioY: number }[],
  { prefix = "", axis }: { prefix?: string; axis: "x" | "y" },
): string[] {
  const from = ids.indexOf(id);
  const hit = over.find((each) => each.id.startsWith(prefix) && ids.includes(each.id.slice(prefix.length)));
  if (from < 0 || !hit) return [...ids];
  const at = ids.indexOf(hit.id.slice(prefix.length)) + ((axis === "x" ? hit.ratioX : hit.ratioY) >= 0.5 ? 1 : 0);
  return reorderList(ids, from, at > from ? at - 1 : at);
}

export function transferItem<T>(
  lists: Record<string, readonly T[]>,
  fromList: string,
  fromIndex: number,
  toList: string,
  toIndex: number,
): Record<string, T[]> {
  const src = lists[fromList];
  const dst = lists[toList];
  if (!src || !dst || fromIndex < 0 || fromIndex >= src.length) {
    return Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, [...v]]));
  }
  if (fromList === toList) {
    return {
      ...Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, [...v]])),
      [fromList]: reorderList(src, fromIndex, toIndex),
    };
  }
  const nextSrc = [...src];
  const [moved] = nextSrc.splice(fromIndex, 1);
  const nextDst = [...dst];
  const clampedTo = Math.max(0, Math.min(nextDst.length, toIndex));
  nextDst.splice(clampedTo, 0, moved!);
  return {
    ...Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, [...v]])),
    [fromList]: nextSrc,
    [toList]: nextDst,
  };
}

// ============================================================================
// 9. Resize Behavior (Split Panes & Resizable Handles)
// ============================================================================

export interface ResizeOptions {
  min: number;
  max: number;
  step?: number;
}

export const resizeFields = (initialSize = 240) => ({
  size: number(initialSize),
});

export function resizeByDelta(size: number, delta: number, options: ResizeOptions): number {
  return Math.round(Math.max(options.min, Math.min(options.max, size + delta)));
}

export function resizeKey(size: number, key: string, options: ResizeOptions & { axis?: "horizontal" | "vertical" }): number {
  const step = options.step ?? 16;
  const axis = options.axis ?? "horizontal";
  if (axis === "horizontal") {
    if (key === "ArrowRight") return resizeByDelta(size, step, options);
    if (key === "ArrowLeft") return resizeByDelta(size, -step, options);
  } else {
    if (key === "ArrowDown") return resizeByDelta(size, step, options);
    if (key === "ArrowUp") return resizeByDelta(size, -step, options);
  }
  if (key === "Home") return options.min;
  if (key === "End") return options.max;
  return size;
}

// ============================================================================
// 10. Virtual Windowing Behavior (O(1) fixed + O(log N) variable height)
// ============================================================================

export interface VirtualWindow {
  startIndex: number;
  endIndex: number;
  offsetTop: number;
  totalHeight: number;
  visibleIndices: number[];
}

export function computeVirtualWindow(params: {
  count: number;
  itemHeight: number;
  viewportHeight: number;
  scrollTop: number;
  overscan?: number;
}): VirtualWindow {
  const { count, itemHeight, viewportHeight, scrollTop, overscan = 2 } = params;
  if (count <= 0 || itemHeight <= 0) {
    return { startIndex: 0, endIndex: 0, offsetTop: 0, totalHeight: 0, visibleIndices: [] };
  }
  const rawStart = Math.floor(Math.max(0, scrollTop) / itemHeight);
  const rawEnd = Math.ceil(Math.max(0, scrollTop + viewportHeight) / itemHeight);
  const startIndex = Math.max(0, rawStart - overscan);
  const endIndex = Math.min(count, rawEnd + overscan);
  const visibleIndices: number[] = [];
  for (let i = startIndex; i < endIndex; i++) visibleIndices.push(i);
  return {
    startIndex,
    endIndex,
    offsetTop: startIndex * itemHeight,
    totalHeight: count * itemHeight,
    visibleIndices,
  };
}

export function computeVariableVirtualWindow(params: {
  heights: readonly number[];
  viewportHeight: number;
  scrollTop: number;
  overscan?: number;
}): VirtualWindow {
  const { heights, viewportHeight, scrollTop, overscan = 2 } = params;
  const count = heights.length;
  if (count === 0) {
    return { startIndex: 0, endIndex: 0, offsetTop: 0, totalHeight: 0, visibleIndices: [] };
  }
  const offsets = new Float64Array(count + 1);
  for (let i = 0; i < count; i++) offsets[i + 1] = offsets[i]! + Math.max(0, heights[i]!);
  const totalHeight = offsets[count]!;

  // Binary search first item whose bottom edge > scrollTop
  const top = Math.max(0, scrollTop);
  const bottom = top + Math.max(0, viewportHeight);
  let lo = 0;
  let hi = count;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (offsets[mid + 1]! <= top) lo = mid + 1;
    else hi = mid;
  }
  const rawStart = lo;

  let lo2 = rawStart;
  let hi2 = count;
  while (lo2 < hi2) {
    const mid = (lo2 + hi2) >>> 1;
    if (offsets[mid]! < bottom) lo2 = mid + 1;
    else hi2 = mid;
  }
  const rawEnd = lo2;

  const startIndex = Math.max(0, rawStart - overscan);
  const endIndex = Math.min(count, rawEnd + overscan);
  const visibleIndices: number[] = [];
  for (let i = startIndex; i < endIndex; i++) visibleIndices.push(i);
  return {
    startIndex,
    endIndex,
    offsetTop: offsets[startIndex]!,
    totalHeight,
    visibleIndices,
  };
}

// ============================================================================
// 11. defineInteraction — Composable UI-SDK-style primitives on Doomed's Engine
// ============================================================================

export interface InteractionContext {
  now: number;
  random(): number;
  ui: UiControls;
}

export type TransitionFn<State extends Shape, Input = any> = (
  state: Infer<State>,
  input: Input,
  context: InteractionContext,
) => void;

type SenderFor<Fn> = Fn extends (state: any, input: infer I, ...rest: any[]) => any
  ? unknown extends I
    ? (input?: any) => void
    : undefined extends I
      ? (input?: I) => void
      : (input: I) => void
  : (input?: any) => void;

export type InteractionSenders<Transitions extends Record<string, TransitionFn<any, any>>> = {
  [K in keyof Transitions]: SenderFor<Transitions[K]>;
};

export interface InteractionDefinition<
  State extends Shape,
  Transitions extends Record<string, TransitionFn<State, any>>,
  Props extends { id: string; key?: string | number },
> {
  state: State;
  transitions: Transitions;
  /** Optional semantic description exposed in `⟨S, T, M⟩` agent inspection. */
  description?: string;
  /**
   * Sends a transition after `every` milliseconds, or in each frame, and again while `every` gives a value. Null stops the timer.
   * `tell` runs after the transition, and is where a timer calls the functions in `props`, such as `onChange`.
   */
  timers?: Record<string, { every: (state: Infer<State>) => number | "frame" | null; send: keyof Transitions & string; tell?: (state: Infer<State>, props: Props) => void }>;
  view: (state: Infer<State>, send: InteractionSenders<Transitions>, props: Props) => Node;
}

export interface InteractionComponent<Props extends { id: string; key?: string | number } = any> {
  (props: Props): Element;
  interaction: {
    name: string;
    definition: InteractionDefinition<any, any, any>;
  };
}

/** Semantic ⟨S, T, M⟩ runtime descriptor of an active `defineInteraction` instance. */
export interface InteractionInfo {
  id: string;
  name: string;
  label?: string;
  description?: string;
  state: Record<string, any>;
  transitions: string[];
}

function drawnByDoomedInteraction(): never {
  throw new Error("Doomed draws interaction components. Return them from a view, and don't call them directly");
}

/**
 * Defines a reusable, zero-hooks, deterministic interactive primitive (Doomed's UI-SDK equivalent).
 * State lives in Engine's serializable `widgets` session bucket — replayable, hot-swappable,
 * agent-inspectable (`⟨S, T, M⟩`), and requiring zero boilerplate in parent features.
 */
export function defineInteraction<
  State extends Shape,
  Transitions extends Record<string, TransitionFn<State, any>>,
  Props extends { id: string; key?: string | number },
>(name: string, definition: InteractionDefinition<State, Transitions, Props>): InteractionComponent<Props> {
  return Object.assign(() => drawnByDoomedInteraction(), {
    interaction: {
      name,
      definition: definition as InteractionDefinition<any, any, any>,
    },
  }) as unknown as InteractionComponent<Props>;
}

/** UI-SDK-compatible alias for `defineInteraction`. */
export const definePrimitive = defineInteraction;

// ============================================================================
// 12. Spatial 2D Navigation & Change Detail Helpers (UI-SDK Core Parity)
// ============================================================================

export interface SpatialItem {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  disabled?: boolean;
}

export type SpatialDirection = "up" | "down" | "left" | "right";

/**
 * Pure 2D geometric directional focus navigation (matching UI-SDK `spatialMove`).
 * Chooses the nearest enabled candidate whose center lies strictly in `direction`,
 * weighting orthogonal misalignment so row/column-aligned targets win naturally.
 */
export function spatialMove(
  activeId: string | null,
  direction: SpatialDirection,
  items: readonly SpatialItem[],
): string | null {
  const enabled = items.filter((item) => !item.disabled);
  if (enabled.length === 0) return null;
  const current = items.find((item) => item.id === activeId);
  if (!current) return enabled[0]!.id;

  const ax = current.x + current.width / 2;
  const ay = current.y + current.height / 2;
  let bestId: string | null = null;
  let bestScore = Infinity;

  for (const cand of enabled) {
    if (cand.id === current.id) continue;
    const cx = cand.x + cand.width / 2;
    const cy = cand.y + cand.height / 2;
    const dx = cx - ax;
    const dy = cy - ay;

    let primary = 0;
    let ortho = 0;
    if (direction === "right") {
      if (dx <= 0) continue;
      primary = dx;
      ortho = Math.abs(dy);
    } else if (direction === "left") {
      if (dx >= 0) continue;
      primary = -dx;
      ortho = Math.abs(dy);
    } else if (direction === "down") {
      if (dy <= 0) continue;
      primary = dy;
      ortho = Math.abs(dx);
    } else {
      if (dy >= 0) continue;
      primary = -dy;
      ortho = Math.abs(dx);
    }
    const score = primary + ortho * 2.5;
    if (score < bestScore) {
      bestScore = score;
      bestId = cand.id;
    }
  }
  return bestId;
}

export interface ChangeDetail<T> {
  value: T;
  previous?: T;
  reason: string;
}

/** Normalized change-event envelope matching UI-SDK `createChange`. */
export function createChange<T>(value: T, reason: string, previous?: T): ChangeDetail<T> {
  return {
    value,
    ...(previous !== undefined && { previous }),
    reason,
  };
}

// ============================================================================
// 13. Tree Reordering (rows with a depth, moved with everything under them)
// ============================================================================

export interface TreeRow {
  id: string;
  depth: number;
}

/** A row and everything under it. */
export function treeRowBlock<Row extends TreeRow>(rows: readonly Row[], at: number): Row[] {
  let end = at + 1;
  while (rows[end] && rows[end]!.depth > rows[at]!.depth) end++;
  return rows.slice(at, end);
}

/**
 * Moves a row with everything under it. `to` is its index among the rows that stay.
 * A row is at most one level under the one before it, and never above the level of the one after it.
 */
export function moveTreeRow<Row extends TreeRow>(rows: readonly Row[], id: string, to: number, depth: number, maxDepth = Infinity): Row[] {
  const from = rows.findIndex((row) => row.id === id);
  if (from < 0) return [...rows];
  const block = treeRowBlock(rows, from);
  const rest = rows.filter((row) => !block.includes(row));
  const at = Math.max(0, Math.min(rest.length, to));
  const highest = at === 0 ? 0 : Math.min(maxDepth, rest[at - 1]!.depth + 1);
  const lowest = Math.min(highest, rest[at]?.depth ?? 0);
  const by = Math.max(lowest, Math.min(highest, depth)) - block[0]!.depth;
  return [...rest.slice(0, at), ...block.map((row) => ({ ...row, depth: Math.min(maxDepth, row.depth + by) })), ...rest.slice(at)];
}
