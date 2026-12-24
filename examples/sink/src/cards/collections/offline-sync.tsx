// Checkboxes in a tree. A folder is mixed when only a part of it is checked.
import { feature, Icon, list, Press, Stack, Surface, Text, text } from "doomed";
import { Column, Ends, Mark } from "../../components/parts";

const LISTS = [
  { id: "road", label: "Road trip", songs: [{ id: "road/1", label: "Coastline Drive", mb: 9.4 }, { id: "road/2", label: "Mile Marker", mb: 7.1 }, { id: "road/3", label: "Two-Lane Blacktop", mb: 11.6 }] },
  { id: "focus", label: "Deep focus", songs: [{ id: "focus/1", label: "Grid Lines", mb: 14.3 }, { id: "focus/2", label: "Low Hum", mb: 12.5 }, { id: "focus/3", label: "Afterimage", mb: 10.9 }] },
];
const SONGS = LISTS.flatMap(({ songs }) => songs);

export const OfflineSync = feature("collections-offline-sync", {
  state: { checked: { ...list(text()), first: ["road/1", "road/3", "focus/1", "focus/2", "focus/3"] }, open: { ...list(text()), first: ["road"] } },
  actions: {
    /** A song, or everything in a list. */
    check: {
      input: { id: text() },
      run: (s, { id }) => {
        const ids = LISTS.find((other) => other.id === id)?.songs.map((song) => song.id) ?? [id];
        const all = ids.every((song) => s.checked.includes(song));
        s.checked = [...s.checked.filter((song) => !ids.includes(song)), ...(all ? [] : ids)];
      },
    },
    toggle: { input: { id: text() }, run: (s, { id }) => { s.open = s.open.includes(id) ? s.open.filter((other) => other !== id) : [...s.open, id]; } },
  },
  view: (s, a) => {
    const line = (id: string, label: string, detail: string, on: boolean | "mixed") => (
      <Press id={`keep-${id}`} label={label} variant="ghost" compact width="fill" a11y={{ role: "checkbox", checked: on === true }} onPress={() => a.check({ id })}>
        <Ends start={<Stack direction="row" gap="xs" align="center"><Mark on={on} /><Text size="sm">{label}</Text></Stack>} end={<Text size="xs" color="muted">{detail}</Text>} />
      </Press>
    );
    return (
      <Column maxWidth={270}>
        <Ends start={<Text size="sm" weight="bold">Keep offline</Text>} end={<Text size="xs" mono role="status">{`${SONGS.reduce((sum, { id, mb }) => sum + (s.checked.includes(id) ? mb : 0), 0).toFixed(1)} MB`}</Text>} />
        <Surface padding="xs" border="none" shadow="md">
          <Stack gap="none">
            {LISTS.map(({ id, label, songs }) => {
              const count = songs.filter((song) => s.checked.includes(song.id)).length;
              const open = s.open.includes(id);
              return (
                <Stack key={id} gap="none">
                  <Stack direction="row" gap="none" align="center">
                    <Press label={`${open ? "Collapse" : "Expand"} ${label}`} variant="ghost" compact a11y={{ expanded: open }} onPress={() => a.toggle({ id })}><Icon name={open ? "caret-down" : "caret-right"} size={16} color="muted" /></Press>
                    {line(id, label, `${songs.length} songs`, count === songs.length || (count > 0 && "mixed"))}
                  </Stack>
                  {open && <Stack indent="md" gap="none">{songs.map((song) => <Stack key={song.id}>{line(song.id, song.label, `${song.mb.toFixed(1)} MB`, s.checked.includes(song.id))}</Stack>)}</Stack>}
                </Stack>
              );
            })}
          </Stack>
        </Surface>
      </Column>
    );
  },
});
