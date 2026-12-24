// A form that a scripted agent fills in, by the names of its actions.
import { choice, feature, flag, Input, list, number, Press, RadioGroup, record, Scroll, Select, Stack, Surface, Switch, Text, text } from "doomed";
import { Action, Ends, Labeled } from "../../components/parts";

const TEAMS = ["Research", "Design", "Platform", "Growth"].map((value) => ({ value: value.toLowerCase(), label: value }));
const ROLES = ["Viewer", "Editor", "Admin"].map((value) => ({ value: value.toLowerCase(), label: value }));
const TASK = "Invite ada@engine.org to Research as an editor, with a welcome.";
interface Form { email: string; team: string; role: string; welcome: boolean; sent: string }
/** What the agent does, one after the other. Each is an action of this card. */
const SCRIPT: { field: string; call: string; run: (s: Form) => string }[] = [
  { field: "email", call: 'setEmail {"email":"ada@engine.org"}', run: (s) => { s.email = "ada@engine.org"; return 'email → "ada@engine.org"'; } },
  { field: "team", call: 'setTeam {"team":"research"}', run: (s) => { s.team = "research"; return 'team → "research"'; } },
  { field: "role", call: 'setRole {"role":"editor"}', run: (s) => { s.role = "editor"; return 'role → "editor"'; } },
  { field: "welcome", call: 'setWelcome {"on":true}', run: (s) => { s.welcome = true; return "welcome → true"; } },
  { field: "send", call: "send {}", run: (s) => { send(s); return `sent → "${s.sent}"`; } },
];
const LINE = record({ kind: choice(["seen", "task", "call", "done"]), text: text() });

export const AgentFill = feature("language-agent", {
  state: { email: text(""), team: text(""), role: text("viewer"), welcome: flag(false), sent: text(""), log: list(LINE), step: number(-1) },
  actions: {
    setEmail: { input: { email: text() }, run: (s, { email }) => { s.email = email; } },
    setTeam: { input: { team: text() }, run: (s, { team }) => { s.team = team; } },
    setRole: { input: { role: text() }, run: (s, { role }) => { s.role = role; } },
    setWelcome: { input: { on: flag() }, run: (s, { on }) => { s.welcome = on; } },
    send: { run: (s) => send(s) },
    run: { run: (s) => { Object.assign(s, { email: "", team: "", role: "viewer", welcome: false, sent: "", step: 0, log: [{ kind: "task", text: TASK }] }); } },
  },
  timers: {
    script: {
      every: (s) => (s.step < 0 ? null : s.step < 2 ? 500 : 700),
      run: (s) => {
        const step = s.step++;
        if (step === 0) s.log.push({ kind: "call", text: "outline" });
        else if (step === 1) for (const line of ['Input "Teammate email" ""', 'Select "Team"', 'RadioGroup "Role" "viewer"', 'Switch "Send welcome email" off', 'Press "Send invite"']) s.log.push({ kind: "seen", text: line });
        else if (SCRIPT[step - 2]) { const { call, run } = SCRIPT[step - 2]!; s.log.push({ kind: "call", text: call }, { kind: "seen", text: run(s) }); }
        else { s.log.push({ kind: "done", text: "Done. The invite is on its way." }); s.step = -1; }
      },
    },
  },
  view: (s, a) => {
    const target = s.step > 2 ? SCRIPT[s.step - 3]?.field : undefined;
    const running = s.step >= 0;
    return (
      <Stack direction="row" gap="lg" align="center" height="fill">
        <Stack width="fill" gap="md">
          <Text size="md" weight="bold">Invite a teammate</Text>
          <Stack gap="xs"><Text size="sm" weight="medium" color={target === "email" ? "accent" : "text"}>Teammate email</Text><Input label="Teammate email" placeholder="name@company.com" width="fill" value={s.email} onChange={(email) => a.setEmail({ email })} /></Stack>
          <Stack gap="xs"><Text size="sm" weight="medium" color={target === "team" ? "accent" : "text"}>Team</Text><Select id="agent-team" label="Team" placeholder="Choose a team" options={TEAMS} value={s.team} onChange={(team) => a.setTeam({ team })} /></Stack>
          <Stack gap="xs"><Text size="sm" weight="medium" color={target === "role" ? "accent" : "text"}>Role</Text><RadioGroup id="agent-role" label="Role" orientation="horizontal" options={ROLES} value={s.role} onChange={(role) => a.setRole({ role })} /></Stack>
          <Ends start={<Text size="sm" weight="medium" color={target === "welcome" ? "accent" : "text"}>Send welcome email</Text>} end={<Switch bare id="agent-welcome" label="Send welcome email" checked={s.welcome} onChange={(on) => a.setWelcome({ on })} />} />
          <Stack direction="row" gap="sm" align="center"><Press label="Send invite" color="accent" onPress={() => a.send()} /><Text size="xs" color="muted" role="status">{s.sent}</Text></Stack>
        </Stack>
        <Stack width="fill" height="fill">
          <Surface height="fill" palette="ink" color="surface" radius="md" padding="sm" label="Agent">
            <Stack gap="sm">
              <Ends start={<Labeled icon="robot-fill">Scripted agent</Labeled>} end={<Action compact variant="default" pill icon={s.log.length ? "arrow-counter-clockwise" : "play-fill"} label={running ? "Running" : s.log.length ? "Run again" : "Run"} disabled={running} onPress={() => a.run()} />} />
              <Scroll id="agent-log" label="What the agent does" maxHeight={400} gap="xs" stickToBottom>
                {s.log.map(({ kind, text }, i) => <Text key={i} size="xs" mono={kind === "call" || kind === "seen"} color={kind === "call" ? "accent" : kind === "seen" ? "muted" : kind === "done" ? "success" : "text"}>{kind === "call" ? `› ${text}` : text}</Text>)}
                {!s.log.length && <Text size="xs" color="muted">Run reads the form with its outline, then fills it by calling its actions.</Text>}
              </Scroll>
            </Stack>
          </Surface>
        </Stack>
      </Stack>
    );
  },
});

function send(s: Form): void {
  s.sent = s.email ? `Sent to ${s.email}` : "Add an email first";
}
