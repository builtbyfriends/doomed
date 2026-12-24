# Elements, UI Kit, Tokens, Motion & Canvas

## Foundations (No Raw CSS)
- `Text` (`size`: `xs|sm|md|lg|xl`; `color`: `text|muted|accent|info|warning|danger|success`, and for code `keyword|string|number|comment|function|type`; `role`: `heading|status|alert`; `line`: `under|through`; `mono`, `serif`, `italic`). A `Text` inside a `Text` is a part of its sentence with its own `color`, `weight`, `mono`, `serif`, `italic`, `mark` or `bar`: `<Text mono><Text color="keyword">const</Text> rate = <Text color="number">0.2</Text></Text>`
- `Stack` (`direction`, `gap`, `padding`, `align` and, in a column with `height="fill"`, `justify`: `start|center|end`; `start`/`end` slots; `label`, `divided`, `spread`, `backdrop`, `onSize({ width, height })`; `dock` is over the end of a `Scroll`)
- `Grid` (`columns`, `gap`; `layout="bento"` with `tile` on each `Surface` or `Stack`)
- `Divider`
- `Icon` (`name`, `size`, `color`, `label`). From an SVG: `registerIcon("heart", { viewBox: 24, path: "M12 21C...", stroke: 2 })`. Without `stroke` it's filled
- `Surface` (`color`: `surface|surfaceLow|surfaceHigh|accent|info|warning|danger|success`; `padding`: `none|xs|sm|md|lg`, or `{ x: "md", y: "xs" }` for the sides and the top and bottom; `radius`: `sm|md|lg|full`; `label`, `backdrop`; `glass` blurs what is behind; `palette`: a name from `design.palettes`; `theme`: `light|dark|system`)
- `Press` (`label`, `onPress`, `disabled`, `selected`, `color`, `padding`; `flush` has no padding; `variant`: `solid|outline|ghost|line`)
- `Input` (`label`, `value`, `secure`, `onChange(value)`, `onSubmit`, `disabled`)
- `Choice` (`label`, `value`, `options`, `onChange(value)`, `disabled`)
- `Canvas` (`label`, `width`, `height`, `shapes`, `onStart({ x, y })`, `onMove({ x, y })`, `onEnd()`, `id`, `disabled`)
- `Sound` (`src`: `import url from "./a.mp3"`; `playing`, `at` in seconds, `rate`, `volume`) plays in browsers

Built-in components: `Avatar`, `Badge`, `Banner`, `Bento`, `BentoCard`, `Button` (with an `icon`), `Card`, `Carousel`, `EmptyState`, `FieldRow`, `IconButton`, `ListRow`, `Meter`, `Progress`, `Section`, and interactive ones (`Field`, `Autocomplete`, `Select` single/multiple, `Combobox`, `OtpInput`/`PinInput`, `DateInput`, `TimeInput`, `TagsInput`, `Checkbox`, `CheckboxGroup`, `RadioGroup`, `Switch`, `Toggle`, `ToggleGroup`, `Slider`, `RangeSlider`, `NumberInput`, `Rating`, `ColorPicker`, `FileInput`, `ImageCropper`, `Calendar` single/range/multiple, `DatePicker`, `Tabs`, `Menubar`, `NavigationMenu`, `Toolbar`, `Breadcrumb`, `Pagination`, `Stepper`/`Steps`, `Menu`, `ContextMenu`, `CommandPalette`, `Accordion`, `Collapsible`, `Dialog`, `AlertDialog`, `Modal`, `Drawer`, `Popover`, `Tooltip`, `HoverCard`, `Toast`, `Toaster`, `TreeView`, `SplitPane`, `ReorderList`, `VirtualList`, `Listbox`, `DataTable`, `Pad`, `SegmentedControl`, `RepeatPress`, `HoldPress`, `WheelPicker`, `Board`, `SuggestList`). `@doomed/code` has `Diff`, `FileTree` and code colors. See `doomed guide interactions` for custom `defineInteraction` primitives and `screen()`/`createRouter()`.

## Bento
Use `Bento` for an overview with cards of different sizes:

```tsx
<Bento label="Overview">
  <BentoCard size="wide" title="Your files." detail="Newest first." tags={["Tree"]}>...</BentoCard>
  <BentoCard color="accent" title="Revenue.">...</BentoCard>
</Bento>
```

