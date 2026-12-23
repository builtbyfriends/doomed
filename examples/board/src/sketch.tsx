import { Canvas, Choice, choice, feature, list, number, optional, Press, record, Stack, Text, text } from "doomed";

const COLORS = ["text", "muted", "accent", "danger", "success"] as const;
const WIDTHS = { thin: 2, medium: 5, thick: 12 };

const Line = record({ points: list(number()), stroke: number(2), color: choice(COLORS), fill: optional(choice(COLORS)) });
const Note = record({ x: number(), y: number(), text: text(), size: choice(["sm", "md", "lg", "xl"], "md"), color: choice(COLORS) });

export const Sketch = feature("sketch", {
  state: {
    lines: list(Line),
    notes: list(Note),
    color: choice(COLORS),
    width: choice(["thin", "medium", "thick"]),
  },

  actions: {
    start: {
      input: { x: number(), y: number() },
      run: (s, { x, y }) => { s.lines.push({ points: [x, y], stroke: WIDTHS[s.width], color: s.color, fill: null }); },
    },
    move: {
      input: { x: number(), y: number() },
      run: (s, { x, y }) => { s.lines.at(-1)?.points.push(x, y); },
    },
    /** A finished shape. The points are x, y, x, y and so on. */
    add: { input: { line: Line }, run: (s, { line }) => { s.lines.push(line); } },
    write: { input: { note: Note }, run: (s, { note }) => { s.notes.push(note); } },
    color: { input: { color: choice(COLORS) }, run: (s, { color }) => { s.color = color; } },
    width: { input: { width: choice(["thin", "medium", "thick"]) }, run: (s, { width }) => { s.width = width; } },
    undo: { run: (s) => { s.lines.pop(); } },
    clear: { run: (s) => { s.lines = []; s.notes = []; } },
  },

  checks: {
    "Each point has an x and a y": (s) => s.lines.every(({ points }) => points.length % 2 === 0),
  },

  view: (s, a) => (
    <Stack gap="sm">
      <Stack direction="row" gap="md">
        <Text size="lg" role="heading">Sketch</Text>
        <Choice label="Color" value={s.color} options={[{ value: "text", label: "Black" }, { value: "muted", label: "Gray" }, { value: "accent", label: "Blue" }, { value: "danger", label: "Red" }, { value: "success", label: "Green" }]} onChange={(color) => a.color({ color: color as typeof s.color })} />
        <Choice label="Width" value={s.width} options={["thin", "medium", "thick"]} onChange={(width) => a.width({ width: width as typeof s.width })} />
        <Press label="Undo" disabled={s.lines.length === 0} onPress={() => a.undo()} />
        <Press label="Clear" disabled={s.lines.length + s.notes.length === 0} onPress={() => a.clear()} />
      </Stack>
      <Canvas label="Drawing" width={812} height={340} shapes={[...s.lines, ...s.notes]} onStart={(point) => a.start(point)} onMove={(point) => a.move(point)} />
    </Stack>
  ),
});
