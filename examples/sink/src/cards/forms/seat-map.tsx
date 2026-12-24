// A cabin to choose a seat in. The arrows choose too, and the pointer shows a seat before the click.
import { Canvas, choice, type Drawing, feature, type KeyEvent, number, Pad, Stack, text, Text } from "doomed";
import { Action, Display } from "../../components/parts";

const ROWS = Array.from({ length: 14 }, (_, i) => i + 11);
const LETTERS = ["A", "B", "C", "D", "E", "F"];
const TAKEN = new Set("11A 11B 12C 12D 13B 13F 14A 14B 15E 16F 17C 17D 17E 18A 18F 19B 19F 20A 20C 21D 21E 22A 22F 23B 23C 24D 24E".split(" "));
const LEGROOM = [11, 16];
const CELL = { width: 25, height: 25, left: 62, top: 14, aisle: 20 };
const VIEW = { width: CELL.left + ROWS.length * CELL.width + 14, height: CELL.top * 2 + LETTERS.length * CELL.height + CELL.aisle - 4 };

const placeOf = (row: number, line: number) => ({ x: CELL.left + (row - 11) * CELL.width, y: CELL.top + line * CELL.height + (line > 2 ? CELL.aisle : 0) });
function seatInfo(id: string) {
  const row = Number(id.slice(0, -1));
  const letter = id.slice(-1);
  const kind = "AF".includes(letter) ? "Window" : "CD".includes(letter) ? "Aisle" : "Middle";
  const legroom = LEGROOM.includes(row);
  return { kind, legroom, price: legroom ? 46 : kind === "Middle" ? 18 : 24 };
}
const SEATS = ROWS.flatMap((row) => LETTERS.map((letter, line) => ({ id: `${row}${letter}`, ...placeOf(row, line) })));

/** The outline of the cabin, with the nose at the left. */
const CABIN = [
  ...Array.from({ length: 25 }, (_, i) => [72 - Math.sin((i / 24) * Math.PI) * 71, VIEW.height - 1 - ((1 - Math.cos((i / 24) * Math.PI)) / 2) * (VIEW.height - 2)]).flat(),
  VIEW.width - 13, 1, VIEW.width - 1, 13, VIEW.width - 1, VIEW.height - 13, VIEW.width - 13, VIEW.height - 1, 72, VIEW.height - 1,
];

const draw = (seat: string, hovered: string): Drawing[] => [
  { points: CABIN, stroke: 1.5, color: "border", fill: "surfaceHigh" },
  ...LETTERS.map((letter, line): Drawing => ({ x: CELL.left - 14, y: placeOf(11, line).y + 2, text: letter, size: "xs", mono: true, color: "muted", align: "center" })),
  ...ROWS.map((row): Drawing => ({ x: placeOf(row, 0).x + 10, y: CELL.top + 3 * CELL.height - 1, text: String(row), size: "xs", mono: true, color: "muted", align: "center" })),
  ...ROWS.flatMap((row) =>
    LETTERS.flatMap((letter, line): Drawing[] => {
      const id = `${row}${letter}`;
      const box = { box: true as const, ...placeOf(row, line), width: CELL.width - 4, height: CELL.height - 4, radius: 6 };
      if (id === seat) return [{ ...box, color: "accent" }];
      if (TAKEN.has(id)) return [{ ...box, color: "borderStrong", alpha: 0.7 }];
      const roomy = LEGROOM.includes(row);
      return [{ ...box, color: "surface", border: id === hovered ? "text" : roomy ? "accent" : "borderStrong", borderWidth: id === hovered ? 2 : 1 }, ...(roomy ? [{ ...box, color: "accent" as const, alpha: 0.14 }] : [])];
    }),
  ),
];

export const SeatMap = feature("forms-seat-map", {
  state: { seat: text("16C"), hovered: text(""), held: text(""), phase: choice(["idle", "busy"]) },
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
      input: { from: text(), rows: number(), lines: number() },
      run: (s, { from, rows, lines }) => {
        let row = Number(from.slice(0, -1));
        let line = LETTERS.indexOf(from.slice(-1));
        do[row, line] = [row + rows, line + lines];
        while (TAKEN.has(`${row}${LETTERS[line]}`));
        if (!ROWS.includes(row) || !LETTERS[line]) return;
        s.seat = `${row}${LETTERS[line]}`;
        s.held = "";
      },
    },
    hover: { input: { seat: text() }, run: (s, { seat }) => { s.hovered = seat; } },
    hold: { run: (s) => { if (s.seat) s.phase = "busy"; } },
  },
  timers: { hold: { every: (s) => (s.phase === "busy" ? 900 : null), run: (s) => { s.phase = "idle"; s.held = s.seat; } } },
  checks: { "a taken seat can't be chosen": (s) => !TAKEN.has(s.seat) },
  view: (s, a) => {
    const shown = s.hovered || s.seat;
    const info = shown ? seatInfo(shown) : undefined;
    const onKey = (e: KeyEvent, from = s.seat) => {
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!step || !from) return;
      a.move({ from, rows: step[0]!, lines: step[1]! });
      return true;
    };
    return (
      <Stack align="center"><Stack direction="row" gap="lg" align="center">
        <Pad
          id="seats"
          label={s.seat ? `Seats, rows 11 to 24: ${s.seat}` : "Seats, rows 11 to 24"}
          {...VIEW}
          shapes={draw(s.seat, s.hovered)}
          parts={SEATS.map(({ id, x, y }) => ({ id, label: `${id}, ${seatInfo(id).kind}, $${seatInfo(id).price}`, x, y, width: CELL.width - 4, height: CELL.height - 4, disabled: TAKEN.has(id), a11y: { role: "radio", checked: id === s.seat } }))}
          partsRole="radiogroup"
          activePart={s.seat}
          onPartPress={(seat) => a.pick({ seat })}
          onHover={(at) => { const seat = at?.part ?? ""; if (seat !== s.hovered) a.hover({ seat }); }}
          onKey={onKey}
        />
        <Stack gap="sm">
          <Stack gap="none">
            <Display size="xl">{shown || "—"}</Display>
            <Text size="sm" color="muted">{info ? `${info.kind}${info.legroom ? " · extra legroom" : ""}` : "Pick an open seat"}</Text>
            <Text size="sm" weight="medium">{info ? `$${info.price}` : " "}</Text>
          </Stack>
          <Action id="seat-hold" wide label="Hold seat" says={s.phase === "busy" ? "Holding" : s.held && s.held === s.seat ? "Seat held" : "Hold seat"} icon={s.phase === "busy" ? "circle-notch" : s.held && s.held === s.seat ? "check" : undefined} disabled={!s.seat} onPress={() => a.hold()} />
          {/* Keeps the width, so that the map stays in place under the pointer. */}
          <Canvas plain label="" width={150} height={1} shapes={[]} />
        </Stack>
      </Stack></Stack>
    );
  },
});
