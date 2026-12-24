// One switch, and a sentence that says what it does.
import { feature, flag, Stack, Switch, Text } from "doomed";
import { Column } from "../../components/parts";

export const AutoCheckIn = feature("forms-auto-check-in", {
  state: { on: flag(true) },
  actions: { set: { input: { on: flag() }, run: (s, { on }) => { s.on = on; } } },
  view: (s, a) => (
    <Column maxWidth={254} gap="md">
      <Stack gap="none">
        <Text size="md" weight="bold">Automatic check-in</Text>
        <Text size="sm" color="muted" role="status">{s.on ? "Boarding pass lands 24 h before takeoff." : "You’ll check in yourself at the desk."}</Text>
      </Stack>
      <Switch bare size="xl" icon="check" id="auto-check-in" label="Automatic check-in" checked={s.on} onChange={(on) => a.set({ on })} />
    </Column>
  ),
});
