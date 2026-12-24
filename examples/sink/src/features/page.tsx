// The page: all cards, and the tags that filter them.
import { Bento, choice, Choice, feature, Icon, list, Overlay, Press, Stack, Surface, Text, text } from "doomed";
import { Card } from "../components/Card";
import { tagsOf, tiles } from "../registry";

export const Page = feature("page", {
  state: {
    picked: list(text()),
    /** Whether a card needs one of the picked tags or all of them. */
    match: choice(["any", "all"]),
  },
  actions: {
    pick: {
      input: { tag: text() },
      run: (s, { tag }) => {
        s.picked = s.picked.includes(tag) ? s.picked.filter((other) => other !== tag) : [...s.picked, tag];
      },
    },
    setMatch: { input: { to: choice(["any", "all"]) }, run: (s, { to }) => { s.match = to; } },
    clear: { run: (s) => { s.picked = []; } },
  },
  view: (s, a) => {
    const shown = tiles.filter(({ id }) => {
      if (s.picked.length === 0) return true;
      const has = (tag: string) => tagsOf(id).includes(tag);
      return s.match === "all" ? s.picked.every(has) : s.picked.some(has);
    });
    return (
      <>
        <Bento label="Cards" minColumnWidth={288}>
          {shown.map((tile) => <Card key={tile.id} tile={tile} tags={tagsOf(tile.id)} picked={s.picked} onPick={(tag) => a.pick({ tag })} />)}
        </Bento>
        {shown.length === 0 && <Text size="lg" serif align="center" color="muted">No card uses all of those together.</Text>}
        <Overlay kind="toast" label="Filters" open={s.picked.length > 0}>
          <Surface palette="ink" radius="md" padding="sm" border="none" shadow="lg">
            <Stack gap="sm">
              <Stack
                direction="row"
                align="center"
                start={<Text size="sm" mono color="muted" role="status">{`${shown.length} ${shown.length === 1 ? "card" : "cards"}`}</Text>}
                end={<Press label="Clear filters" compact variant="solid" onPress={() => a.clear()} />}
              />
              <Stack direction="row" gap="xs">
                {s.picked.map((tag) => (
                  <Press key={tag} label={`Remove ${tag}`} compact variant="outline" onPress={() => a.pick({ tag })}>
                    <Stack direction="row" gap="xs" align="center"><Text size="xs" mono>{tag}</Text><Icon name="x" size={12} /></Stack>
                  </Press>
                ))}
              </Stack>
              {s.picked.length > 1 && (
                <Choice label="Match" value={s.match} options={[{ value: "any", label: "Any" }, { value: "all", label: "All" }]} onChange={(to) => a.setMatch({ to: to as "any" | "all" })} />
              )}
            </Stack>
          </Surface>
        </Overlay>
      </>
    );
  },
});
