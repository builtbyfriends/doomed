// One switch, and a sentence that says what it does.
import { feature, flag, Stack, Switch, Text } from "doomed";

export const AutoCheckIn = feature("forms-auto-check-in", {
  state: { on: flag(true) },
  actions: { set: { input: { on: flag() }, run: (s, { on }) => { s.on = on; } } },
  view: (s, a) => (
    <Stack direction="row" gap="md" align="center">
      <Stack gap="xs" width="fill">
        <Text size="lg" serif>Automatic check-in</Text>
        <Text size="sm" color="muted" role="status">{s.on ? "Boarding pass lands 24 h before takeoff." : "You’ll check in yourself at the desk."}</Text>
      </Stack>
      <Switch bare id="auto-check-in" label="Automatic check-in" checked={s.on} onChange={(on) => a.set({ on })} />
    </Stack>
  ),
});
