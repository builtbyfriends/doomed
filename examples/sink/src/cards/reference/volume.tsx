// A volume slider with its value below it.
import { feature, Icon, number, Slider, Stack, Text } from "doomed";

export const Volume = feature("reference-volume", {
  state: { volume: number(64) },
  actions: {
    setVolume: { input: { to: number() }, run: (s, { to }) => { s.volume = to; } },
  },
  checks: { "the volume is a percentage": (s) => s.volume >= 0 && s.volume <= 100 },
  view: (s, a) => (
    <Stack gap="sm" align="center">
      <Stack direction="row" gap="xs" align="center">
        <Icon name="speaker-low-fill" color="muted" />
        <Slider bare color="contrast" id="volume" label="Volume" width={170} value={s.volume} onChange={(to) => a.setVolume({ to })} />
        <Icon name="speaker-high-fill" color="muted" />
      </Stack>
      <Text size="xl" serif role="status">{`${s.volume}%`}</Text>
    </Stack>
  ),
});
