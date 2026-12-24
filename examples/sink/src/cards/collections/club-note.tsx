// Type @ in the note to mention a reader.
import { Avatar, feature, flag, number, suggestKey, SuggestList, text, Text, TextArea } from "doomed";
import { Column, Ends } from "../../components/parts";
import { wrap } from "../../components/wrap";

const READERS = ["Priya Raman", "Oskar Lind", "Hana Mori", "Leo Brandt", "Ama Owusu"];
/** What comes after the last @, while it can still be a name. */
const typed = (note: string) => note.match(/@(\w*)$/)?.[1];
const find = (note: string) => READERS.filter((name) => name.toLowerCase().includes((typed(note) ?? "").toLowerCase()));

export const ClubNote = feature("collections-club-note", {
  state: { note: text("Finished the lighthouse chapter. "), at: number(0), closed: flag(false) },
  actions: {
    type: { input: { to: text() }, run: (s, { to }) => { s.note = to; s.at = 0; s.closed = false; } },
    move: { input: { by: number() }, run: (s, { by }) => { s.at = wrap(s.at, by, find(s.note).length); } },
    mention: { input: { name: text() }, run: (s, { name }, { ui }) => { s.note = s.note.replace(/@\w*$/, `@${name} `); s.at = 0; ui.focus("Tuesday book club"); } },
    close: { run: (s) => { s.closed = true; } },
  },
  view: (s, a) => {
    const open = typed(s.note) !== undefined && !s.closed;
    const found = find(s.note);
    return (
      <Column maxWidth={272}>
        <Ends start={<Text size="xs" weight="medium">Tuesday book club</Text>} end={<Text size="xs" color="muted">The Salt Archive · ch. 9</Text>} />
        <TextArea
          id="club-note"
          label="Tuesday book club"
          placeholder="Type @ to mention a reader"
          rows={3}
          value={s.note}
          onChange={(to) => a.type({ to })}
          onKey={(e) => suggestKey(e, { open, count: found.length, move: (by) => a.move({ by }), pick: () => a.mention({ name: found[s.at]! }), close: () => a.close() })}
        />
        <Text size="xs" color="muted">Type @ to mention · 5 readers</Text>
        <SuggestList id="club-readers" label="Readers" anchor="club-note" open={open} at={s.at} status={found.length ? undefined : "No reader by that name."} options={found.map((name) => ({ id: name, label: name, picture: <Avatar color="control" name={name} size={22} /> }))} onPick={(name) => a.mention({ name })} onDismiss={() => a.close()} />
      </Column>
    );
  },
});
