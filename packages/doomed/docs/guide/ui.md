# Elements, UI Kit, Tokens, Motion & Canvas

## Foundations (No Raw CSS)
- `Text` (`size`: `xs|sm|md|lg|xl`; `color`: `text|muted|accent|info|warning|danger|success`; `role`: `heading|status|alert`)
- `Stack` (`direction`, `gap`, `align`: `start|center|end`; `start`/`end` slots; `label`, `divided`, `spread`)
- `Divider`
- `Surface` (`color`: `surface|surfaceLow|surfaceHigh|accent|info|warning|danger|success`; `padding`: `xs|sm|md`; `radius`: `sm|md|lg|full`; `label`)
- `Press` (`label`, `onPress`, `disabled`, `selected`, `color`)
- `Input` (`label`, `value`, `secure`, `onChange(value)`, `onSubmit`, `disabled`)
- `Choice` (`label`, `value`, `options`, `onChange(value)`, `disabled`)
- `Canvas` (`label`, `width`, `height`, `shapes`, `onStart({ x, y })`, `onMove({ x, y })`, `onEnd()`, `id`, `disabled`)

Built-in token-constrained components (zero external styles, ~50 UI-SDK parity primitives): `Avatar`, `Badge`, `Banner`, `Card`, `Carousel`, `EmptyState`, `FieldRow`, `Meter`, `Progress`, `Section`, plus interactive Layer 3 primitives (`Field`, `Autocomplete`, `Select` single/multiple, `Combobox`, `OtpInput`/`PinInput`, `DateInput`, `TimeInput`, `TagsInput`, `Checkbox`, `CheckboxGroup`, `RadioGroup`, `Switch`, `Toggle`, `ToggleGroup`, `Slider`, `RangeSlider`, `NumberInput`, `Rating`, `ColorPicker`, `FileInput`, `ImageCropper`, `Calendar` single/range/multiple, `DatePicker`, `Tabs`, `Menubar`, `NavigationMenu`, `Toolbar`, `Breadcrumb`, `Pagination`, `Stepper`/`Steps`, `Menu`, `ContextMenu`, `CommandPalette`, `Accordion`, `Collapsible`, `Dialog`, `AlertDialog`, `Modal`, `Drawer`, `Popover`, `Tooltip`, `HoverCard`, `Toast`, `Toaster`, `TreeView`, `SplitPane`, `ReorderList`, `VirtualList`, `Listbox`, `DataTable`). See `doomed guide interactions` for custom `defineInteraction` primitives and `screen()`/`createRouter()`.

## Layout, Design Tokens & Accessibility
- Give only the primary screen action `color="accent"` and destructive actions `color="danger"`.
- Name list rows on a wrapper `<Surface label={item.title}>` or `<Press label={item.title}>` so tests and `drive` can target controls deterministically with `--in`.
- Put `<Stack divided>` inside `<Surface>` for row dividers; use `direction="row" spread` or `start={...}`/`end={...}` slots to pin opposing controls.
- For desktop sidebar/split-pane shells, `<Stack direction="row">` containing a `<Surface width="sidebar">` automatically defaults to full-bleed `page: 0`, full viewport height, flush square sidebar chrome (`surfaceLow`, `radius="none"`, `border="none"`, hairline divider), and auto-filling `<Scroll>` panes — override any of those explicitly (`design.page`, `radius`, `border`, `gap`, `divided`, `maxHeight`) only when you want a custom look.
- `design` in `doomed.config.ts` defines `theme` (`"system"|"light"|"dark"`), light/dark `color` tokens, `space`, `text`, `radius`, and `motion` (`fast`, `slow`). `doomed check` rejects unreadable contrast automatically.
- Every `label` and `role` maps automatically to macOS VoiceOver (`NSAccessibility`) and web ARIA (`doomed web`).
- Pure views under `src/components/` MUST NOT call `feature()` or `defineSync()`.

## Deterministic Motion & Canvas Batches
- Motion helpers: `clamp`, `lerp`, `ease` (`linear|in|out|inOut`), `tween`, and closed-form `spring` (paired with `motion` tokens and `"frame"` timers). Inspect choreography with `doomed audit --motion`, `doomed motion`, and `doomed motion-gallery`.
- `Canvas` shapes support polylines `{ points: [x, y, ...], stroke, color, fill }`, text `{ x, y, text, size, color }`, and packed batches: `rects(n)`, `circles(n)`, `lines(n)` from top-left `(0, 0)`.
