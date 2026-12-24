---
name: doomed-interactions
description: Compose accessible interactive primitives with defineInteraction/definePrimitive, built-in Layer 3 components, routed screens, and runtime agent/WebMCP bridges in Doomed.
---

# Doomed Interactions & Screen Composition Workflow

Use this workflow when creating custom interactive UI widgets, composing Components → Features → Screens, or exposing runtime agent controls in a Doomed app.

## 1. Choose the Right Layer
1. **Built-in primitive first**: Prefer Doomed's ~50 tree-shakeable Layer 3 primitives (`Button`, `IconButton`, `ListRow`, `Field`, `Autocomplete`, `Select`, `Combobox`, `OtpInput`, `DateInput`, `TimeInput`, `TagsInput`, `Checkbox`, `CheckboxGroup`, `RadioGroup`, `Switch`, `Toggle`, `ToggleGroup`, `Slider`, `RangeSlider`, `NumberInput`, `Rating`, `ColorPicker`, `FileInput`, `ImageCropper`, `Calendar`, `DatePicker`, `Tabs`, `Menubar`, `NavigationMenu`, `Toolbar`, `Breadcrumb`, `Pagination`, `Stepper`, `Menu`, `ContextMenu`, `CommandPalette`, `Accordion`, `Collapsible`, `Dialog`, `AlertDialog`, `Drawer`, `Popover`, `Tooltip`, `HoverCard`, `Toaster`, `Avatar`, `Carousel`, `Meter`, `TreeView`, `SplitPane`, `ReorderList`, `VirtualList`, `Listbox`, `DataTable`) from `"doomed"`.
2. **Custom interactive primitive (`src/components/`)**: When you need bespoke keyboard/pointer choreography, compose pure Layer 2 behaviors (`selection`, `roving`, `spatialMove`, `typeahead`, `popup`, `disclosure`, `tree`, `range`, `reorder`, `resize`, `virtual`) inside `defineInteraction` (or `definePrimitive`). Never call `feature()` or `defineSync()` under `src/components/`.
3. **Domain feature (`src/features/`)**: Store only durable domain state, sync mutators, timers, shortcuts, and invariant `checks`.
4. **Routed screen (`src/screens/`)**: Compose features and components via `screen(name, { path, title, guard, layout, view })` and mount `createRouter({ screens, initial, fallback })` in `src/app.tsx`. Never declare `defineSync()` under `src/screens/`.

## 2. Build a Custom `defineInteraction` Primitive
1. Pull reference details on demand: `doomed guide interactions --json`.
2. Declare serializable widget state using field helpers (`popupFields()`, `rovingFields()`, `typeaheadFields()`, `selectionFields()`, `treeFields()`, `rangeFields()`, `resizeFields()`).
3. Keep every transition synchronous and deterministic (`(s, input, { now, random, ui }) => { ... }`).
4. Attach Layer 1 runtime hooks cleanly:
   - Stable `id` on anchors, listboxes, panels, and active descendants.
   - `a11y={{ role, expanded, checked, level, valueMin, valueMax, valueNow, controls, activeDescendant }}` following WAI-ARIA parent/child roles (`tablist > tab`, `listbox > option`, `menu > menuitem`, `tree > treeitem`, `grid > gridcell`).
   - `roving="horizontal" | "vertical"` for single-Tab-stop groups and bottom-up `onKey` returning `true` when consumed.
   - `active="member-id"` with `roving`, so that the focus follows the active member.
   - `drag="x" | "y" | "both"` to make an element follow the pointer, with `reorderByDrag` for lists and `projectDistance` for flicks.
   - `dragSlop` (`0` for sliders/splitters, `4` for draggable items) with `onDragStart` / `onDragMove` / `onDragEnd`.
   - Anchored `<Overlay kind="popover" anchor="..." placement="bottom-start" onDismiss={...}>`.

## 3. Verify Behavior & Accessibility
1. Write deterministic tests in `*.test.ts` using `AppTest` (`t.press`, `t.type`, `t.interact`, `t.do`, `t.sees`, `t.audit()`, `t.checkPattern(pattern)`).
2. Test each gesture and key with real input: `t.click(name)`, `t.drag(name, { x, y, to, ms })`, `t.key("ArrowDown")` and `t.focused`. `t.press` and `t.interact` call the handler, so they pass even if a person can't reach it.
3. Inspect and drive headlessly via CLI or compact MCP:
   - `doomed query --json` — search controls, roles, options, and active interaction widgets.
   - `doomed interact <widgetId> <transition> '{}'` — test widget transitions directly.
   - `doomed navigate "/path"` — test route params, query strings, and guards.
   - `doomed audit --json` — confirm zero overlaps, contrast issues, or `aria-*` pattern errors.
4. Run full verification: `doomed check --json`.
