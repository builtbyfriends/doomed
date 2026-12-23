import { app, Canvas, feature, Input, number, optional, Press, Stack, text, Text } from "doomed";

const ROWS = Array.from({ length: 5_000 }, (_, id) => ({
  id,
  name: `Item ${id}`,
  detail: `Category ${id % 12}, shelf ${(id * 7) % 90}`,
  price: `$${((id * 37) % 90) + 1}`,
}));

/** For `bun bench:fps`: a heading of only sevens shows moving squares, and each seven doubles how many. */
const squareCount = (echo: string) => (/^7+$/.test(echo) ? 125 * 2 ** echo.length : 0);
const COLORS = ["accent", "text", "muted"] as const;
const squares = (count: number, step: number) =>
  Array.from({ length: count }, (_, i) => {
    // The line around it is 2 wide, so it is 12 by 12.
    const [x, y] = [((i * 37 + step * (1 + (i % 5))) % 840) + 1, ((i * 59 + step * (1 + (i % 3))) % 488) + 1];
    const color = COLORS[i % 3]!;
    return { points: [x, y, x + 10, y, x + 10, y + 10, x, y + 10, x, y], color, fill: color };
  });

const Row = ({ row, selected, onPick }: { row: (typeof ROWS)[number]; selected: boolean; onPick(): void }) => (
  <Stack direction="row">
    <Text>{row.name}</Text>
    <Text color="muted">{row.detail}</Text>
    <Text>{row.price}</Text>
    <Press label={`Pick ${row.id}`} selected={selected} onPress={onPick} />
  </Stack>
);

const Bench = feature("bench", {
  state: { echo: text(), query: text(), picked: optional(number()), step: number() },
  actions: {
    type: { input: { echo: text() }, run: (s, { echo }) => { s.echo = echo; } },
    filter: { input: { query: text() }, run: (s, { query }) => { s.query = query; } },
    pick: { input: { id: number() }, run: (s, { id }) => { s.picked = id; } },
  },
  timers: {
    // Doomed has no action for each frame. A timer is up to 1 ms late, so with 8 it would miss some of a display's 120.
    move: { every: (s) => (squareCount(s.echo) > 0 ? 7 : null), run: (s) => { s.step++; } },
  },
  view: (s, a) => {
    const count = squareCount(s.echo);
    const rows = ROWS.filter(({ name }) => name.includes(s.query));
    return (
      <Stack>
        <Text size="xl" role="heading">{s.echo || "Bench"}</Text>
        <Stack direction="row">
          <Input label="Echo" value={s.echo} onChange={(echo) => a.type({ echo })} />
          <Input label="Filter" value={s.query} onChange={(query) => a.filter({ query })} />
        </Stack>
        <Text>{`${count || rows.length} ${count ? "squares" : "rows"}`}</Text>
        {count > 0 ? <Canvas label="Squares" width={852} height={500} shapes={squares(count, s.step)} /> : rows.map((row) => <Row key={row.id} row={row} selected={row.id === s.picked} onPick={() => a.pick({ id: row.id })} />)}
      </Stack>
    );
  },
});

export default app({ title: "Bench", features: [Bench], view: () => <Bench /> });
