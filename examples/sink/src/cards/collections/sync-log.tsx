// A log that follows its newest line, until you scroll up.
import { feature, flag, number, optional, Press, Scroll, Stack, Surface, Text } from "doomed";
import { Column, Ends, Labeled } from "../../components/parts";

const FILES = [["Disc 1/01 Low Season.flac", "41.8 MB"], ["Disc 1/02 Paper Moon Motel.flac", "37.2 MB"], ["Disc 1/03 Cold Open.flac", "29.6 MB"], ["Disc 1/04 Tram Lines.flac", "44.0 MB"], ["Disc 2/01 Smoke Signals.flac", "35.5 MB"], ["Disc 2/02 The Long Way Down.flac", "48.3 MB"], ["Disc 2/03 Tidepool.flac", "31.9 MB"], ["Disc 2/04 Allotment.flac", "26.7 MB"], ["booklet.pdf", "12.4 MB"]] as const;
const ALL = 120;
const two = (n: number) => String(n).padStart(2, "0");

export const SyncLog = feature("collections-sync-log", {
  state: { count: number(9), following: flag(true), jumpTo: optional(number()) },
  actions: {
    scrolled: { input: { atEnd: flag() }, run: (s, { atEnd }) => { s.following = atEnd; } },
    jump: { run: (s) => { s.jumpTo = 100_000 + s.count; s.following = true; } },
  },
  timers: { copy: { every: (s) => (s.count < ALL ? 1100 : null), run: (s) => { s.count++; } } },
  view: (s, a) => (
    <Column maxWidth={284}>
      <Ends start={<Text size="sm" weight="medium"><Text color="success">{s.count < ALL ? "●  " : "✓  "}</Text>{s.count < ALL ? "Copying to pocket player" : "Copied to pocket player"}</Text>} end={<Text size="xs" mono color="muted">{`${s.count} files`}</Text>} />
      <Surface color="surfaceHigh" border="none" padding="sm">
        <Scroll id="copy-log" label="Copy log" maxHeight={132} gap="xs" stickToBottom scrollTop={s.jumpTo ?? undefined} onScroll={(_, atEnd) => a.scrolled({ atEnd })}>
          {Array.from({ length: s.count }, (_, i) => {
            const [name, size] = FILES[i % FILES.length]!;
            const exists = i % 7 === 5;
            const secs = 2 * 60 + i * 3;
            return <Ends key={String(i)} start={<Text size="xs" mono truncate color={exists ? "muted" : "text"}><Text color="muted">{`14:${two(Math.floor(secs / 60))}:${two(secs % 60)}  `}</Text>{name}</Text>} end={<Text size="xs" mono color={exists ? "warning" : "muted"}>{exists ? "exists" : size}</Text>} />;
          })}
        </Scroll>
      </Surface>
      {!s.following && <Stack align="center"><Press label="Jump to latest" compact radius="full" variant="solid" onPress={() => a.jump()}><Labeled icon="arrow-down" size="xs">Jump to latest</Labeled></Press></Stack>}
    </Column>
  ),
});
