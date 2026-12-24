// A search that waits until you stop typing, and then loads.
import { feature, flag, Input, number, Stack, suggestKey, SuggestList, Surface, text, Text } from "doomed";
import { Cover } from "../../components/Cover";
import { Column, Framed, TwoLines } from "../../components/parts";
import { wrap } from "../../components/wrap";

const CATALOG = ([
  ["The Quiet Engine", "Rhea Castellan", 2019, 210], ["Salt & Saffron", "Omar Haddad", 2021, 35], ["A Field Guide to Leaving", "Bea Lindgren", 2017, 150], ["The Clockmaker’s Garden", "Eamon Pryce", 2023, 95],
  ["Moth Season", "Ines Tal", 2020, 300], ["Lowland Psalms", "Kofi Mensah", 2015, 60], ["The Ninth Lantern", "Clara Whitlock", 2022, 15], ["Every River Ends", "Arjun Mehta", 2018, 190],
  ["Quarry Light", "Sunniva Berg", 2024, 120], ["The Understudy", "Paloma Reyes", 2016, 340], ["Small Gods of August", "Theo Nakashima", 2021, 50], ["The Weight of Feathers", "Mae Abernathy", 2014, 260],
  ["Station Eleven Minutes", "Joss Kerrigan", 2023, 230], ["House of Echoing Tiles", "Leila Farahani", 2019, 175], ["Glasswing", "Ronan Voss", 2020, 280], ["The Orchard Keeper’s Wife", "Hedda Strand", 2012, 80],
] as const).map(([title, author, year, hue]) => ({ title, author, year, hue }));
const search = (query: string) => CATALOG.filter(({ title, author }) => `${title} ${author}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 6);

export const BookSearch = feature("collections-book-search", {
  state: { query: text(""), found: text(""), loading: flag(false), open: flag(false), at: number(0), chosen: text("The Quiet Engine") },
  actions: {
    type: { input: { to: text() }, run: (s, { to }) => { s.query = to; s.loading = s.open = true; } },
    move: { input: { by: number() }, run: (s, { by }) => { s.at = wrap(s.at, by, search(s.found).length); } },
    choose: { input: { title: text() }, run: (s, { title }) => { s.chosen = s.query = title; s.open = s.loading = false; } },
    close: { run: (s) => { s.open = false; } },
  },
  // A timer starts again when its time changes, so the length of the text makes it wait for the last key.
  timers: { load: { every: (s) => (s.loading ? 600 + (s.query.length % 2) : null), run: (s) => { s.found = s.query; s.loading = false; s.at = 0; } } },
  view: (s, a) => {
    const books = search(s.found);
    const book = CATALOG.find(({ title }) => title === s.chosen)!;
    const status = s.loading ? "Searching…" : books.length ? `${books.length} ${books.length === 1 ? "book" : "books"}` : `No books match “${s.found}”.`;
    return (
      <Column maxWidth={272}>
        <Text size="sm" weight="medium">Find a book</Text>
        <Stack id="book-field">
          <Framed icon="magnifying-glass">
            <Input
              id="book-query"
              label="Find a book"
              variant="plain"
              width="fill"
              placeholder="Title or author"
              value={s.query}
              onChange={(to) => a.type({ to })}
              onKey={(e) => suggestKey(e, { open: s.open, count: books.length, move: (by) => a.move({ by }), pick: () => a.choose({ title: books[s.at]!.title }), close: () => a.close() })}
            />
          </Framed>
        </Stack>
        <SuggestList id="books" label="Books" anchor="book-field" open={s.open} at={s.at} status={status} options={books.map(({ title, author, hue }) => ({ id: title, label: title, detail: author, picture: <Cover hue={hue} size={22} /> }))} onPick={(title) => a.choose({ title })} onDismiss={() => a.close()} />
        <Surface color="surfaceHigh" border="none" padding="sm"><Stack direction="row" gap="sm" align="center"><Cover hue={book.hue} size={44} /><TwoLines title={book.title} detail={`${book.author} · ${book.year}`} /></Stack></Surface>
      </Column>
    );
  },
});
