// A command line that remembers what was typed.
import { Canvas, feature, Input, list, number, record, Stack, Text, text } from "doomed";
import { Ends, Panel } from "../../components/parts";

const SEEDED = ["git status", "pnpm test --filter core", "deploy --env preview"];
function respond(command: string): string {
  const name = command.split(/\s+/)[0]!;
  if (name === "git") return "On branch main. Nothing to commit.";
  if (name === "pnpm") return "✓ 312 tests passed in 4.1s";
  if (name === "deploy") return `Queued build #483 → ${command.includes("prod") ? "production" : "preview"}`;
  if (name === "help") return "Try git, pnpm, deploy or clear.";
  return `command not found: ${name}`;
}

export const CommandLine = feature("collections-command-recall", {
  state: {
    past: { ...list(text()), first: SEEDED },
    lines: { ...list(record({ id: number(), command: text(), output: text() })), first: [{ id: 0, command: SEEDED[2]!, output: respond(SEEDED[2]!) }] },
    draft: text(""),
    /** What was typed before the arrows went to older commands. */
    kept: text(""),
    /** How many commands back it is. */
    back: number(0),
  },
  actions: {
    type: { input: { to: text() }, run: (s, { to }) => { s.draft = to; s.back = 0; } },
    recall: {
      input: { by: number() },
      run: (s, { by }) => {
        if (s.back === 0) s.kept = s.draft;
        s.back = Math.max(0, Math.min(s.past.length, s.back + by));
        s.draft = s.back ? s.past.at(-s.back)! : s.kept;
      },
    },
    run: {
      run: (s) => {
        const command = s.draft.trim();
        if (!command) return;
        s.past.push(command);
        s.lines = command === "clear" ? [] : [...s.lines, { id: s.past.length, command, output: respond(command) }].slice(-3);
        s.draft = s.kept = "";
        s.back = 0;
      },
    },
  },
  view: (s, a) => (
    <Panel maxWidth={284} padding="md">
      <Stack gap="sm">
        <Ends start={<Canvas plain label="" width={44} height={10} shapes={[0, 1, 2].map((i) => ({ circle: true, x: 5 + i * 13, y: 5, radius: 3.5, color: "borderStrong" }))} />} end={<Text size="xs" mono color="muted">~/atlas</Text>} />
        {s.lines.map(({ id, command, output }) => <Stack key={id} gap="none"><Text size="xs" mono>{`› ${command}`}</Text><Text size="xs" mono color="muted">{output}</Text></Stack>)}
        <Stack direction="row" gap="xs" align="center">
          <Text size="sm" mono color="accent">›</Text>
          <Input
            id="command"
            label="Command"
            placeholder="Type a command"
            variant="plain"
            width="fill"
            value={s.draft}
            onChange={(to) => a.type({ to })}
            onSubmit={() => a.run()}
            onKey={(e) => {
              const by = { ArrowUp: 1, ArrowDown: -1 }[e.key];
              if (by) a.recall({ by });
              return Boolean(by);
            }}
          />
        </Stack>
        <Text size="xs" color="muted">↑ ↓ history   ⏎ run</Text>
      </Stack>
    </Panel>
  ),
});
