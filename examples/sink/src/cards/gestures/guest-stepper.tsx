// Buttons that repeat while they're held, and get faster.
import { feature, Meter, number, RepeatPress, Stack, Surface, Text } from "doomed";
import { Column, Ends, Labeled } from "../../components/parts";

const MOST = 120;

export const GuestStepper = feature("motion-guests", {
  state: { guests: number(24) },
  actions: { step: { input: { by: number() }, run: (s, { by }) => { s.guests = Math.max(0, Math.min(MOST, s.guests + by)); } } },
  checks: { "the venue isn't too full": (s) => s.guests >= 0 && s.guests <= MOST },
  view: (s, a) => (
    <Column maxWidth={252} gap="md">
      <Surface padding="md" border="none" shadow="md">
        <Stack gap="md">
          <Ends start={<Text size="sm" weight="medium">Rooftop launch</Text>} end={<Text size="xs" color="muted">Fri · 7 PM</Text>} />
          <Stack direction="row" align="center">
            <RepeatPress id="guest-less" label="Remove guest" icon="minus" variant="default" radius="full" disabled={s.guests === 0} onStep={() => a.step({ by: -1 })} />
            <Stack width="fill" gap="none" align="center"><Text size="xl" weight="bold" role="status">{String(s.guests)}</Text><Labeled icon="users" size="xs" color="muted">guests</Labeled></Stack>
            <RepeatPress id="guest-more" label="Add guest" icon="plus" variant="default" radius="full" disabled={s.guests === MOST} onStep={() => a.step({ by: 1 })} />
          </Stack>
          <Meter bare id="venue" label="Venue" value={s.guests} min={0} max={MOST} />
          <Text size="xs" color="muted" align="center">{s.guests === MOST ? "Venue full" : `${MOST - s.guests} spots left`}</Text>
        </Stack>
      </Surface>
    </Column>
  ),
});
