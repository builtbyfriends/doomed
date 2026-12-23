import { Canvas, Choice, choice, feature, list, number, optional, Press, record, Stack, Text, text } from "doomed";
import { boardSync, COLORS } from "./sync";

const WIDTHS = { thin: 2, medium: 5, thick: 12 };

const Line = record({ points: list(number()), stroke: number(2), color: choice(COLORS), fill: optional(choice(COLORS)) });
const Note = record({ x: number(), y: number(), text: text(), size: choice(["sm", "md", "lg", "xl"], "md"), color: choice(COLORS) });

export const Sketch = feature("sketch", {
  sync: boardSync,
  state: {
    activeStrokeId: optional(text()),
    color: choice(COLORS),
    width: choice(["thin", "medium", "thick"]),
  },

  actions: {
    start: {
      input: { x: number(), y: number() },
      run: (s, { x, y }, { uid, now, mutate }) => {
        const id = uid();
        s.activeStrokeId = id;
        mutate.putStroke({ id, points: [x, y], stroke: WIDTHS[s.width], color: s.color, fill: null, order: now });
      },
    },
    move: {
      input: { x: number(), y: number() },
      run: (s, { x, y }, { db, mutate }) => {
        if (!s.activeStrokeId) return;
        const current = db.strokes.get(s.activeStrokeId);
        if (!current) return;
        mutate.putStroke({
          id: current.id,
          points: [...current.points, x, y],
          stroke: current.stroke,
          color: current.color,
          fill: current.fill,
          order: current.order,
        });
      },
    },
    /** A finished shape. The points are x, y, x, y and so on. */
    add: {
      input: { line: Line },
      run: (_s, { line }, { uid, now, mutate }) => {
        mutate.putStroke({ id: uid(), ...line, order: now });
      },
    },
    write: {
      input: { note: Note },
      run: (_s, { note }, { uid, mutate }) => {
        mutate.putNote({ id: uid(), ...note });
      },
    },
    color: { input: { color: choice(COLORS) }, run: (s, { color }) => { s.color = color; } },
    width: { input: { width: choice(["thin", "medium", "thick"]) }, run: (s, { width }) => { s.width = width; } },
    undo: {
      run: (s, _, { db, mutate }) => {
        const latest = [...db.strokes.all()].sort((a, b) => a.order - b.order).at(-1);
        if (!latest) return;
        if (s.activeStrokeId === latest.id) s.activeStrokeId = null;
        mutate.removeStroke({ id: latest.id });
      },
    },
    clear: {
      run: (s, _, { mutate }) => {
        s.activeStrokeId = null;
        mutate.clearCanvas();
      },
    },
  },

  checks: {
    "Each point has an x and a y": (_s, db) => db.strokes.all().every(({ points }) => points.length % 2 === 0),
  },

  view: (s, a, db) => {
    const strokes = [...db.strokes.all()].sort((x, y) => x.order - y.order);
    const notes = db.notes.all();
    const peers = db.presence.peers.length;
    return (
      <Stack gap="sm">
        <Stack direction="row" gap="md" spread>
          <Stack direction="row" gap="md">
            <Text size="lg" role="heading">Sketch</Text>
            <Choice
              label="Color"
              value={s.color}
              options={[
                { value: "text", label: "Plain" },
                { value: "muted", label: "Gray" },
                { value: "accent", label: "Blue" },
                { value: "danger", label: "Red" },
                { value: "success", label: "Green" },
              ]}
              onChange={(color) => a.color({ color: color as typeof s.color })}
            />
            <Choice label="Width" value={s.width} options={["thin", "medium", "thick"]} onChange={(width) => a.width({ width: width as typeof s.width })} />
            <Press label="Undo" disabled={strokes.length === 0} onPress={() => a.undo()} />
            <Press label="Clear" disabled={strokes.length + notes.length === 0} onPress={() => a.clear()} />
          </Stack>
          <Text color="muted">{peers > 0 ? `${peers + 1} online` : db.sync.status === "offline" ? "Offline" : "Synced"}</Text>
        </Stack>
        <Canvas label="Drawing" width={812} height={340} shapes={[...strokes, ...notes]} onStart={(point) => a.start(point)} onMove={(point) => a.move(point)} />
      </Stack>
    );
  },
});
