// A note with a limit, and sentences to add with one press.
import { feature, Stack, Text, text, TextArea } from "doomed";
import { Action, Column, Ends } from "../../components/parts";

const LIMIT = 200;
const QUICK = ["Late check-in", "Quiet room", "Extra pillows"];

export const Requests = feature("forms-requests", {
  state: { note: text("Arriving on the 23:40 train from Milan.") },
  actions: {
    type: { input: { to: text() }, run: (s, { to }) => { s.note = to.slice(0, LIMIT); } },
    add: { input: { sentence: text() }, run: (s, { sentence }) => { s.note = `${s.note.trim()} ${sentence}.`.trim().slice(0, LIMIT); } },
  },
  checks: { "the note isn't too long": (s) => s.note.length <= LIMIT },
  view: (s, a) => (
    <Column maxWidth={310}>
      <Ends start={<Text size="sm" weight="medium">Special requests</Text>} end={<Text size="xs" mono color={s.note.length >= 180 ? "danger" : "muted"}>{`${s.note.length}/${LIMIT}`}</Text>} />
      <TextArea label="Special requests" rows={2} placeholder="Anything that helps the hotel prepare" value={s.note} onChange={(to) => a.type({ to })} />
      <Stack direction="row" gap="xs">
        {QUICK.map((sentence) => {
          const added = s.note.includes(sentence);
          return <Action key={sentence} compact variant="outline" pill icon={added ? "check" : "plus"} label={sentence} disabled={added} onPress={() => a.add({ sentence })} />;
        })}
      </Stack>
    </Column>
  ),
});
