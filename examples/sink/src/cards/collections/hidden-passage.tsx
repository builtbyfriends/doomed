// A passage that a search can open.
import { feature, flag, Input, Stack, Text, text } from "doomed";
import { Action, Column } from "../../components/parts";

const PASSAGE = "Under the logbook she found a brass key, cold as river stone, and a second ledger in her mother’s hand.";

export const HiddenPassage = feature("collections-hidden-passage", {
  state: { shown: flag(false), found: flag(false), query: text("") },
  actions: {
    toggle: { run: (s) => { s.shown = !s.shown; s.found = false; } },
    search: { input: { to: text() }, run: (s, { to }) => { s.query = to; if (to.trim().length > 2 && PASSAGE.toLowerCase().includes(to.trim().toLowerCase())) s.shown = s.found = true; } },
  },
  view: (s, a) => (
    <Column maxWidth={300} gap="xs">
      <Text size="xs" color="muted">Chapter 7 · The Lamplighter’s Ledger</Text>
      <Text size="sm" serif>Every evening Maren climbed the ninety steps and lit the lamp by hand.</Text>
      {s.shown && <Stack motion="spatial"><Text size="sm" serif color={s.found ? "accent" : "text"}>{PASSAGE}</Text></Stack>}
      <Stack direction="row" gap="xs" align="center">
        <Action compact variant="outline" id="passage-toggle" label={s.shown ? "Hide passage" : "Show passage"} onPress={() => a.toggle()} />
        <Input label="Find in the chapter" placeholder="Find “brass key”" width="fill" value={s.query} onChange={(to) => a.search({ to })} />
      </Stack>
      {s.found && <Text size="xs" color="muted" role="status">Opened by the search.</Text>}
    </Column>
  ),
});
