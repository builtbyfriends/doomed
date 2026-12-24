// A small spreadsheet. A range can be copied to any other one.
import { type Drawing, feature, flag, Kbd, list, number, Pad, Stack, text, Text } from "doomed";
import { Action, Ends, Tool } from "../../components/parts";
import { formatNumber } from "../../numbers";

const LETTERS = ["A", "B", "C", "D"];
const START = [["Stop", "Nights", "Hotel €", "Meals €"], ["Porto", "3", "276", "144"], ["Bologna", "2", "236", "122"], ["Ljubljana", "2", "172", "78"], ["Split", "4", "416", "220"]];
const CELL = { width: 96, height: 24, left: 26, top: 20 };
const VIEW = { width: CELL.left + 4 * CELL.width, height: CELL.top + 5 * CELL.height };
const cellAt = (x: number, y: number) => ({ row: Math.max(0, Math.min(4, Math.floor((y - CELL.top) / CELL.height))), col: Math.max(0, Math.min(3, Math.floor((x - CELL.left) / CELL.width))) });
interface Range { row: number; col: number; toRow: number; toCol: number }
const bounds = ({ row, col, toRow, toCol }: Range) => ({ top: Math.min(row, toRow), bottom: Math.max(row, toRow), left: Math.min(col, toCol), right: Math.max(col, toCol) });
const asText = (cells: string[][]) => cells.map((row) => row.join("\t")).join("\n");