- `size` in columns × rows: `small` 1×1 (default), `wide` 2×1, `tall` 1×2, `large` 2×2, `full` the whole width.
- `columns` is the most columns (default 4). No column is narrower than `minColumnWidth` (default 240).
- Later cards go into gaps, and cards grow until there are none, so the order on the screen can differ from the code.
- Rows have the same height. Put long content in a `tall` card or in a `Scroll` with `maxHeight`. A card as wide as the grid is only as high as its content.

## Look at it
`doomed shot screen.png [--at N] [--theme dark]` makes a picture on macOS and Linux, without a window. After each change to a view, check:
- **One main thing.** One `color="accent"` button, and one large title. Nothing says the same thing twice.
- **Few boxes.** No `Surface` directly in another `Surface`. Use a gap, a `Divider` or `divided` for parts of one thing.
- **Straight lines.** Columns line up: `DataTable` for rows with three or more values, and `ListRow` for lists and sidebars.
- **Color means something.** Gray text for details. A `Badge` only for a state that someone has to act on.
- **Plain words.** Labels say what someone gets, not the technology.
- **Real room.** Nothing is cut off or mostly empty. Use `gap` and `padding`, not an empty `Canvas`.

## Layout, Design Tokens & Accessibility
- Give only the primary screen action `color="accent"` and destructive actions `color="danger"`.
- Name list rows on a wrapper `<Surface label={item.title}>` or `<Press label={item.title}>` so tests and `drive` can find them with `--in`.
- `gap` and the `padding` of a `Surface` also take pixels: `gap={6}`. So does `minHeight`, which centers the children of a row.
- Board: `<Scroll direction="row" height="fill">` with a `<Surface width="fill" maxWidth={280} height="fill">` for each column.
- Put `<Stack divided>` inside `<Surface>` for row dividers; use `direction="row" spread` or `start={...}`/`end={...}` to put controls at both ends.
- A `<Stack direction="row">` with a `<Surface width="sidebar">` fills the window (`page: 0`): a square `surfaceLow` sidebar, a thin divider, and `<Scroll>` panes that fill the height. In a narrow window, an `Open <label>` button opens the sidebar as a drawer, which closes when the page heading changes. Give the sidebar a `label` and the page a heading.
- `design` in `doomed.config.ts` defines `theme` (`"system"|"light"|"dark"`), light/dark `color` tokens (add your own, such as `brand`, for a `Surface`, `Text` or `Canvas`), `space`, `text`, `radius`, `motion` (`fast`, `slow`), `palettes` (other `color` values by name; an action can `ui.setPalette(name, colors)`), `glass` (`{ surfaceLow: { opacity, blur } }`; not on Windows or Linux), and `fonts` (`sans`, `mono`, `serif`: `{ regular: "fonts/Own.ttf", bold, italic }`). `doomed check` rejects contrast under `minContrast` (4.5).
- VoiceOver and ARIA get every `label` and `role`.
- Views in `src/components/` MUST NOT call `feature()` or `defineSync()`.

## Deterministic Motion & Canvas Batches
- Motion helpers: `clamp`, `lerp`, `ease` (`linear|in|out|inOut`), `tween`, and closed-form `spring` (paired with `motion` tokens and `"frame"` timers). Inspect choreography with `doomed audit --motion`, `doomed motion`, and `doomed motion-gallery`.
- `Canvas` shapes support polylines `{ points: [x, y, ...], stroke, color, fill }`, text `{ x, y, text, size, color }`, `gradient: { to, angle, toAlpha, radial }` on boxes and circles, and packed batches: `rects(n)`, `circles(n)`, `lines(n)` from top-left `(0, 0)`. With less room than its `width`, a canvas is drawn smaller; `onStart` and `onMove` still get its own coordinates.

## Backdrops
`backdrop` on a `Surface` or `Stack` gets the element's size and returns `Canvas` shapes. They are drawn above its fill and below its children:

```tsx
<Surface label="Welcome" backdrop={({ width, height }) => [
  circles(1).add(width / 2 + Math.sin(s.seconds) * 80, height / 2, 60, "accent"),
]}>
  <Text role="heading">Welcome</Text>
</Surface>
```

- To move it, change `s.seconds` in a timer with `every: () => "frame"`.
- It has no size, clicks or label. Keep the text over it readable.
