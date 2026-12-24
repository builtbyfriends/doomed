// A French press timer with buttons outside of it.
import { Canvas, feature, flag, number, Press, Stack, Surface, Text } from "doomed";
import { Labeled } from "../../components/parts";

const BREW = 240;
const CELLS = 24;

export const BrewTimer = feature("studio-timer", {
  state: { left: number(BREW), running: flag(false) },
  actions: {
    toggle: {
      run: (s) => {
        s.running = !s.running;
        if (s.running && s.left === 0) s.left = BREW;
      },
    },
    reset: { run: (s) => { s.running = false; s.left = BREW; } },
  },
  timers: {
    second: {
      every: (s) => (s.running ? 1000 : null),
      run: (s) => {
        s.left = Math.max(0, s.left - 1);
        if (s.left === 0) s.running = false;
      },
    },
  },
  checks: { "time is left or it's done": (s) => s.left >= 0 && s.left <= BREW },
  view: (s, a) => {
    const lit = Math.round(((BREW - s.left) / BREW) * CELLS);
    const two = (n: number) => String(n).padStart(2, "0");
    return (
      <Stack align="center">
        <Stack maxWidth={250} width="fill" gap="sm">
          <Surface padding="sm" color="surface">
            <Stack gap="xs">
              <Stack
                direction="row"
                align="center"
                start={<Labeled icon="coffee-fill" tint="accent">French press</Labeled>}
                end={<Text size="xs" color={s.left === 0 ? "accent" : "muted"} role="status">{s.left === 0 ? "Ready to pour" : s.running ? "Steeping" : s.left === BREW ? "4 min steep" : "Paused"}</Text>}
              />
              <Text size="xl" mono align="center" color="accent">{`${two(Math.floor(s.left / 60))}:${two(s.left % 60)}`}</Text>
              <Canvas plain label="Progress" width={226} height={8} shapes={Array.from({ length: CELLS }, (_, i) => ({ box: true, x: i * 9.5, y: 0, width: 6, height: 8, radius: 2, color: i < lit ? "accent" : "control" }))} />
            </Stack>
          </Surface>
          <Stack direction="row" gap="xs">
            <Press id="brew-toggle" label={s.running ? "Pause" : "Start"} variant="solid" color="accent" width="fill" onPress={() => a.toggle()}>
              <Stack align="center"><Labeled icon={s.running ? "pause-fill" : "play-fill"}>{s.running ? "Pause" : "Start"}</Labeled></Stack>
            </Press>
            <Press label="Reset the timer" variant="outline" onPress={() => a.reset()}>
              <Labeled icon="arrow-counter-clockwise">Reset</Labeled>
            </Press>
          </Stack>
        </Stack>
      </Stack>
    );
  },
});
