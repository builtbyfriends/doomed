// A note with undo and redo. Fast typing is one step.
import { Canvas, feature, Icon, Kbd, list, number, Press, Stack, Text, text, TextArea } from "doomed";
import { Panel } from "../../components/parts";

const SEED = ["", "Water the ferns", "Water the ferns, return the library books", "Water the ferns, return the library books, buy oat milk"];
const LIMIT = 12;
/** Changes within this time, in ms, are one step. */
const JOIN = 800;

export const NoteHistory = feature("studio-notes", {
  state: { texts: { ...list(text()), first: SEED }, at: number(SEED.length - 1), typedAt: number(0) },
  actions: {
    type: {
      input: { to: text() },
      run: (s, { to }, { now }) => {
        const joins = s.typedAt > 0 && now - s.typedAt < JOIN;
        s.typedAt = now;
        s.texts = s.texts.slice(0, s.at + (joins ? 0 : 1));
        s.texts.push(to);
        if (s.texts.length > LIMIT + 1) s.texts.shift();
        s.at = s.texts.length - 1;
      },
    },
    undo: { run: (s) => { s.at = Math.max(0, s.at - 1); s.typedAt = 0; } },
    redo: { run: (s) => { s.at = Math.min(s.texts.length - 1, s.at + 1); s.typedAt = 0; } },
  },
  checks: { "the step exists": (s) => s.at >= 0 && s.at < s.texts.length },
  view: (s, a) => {
    const back = s.at;
    const ahead = s.texts.length - 1 - s.at;
    return (
      <Panel maxWidth={300}>
        <Stack
          gap="xs"
          onKey={(e) => {
            if (!e.mod || e.key.toLowerCase() !== "z") return;
            if (e.shift) a.redo();
            else a.undo();
            return true;
          }}
        >
          <Stack direction="row" align="center" start={<Text size="sm" weight="medium">Before Saturday</Text>} end={<Stack direction="row" gap="xs"><Kbd>⌘</Kbd><Kbd>Z</Kbd></Stack>} />
          <TextArea variant="plain" label="Note" rows={3} value={s.texts[s.at]!} onChange={(to) => a.type({ to })} />
          <Stack
            direction="row"
            align="center"
            start={
              <Stack direction="row" gap="xs" align="center">
                <Press id="note-undo" label={`Undo, ${back} ${back === 1 ? "step" : "steps"}`} compact variant="outline" disabled={!back} onPress={() => a.undo()}>
                  <Stack direction="row" gap="xs" align="center"><Icon name="arrow-u-up-left" /><Text size="xs" mono>{String(back)}</Text></Stack>
                </Press>
                <Press id="note-redo" label={`Redo, ${ahead} ${ahead === 1 ? "step" : "steps"}`} compact variant="outline" disabled={!ahead} onPress={() => a.redo()}>
                  <Stack direction="row" gap="xs" align="center"><Icon name="arrow-u-up-right" /><Text size="xs" mono>{String(ahead)}</Text></Stack>
                </Press>
              </Stack>
            }
            end={
              <Canvas
                plain
                label={`Step ${back + 1} of ${s.texts.length}`}
                width={s.texts.length * 8}
                height={8}
                shapes={s.texts.map((_, i) => ({ circle: true, x: i * 8 + 4, y: 4, radius: i === back ? 3.5 : 2, color: i === back ? "accent" : i < back ? "muted" : "borderStrong" }))}
              />
            }
          />
        </Stack>
      </Panel>
    );
  },
});
