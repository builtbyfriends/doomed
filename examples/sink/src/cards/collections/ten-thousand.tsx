// Ten thousand rows, of which only the ones in sight exist.
import { computeVirtualWindow, feature, number, Stack, Surface, Text, VirtualList } from "doomed";
import { Cover } from "../../components/Cover";
import { Action, Ends, TwoLines } from "../../components/parts";

const COUNT = 10_000;
const ROW = 52;
const HEIGHT = 364;
const of = (names: string) => names.split(" ");
const FIRST = of("Amber Hollow Silver Velvet Golden Faded Electric Distant Gentle Lucid Crimson Tender Restless Sunken Bright Midnight Northern Borrowed Second Little");
const SECOND = of("Avenue Signal Orbit Garden Mirror Season Echo Harvest Satellite Meadow Station Fever Postcard Canyon Parade Telegram Ballroom Relay Monsoon Atlas Hours Departures Rooftops");
const NAMES = of("Noa Elio Saskia Bruno Yara Idris Lotte Mateo Ines Kenji Aurelie Tobias Zadie Ravi Freya Olu");
const SURNAMES = of("Fenwick Calder Moreau Achebe Lindqvist Okada Varela Brandauer Quill Sorensen Albright Nakamura Duarte");
const at = (list: string[], i: number) => list[i % list.length]!;
const song = (i: number) => ({
  title: `${at(FIRST, i * 7)} ${at(SECOND, i * 13 + Math.floor(i / 23))}`,
  artist: `${at(NAMES, i * 5 + Math.floor(i / 16))} ${at(SURNAMES, i * 3 + Math.floor(i / 13))}`,
  secs: 140 + ((i * 37) % 220),
  hue: (i * 47) % 360,
});

export const TenThousand = feature("collections-ten-thousand", {
  state: { top: number(0), jumped: number(-1) },
  actions: {
    scroll: { input: { top: number() }, run: (s, { top }) => { s.top = top; } },
    jump: {
      run: (s, _, { random }) => {
        s.jumped = Math.floor(random() * COUNT);
        s.top = Math.max(0, Math.min(COUNT * ROW - HEIGHT, s.jumped * ROW - (HEIGHT - ROW) / 2));
      },
    },
  },
  view: (s, a) => {
    const rows = computeVirtualWindow({ count: COUNT, itemHeight: ROW, viewportHeight: HEIGHT, scrollTop: s.top, overscan: 3 }).visibleIndices.length;
    return (
      <Stack gap="sm">
        <Ends
          start={<Stack gap="none"><Stack direction="row" gap="xs" align="end"><Text size="xl" serif>10,000</Text><Text size="sm" color="muted">tracks</Text></Stack><Text size="xs" color="muted" role="status">{`${rows} rows exist`}</Text></Stack>}
          end={<Action compact variant="outline" id="library-jump" icon="shuffle" label="Jump" onPress={() => a.jump()} />}
        />
        <VirtualList
          id="library"
          label="Library"
          count={COUNT}
          itemHeight={ROW}
          height={HEIGHT}
          scrollTop={s.top}
          onScroll={(top) => a.scroll({ top })}
          renderItem={(i) => {
            const { title, artist, secs, hue } = song(i);
            return (
              <Surface color={i === s.jumped ? "surfaceHigh" : "surfaceLow"} border={i === s.jumped ? "strong" : "none"} radius="md" padding="sm">
                <Ends
                  start={<Stack direction="row" gap="sm" align="center"><Cover hue={hue} size={34} /><TwoLines title={title} detail={artist} /></Stack>}
                  end={<Stack gap="none" align="end"><Text size="xs" mono>{`${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`}</Text><Text size="xs" color="muted">{`#${(i + 1).toLocaleString("en-US")}`}</Text></Stack>}
                />
              </Surface>
            );
          }}
        />
      </Stack>
    );
  },
});
