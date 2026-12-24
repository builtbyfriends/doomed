// A log that follows its newest line, until you scroll up.
import { feature, flag, number, optional, Press, Scroll, Stack, Text } from "doomed";
import { Ends, Labeled } from "../../components/parts";

const FILES = [["Disc 1/01 Low Season.flac", "41.8 MB"], ["Disc 1/02 Paper Moon Motel.flac", "37.2 MB"], ["Disc 1/03 Cold Open.flac", "29.6 MB"], ["Disc 1/04 Tram Lines.flac", "44.0 MB"], ["Disc 2/01 Smoke Signals.flac", "35.5 MB"], ["Disc 2/02 The Long Way Down.flac", "48.3 MB"], ["Disc 2/03 Tidepool.flac", "31.9 MB"], ["Disc 2/04 Allotment.flac", "26.7 MB"], ["booklet.pdf", "12.4 MB"]] as const;
const ALL = 120;
const two = (n: number) => String(n).padStart(2, "0");

export const SyncLog = feature("collections-sync-log", {
  state: { count: number(9), following: flag(true), bottom: number(0), jumpTo: optional(number()) },
  actions: {
    scrolled: { input: { top: number() }, run: (s, { top }) => { s.bottom = Math.max(s.bottom, top); s.following = top >= s.bottom - 24; } },
    jump: { run: (s) => { s.jumpTo = 100_000 + s.count; s.following = true; } },
  },
  timers: { copy: { every: (s) => (s.count < ALL ? 1100 : null), run: (s) => { s.count++; } } },
  view: (s, a) => (
    <Stack gap="xs">
      <Ends start={<Text size="sm" weight="medium">{s.count < ALL ? "● Copying to pocket player" : "Copied to pocket player"}</Text>} end={<Text size="xs" mono color="muted">{`${s.count} files`}</Text>} />
      <Scroll id="copy-log" label="Copy log" maxHeight={132} gap="xs" stickToBottom scrollTop={s.jumpTo ?? undefined} onScroll={(top) => a.scrolled({ top })}>
        {Array.from({ length: s.count }, (_, i) => {
          const [name, size] = FILES[i % FILES.length]!;
          const exists = i % 7 === 5;
          const secs = 2 * 60 + i * 3;
          return <Ends key={String(i)} start={<Stack direction="row" gap="xs"><Text size="xs" mono color="muted">{`14:${two(Math.floor(secs / 60))}:${two(secs % 60)}`}</Text><Text size="xs" color={exists ? "muted" : "text"}>{name}</Text></Stack>} end={<Text size="xs" mono color={exists ? "warning" : "muted"}>{exists ? "exists" : size}</Text>} />;
        })}
      </Scroll>
      {!s.following && <Stack align="center"><Press label="Jump to latest" compact radius="full" variant="solid" onPress={() => a.jump()}><Labeled icon="arrow-down" size="xs">Jump to latest</Labeled></Press></Stack>}
    </Stack>
  ),
});
