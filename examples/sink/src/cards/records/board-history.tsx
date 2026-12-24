// Every change of a card is in a list, and a click goes back to it.
import { choice, feature, flag, IconButton, Kbd, list, number, optional, Press, record, Scroll, SegmentedControl, Stack, Surface, Switch, text, Text, type KeyEvent } from "doomed";
import { Action, Ends, Labeled, Panel } from "../../components/parts";

const COLUMNS = ["To do", "Doing", "Done"] as const;
const PRIORITIES = ["Low", "Medium", "High"] as const;
const OTHERS = { "To do": "Empty states", Doing: "Keyboard map", Done: "Dark mode" };
const START = { status: "Doing", priority: "Medium", blocked: false, says: "Opened the card", agent: false };
const step = record({ status: text(), priority: text(), blocked: flag(), says: text(), agent: flag() });
type Step = typeof START;
const change = (s: { steps: Step[]; at: number; staged: number | null }, to: Partial<Step> & { says: string }) => {
  const now = s.steps[s.at]!;
  s.steps = [...s.steps.slice(0, s.at + 1), { ...now, agent: false, ...to }];
  s.at++;
};

export const BoardHistory = feature("collections-board-history", {
  state: { steps: { ...list(step), first: [START] }, at: number(0), staged: optional(number()) },
  actions: {
    setStatus: { input: { to: choice(COLUMNS) }, run: (s, { to }) => { change(s, { status: to, says: `Status to ${to}` }); } },
    setPriority: { input: { to: choice(PRIORITIES) }, run: (s, { to }) => { change(s, { priority: to, says: `Priority to ${to}` }); } },
    setBlocked: { input: { on: flag() }, run: (s, { on }) => { change(s, { blocked: on, says: on ? "Blocked on" : "Blocked off" }); } },
    seek: { input: { to: number() }, run: (s, { to }) => { s.at = Math.max(0, Math.min(s.steps.length - 1, to)); if (s.staged !== null && s.at <= s.staged) s.staged = null; } },
    /** Two changes by the agent that can be kept or thrown away together. */
    suggest: {
      run: (s) => {
        s.staged = s.at;
        const { status, priority } = s.steps[s.at]!;
        if (status !== "Done") change(s, { status: "Done", says: "Status to Done", agent: true });
        if (priority !== "High") change(s, { priority: "High", says: "Priority to High", agent: true });
      },
    },
    keep: { run: (s) => { s.staged = null; } },
    discard: { run: (s) => { if (s.staged === null) return; s.at = s.staged; s.steps = s.steps.slice(0, s.at + 1); s.staged = null; } },
  },
  checks: { "the step exists": (s) => s.steps[s.at] !== undefined },
  view: (s, a) => {
    const { status, priority, blocked } = s.steps[s.at]!;
    const onKey = (e: KeyEvent) => {
      if (e.key.toLowerCase() !== "z" || !e.mod) return;
      a.seek({ to: s.at + (e.shift ? 1 : -1) });
      return true;
    };
    return (
      <Stack gap="md" onKey={onKey}>
        <Stack direction="row" gap="sm">
          {COLUMNS.map((column) => (
            <Surface key={column} width="fill" color="control" radius="md" padding="sm" border={column === status ? "strong" : "none"}>
              <Stack gap="xs">
                <Text size="xs" color="muted">{column}</Text>
                <Surface radius="md" padding="sm" border="none"><Text size="xs">{OTHERS[column]}</Text></Surface>
                {column === status && (
                  <Surface radius="md" padding="sm" border="none" shadow="sm" motion="spatial">
                    <Text size="xs" weight="bold">Offline drafts</Text>
                    <Text size="xs" color={priority === "High" ? "danger" : "muted"}>{blocked ? `${priority} · Blocked` : priority}</Text>
                  </Surface>
                )}
              </Stack>
            </Surface>
          ))}
        </Stack>
        <Stack direction="row" gap="sm" align="center">
          <SegmentedControl id="card-status" label="Card status" value={status as "Doing"} options={COLUMNS.map((value) => ({ value, label: value }))} onChange={(to) => a.setStatus({ to })} />
          <SegmentedControl id="card-priority" label="Card priority" value={priority as "Medium"} options={PRIORITIES.map((value) => ({ value, label: value }))} onChange={(to) => a.setPriority({ to })} />
          <Switch id="card-blocked" label="Blocked" checked={blocked} onChange={(on) => a.setBlocked({ on })} />
        </Stack>
        <Panel maxWidth={661} padding="sm">
          <Stack gap="sm">
            <Ends
              start={<Stack direction="row" gap="xs" align="center"><Text size="sm" weight="bold">History</Text><Kbd>⌘Z</Kbd></Stack>}
              end={<Stack direction="row" gap="xs"><IconButton id="card-undo" icon="arrow-counter-clockwise" label="Undo the card" disabled={s.at === 0} onPress={() => a.seek({ to: s.at - 1 })} /><IconButton id="card-redo" icon="arrow-clockwise" label="Redo the card" disabled={s.at === s.steps.length - 1} onPress={() => a.seek({ to: s.at + 1 })} /></Stack>}
            />
            <Stack minHeight={170} gap="none"><Scroll label="Changes" maxHeight={170} gap="none" stickToBottom roving="vertical">
              {s.steps.map(({ says, agent }, i) => (
                <Press key={i} id={`change-${i}`} label={says} variant="ghost" compact width="fill" selected={i === s.at} onPress={() => a.seek({ to: i })}>
                  <Ends start={<Text size="xs" color={i > s.at ? "muted" : "text"} line={i > s.at ? "through" : undefined}>{says}</Text>} end={agent ? <Text size="xs" color="accent">Agent</Text> : undefined} />
                </Press>
              ))}
              {s.steps.length === 1 && <Text size="xs" color="muted">Change the card, then press ⌘Z.</Text>}
            </Scroll></Stack>
            <Surface color="surfaceHigh" border="none" radius="sm" padding="sm">
              {s.staged === null ? (
                <Ends start={<Labeled icon="sparkle">Looks shipped. Close it out?</Labeled>} end={<Action compact variant="outline" label="Preview" disabled={status === "Done" && priority === "High"} onPress={() => a.suggest()} />} />
              ) : (
                <Ends start={<Labeled icon="sparkle">Agent moved it to Done.</Labeled>} end={<Stack direction="row" gap="xs"><Action compact variant="ghost" label="Discard the changes" says="Discard" onPress={() => a.discard()} /><Action compact label="Keep the changes" says="Keep" onPress={() => a.keep()} /></Stack>} />
              )}
            </Surface>
          </Stack>
        </Panel>
      </Stack>
    );
  },
});
