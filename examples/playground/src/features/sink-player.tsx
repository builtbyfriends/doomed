// "Now playing": three lists that play what's pressed, with progress that runs and can be dragged.
import { Canvas, feature, flag, number, Press, Slider, Stack, Surface, Tabs, text, Text, type Drawing } from "doomed";
import { SinkCard } from "../stories/SinkCard";

const TRACKS = [
  { id: "harbour", title: "Harbour Bell", seconds: 214 },
  { id: "kelp", title: "Kelp Forest", seconds: 251 },
  { id: "undertow", title: "Undertow", seconds: 228 },
  { id: "gull", title: "Gull Song", seconds: 187 },
  { id: "salt", title: "Salt on the Window", seconds: 302 },
  { id: "brine", title: "Brine", seconds: 166 },
] as const;

const ARTIST = "The Low Orchard";
const trackOf = (id: string) => TRACKS.find((t) => t.id === id) ?? TRACKS[0];
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

const ALBUM_ART: readonly Drawing[] = [
  { box: true, x: 0, y: 0, width: 72, height: 72, radius: 12, color: 0x4ca6c8 },
  { box: true, x: 0, y: 12, width: 72, height: 60, radius: 10, color: 0x3b92b5 },
  { box: true, x: 0, y: 24, width: 72, height: 48, radius: 10, color: 0x2c7ea1 },
  { box: true, x: 0, y: 36, width: 72, height: 36, radius: 10, color: 0x216b8c },
  { box: true, x: 0, y: 48, width: 72, height: 24, radius: 10, color: 0x185875 },
  { x: 9, y: 36, text: "Saltwater", size: "xs", serif: true, color: 0xffffff },
  { x: 9, y: 50, text: "Hymns", size: "xs", serif: true, color: 0xffffff },
];

export const SinkPlayer = feature("sink-player", {
  state: {
    track: text("undertow"),
    playing: flag(false),
    elapsed: number(71),
  },
  actions: {
    pick: {
      input: { id: text() },
      run: (s, { id }) => {
        if (s.track === id) {
          s.playing = !s.playing;
          return;
        }
        s.track = trackOf(id).id;
        s.elapsed = 0;
        s.playing = true;
      },
    },
    toggle: { run: (s) => { s.playing = !s.playing; } },
    seek: { input: { to: number() }, run: (s, { to }) => { s.elapsed = Math.max(0, Math.min(trackOf(s.track).seconds, to)); } },
  },
  timers: {
    play: {
      every: (s) => (s.playing ? 1000 : null),
      run: (s) => {
        s.elapsed++;
        if (s.elapsed < trackOf(s.track).seconds) return;
        s.track = TRACKS[(TRACKS.findIndex((t) => t.id === s.track) + 1) % TRACKS.length]!.id;
        s.elapsed = 0;
      },
    },
  },
  checks: {
    "progress stays in the track": (s) => s.elapsed >= 0 && s.elapsed <= trackOf(s.track).seconds,
  },
  view: (s, a) => {
    const at = TRACKS.findIndex((t) => t.id === s.track);
    const current = TRACKS[at]!;
    const rows = (group: string, tracks: readonly (typeof TRACKS)[number][]) =>
      tracks.length === 0 ? (
        <Text size="sm" color="muted">Nothing here.</Text>
      ) : (
        <Stack gap="xs" roving="vertical" active={`sink-track-${group}-${current.id}`} label={`Tracks ${group}`}>
          {tracks.map((track) => {
            const active = track.id === current.id;
            return (
              <Press
                key={track.id}
                id={`sink-track-${group}-${track.id}`}
                label={`${active && s.playing ? "Pause" : "Play"} ${track.title}`}
                variant="ghost"
                compact
                width="fill"
                selected={active}
                onPress={() => a.pick({ id: track.id })}
              >
                <Stack
                  direction="row"
                  align="center"
                  start={
                    <Stack direction="row" gap="sm" align="center">
                      <Text size="xs" mono color={active ? "text" : "muted"}>
                        {active ? (s.playing ? "▶" : "❚❚") : String(TRACKS.indexOf(track) + 1)}
                      </Text>
                      <Stack gap="none">
                        <Text size="sm" weight={active ? "bold" : "medium"}>{track.title}</Text>
                        <Text size="xs" color="muted">{ARTIST}</Text>
                      </Stack>
                    </Stack>
                  }
                  end={<Text size="xs" mono color="muted">{clock(track.seconds)}</Text>}
                />
              </Press>
            );
          })}
        </Stack>
      );

    return (
      <SinkCard
        label="Now Playing"
        title="Now playing."
        hint="Press a track to play or pause it. Drag the progress to seek."
        parts={["Tabs", "Press", "Slider"]}
      >
        <Stack direction="row" gap="md" align="center">
          <Canvas plain label="Saltwater Hymns cover" width={72} height={72} shapes={ALBUM_ART} />
          <Stack gap="xs">
            <Text size="xs" color="muted">Album</Text>
            <Text size="xl" serif>Saltwater Hymns</Text>
            <Text size="xs" color="muted">{`${ARTIST} · 2026 · ${TRACKS.length} songs`}</Text>
          </Stack>
        </Stack>
        <Tabs
          id="sink-music-tabs"
          label="Playback Queue"
          defaultValue="album"
          items={[
            { id: "album", label: "Album", content: rows("album", TRACKS) },
            { id: "next", label: "Up next", content: rows("next", TRACKS.slice(at + 1)) },
            { id: "played", label: "Played", content: rows("played", TRACKS.slice(0, at)) },
          ]}
        />
        <Surface color="surfaceLow" border="none" radius="md" padding="sm">
          <Stack direction="row" gap="sm" align="center">
            <Press id="sink-play-toggle" label={s.playing ? "Pause" : "Play"} variant="solid" radius="full" compact onPress={() => a.toggle()}>
              <Text size="xs" mono>{s.playing ? "❚❚" : "▶"}</Text>
            </Press>
            <Slider
              id="sink-seek"
              label={current.title}
              value={s.elapsed}
              max={current.seconds}
              width={150}
              format={(v) => `${clock(v)} / ${clock(current.seconds)}`}
              onChange={(to) => a.seek({ to })}
            />
          </Stack>
        </Surface>
      </SinkCard>
    );
  },
});
