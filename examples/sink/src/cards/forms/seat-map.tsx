// A cabin to choose a seat in, with the pointer or the arrow keys.
import { choice, type Drawing, feature, type KeyEvent, number, Pad, Stack, text, Text } from "doomed";
import { Action, Ends } from "../../components/parts";

const ROWS = Array.from({ length: 14 }, (_, i) => i + 11);
const LETTERS = ["A", "B", "C", "D", "E", "F"];
const TAKEN = new Set("11A 11B 12C 12D 13B 13F 14A 14B 15E 16F 17C 17D 17E 18A 18F 19B 19F 20A 20C 21D 21E 22A 22F 23B 23C 24D 24E".split(" "));
const LEGROOM = [11, 16];
const CELL = { width: 43, height: 21, left: 26, aisle: 18 };
const VIEW = { width: CELL.left + ROWS.length * CELL.width, height: LETTERS.length * CELL.height + CELL.aisle };

const placeOf = (row: number, line: number) => ({ x: CELL.left + (row - 11) * CELL.width, y: line * CELL.height + (line > 2 ? CELL.aisle : 0) });
function seatInfo(id: string) {
  const row = Number(id.slice(0, -1));
  const letter = id.slice(-1);
  const kind = "AF".includes(letter) ? "Window" : "CD".includes(letter) ? "Aisle" : "Middle";
  const legroom = LEGROOM.includes(row);
  return { kind, legroom, price: legroom ? 46 : kind === "Middle" ? 18 : 24 };
}
const seatAt = (x: number, y: number) => {
  const row = 11 + Math.floor((x - CELL.left) / CELL.width);
  const top = y > 3 * CELL.height ? y - CELL.aisle : y;
  const letter = LETTERS[Math.floor(top / CELL.height)];
  return letter && ROWS.includes(row) ? `${row}${letter}` : "";
};

const draw = (seat: string): Drawing[] => [
  ...LETTERS.map((letter, line): Drawing => ({ x: 8, y: placeOf(11, line).y + 2, text: letter, size: "xs", color: "muted", align: "center" })),
  ...ROWS.map((row): Drawing => ({ x: placeOf(row, 0).x + 20, y: 3 * CELL.height + 1, text: String(row), size: "xs", color: "muted", align: "center" })),
  ...ROWS.flatMap((row) =>
    LETTERS.map((letter, line): Drawing => {
      const id = `${row}${letter}`;
      const taken = TAKEN.has(id);
      return { box: true, ...placeOf(row, line), width: CELL.width - 5, height: CELL.height - 4, radius: 5, color: id === seat ? "accent" : taken ? "control" : "surface", border: id === seat ? "accent" : taken ? "control" : LEGROOM.includes(row) ? "accent" : "borderStrong" };
    }),
  ),
];

export const SeatMap = feature("forms-seat-map", {
  state: { seat: text("16C"), held: text(""), phase: choice(["idle", "busy"]) },
  actions: {
    pick: {
      input: { seat: text() },
      run: (s, { seat }) => {
        if (!seat || TAKEN.has(seat)) return;
        s.seat = seat === s.seat ? "" : seat;
        s.held = "";
      },
    },
    /** To the next free seat in this direction. */
    move: {
      input: { rows: number(), lines: number() },
      run: (s, { rows, lines }) => {
        let row = s.seat ? Number(s.seat.slice(0, -1)) : 11 - rows;
        let line = s.seat ? LETTERS.indexOf(s.seat.slice(-1)) : 2;
        do [row, line] = [row + rows, line + lines];
        while (TAKEN.has(`${row}${LETTERS[line]}`));
        if (!ROWS.includes(row) || !LETTERS[line]) return;
        s.seat = `${row}${LETTERS[line]}`;
        s.held = "";
      },
    },
    hold: { run: (s) => { if (s.seat) s.phase = "busy"; } },
  },
  timers: { hold: { every: (s) => (s.phase === "busy" ? 900 : null), run: (s) => { s.phase = "idle"; s.held = s.seat; } } },
  checks: { "a taken seat can't be chosen": (s) => !TAKEN.has(s.seat) },
  view: (s, a) => {
    const info = s.seat ? seatInfo(s.seat) : undefined;
    const onKey = (e: KeyEvent) => {
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!step) return;
      a.move({ rows: step[0]!, lines: step[1]! });
      return true;
    };
    return (
      <Stack gap="sm">
        <Pad id="seats" label={s.seat ? `Seats, rows 11 to 24: ${s.seat}` : "Seats, rows 11 to 24"} {...VIEW} shapes={draw(s.seat)} onStart={({ x, y }) => a.pick({ seat: seatAt(x, y) })} onKey={onKey} />
        <Ends
          start={
            <Stack direction="row" gap="sm" align="center">
              <Text size="lg" serif>{s.seat || "—"}</Text>
              <Text size="sm" color="muted">{info ? `${info.kind}${info.legroom ? " · extra legroom" : ""}` : "Pick an open seat"}</Text>
            </Stack>
          }
          end={
            <Stack direction="row" gap="sm" align="center">
              <Text size="sm" weight="bold">{info ? `$${info.price}` : ""}</Text>
              <Action id="seat-hold" label="Hold seat" says={s.phase === "busy" ? "Holding" : s.held && s.held === s.seat ? "Seat held" : "Hold seat"} icon={s.phase === "busy" ? "circle-notch" : s.held && s.held === s.seat ? "check" : undefined} disabled={!s.seat} onPress={() => a.hold()} />
            </Stack>
          }
        />
      </Stack>
    );
  },
});
