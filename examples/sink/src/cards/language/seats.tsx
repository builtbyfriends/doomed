// A cabin with one Tab stop. The arrows go over the seats that are taken.
import { type Drawing, feature, Kbd, number, Pad, Stack, text, Text } from "doomed";
import { Ends } from "../../components/parts";

const [ROWS, LETTERS, FIRST] = [12, ["A", "B", "C", "D", "E", "F"], 10];
const TAKEN = new Set("0:0 0:1 1:4 1:5 2:2 3:0 3:5 4:3 4:4 5:1 5:2 6:4 7:0 7:3 8:5 9:2 9:3 10:1 10:5 11:0 11:4".split(" "));
const kindOf = (col: number) => (col === 0 || col === 5 ? "Window" : col === 2 || col === 3 ? "Aisle" : "Middle");
const CELL = { width: 34, height: 28 };
const VIEW = { width: 244, height: 20 + ROWS * CELL.height };
const x = (col: number) => col * CELL.width + (col > 2 ? 36 : 0);
const colAt = (px: number) => LETTERS.findIndex((_, col) => px >= x(col) && px < x(col) + CELL.width);

export const Seats = feature("language-seats", {
  state: { row: number(4), col: number(2), seat: text("4:2") },
  actions: {
    move: {
      input: { down: number(), right: number() },
      run: (s, { down, right }) => {
        let [row, col] = [s.row, s.col];
        do [row, col] = [row + down, col + right];
        while (TAKEN.has(`${row}:${col}`));
        if (row >= 0 && row < ROWS && LETTERS[col]) Object.assign(s, { row, col });
      },
    },
    pick: { input: { row: number(), col: number() }, run: (s, { row, col }) => { if (row < 0 || row >= ROWS || !LETTERS[col] || TAKEN.has(`${row}:${col}`)) return; Object.assign(s, { row, col, seat: `${row}:${col}` }); } },
  },
  checks: { "a taken seat can't be chosen": (s) => !TAKEN.has(s.seat) },
  view: (s, a) => {
    const [row, col] = s.seat.split(":").map(Number) as [number, number];
    const shapes: Drawing[] = [
      ...LETTERS.map((letter, i): Drawing => ({ x: x(i) + 15, y: 0, text: letter, size: "xs", align: "center", color: "muted" })),
      ...Array.from({ length: ROWS }, (_, i): Drawing[] => [
        { x: 120, y: 24 + i * CELL.height, text: String(i + FIRST), size: "xs", align: "center", color: "muted" },
        ...LETTERS.map((_letter, j): Drawing => {
          const mine = s.seat === `${i}:${j}`;
          const taken = TAKEN.has(`${i}:${j}`);
          return { box: true, x: x(j), y: 21 + i * CELL.height, width: 30, height: 24, radius: 7, color: mine ? "accent" : taken ? "control" : "surface", border: s.row === i && s.col === j ? "text" : mine ? "accent" : taken ? "control" : "borderStrong", borderWidth: s.row === i && s.col === j ? 2 : 1 };
        }),
      ]).flat(),
    ];
    return (
      <Stack gap="md">
        <Ends start={<Text size="sm" weight="bold">AY 131</Text>} end={<Text size="xs" color="muted">Helsinki → Singapore</Text>} />
        <Pad
          id="cabin"
          label={`Seat ${s.row + FIRST}${LETTERS[s.col]}, ${kindOf(s.col)}`}
          {...VIEW}
          shapes={shapes}
          onEnd={(at) => a.pick({ row: Math.floor((at.y - 20) / CELL.height), col: colAt(at.x) })}
          onKey={(e) => {
            const by = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
            if (by) a.move({ down: by[0]!, right: by[1]! });
            else if (e.key === "Enter" || e.key === " ") a.pick({ row: s.row, col: s.col });
            else return;
            return true;
          }}
        />
        <Ends start={<Text size="sm" weight="medium" role="status">{`${row + FIRST}${LETTERS[col]} ${kindOf(col)}`}</Text>} end={<Stack direction="row" gap="xs" align="center"><Kbd>←</Kbd><Kbd>→</Kbd><Text size="xs" color="muted">then</Text><Kbd>Enter</Kbd></Stack>} />
      </Stack>
    );
  },
});
