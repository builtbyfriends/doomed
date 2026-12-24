// A cabin with one Tab stop. Each seat is a part of the drawing, and the arrows go over the ones that are taken.
import { type Drawing, feature, Kbd, Pad, Stack, text, Text } from "doomed";
import { Ends } from "../../components/parts";

const [ROWS, LETTERS, FIRST] = [12, ["A", "B", "C", "D", "E", "F"], 10];
const TAKEN = new Set("10A 10B 11E 11F 12C 13A 13F 14D 14E 15B 15C 16E 17A 17D 18F 19C 19D 20B 20F 21A 21E".split(" "));
const kindOf = (col: number) => (col === 0 || col === 5 ? "Window" : col === 2 || col === 3 ? "Aisle" : "Middle");
const CELL = { width: 38, height: 32 };
const LEFT = 34;
const VIEW = { width: 288, height: 20 + ROWS * CELL.height };
const x = (col: number) => LEFT + col * CELL.width + (col > 2 ? 26 : 0);
const SEATS = Array.from({ length: ROWS }, (_, row) => LETTERS.map((letter, col) => ({ id: `${row + FIRST}${letter}`, row, col }))).flat();

export const Seats = feature("language-seats", {
  state: { seat: text("14C") },
  actions: {
    pick: { input: { seat: text() }, run: (s, { seat }) => { if (!TAKEN.has(seat)) s.seat = seat; } },
  },
  checks: { "a taken seat can't be chosen": (s) => !TAKEN.has(s.seat) },
  view: (s, a) => {
    const kind = kindOf(LETTERS.indexOf(s.seat.slice(-1)));
    const shapes: Drawing[] = [
      ...LETTERS.map((letter, i): Drawing => ({ x: x(i) + 17, y: 0, text: letter, size: "xs", align: "center", color: "muted" })),
      ...Array.from({ length: ROWS }, (_, i): Drawing[] => [
        { x: 12, y: 27 + i * CELL.height, text: String(i + FIRST), size: "xs", align: "center", color: "muted" },
        ...LETTERS.map((letter, j): Drawing => {
          const id = `${i + FIRST}${letter}`;
          const mine = s.seat === id;
          const taken = TAKEN.has(id);
          return { box: true, x: x(j), y: 21 + i * CELL.height, width: 34, height: 28, radius: 7, color: mine ? "accent" : taken ? "surfaceLow" : "control", border: mine ? "accent" : taken ? "border" : "control" };
        }),
      ]).flat(),
    ];
    return (
      <Stack gap="md">
        <Ends start={<Text size="xs" mono color="muted">AY 131</Text>} end={<Text size="xs" weight="medium">Helsinki → Singapore</Text>} />
        <Pad
          id="cabin"
          label="Seats"
          {...VIEW}
          shapes={shapes}
          parts={SEATS.map(({ id, row, col }) => ({ id, label: `${id}, ${kindOf(col)}`, x: x(col), y: 21 + row * CELL.height, width: 34, height: 28, disabled: TAKEN.has(id), a11y: { role: "option", selected: id === s.seat } }))}
          partsRole="listbox"
          activePart={s.seat}
          onPartPress={(seat) => a.pick({ seat })}
        />
        <Stack gap="xs" align="center">
          <Stack direction="row" gap="xs" align="center"><Text size="xl" serif role="status">{s.seat}</Text><Text size="sm" color="muted">{kind}</Text></Stack>
          <Stack direction="row" gap="xs" align="center"><Kbd>←</Kbd><Kbd>→</Kbd><Kbd>↑</Kbd><Kbd>↓</Kbd><Text size="xs" color="muted">then</Text><Kbd>Enter</Kbd></Stack>
        </Stack>
      </Stack>
    );
  },
});
