// Genres as chips in a field that searches.
import { feature, flag, Input, list, number, Press, Stack, suggestKey, SuggestList, Surface, text, Text } from "doomed";
import { Cover } from "../../components/Cover";
import { Column, TwoLines } from "../../components/parts";
import { wrap } from "../../components/wrap";

const GENRES = ["Dream pop", "Post-rock", "Shoegaze", "Ambient", "Jazz fusion", "Krautrock", "Bossa nova", "Neo-soul", "Chamber pop", "Synthwave", "Folk"];
const find = (query: string) => GENRES.filter((name) => name.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 7);

export const PlaylistGenres = feature("collections-playlist-genres", {
  state: { picked: { ...list(text()), first: ["Dream pop", "Post-rock"] }, query: text(""), open: flag(false), at: number(0) },
  actions: {
    type: { input: { to: text() }, run: (s, { to }) => { s.query = to; s.open = true; s.at = 0; } },
    move: { input: { by: number() }, run: (s, { by }) => { s.at = s.open ? wrap(s.at, by, find(s.query).length) : 0; s.open = true; } },
    toggle: { input: { name: text() }, run: (s, { name }, { ui }) => { s.picked = s.picked.includes(name) ? s.picked.filter((other) => other !== name) : [...s.picked, name]; s.query = ""; ui.focus("Genres"); } },
    close: { run: (s) => { s.open = false; } },
  },
  view: (s, a) => {
    const found = find(s.query);
    return (
      <Column maxWidth={300}>
        <Stack direction="row" gap="sm" align="center"><Cover hue={265} size={36} /><TwoLines title="Night Bus Mix" detail={s.picked.length ? `About ${s.picked.length * 37 + 12} songs match` : "Add a genre to fill it"} /></Stack>
        <Text size="xs" weight="medium">Genres</Text>
        <Surface id="genre-field" radius="md" padding="xs" border="strong">
          <Stack gap="xs">
            {Array.from({ length: Math.ceil(s.picked.length / 2) }, (_, row) => (
              <Stack key={row} direction="row" gap="xs">
                {s.picked.slice(row * 2, row * 2 + 2).map((name) => <Press key={name} label={`Remove ${name}`} compact radius="full" motion="spatial" onPress={() => a.toggle({ name })}><Text size="xs">{`${name} ×`}</Text></Press>)}
              </Stack>
            ))}
            <Input
              id="genre-query"
              label="Genres"
              variant="plain"
              placeholder={s.picked.length ? "Add more" : "Add a genre"}
              value={s.query}
              onChange={(to) => a.type({ to })}
              onKey={(e) => {
                if (e.key === "Backspace" && !s.query && s.picked.length) return a.toggle({ name: s.picked.at(-1)! }), true;
                if (e.key === "ArrowDown" && !s.open) return a.move({ by: 1 }), true;
                return suggestKey(e, { open: s.open, count: found.length, move: (by) => a.move({ by }), pick: () => a.toggle({ name: found[s.at]! }), close: () => a.close() });
              }}
            />
          </Stack>
        </Surface>
        <SuggestList id="genres" label="Genres" anchor="genre-field" open={s.open} at={s.at} status={found.length ? undefined : "No genre by that name."} options={found.map((name) => ({ id: name, label: name, chosen: s.picked.includes(name) }))} onPick={(name) => a.toggle({ name })} onDismiss={() => a.close()} />
      </Column>
    );
  },
});
