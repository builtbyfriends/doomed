// A player that keeps going while a dialog is open.
import { Canvas, Dialog, feature, flag, IconButton, Input, number, Stack, Surface, Text } from "doomed";
import { Action, Column, Ends, Framed, TwoLines } from "../../components/parts";

const LENGTH = 47 * 60 + 12;
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export const Player = feature("overlays-player", {
  state: { playing: flag(false), elapsed: number(12 * 60 + 34), sharing: flag(false) },
  actions: {
    toggle: { run: (s) => { s.playing = !s.playing; } },
    skip: { input: { by: number() }, run: (s, { by }) => { s.elapsed = Math.max(0, Math.min(LENGTH, s.elapsed + by)); } },
    share: { input: { open: flag() }, run: (s, { open }) => { s.sharing = open; } },
  },
  timers: { second: { every: (s) => (s.playing ? 1000 : null), run: (s) => { s.elapsed = Math.min(LENGTH, s.elapsed + 1); } } },
  checks: { "the position is in the episode": (s) => s.elapsed >= 0 && s.elapsed <= LENGTH },
  view: (s, a) => {
    // The page behind a dialog doesn't take clicks, so the player goes into the dialog.
    const player = (
      <Surface radius="md" padding="md" label="Player">
        <Stack gap="sm">
          <Ends
            start={
              <Stack direction="row" gap="sm" align="center">
                <Canvas plain label="" width={40} height={40} shapes={[{ box: true, x: 0, y: 0, width: 40, height: 40, radius: 9, color: 0xe5484d, gradient: { to: 0x5b2a86, angle: 160 } }, { circle: true, x: 28, y: 13, radius: 7, color: 0xffc53d }, { points: [6, 30, 14, 22, 20, 28, 27, 20, 34, 30], stroke: 2, color: 0xffffff, alpha: 0.7 }]} />
                <TwoLines title="Shipping on Fridays" detail="Changelog Radio · Ep. 112" weight="bold" />
              </Stack>
            }
          />
          <Stack direction="row" gap="xs" align="center">
            <Text size="xs" mono color="muted">{clock(s.elapsed)}</Text>
            <Canvas plain label={`Played ${clock(s.elapsed)}`} width={150} height={4} shapes={[{ box: true, x: 0, y: 0, width: 150, height: 4, radius: 2, color: "control" }, { box: true, x: 0, y: 0, width: (s.elapsed / LENGTH) * 150, height: 4, radius: 2, color: "accent" }]} />
            <Text size="xs" mono color="muted">{`-${clock(LENGTH - s.elapsed)}`}</Text>
          </Stack>
          <Stack align="center">
            <Stack direction="row" gap="sm" align="center">
              <IconButton icon="arrow-counter-clockwise" label="Back 15 seconds" onPress={() => a.skip({ by: -15 })} />
              <IconButton id={s.sharing ? "player-toggle-dialog" : "player-toggle"} icon={s.playing ? "pause-fill" : "play-fill"} label={s.playing ? "Pause the episode" : "Play the episode"} variant="solid" color="accent" round onPress={() => a.toggle()} />
              <IconButton icon="arrow-clockwise" label="Forward 30 seconds" onPress={() => a.skip({ by: 30 })} />
            </Stack>
          </Stack>
        </Stack>
      </Surface>
    );
    return (
      <Column maxWidth={290}>
        {!s.sharing && player}
        <Stack align="center"><Action id="player-share" variant="default" icon="share-network" label="Share episode" onPress={() => a.share({ open: true })} /></Stack>
        <Dialog id="player-dialog" title="Share episode" open={s.sharing} onDismiss={() => a.share({ open: false })} footer={<Stack direction="row" end={<Action label="Done" onPress={() => a.share({ open: false })} />} />}>
          <Text size="sm" color="muted">The player keeps going. Pause or skip it while you’re here.</Text>
          <Framed icon="link"><Input label="Episode link" variant="plain" width="fill" value={`changelog.fm/112?t=${s.elapsed}`} onChange={() => { }} /></Framed>
          {player}
        </Dialog>
      </Column>
    );
  },
});
