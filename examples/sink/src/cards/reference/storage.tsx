// How much of a plan is used, as a meter.
import { feature, Meter, Stack, Text } from "doomed";

export const Storage = feature("reference-storage", {
  state: {},
  actions: {},
  view: () => (
    <Stack align="center">
      <Stack gap="xs">
        <Text color="muted">Using</Text>
        <Stack direction="row" gap="xs" align="end">
          <Text size="xl" serif>14.2</Text>
          <Text size="lg" serif color="muted">GB</Text>
        </Stack>
        <Meter bare label="Storage used" value={71} width={220} />
        <Text size="sm" color="muted">of 20 GB on your plan</Text>
      </Stack>
    </Stack>
  ),
});
