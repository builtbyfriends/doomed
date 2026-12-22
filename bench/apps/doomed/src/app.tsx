import { app, feature, Input, number, optional, Press, Stack, text, Text } from "doomed";

const ROWS = Array.from({ length: 5_000 }, (_, id) => ({
  id,
  name: `Item ${id}`,
  detail: `Category ${id % 12}, shelf ${(id * 7) % 90}`,
  price: `$${((id * 37) % 90) + 1}`,
}));

const Row = ({ row, selected, onPick }: { row: (typeof ROWS)[number]; selected: boolean; onPick(): void }) => (
  <Stack direction="row">
    <Text>{row.name}</Text>
    <Text color="muted">{row.detail}</Text>
    <Text>{row.price}</Text>
    <Press label={`Pick ${row.id}`} selected={selected} onPress={onPick} />
  </Stack>
);

const Bench = feature("bench", {
  state: { echo: text(), query: text(), picked: optional(number()) },
  actions: {
    type: { input: { echo: text() }, run: (s, { echo }) => { s.echo = echo; } },
    filter: { input: { query: text() }, run: (s, { query }) => { s.query = query; } },
    pick: { input: { id: number() }, run: (s, { id }) => { s.picked = id; } },
  },
  view: (s, a) => {
    const rows = ROWS.filter(({ name }) => name.includes(s.query));
    return (
      <Stack>
        <Text size="xl" role="heading">{s.echo || "Bench"}</Text>
        <Stack direction="row">
          <Input label="Echo" value={s.echo} onChange={(echo) => a.type({ echo })} />
          <Input label="Filter" value={s.query} onChange={(query) => a.filter({ query })} />
        </Stack>
        <Text>{`${rows.length} rows`}</Text>
        {rows.map((row) => <Row key={row.id} row={row} selected={row.id === s.picked} onPick={() => a.pick({ id: row.id })} />)}
      </Stack>
    );
  },
});

export default app({ title: "Bench", features: [Bench], view: () => <Bench /> });
