// Storybook catalog metadata for all 30 focused stories across Layers 1-5 (~50 primitives).
import type { PatternName } from "doomed";
import { OVERLAY_AND_DATA_STORIES } from "./catalog-overlays";

export type StoryLayer = "L1" | "L2" | "L3" | "L5";
export type StoryCategory =
  | "Showcase"
  | "Foundations"
  | "Behaviors"
  | "Forms & Inputs"
  | "Overlays & Nav"
  | "Data & Display"
  | "Architecture";

export interface StoryMeta {
  id: string;
  title: string;
  layer: StoryLayer;
  category: StoryCategory;
  summary: string;
  pattern?: PatternName;
  keys: readonly string[];
  presets: readonly string[];
  code: string;
}

const CORE_STORIES: readonly StoryMeta[] = [
  {
    id: "sink-showcase",
    title: "Kitchen Sink",
    layer: "L3",
    category: "Showcase",
    summary: "Editorial Bento showcase inspired by ui-sdk.dev/sink: Now playing, Wire the flow, Cabin cards, Helix team, 10,000 tracks, Reorder layers, and Cove survey.",
    keys: ["Tab", "Arrow Keys", "⌘K"],
    presets: ["Default"],
    code: `<Bento label="Showcase">\n  <BentoCard size="large" title="Now playing.">...</BentoCard>\n  <BentoCard size="wide" title="Choose your cabin.">\n    <RadioGroup variant="cards" ... />\n  </BentoCard>\n</Bento>`,
  },
  {
    id: "typography-icons",
    title: "Text, Icons, Image & Link",
    layer: "L1",
    category: "Foundations",
    summary: "Typography scale, weights, monospace, vector icons, decoded PNG, and safe URL link.",
    keys: ["Tab", "Enter"],
    presets: ["Default", "Accent Tone"],
    code: `<Stack direction="row" gap="sm">\n  <Icon name="inbox" color="accent" />\n  <Text size="lg" weight="bold">Hello Doomed</Text>\n  <Link href="https://example.com" label="Docs" />\n</Stack>`,
  },
  {
    id: "surfaces-layout",
    title: "Surface, Grid & Scroll",
    layer: "L1",
    category: "Foundations",
    summary: "Material 3 tonal surfaces, equal-column Grid, and independent clipped Scroll container.",
    keys: ["Wheel", "PageUp / PageDown"],
    presets: ["Default", "4 Columns"],
    code: `<Grid columns={4} gap="xs">\n  <Surface color="surfaceLow"><Text>Low</Text></Surface>\n  <Surface color="surfaceHigh"><Text>High</Text></Surface>\n</Grid>`,
  },
  {
    id: "bento-layout",
    title: "Bento",
    layer: "L3",
    category: "Data & Display",
    summary: "Cards of different sizes in one grid without gaps. Fewer columns in a narrow window.",
    keys: ["Tab"],
    presets: ["4 Columns", "3 Columns", "2 Columns"],
    code: `<Bento label="Overview">\n  <BentoCard size="wide" title="Pick a plan." detail="Arrow keys move." tags={["RadioGroup"]}>...</BentoCard>\n  <BentoCard size="tall" title="Put it in order.">...</BentoCard>\n  <BentoCard color="accent" title="Set the volume.">...</BentoCard>\n</Bento>`,
  },
  {
    id: "press-inputs",
    title: "Press, Input, TextArea & Choice",
    layer: "L1",
    category: "Foundations",
    summary: "Button variants, click modifiers, masked secret input, multiline undo/redo, and Choice.",
    keys: ["Tab", "Space / Enter", "Shift+Enter", "Cmd+Z"],
    presets: ["Default", "Disabled"],
    code: `<Input label="Email" value={s.email} onChange={(v) => a.set({ v })} />\n<Choice label="Density" value={s.density} options={["comfortable", "compact"]} onChange={...} />`,
  },
  {
    id: "canvas-gestures",
    title: "Canvas, Gestures & Roving",
    layer: "L1",
    category: "Foundations",
    summary: "Zero-copy packed rects/circles/lines batches, freehand sketch, drag slop arena, and roving focus.",
    keys: ["ArrowLeft / ArrowRight", "Pointer Drag"],
    presets: ["Default", "High Slop"],
    code: `const r = rects(2).add(10, 10, 42, 18, "accent");\n<Canvas label="Sketch Pad" width={260} height={90} shapes={[r]} onStart={...} onMove={...} />`,
  },
  {
    id: "behaviors-interaction",
    title: "defineInteraction & Behaviors",
    layer: "L2",
    category: "Behaviors",
    summary: "Custom zero-hooks TagCombo widget plus pure spatialMove, selection, and transferItem kernels.",
    keys: ["ArrowDown / ArrowUp", "Enter", "Escape"],
    presets: ["Default"],
    code: `export const TagCombo = defineInteraction("tag-combo", {\n  state: { ...popupFields(), ...rovingFields(), query: text("") },\n  transitions: { toggle: (s) => { s.open = !s.open; } },\n  view: (s, send, props) => ...\n});`,
  },
  {
    id: "select-combobox",
    title: "Select & Combobox",
    layer: "L3",
    category: "Forms & Inputs",
    summary: "Single/multi dropdown Select with typeahead + live-filtering Combobox with anchored listbox.",
    pattern: "select",
    keys: ["ArrowDown / ArrowUp", "Typeahead", "Enter", "Escape"],
    presets: ["Single", "Multi-Select", "Disabled"],
    code: `<Select id="regions" label="Regions" multiple values={s.regions} options={OPTS} onValuesChange={...} />\n<Combobox id="target" label="Target" value={s.target} options={TARGETS} onChange={...} />`,
  },
  {
    id: "field-autocomplete",
    title: "Field & Autocomplete",
    layer: "L3",
    category: "Forms & Inputs",
    summary: "Accessible Field label/description/alert error wrapper + free-text Autocomplete suggestions.",
    pattern: "combobox",
    keys: ["Type free text", "ArrowDown", "Enter", "Escape"],
    presets: ["Valid", "Error State", "Disabled"],
    code: `<Field label="Work Email" required error={err}>\n  <Input label="Work Email" value={s.email} onChange={...} />\n</Field>\n<Autocomplete id="city" label="City" value={s.city} suggestions={CITIES} onChange={...} />`,
  },
  {
    id: "otp-date-time",
    title: "OTP, Date & Time Inputs",
    layer: "L3",
    category: "Forms & Inputs",
    summary: "Paste-distributing verification PIN slots + keyboard spinbutton Gregorian date and 24h clock.",
    pattern: "otp-input",
    keys: ["Paste 4 digits", "ArrowUp / ArrowDown", "Home / End"],
    presets: ["Default", "Masked PIN", "Disabled"],
    code: `<OtpInput id="pin" label="Security PIN" length={4} value={s.otp} onChange={...} onComplete={...} />\n<DateInput id="dob" label="Release Date" value={s.date} onChange={...} />\n<TimeInput id="t" label="Deploy Window" value={s.time} onChange={...} />`,
  },
  {
    id: "tags-color",
    title: "TagsInput & ColorPicker",
    layer: "L3",
    category: "Forms & Inputs",
    summary: "Enter/comma tag chips with deduplication & Backspace removal + preset hex ColorPicker.",
    keys: ["Enter / Comma", "Backspace", "Click Swatch"],
    presets: ["Default", "Disabled"],
    code: `<TagsInput id="tags" label="Keywords" values={s.tags} maxTags={6} onChange={...} />\n<ColorPicker id="color" label="Brand Accent" value={s.hex} presets={SWATCHES} onChange={...} />`,
  },
  {
    id: "radio-checkbox",
    title: "RadioGroup, Checkbox & Group",
    layer: "L3",
    category: "Forms & Inputs",
    summary: "WAI-ARIA roving RadioGroup skipping disabled items, tri-state Checkbox, and CheckboxGroup.",
    pattern: "radio-group",
    keys: ["ArrowDown / ArrowUp", "ArrowLeft / ArrowRight", "Space"],
    presets: ["Horizontal", "Vertical", "Disabled"],
    code: `<RadioGroup id="plan" label="Tier Plan" value={s.plan} options={PLANS} onChange={...} />\n<Checkbox label="Select All" checked={parentState} onChange={...} />`,
  },
  {
    id: "switch-toggle",
    title: "Switch, Toggle & ToggleGroup",
    layer: "L3",
    category: "Forms & Inputs",
    summary: "Accessible switch controls paired with single or multi-select roving ToggleGroup buttons.",
    pattern: "switch",
    keys: ["Space / Enter", "Tab"],
    presets: ["Multiple", "Single", "Disabled"],
    code: `<Switch label="Airplane Mode" checked={s.airplane} onChange={...} />\n<ToggleGroup id="fmt" label="Format" mode="multiple" values={s.styles} items={ITEMS} onChange={...} />`,
  },
  {
    id: "sliders-rating",
    title: "Slider, Range & Rating",
    layer: "L3",
    category: "Forms & Inputs",
    summary: "Continuous Slider, ordered dual-thumb RangeSlider, clamped NumberInput, and star Rating.",
    pattern: "range-slider",
    keys: ["ArrowLeft / ArrowRight", "Home / End", "Pointer Drag"],
    presets: ["Default", "Disabled"],
    code: `<RangeSlider id="price" label="Price Band" value={[s.lo, s.hi]} min={0} max={100} step={5} onChange={...} />\n<Rating id="stars" label="Quality" value={s.rating} max={5} onChange={...} />`,
  },
  {
    id: "calendar-datepicker",
    title: "Calendar & DatePicker",
    layer: "L3",
    category: "Forms & Inputs",
    summary: "Deterministic zero-Date Gregorian grid and anchored DatePicker in Single, Range, and Multiple modes.",
    pattern: "grid",
    keys: ["Arrow Keys (2D Grid)", "Enter / Space", "Escape"],
    presets: ["Single", "Range", "Multiple"],
    code: `<Calendar id="cal" label="Trip Dates" mode="range" range={s.range} onRangeChange={...} />\n<DatePicker id="dp" label="Ship Date" mode="range" range={s.range} onRangeChange={...} />`,
  },
  {
    id: "file-cropper",
    title: "FileInput & ImageCropper",
    layer: "L3",
    category: "Forms & Inputs",
    summary: "Deterministic accept/maxBytes file validator + pan/zoom ImageCropper with rule-of-thirds guides.",
    keys: ["Drag Canvas", "Zoom In / Out"],
    presets: ["Default", "Disabled"],
    code: `<FileInput id="assets" label="Release Assets" accept={[".png", ".pdf"]} maxBytes={2048} files={s.files} />\n<ImageCropper id="crop" label="Cover Crop" width={260} height={140} onCropChange={...} />`,
  },
];

export const STORIES: readonly StoryMeta[] = [...CORE_STORIES, ...OVERLAY_AND_DATA_STORIES];
export const STORY_BY_ID: Record<string, StoryMeta> = Object.fromEntries(STORIES.map((s) => [s.id, s]));
export const DEFAULT_STORY_ID = "sink-showcase";
