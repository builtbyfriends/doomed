# Behaviors, Primitives, Screens, Router & Agent Bridge

Doomed organizes UIs into four deterministic layers with zero hooks and full replay:
**Foundations → Behaviors & Primitives (`src/components/`) → Features (`src/features/`) → Screens (`src/screens/`)**.

## 1. Pure Composable Behaviors (Layer 2)
Fields and functions for the state:
- `selectionFields` / `selectItem` / `toggleItem` / `selectRange` / `selectAll` / `clearSelection`
- `rovingFields` / `rovingKey` / `rovingMove` / `spatialMove` (horizontal, vertical, 2D grid & geometric focus)
- `typeaheadFields` / `typeaheadKey` (deterministic `ctx.now` prefix matching)
- `popupFields` / `openPopup` / `closePopup` / `togglePopup` + `computeAnchoredPosition`
- `disclosureFields` / `toggleDisclosure` / `expandDisclosure` / `collapseDisclosure`
- `treeFields` / `flattenTree` / `treeKey` / `toggleTreeNode`
- `rangeFields` / `rangeKey` / `rangeFromRatio` / `ratioFromRange` / `clampRange`
- `reorderList` / `reorderKey` / `transferItem`, and `moveTreeRow` for rows with a `depth`
- `spanFields` / `grabSpan` / `dragSpan` / `nudgeSpan` / `spanLanes` (blocks on a timeline or calendar)
- `boxPartAt` / `resizeBox` (boxes that resize from their edges)
- `springFields` / `springTo` / `springStep` (a point on a spring, stepped in a `"frame"` timer)
- `matchLetters` / `matchScore` / `matchPieces` (fuzzy search)
- `resizeFields` / `resizeByDelta` / `resizeKey`
- `computeVirtualWindow` / `computeVariableVirtualWindow`
- `createChange(value, reason, previous?)`

## 2. Custom Interactive Primitives (`defineInteraction` / `definePrimitive`)
Use `defineInteraction` (aliased as `definePrimitive`) under `src/components/` for reusable widgets with state:
```tsx
export const Picker = defineInteraction("picker", {
  state: { ...popupFields(), ...rovingFields(), ...typeaheadFields() },
  transitions: {
    toggle: (s, { initialId }: { initialId?: string }) => {
      s.open = !s.open;
      if (s.open && initialId) s.activeId = initialId;
    },
    close: (s) => { s.open = false; },
  },
  view: (s, send, props: { id: string; label: string; onChange: (v: string) => void }) => (
    <Stack>
      <Press id={`${props.id}-trigger`} label={props.label} a11y={{ role: "combobox", expanded: s.open, controls: `${props.id}-list` }} onPress={() => send.toggle({})} />
      <Overlay open={s.open} kind="popover" anchor={`${props.id}-trigger`} onDismiss={() => send.close({})}>
        <Surface id={`${props.id}-list`} a11y={{ role: "listbox" }} roving="vertical">...</Surface>
      </Overlay>
    </Stack>
  ),
});
```
- Parent features store **only domain state**, never popup/hover/roving bookkeeping.
- Test and drive widgets via `t.interact("picker:my-id", "toggle")` or `doomed interact`.

- `timers: { disarm: { every: (s) => (s.armed ? s.waits : null), send: "disarm" } }` sends a transition after a wait, as in `ConfirmPress`. `every` can be `"frame"`. `tell: (s, props) => ...` then calls the functions in the props, as in `HoldPress`.

### Dragging
Set `drag="x" | "y" | "both"` on a `Press`, `Surface` or `Stack`: the element follows the pointer and springs to its place after the release. Neighbors with `drag` and a `key` glide when their order changes.
```tsx
<Surface id="card" label="Card" drag="both" onDragEnd={({ dx, vx, cancelled }) => {
  if (!cancelled && Math.abs(dx + projectDistance(vx)) > 140) a.throwAway();
}}>
```
- `DragEvent` has `dx`, `dy`, the speed at release `vx`, `vy` (pixels per ms), and `over`: the elements with an `id` under the pointer, innermost first.
- `reorderByDrag(ids, draggedId, over, { prefix, axis })` gives the new order. Call it in `onDragMove`.
- `dragTrack="track-id"` measures `ratioX` and `ratioY` on an element inside, such as a slider's track.
- Escape cancels a drag, and `onDragEnd` gets `cancelled: true`.
- `Pad` is a drawing that takes the pointer and the keys, in the units of its `shapes`, for maps and other controls that no element fits. Give it `parts`, so that each seat, pin or block has a label and the focus. `onHover` previews. `onWheel` with `wheelView`, `fitView` and `revealView` moves and zooms.
- `rubberBand(distance, size)` resists a drag past a limit.

