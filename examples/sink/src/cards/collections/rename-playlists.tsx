// Names that turn into text fields.
import { feature, IconButton, Input, map, Press, Stack, Surface, Text, text } from "doomed";
import { Cover } from "../../components/Cover";
import { Column, Ends } from "../../components/parts";

const LISTS = [["morning", 24, 50], ["commute", 61, 190], ["rainy", 18, 230], ["kitchen", 33, 10]] as const;
const NAMES: Record<string, string> = { morning: "Morning pages", commute: "Commute (long)", rainy: "Rainy Sunday", kitchen: "Kitchen dancing" };

export const RenamePlaylists = feature("collections-rename", {
  state: { names: { ...map(text()), first: NAMES }, editing: text(""), draft: text("") },
  actions: {
    start: { input: { id: text() }, run: (s, { id }, { ui }) => { s.editing = id; s.draft = s.names[id]!; ui.focus("New name"); } },
    type: { input: { to: text() }, run: (s, { to }) => { s.draft = to; } },
    save: { run: (s, _, { ui }) => { if (!s.draft.trim()) return; s.names[s.editing] = s.draft.trim(); ui.focus(s.draft.trim()); s.editing = ""; } },
    cancel: { run: (s, _, { ui }) => { ui.focus(s.names[s.editing]!); s.editing = ""; } },
  },
  view: (s, a) => (
    <Column maxWidth={272}>
      <Surface padding="sm" border="none" shadow="md">
        <Stack gap="xs">
          {LISTS.map(([id, count, hue]) => (
            <Stack key={id} direction="row" gap="sm" align="center">
              <Cover hue={hue} size={30} />
              {s.editing === id ? (
                <Input label="New name" width="fill" value={s.draft} onChange={(to) => a.type({ to })} onSubmit={() => a.save()} onKey={(e) => { if (e.key !== "Escape") return; a.cancel(); return true; }} />
              ) : (
                <Press label={s.names[id]!} variant="ghost" compact width="fill" onKey={(e) => { if (e.key !== "F2") return; a.start({ id }); return true; }} onPress={() => a.start({ id })}>
                  <Ends start={<Text size="sm" weight="medium">{s.names[id]!}</Text>} end={<Text size="xs" color="muted">{String(count)}</Text>} />
                </Press>
              )}
              <IconButton icon="pencil-simple" label={`Rename ${s.names[id]}`} onPress={() => a.start({ id })} />
            </Stack>
          ))}
        </Stack>
      </Surface>
      <Text size="xs" color="muted">Click, Enter or F2 to rename</Text>
    </Column>
  ),
});
