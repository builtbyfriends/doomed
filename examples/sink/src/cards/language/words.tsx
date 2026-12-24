// Words that go between two lists, and the focus goes with them.
import { feature, Kbd, list, Press, Stack, Surface, Text, text } from "doomed";
import { Ends, TwoLines } from "../../components/parts";

const WORDS: Record<string, string> = { Obrigado: "Portuguese", Kiitos: "Finnish", Gracias: "Spanish", Grazie: "Italian", Takk: "Norwegian" };

export const Words = feature("language-words", {
  state: { known: { ...list(text()), first: ["Gracias", "Grazie"] } },
  actions: { move: { input: { word: text() }, run: (s, { word }, { ui }) => { s.known = s.known.includes(word) ? s.known.filter((other) => other !== word) : [...s.known, word]; ui.focus(word); } } },
  view: (s, a) => {
    const column = (title: string, words: string[]) => (
      <Surface width="fill" padding="sm" border="none" shadow="sm" label={title}>
        <Stack gap="none">
          <Ends start={<Text size="xs" color="muted">{title}</Text>} end={<Text size="xs" color="muted">{String(words.length)}</Text>} />
          {words.map((word) => <Press key={word} label={word} compact variant="ghost" width="fill" onPress={() => a.move({ word })}><TwoLines title={word} detail={WORDS[word]!} /></Press>)}
        </Stack>
      </Surface>
    );
    const all = Object.keys(WORDS);
    return (
      <Stack gap="sm">
        <Stack direction="row" gap="sm" align="start">
          {column("Learning", all.filter((word) => !s.known.includes(word)))}
          {column("Known", all.filter((word) => s.known.includes(word)))}
        </Stack>
        <Stack align="center"><Stack direction="row" gap="xs" align="center"><Kbd>Enter</Kbd><Text size="xs" color="muted">moves a word, focus follows</Text></Stack></Stack>
      </Stack>
    );
  },
});
