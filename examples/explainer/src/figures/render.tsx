import type { Drawing } from "doomed";
import { card, line, title, VERSION, words } from "../components/drawings";
import { flash, type ShapeName, shape, swap } from "../components/motion";
import { Scene } from "../components/scene";

const ROWS = [70, 220, 370] as const;
const SHAPES: ShapeName[] = ["square", "triangle", "diamond"];
/** The row that each move changes, and what it changes to. */
const CHANGES: { row: number; to: ShapeName }[] = [
  { row: 1, to: "star" },
  { row: 2, to: "square" },
];

function render(move: number, t: number): Drawing[] {
  const at = (row: number, x: number, y: number, size: number, start: number): Drawing[] => {
    const change = CHANGES.findIndex((one) => one.row === row);
    if (move < change) return shape(SHAPES[row]!, x, y, size);
    return swap(move === change ? t : 9e3, start, SHAPES[row]!, CHANGES[change]?.to ?? SHAPES[row]!, x, y, size);
  };
  const ran = CHANGES[move]?.row;
  return [
    title(220, 2, "Feature"),
    ...card(220, 52, 220, 56, { ran: ran === undefined ? 0 : flash(t, 350) }),
    ...ROWS.flatMap((_, row) => at(row, 160 + row * 60, 52, 15, 50)),
    line([220, 80, 220, 100, ROWS[0], 100, ROWS[0], 122], "border"),
    line([220, 80, 220, 122], "border"),
    line([220, 100, ROWS[2], 100, ROWS[2], 122], "border"),
    ...ROWS.flatMap((x, row) => [...card(x, 148, 116, 52, { ran: ran === row ? flash(t, 850) : 0 }), words(x, 139, `Row ${row + 1}`, { align: "center", mono: true })]),
    title(220, 196, "Window"),
    { box: true, x: 100, y: 216, width: 240, height: 138, radius: 4, color: "surface", border: VERSION[1]!, borderWidth: 1.5 },
    { box: true, x: 100, y: 216, width: 240, height: 18, radius: 4, color: VERSION[1]! },
    ...ROWS.flatMap((_, row): Drawing[] => {
      const y = 256 + row * 38;
      return [
        ...at(row, 124, y, 12, 1600),
        { box: true, x: 148, y: y - 4, width: 120 - row * 22, height: 8, radius: 2, color: "borderStrong" },
        // Only this part of the window is drawn again.
        ...(ran === row ? [{ box: true as const, x: 104, y: y - 17, width: 232, height: 34, radius: 2, color: 0x7c5cff, alpha: flash(t, 1400) }] : []),
      ];
    }),
  ];
}

export const Rendering = () => (
  <Scene
    id="rendering"
    label="Only what changed runs and draws"
    height={362}
    moves={[
      { button: "Change row 2", time: 2000 },
      { button: "Change row 3", time: 2000 },
    ]}
    draw={render}
  />
);