export const Sheet = feature("language-sheet", {
  state: { cells: { ...list(list(text())), first: START }, row: number(1), col: number(2), toRow: number(3), toCol: number(3), clip: text(""), note: text("") },
  actions: {
    select: { input: { row: number(), col: number(), extend: flag() }, run: (s, { row, col, extend }) => { if (!extend) Object.assign(s, { row, col }); Object.assign(s, { toRow: row, toCol: col }); } },
    move: { input: { down: number(), right: number(), extend: flag() }, run: (s, { down, right, extend }) => { s.toRow = Math.max(0, Math.min(4, s.toRow + down)); s.toCol = Math.max(0, Math.min(3, s.toCol + right)); if (!extend) Object.assign(s, { row: s.toRow, col: s.toCol }); } },
    copy: { run: (s, _input, { ui }) => { const { top, bottom, left, right } = bounds(s); s.clip = asText(s.cells.slice(top, bottom + 1).map((row) => row.slice(left, right + 1))); ui.copy(s.clip); s.note = `Copied ${bottom - top + 1} ${bottom === top ? "row" : "rows"}`; } },
    paste: {
      run: (s) => {
        if (!s.clip) return;
        const { top, left } = bounds(s);
        const rows = s.clip.split("\n").map((row) => row.split("\t")).slice(0, 5 - top).map((row) => row.slice(0, 4 - left));
        rows.forEach((row, i) => row.forEach((value, j) => { s.cells[top + i]![left + j] = value; }));
        Object.assign(s, { row: top, col: left, toRow: top + rows.length - 1, toCol: left + rows[0]!.length - 1, note: "Pasted into the sheet" });
      },
    },
    copyAll: { run: (s, _input, { ui }) => { s.clip = asText(s.cells); ui.copy(s.clip); s.note = `Sheet copied, ${s.clip.length} characters`; } },
    reset: { run: (s) => { s.cells = START.map((row) => [...row]); s.note = ""; } },
  },
  view: (s, a) => {
    const { top, bottom, left, right } = bounds(s);
    const values = s.cells.slice(Math.max(1, top), bottom + 1).flatMap((row) => row.slice(left, right + 1)).filter((value) => value !== "" && Number.isFinite(Number(value))).map(Number);
    const [from, to] = [`${LETTERS[left]}${top + 1}`, `${LETTERS[right]}${bottom + 1}`];
    const place = (row: number, col: number) => ({ x: CELL.left + col * CELL.width, y: CELL.top + row * CELL.height });
    const shapes: Drawing[] = [
      { box: true, ...place(0, 0), width: 4 * CELL.width, height: 5 * CELL.height, color: "surface" },
      { box: true, ...place(0, 0), width: 4 * CELL.width, height: CELL.height, color: "surfaceHigh" },
      { box: true, ...place(top, left), width: (right - left + 1) * CELL.width, height: (bottom - top + 1) * CELL.height, color: "accent", alpha: 0.14 },
      ...LETTERS.map((letter, i): Drawing => ({ x: place(0, i).x + CELL.width / 2, y: 0, text: letter, size: "xs", align: "center", bold: i >= left && i <= right, color: i >= left && i <= right ? "text" : "muted" })),
      ...s.cells.flatMap((cells, row): Drawing[] => [
        { x: 12, y: place(row, 0).y + 3, text: String(row + 1), size: "xs", align: "center", bold: row >= top && row <= bottom, color: row >= top && row <= bottom ? "text" : "muted" },
        { points: [CELL.left, place(row, 0).y, VIEW.width, place(row, 0).y], stroke: 1, color: "border" },
        ...cells.map((value, col): Drawing => { const number = row > 0 && /^-?\d/.test(value); return { x: place(row, col).x + (number ? CELL.width - 8 : 8), y: place(row, col).y + 3, text: value, size: "xs", mono: number, bold: row === 0, align: number ? "end" : "start", color: "text" }; }),
      ]),
      ...Array.from({ length: 5 }, (_, i): Drawing => ({ points: [CELL.left + i * CELL.width, CELL.top, CELL.left + i * CELL.width, VIEW.height], stroke: 1, color: "border" })),
      { points: [CELL.left, VIEW.height - 0.5, VIEW.width, VIEW.height - 0.5], stroke: 1, color: "border" },
      ...outline(place(top, left).x, place(top, left).y, (right - left + 1) * CELL.width, (bottom - top + 1) * CELL.height),
    ];
    return (
      <Stack direction="row" gap="md" align="start">
        <Stack gap="sm">
          <Pad
            id="budget"
            label={`Trip budget, ${from === to ? `${from}, ${s.cells[top]![left]}` : `${from} to ${to}`}`}
            {...VIEW}
            shapes={shapes}
            parts={s.cells.flatMap((cells, row) => cells.map((value, col) => ({ id: `${LETTERS[col]}${row + 1}`, label: `${LETTERS[col]}${row + 1}, ${value || "empty"}`, ...place(row, col), width: CELL.width, height: CELL.height, a11y: { role: "gridcell" as const, selected: row >= top && row <= bottom && col >= left && col <= right } })))}
            partsRole="grid"
            activePart={`${LETTERS[s.toCol]}${s.toRow + 1}`}
            onStart={(at) => a.select({ ...cellAt(at.x, at.y), extend: at.shift })}
            onMove={(at) => { const cell = cellAt(at.x, at.y); if (cell.row !== s.toRow || cell.col !== s.toCol) a.select({ ...cell, extend: true }); }}
            onKey={(e) => {
              const by = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
              const command = e.mod && e.key.toLowerCase();
              if (by) a.move({ down: by[0]!, right: by[1]!, extend: e.shift });
              else if (command === "c") a.copy();
              else if (command === "v") a.paste();
              else if (command === "a") { a.select({ row: 0, col: 0, extend: false }); a.select({ row: 4, col: 3, extend: true }); }
              else return;
              return true;
            }}
          />
          <Stack direction="row" gap="xs" align="center"><Kbd>Shift</Kbd><Text size="xs" color="muted">+</Text><Kbd>arrows</Kbd><Text size="xs" color="muted">select, then copy or paste</Text></Stack>
        </Stack>
        <Stack gap="sm">
          <Text size="lg" mono weight="bold" role="status">{from === to ? from : `${from}:${to}`}</Text>
          <Stack gap="xs">
            <Ends start={<Text size="sm" color="muted">Sum</Text>} end={<Text size="sm" mono>{formatNumber(values.reduce((sum, value) => sum + value, 0), "en-GB")}</Text>} />
            <Ends start={<Text size="sm" color="muted">Count</Text>} end={<Text size="sm" mono>{String(values.length)}</Text>} />
          </Stack>
          <Text size="xs" color="muted">{s.note || "Tab-separated, like any sheet"}</Text>
          <Stack direction="row" gap="xs"><Action compact variant="outline" icon="copy" label="Copy all" onPress={() => a.copyAll()} /><Tool icon="arrow-counter-clockwise" label="Reset sheet" onPress={() => a.reset()} /></Stack>
        </Stack>
      </Stack>
    );
  },
});

function outline(x: number, y: number, width: number, height: number): Drawing[] {
  return [{ points: [x, y, x + width, y, x + width, y + height, x, y + height, x, y], stroke: 2, color: "accent" }];
}
