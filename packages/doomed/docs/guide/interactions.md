# Behaviors, Primitives, Screens, Router & Agent Bridge

Doomed organizes UIs into four deterministic layers with zero hooks and full replay:
**Foundations → Behaviors & Primitives (`src/components/`) → Features (`src/features/`) → Screens (`src/screens/`)**.

## 1. Pure Composable Behaviors (Layer 2)
Combine pure, zero-DOM behavior kernels without polluting feature state:
- `selectionFields` / `selectItem` / `toggleItem` / `selectRange` / `selectAll` / `clearSelection`
- `rovingFields` / `rovingKey` / `rovingMove` / `spatialMove` (horizontal, vertical, 2D grid & geometric focus)
- `typeaheadFields` / `typeaheadKey` (deterministic `ctx.now` prefix matching)
- `popupFields` / `openPopup` / `closePopup` / `togglePopup` + `computeAnchoredPosition`
- `disclosureFields` / `toggleDisclosure` / `expandDisclosure` / `collapseDisclosure`
- `treeFields` / `flattenTree` / `treeKey` / `toggleTreeNode`
- `rangeFields` / `rangeKey` / `rangeFromRatio` / `ratioFromRange` / `clampRange`
- `reorderList` / `reorderKey` / `transferItem`
- `resizeFields` / `resizeByDelta` / `resizeKey`
- `computeVirtualWindow` / `computeVariableVirtualWindow`
- `createChange(value, reason, previous?)`

## 2. Custom Interactive Primitives (`defineInteraction` / `definePrimitive`)
Use `defineInteraction` (aliased as `definePrimitive`) under `src/components/` for reusable stateful widgets backed by `Engine`'s serializable `widgets` session bucket:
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

## 3. Built-In Primitive Component Kit (Layer 3 — Full UI-SDK Parity)
All ~50 primitives ship tree-shakeable (`/* @__PURE__ */`), token-styled, and ARIA-audited for Native and Web:
- Form & inputs: `Field`, `Autocomplete`, `Combobox`, `Select` (single & `multiple`), `OtpInput` (`PinInput`), `DateInput`, `TimeInput`, `Calendar` (`single` | `range` | `multiple`), `DatePicker`, `TagsInput`, `Checkbox`, `CheckboxGroup`, `RadioGroup`, `Switch`, `Toggle`, `ToggleGroup`, `Slider`, `RangeSlider`, `NumberInput`, `Rating`, `ColorPicker`, `FileInput`, `ImageCropper`
- Navigation & overlays: `Tabs`, `Menubar`, `NavigationMenu`, `Toolbar`, `Breadcrumb`, `Pagination`, `Stepper` (`Steps`), `Menu`, `ContextMenu`, `CommandPalette`, `Accordion`, `Collapsible`, `Dialog`, `AlertDialog`, `Modal`, `Drawer`, `Popover`, `Tooltip`, `HoverCard`, `Toast`, `Toaster`
- Data & display: `DataTable`, `Listbox`, `TreeView`, `SplitPane`, `ReorderList`, `VirtualList`, `Avatar`, `Badge`, `Banner`, `Card`, `Carousel`, `EmptyState`, `FieldRow`, `Meter`, `Progress`, `Section`
- Conformance testing: verify WAI-ARIA APG roles, parent/child hierarchy, range bounds, and dismissal rules headlessly with `checkPattern(surface, pattern)` or `t.checkPattern(pattern)` from `"doomed/test"`.

## 4. Screens & Router (`screen()` + `createRouter()`)
Compose features into routeable screens under `src/screens/` (never declare `defineSync()` in `src/screens/`):
- `screen(name, { path, title, guard, layout, view })` supports `:param`, `?query`, `*` fallback, and pure reactive route guards returning redirect paths.
- `createRouter({ screens, initial, fallback })` returns a standard Doomed `Feature` (`router.push`, `router.replace`, `router.back`, `router.forward`), replayable in `Engine.snapshot()` and synced with browser history automatically by `mountWebApp(app, { root })` (pass `syncUrl: false` to opt out).
- Navigate headlessly with `doomed navigate "/issues/42"` or MCP `doomed_act(op="navigate")`.

## 5. Runtime Agent Bridge & WebMCP (`createAgent` / `registerWebMcpTools`)
- `createAgent(engine, { allow })` exposes `snapshot()`, `query({ text, role, id })`, and policy-gated `act(steps)` (`press`, `type`, `choose`, `interact`, `action`, `navigate`, `key`).
- `mountWebApp(def, { root, agentAllow })` (and `doomed web` / `doomed dev --web`) registers `doomed_snapshot`, `doomed_query`, and `doomed_act` on `document.modelContext` / `navigator.modelContext` by default (with `readOnlyHint` annotations and `AbortSignal` cleanup); set `webMcp: false` in `doomed.config.ts` or `mountWebApp` to opt out.
- Verify ARIA pattern invariants (`aria-duplicate-id`, `aria-missing-controls`, `aria-invalid-range`, `aria-orphaned-role`) with `doomed audit --json` and search controls with `doomed query --json`.
