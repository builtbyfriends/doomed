// "Select a block": a table whose cells are selected by dragging or with Shift, then summed, copied, cleared and undone.
import { feature, Grid, list, number, Press, Stack, Surface, Text, text, type DragEvent, type KeyEvent } from "doomed";
import { SinkCard } from "../stories/SinkCard";

const COLUMNS = ["Jan", "Feb", "Mar", "Apr"] as const;
const ROWS = ["North", "South", "East", "West"] as const;
const FIRST = [120, 98, 143, 110, 86, 91, 77, 102, 64, 70, 88, 93, 131, 125, 119, 140];
const WIDE = COLUMNS.length;

type Block = { fromCell: number; toCell: number };
const clampTo = (value: number, last: number) => Math.max(0, Math.min(last, value));

/** The cells of the block, row by row. */
function cellsOf({ fromCell, toCell }: Block): number[][] {
  const span = (a: number, b: number) => Array.from({ length: Math.abs(a - b) + 1 }, (_, i) => Math.min(a, b) + i);
  return span(Math.floor(fromCell / WIDE), Math.floor(toCell / WIDE)).map((row) => span(fromCell % WIDE, toCell % WIDE).map((column) => row * WIDE + column));
}

const cellId = (cell: number) => `sink-cell-${cell}`;
const cellUnder = (e: DragEvent) => {
  const hit = e.over.find((o) => o.id.startsWith("sink-cell-"));
  return hit && Number(hit.id.slice("sink-cell-".length));
};

export const SinkCells = feature("sink-cells", {
  state: {
    /** 0 is an empty cell. */
    values: { ...list(number()), first: FIRST },
    before: list(list(number())),
    fromCell: number(5),
    toCell: number(5),
    note: text(""),
  },
  actions: {
    select: {
      input: { from: number(), to: number() },
      run: (s, { from, to }) => {
        s.fromCell = clampTo(from, FIRST.length - 1);
        s.toCell = clampTo(to, FIRST.length - 1);
        s.note = "";
      },
    },
    copy: {
      run: (s, _, { ui }) => {
        const rows = cellsOf(s);
        ui.copy(rows.map((row) => row.map((cell) => s.values[cell] || "").join("\t")).join("\n"));
        s.note = `Copied ${rows.flat().length} cells`;
      },
    },
    clear: {
      run: (s) => {
        s.before.push([...s.values]);
        for (const cell of cellsOf(s).flat()) s.values[cell] = 0;
        s.note = "Cleared";
      },
    },
    undo: {
      run: (s) => {
        const last = s.before.pop();
        if (!last) return;
        s.values = last;
        s.note = "Undone";
      },
    },
  },
  checks: {
    "the table keeps its size": (s) => s.values.length === FIRST.length,
  },
  view: (s, a) => {
    const block = cellsOf(s).flat();
    const filled = block.map((cell) => s.values[cell]!).filter((value) => value > 0);
    const sum = filled.reduce((total, value) => total + value, 0);

    const onKey = (e: KeyEvent) => {
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (step) {
        const column = clampTo((s.toCell % WIDE) + step[0]!, WIDE - 1);
        const row = clampTo(Math.floor(s.toCell / WIDE) + step[1]!, ROWS.length - 1);
        const to = row * WIDE + column;
        a.select({ from: e.shift ? s.fromCell : to, to });
        return true;
      }
      if (e.key === "Backspace" || e.key === "Delete") return a.clear(), true;
      if (e.mod && e.key.toLowerCase() === "c") return a.copy(), true;
      if (e.mod && e.key.toLowerCase() === "z") return a.undo(), true;
    };

    return (
      <SinkCard
        label="Select a Block"
        title="Select a block."
        hint="Drag across cells, or hold Shift with the arrows. Delete clears them."
        parts={["Press", "over", "roving"]}
      >
        <Stack gap="xs" roving="both" active={cellId(s.toCell)} label="Visitors by region" onKey={onKey}>
          <Grid columns={5} gap="xs">
            {["Region", ...COLUMNS].map((name) => <Text key={name} size="xs" color="muted" align="center">{name}</Text>)}
            {ROWS.flatMap((name, row) => [
              <Surface key={name} color="surface" border="none" padding="xs"><Text size="xs" color="muted" align="center">{name}</Text></Surface>,
              ...COLUMNS.map((column, i) => {
                const cell = row * WIDE + i;
                const value = s.values[cell]!;
                return (
                  <Press
                    key={`${name} ${column}`}
                    id={cellId(cell)}
                    label={`${name} ${column}: ${value || "empty"}`}
                    compact
                    width="fill"
                    selected={block.includes(cell)}
                    onPress={(e) => a.select({ from: e?.shift ? s.fromCell : cell, to: cell })}
                    onDragStart={(e) => a.select({ from: cell, to: cellUnder(e) ?? cell })}
                    onDragMove={(e) => a.select({ from: cell, to: cellUnder(e) ?? s.toCell })}
                  >
                    <Text size="sm" mono align="center">{value ? String(value) : "–"}</Text>
                  </Press>
                );
              }),
            ])}
          </Grid>
        </Stack>
        <Stack
          direction="row"
          align="center"
          start={<Text size="sm" mono role="status">{`Sum ${sum} · Count ${filled.length}`}</Text>}
          end={
            <Stack direction="row" gap="xs" align="center">
              <Press id="sink-cells-copy" label="Copy cells" compact variant="outline" onPress={() => a.copy()}><Text size="xs">Copy</Text></Press>
              <Press id="sink-cells-undo" label="Undo clear" compact variant="outline" disabled={s.before.length === 0} onPress={() => a.undo()}><Text size="xs">Undo</Text></Press>
            </Stack>
          }
        />
        {s.note ? <Text size="xs" color="muted">{s.note}</Text> : null}
      </SinkCard>
    );
  },
});
