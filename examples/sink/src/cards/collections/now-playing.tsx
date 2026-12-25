// Three lists of songs in tabs, and the song that plays.
import { feature, flag, Icon, IconButton, Meter, number, Press, Scroll, Stack, Surface, Tabs, Text, text } from "doomed";
import { Cover } from "../../components/Cover";
import { Ends } from "../../components/parts";

interface Track { id: string; title: string; artist: string; secs: number; hue: number }
const track = (id: string, title: string, artist: string, secs: number, hue: number): Track => ({ id, title, artist, secs, hue });
const ALBUM = ([["Harbour Bell", 214], ["Kelp Forest", 251], ["Undertow", 228], ["Gull Song", 187], ["Salt on the Window", 302], ["Brine", 166], ["Pier at Dusk", 274], ["Lantern Rowing", 339]] as const).map(([title, secs], i) => track(`sh-${i + 1}`, title, "The Low Orchard", secs, 210));
const NEXT = [
  track("q-1", "Glass Meridian", "Noor Sato", 236, 28),
  track("q-2", "Copper Weather", "Field Hymnal", 262, 140),
  track("q-3", "Slow Comet", "Ada Rune", 198, 330),
  track("q-4", "Tin Can Telephone", "The Marigolds", 171, 75),
  track("q-5", "Overpass Choir", "Sable Junction", 289, 250),
  track("q-6", "Weathervane", "Holm & Ash", 223, 175),
];
const PLAYED = [
  track("p-1", "Paper Kite", "Hollis June", 205, 55),
  track("p-2", "Sundial", "Marta Kell", 244, 12),
  track("p-3", "Lemon Grove Static", "Cassette Coast", 218, 95),
  track("p-4", "Orbital Lullaby", "Fen Okoye", 312, 230),
];
const find = (id: string) => [...ALBUM, ...NEXT, ...PLAYED].find((other) => other.id === id) ?? ALBUM[0]!;
const clock = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;

export const NowPlaying = feature("collections-now-playing", {
  state: { current: text("sh-3"), elapsed: number(71), playing: flag(false) },
  actions: {
    pick: { input: { id: text() }, run: (s, { id }) => { s.current = id; s.elapsed = 0; s.playing = true; } },
    toggle: { run: (s) => { s.playing = !s.playing; if (s.elapsed >= find(s.current).secs) s.elapsed = 0; } },
  },
  timers: {
    second: { every: (s) => (s.playing ? 1000 : null), run: (s) => { if (++s.elapsed >= find(s.current).secs) s.playing = false; } },
  },
  view: (s, a) => {
    const now = find(s.current);
    const songs = (tracks: Track[], label: string, numbered = false) => (
      <Scroll label={label} maxHeight={312} gap="none" roving="vertical">
        {tracks.map(({ id, title, artist, secs, hue }, i) => (
          <Press key={id} id={`song-${id}`} label={title} variant="ghost" padding={{ x: "sm", y: "sm" }} width="fill" selected={id === s.current} color={id === s.current ? "accent" : undefined} onPress={() => a.pick({ id })}>
            <Ends
              start={
                <Stack direction="row" gap="md" align="center">
                  {id === s.current && s.playing ? <Icon name="speaker-high" color="accent" /> : numbered ? <Text size="xs" mono color="muted">{`${i + 1} `}</Text> : <Cover hue={hue} size={32} />}
                  <Stack gap="none"><Text size="sm" weight="medium" color="text">{title}</Text><Text size="xs" color="muted">{artist}</Text></Stack>
                </Stack>
              }
              end={<Text size="xs" mono color="muted">{clock(secs)}</Text>}
            />
          </Press>
        ))}
      </Scroll>
    );
    return (
      <Stack align="center">
        <Stack width="fill" gap="md">
          <Stack direction="row" gap="md" align="center">
            <Cover hue={210} size={96} title="Saltwater Hymns" />
            <Stack gap="xs"><Text size="xs" color="muted">Album</Text><Text size="xl" serif>Saltwater Hymns</Text><Text size="xs" color="muted">The Low Orchard · 2026 · 8 songs, 32 min</Text></Stack>
          </Stack>
          <Tabs
            id="songs"
            label="Track lists"
            defaultValue="album"
            items={[
              { id: "album", label: "Album", content: songs(ALBUM, "Album tracks", true) },
              { id: "next", label: "Up next", content: songs(NEXT, "Up next") },
              { id: "played", label: "Played", content: songs(PLAYED, "Recently played") },
            ]}
          />
          <Surface color="surfaceHigh" border="none" padding="sm">
            <Ends
              start={
                <Stack direction="row" gap="md" align="center">
                  <IconButton id="song-toggle" icon={s.playing ? "pause-fill" : "play-fill"} label={s.playing ? "Pause the song" : "Play the song"} selected round onPress={() => a.toggle()} />
                  <Stack gap="xs"><Text size="sm" weight="medium">{now.title}<Text color="muted" weight="regular">{`  ${now.artist}`}</Text></Text><Meter bare label="Playback position" value={s.elapsed} max={now.secs} width={460} /></Stack>
                </Stack>
              }
              end={<Text size="xs" mono color="muted">{`${clock(s.elapsed)} / ${clock(now.secs)}`}</Text>}
            />
          </Surface>
        </Stack>
      </Stack>
    );
  },
});