### Files
- `chooseFiles={{ accept: ["image/*", ".pdf"], multiple: true }}` on a `Press` opens the file dialog. `onFiles` gets the chosen files, each with `name`, `size` and `type`.
- `onFiles` on a `Surface` or `Stack` takes files that are dropped on it. `onFilesOver(over)` tells when files are held over it.
- `FileInput` does both and checks `accept` and `maxBytes`. Test with `t.chooseFiles(files)` and `t.dropFiles("Name", files)`.

### Focus
- `roving="vertical"` makes the group one Tab stop. Arrows, Home and End move the focus in it, unless an `onKey` returns `true`.
- `active="member-id"` names the member that Tab enters. If it changes, or the focused member goes away, the focus goes there.
- An open modal takes the focus, keeps Tab inside, and gives the focus back. A popover with a roving group takes it too.
- `ui.focus("Name")` in an action also reaches what the action shows.

## 3. Built-In Components (Layer 3)
- Form & inputs: `Field`, `Autocomplete`, `Combobox`, `Select` (single & `multiple`), `OtpInput` (`PinInput`), `DateInput`, `TimeInput`, `Calendar` (`single` | `range` | `multiple`), `DatePicker`, `TagsInput`, `Checkbox`, `CheckboxGroup`, `RadioGroup`, `Switch`, `Toggle`, `ToggleGroup`, `Slider`, `RangeSlider`, `NumberInput`, `Rating`, `ColorPicker`, `FileInput`, `ImageCropper` (`bare`: no controls), `ConfirmPress` (press twice), `HoldPress` (hold it), `RepeatPress` (repeats while held), `SegmentedControl`, `WheelPicker`, `SuggestList` (under a field, with `suggestKey`)
- Navigation & overlays: `Tabs` (`onReorder` lets people drag tabs), `Menubar`, `NavigationMenu`, `Toolbar`, `Breadcrumb`, `Pagination`, `Stepper` (`Steps`), `Menu` and `ContextMenu` (`items` in an item open a submenu), `CommandPalette`, `Accordion`, `Collapsible`, `Dialog`, `AlertDialog`, `Modal`, `Drawer`, `Popover`, `Tooltip`, `HoverCard`, `Toast`, `Toaster`
- Data & display: `DataTable`, `Listbox`, `TreeView`, `SplitPane`, `ReorderList`, `Board` (cards in columns), `VirtualList` (like `Scroll`, `onScroll(top, atEnd)`), `Avatar`, `Badge`, `Banner`, `Card`, `Carousel`, `EmptyState`, `FieldRow`, `Meter`, `Progress`, `Section`
- Check roles, hierarchy, ranges and dismissal with `checkPattern(surface, pattern)` or `t.checkPattern(pattern)` from `"doomed/test"`.

## 4. Screens & Router (`screen()` + `createRouter()`)
Compose features into routeable screens under `src/screens/` (never declare `defineSync()` in `src/screens/`):
- `screen(name, { path, title, guard, layout, view })` supports `:param`, `?query`, `*` fallback, and pure reactive route guards returning redirect paths.
- `createRouter({ screens, initial, fallback })` returns a standard Doomed `Feature` (`router.push`, `router.replace`, `router.back`, `router.forward`), replayable in `Engine.snapshot()` and synced with browser history automatically by `mountWebApp(app, { root })` (pass `syncUrl: false` to opt out).
- Navigate headlessly with `doomed navigate "/issues/42"` or MCP `doomed_act(op="navigate")`.

## 5. Runtime Agent Bridge & WebMCP (`createAgent` / `registerWebMcpTools`)
- `createAgent(engine, { allow })` exposes `snapshot()`, `query({ text, role, id })`, and policy-gated `act(steps)` (`press`, `type`, `choose`, `interact`, `action`, `navigate`, `key`).
- `mountWebApp(def, { root, agentAllow })` (and `doomed web` / `doomed dev --web`) registers `doomed_snapshot`, `doomed_query`, and `doomed_act` on `document.modelContext` / `navigator.modelContext` by default (with `readOnlyHint` annotations and `AbortSignal` cleanup); set `webMcp: false` in `doomed.config.ts` or `mountWebApp` to opt out.
- Verify ARIA pattern invariants (`aria-duplicate-id`, `aria-missing-controls`, `aria-invalid-range`, `aria-orphaned-role`) with `doomed audit --json` and search controls with `doomed query --json`.
