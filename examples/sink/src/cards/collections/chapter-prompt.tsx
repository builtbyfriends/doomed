// A question with chapters in it. Each chapter is also a chip that can be removed.
import { feature, flag, IconButton, number, Press, Stack, suggestKey, SuggestList, Surface, text, Text, TextArea } from "doomed";
import { Column, Ends, Labeled } from "../../components/parts";
import { wrap } from "../../components/wrap";

const CHAPTERS = ["Barometer", "The Long Fog", "Hailstones", "Thaw", "Lightning Rods", "Clear Skies"];
const inText = (question: string) => CHAPTERS.filter((name) => question.includes(`@${name}`));
const typed = (question: string) => {
  const last = question.match(/@([^@]*)$/)?.[1];
  return last === undefined || inText(`@${last}`).length ? undefined : last;
};
const find = (question: string) => CHAPTERS.filter((name) => name.toLowerCase().includes((typed(question) ?? "").toLowerCase()));

export const ChapterPrompt = feature("collections-chapter-prompt", {
  state: { question: text("Compare @The Long Fog with @Thaw "), asked: text(""), at: number(0), closed: flag(false) },
  actions: {
    type: { input: { to: text() }, run: (s, { to }) => { s.question = to; s.at = 0; s.closed = false; } },
    move: { input: { by: number() }, run: (s, { by }) => { s.at = wrap(s.at, by, find(s.question).length); } },
    add: { input: { name: text() }, run: (s, { name }, { ui }) => { s.question = s.question.replace(/@[^@]*$/, `@${name} `); ui.focus("Question about the book"); } },
    remove: { input: { name: text() }, run: (s, { name }) => { s.question = s.question.replace(`@${name}`, "").replace(/ {2,}/g, " "); } },
    close: { run: (s) => { s.closed = true; } },
    ask: {
      run: (s) => {
        if (!s.question.trim()) return;
        const count = inText(s.question).length;
        s.asked = `Asked about ${count} ${count === 1 ? "chapter" : "chapters"}.`;
        s.question = "";
      },
    },
  },
  view: (s, a) => {
    const open = typed(s.question) !== undefined && !s.closed;
    const found = find(s.question);
    return (
      <Column maxWidth={272}>
        <Text size="xs" weight="medium">A Thousand Small Weathers</Text>
        <Surface padding="sm">
          <Stack gap="xs">
            <TextArea
              id="chapter-question"
              variant="plain"
              label="Question about the book"
              placeholder="Ask about a chapter"
              rows={2}
              value={s.question}
              onChange={(to) => a.type({ to })}
              onSubmit={() => a.ask()}
              onKey={(e) => suggestKey(e, { open, count: found.length, move: (by) => a.move({ by }), pick: () => a.add({ name: found[s.at]! }), close: () => a.close() })}
            />
            <Stack direction="row" gap="xs">
              {inText(s.question).slice(0, 2).map((name) => <Press key={name} label={`Remove ${name}`} compact color="accent" selected onPress={() => a.remove({ name })}><Labeled icon="bookmark-simple-fill" size="xs">{`${name} ×`}</Labeled></Press>)}
            </Stack>
            <Ends start={<Text size="xs" color="muted" role="status">{s.asked || "@ adds a chapter"}</Text>} end={<IconButton id="chapter-ask" icon="paper-plane-right-fill" label="Ask" variant="solid" color="accent" onPress={() => a.ask()} />} />
          </Stack>
        </Surface>
        <SuggestList id="chapters" label="Chapters" anchor="chapter-question" open={open} at={s.at} status={found.length ? undefined : "No chapter matches."} options={found.map((name) => ({ id: name, label: name }))} onPick={(name) => a.add({ name })} onDismiss={() => a.close()} />
      </Column>
    );
  },
});
