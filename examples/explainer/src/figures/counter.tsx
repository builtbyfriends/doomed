import { Choice, choice, feature, number, Press, Stack, Surface, Text } from "doomed";
import { Code } from "../components/code";

const FILE = "src/counter.tsx";
const CODE = `export const Counter = feature("counter", {
  state: { count: number(3) },
  actions: {
    increment: { run: (s) => { s.count++; } },
  },
  view: (s, a) => (
    <Press
      label={\`Count: \${s.count}\`}
      onPress={() => a.increment()}
    />
  ),
});`;

const READERS = ["A person", "An agent", "A screen reader"] as const;

/** The counter from the text, with the lines that ran last. */
export const Counter = feature("counter", {
  state: { count: number(3), presses: number(0), reader: choice(READERS) },
  actions: {
    increment: {
      run: (s) => {
        s.count++;
        s.presses++;
      },
    },
    read: {
      input: { reader: choice(READERS) },
      run: (s, { reader }) => {
        s.reader = reader;
      },
    },
  },
  view: (s, a) => (
    <Stack gap="md">
      <Code file={FILE} code={CODE} lit={s.presses ? [3, 7] : []} />
      <Surface label="The counter, running" color="surfaceLow">
        <Stack direction="row" gap="md" align="center">
          <Press label={`Count: ${s.count}`} color="accent" onPress={() => a.increment()} />
          <Text size="sm" color="muted">
            {s.presses ? `increment changed count from ${s.count - 1} to ${s.count}. Then the view ran again.` : "Press it. It's the feature above."}
          </Text>
        </Stack>
      </Surface>
    </Stack>
  ),
});

const shownTo = (reader: string, count: number) =>
  reader === "An agent"
    ? ["$ doomed map", `- Button **Count: ${count}**`, `- **counter**: \`count=${count}\``, "- `counter.increment()`"]
    : [`Count: ${count}, button`];

/** The same button for each of its readers. */
export const Readers = feature("readers", {
  uses: { Counter },
  state: {},
  actions: {},
  view: (_state, _actions, _db, { Counter: { state, actions } }) => (
    <Surface label="Who reads it" color="surfaceLow">
      <Choice label="Reader" value={state.reader} options={READERS} onChange={(reader) => actions.read({ reader: reader as (typeof READERS)[number] })} />
      <Surface padding="md">
        {state.reader === "A person" ? (
          <Press label={`Count: ${state.count}`} onPress={() => actions.increment()} />
        ) : (
          <Stack gap="none">
            {shownTo(state.reader, state.count).map((text) => (
              <Text key={text} mono size="sm">
                {text}
              </Text>
            ))}
          </Stack>
        )}
      </Surface>
    </Surface>
  ),
});
