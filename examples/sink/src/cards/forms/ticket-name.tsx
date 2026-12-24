// A small form that can be saved and reset.
import { Divider, feature, flag, Input, Stack, Text, text } from "doomed";
import { Action, Ends, FieldTop, Panel } from "../../components/parts";

const NAME = "AMARA J NWOSU";
const errorOf = (name: string) => (!name ? "Required" : /^[A-Za-z ]+$/.test(name) ? "" : "Letters only");

export const TicketName = feature("forms-ticket-name", {
  state: { name: text(NAME), tried: flag(false), saved: flag(false) },
  actions: {
    type: { input: { to: text() }, run: (s, { to }) => { s.name = to; s.saved = false; } },
    save: { run: (s, _, { ui }) => { s.tried = true; s.saved = !errorOf(s.name); if (!s.saved) ui.focus("Name on ticket"); } },
    reset: { run: (s) => { s.name = NAME; s.tried = false; s.saved = false; } },
  },
  checks: { "only a right name is saved": (s) => !s.saved || !errorOf(s.name) },
  view: (s, a) => (
    <Panel maxWidth={266} padding="md">
      <Stack gap="sm">
        <FieldTop label="Name on ticket" error={s.tried ? errorOf(s.name) : undefined} />
        <Input label="Name on ticket" value={s.name} onChange={(to) => a.type({ to })} onSubmit={() => a.save()} />
        <Text size="xs" color="muted">Exactly as printed in your passport.</Text>
        <Divider />
        <Ends
          start={<Text size="sm" color="success" role="status">{s.saved ? "✓ Saved" : ""}</Text>}
          end={<Stack direction="row" gap="xs"><Action variant="ghost" label="Reset the name" says="Reset" onPress={() => a.reset()} /><Action label="Save the name" says="Save" onPress={() => a.save()} /></Stack>}
        />
      </Stack>
    </Panel>
  ),
});
