// Top row of the Showcase Sink: "Now playing" (Saltwater Hymns) & "Wire the flow" (dark blueprint node canvas).
import { Canvas, Kbd, Press, Progress, Stack, Surface, Tabs, Text, type Drawing } from "doomed";

const TRACKS = [
  { id: "harbour", num: "1", title: "Harbour Bell", artist: "The Low Orchard", dur: "3:34" },
  { id: "kelp", num: "2", title: "Kelp Forest", artist: "The Low Orchard", dur: "4:11" },
  { id: "undertow", num: "3", title: "Undertow", artist: "The Low Orchard", dur: "3:48" },
  { id: "gull", num: "4", title: "Gull Song", artist: "The Low Orchard", dur: "3:07" },
  { id: "salt", num: "5", title: "Salt on the Window", artist: "The Low Orchard", dur: "5:02" },
  { id: "brine", num: "6", title: "Brine", artist: "The Low Orchard", dur: "2:46" },
] as const;

const ALBUM_ART: readonly Drawing[] = [
  { box: true, x: 0, y: 0, width: 72, height: 72, radius: 12, color: 0x4ca6c8 },
  { box: true, x: 0, y: 12, width: 72, height: 60, radius: 10, color: 0x3b92b5 },
  { box: true, x: 0, y: 24, width: 72, height: 48, radius: 10, color: 0x2c7ea1 },
  { box: true, x: 0, y: 36, width: 72, height: 36, radius: 10, color: 0x216b8c },
  { box: true, x: 0, y: 48, width: 72, height: 24, radius: 10, color: 0x185875 },
  { x: 9, y: 36, text: "Saltwater", size: "xs", serif: true, color: 0xffffff },
  { x: 9, y: 50, text: "Hymns", size: "xs", serif: true, color: 0xffffff },
];

export function NowPlayingCard({ s, a }: { s: any; a: any }) {
  const current = TRACKS.find((t) => t.id === s.activeTrack) ?? TRACKS[2]!;

  const renderTrackList = (items: readonly (typeof TRACKS)[number][], groupSuffix: string) => (
    <Stack gap="xs" label={`Tracks ${groupSuffix}`}>
      {items.map((tr) => {
        const active = tr.id === current.id;
        return (
          <Press
            key={tr.id}
            id={`sink-track-${groupSuffix}-${tr.id}`}
            label={`${tr.title} (${tr.dur})`}
            variant="ghost"
            compact
            width="fill"
            selected={active}
            color={active ? "accent" : undefined}
            onPress={() => a.pickTrack({ id: tr.id })}
          >
            <Stack
              direction="row"
              align="center"
              gap="sm"
              start={
                <Stack direction="row" gap="sm" align="center">
                  <Text size="xs" mono color={active ? "accent" : "muted"}>{tr.num}</Text>
                  <Stack gap="none">
                    <Text size="sm" weight={active ? "bold" : "medium"}>{tr.title}</Text>
                    <Text size="xs" color="muted">{tr.artist}</Text>
                  </Stack>
                </Stack>
              }
              end={<Text size="xs" mono color="muted">{tr.dur}</Text>}
            />
          </Press>
        );
      })}
    </Stack>
  );

  return (
    <Surface color="surface" radius="lg" padding="md" shadow="sm" label="Now Playing">
      <Stack gap="md">
        <Stack direction="row" gap="md" align="center">
          <Canvas plain label="Saltwater Hymns Cover" width={72} height={72} shapes={ALBUM_ART} />
          <Stack gap="xs">
            <Text size="xs" color="muted">Album</Text>
            <Text size="xl" serif>Saltwater Hymns</Text>
            <Text size="xs" color="muted">The Low Orchard · 2026 · 8 songs, 32 min</Text>
          </Stack>
        </Stack>

        <Tabs
          id="sink-music-tabs"
          label="Playback Queue"
          defaultValue="album"
          items={[
            { id: "album", label: "Album", content: renderTrackList(TRACKS, "album") },
            { id: "next", label: "Up next", content: renderTrackList(TRACKS.slice(3), "next") },
            { id: "played", label: "Played", content: renderTrackList(TRACKS.slice(0, 3), "played") },
          ]}
        />

        <Surface color="surfaceLow" border="none" radius="md" padding="sm">
          <Stack direction="row" gap="sm" align="center">
            <Press
              id="sink-play-toggle"
              label={s.playing ? "Pause Track" : "Play Track"}
              variant="solid"
              radius="full"
              compact
              onPress={() => a.togglePlay()}
            >
              <Text size="xs" mono>{s.playing ? "❚❚" : "▶"}</Text>
            </Press>
            <Stack gap="xs" width="fill">
              <Stack
                direction="row"
                align="center"
                start={
                  <Stack direction="row" gap="xs" align="center">
                    <Text size="xs" weight="bold">{current.title}</Text>
                    <Text size="xs" color="muted">{current.artist}</Text>
                  </Stack>
                }
                end={<Text size="xs" mono color="muted">{`1:11 / ${current.dur}`}</Text>}
              />
              <Progress label="Track Progress" value={s.progress} width={280} showLabel={false} />
            </Stack>
          </Stack>
        </Surface>

        <Stack gap="xs">
          <Stack direction="row" gap="xs" align="center">
            <Text size="sm" weight="bold">Now playing.</Text>
            <Text size="sm" color="muted">Tabs over three lists, with live progress.</Text>
          </Stack>
          <Stack direction="row" gap="xs" align="center">
            <Kbd>Tabs</Kbd>
            <Kbd>Progress</Kbd>
            <Kbd>Listbox</Kbd>
            <Kbd>Scroll</Kbd>
          </Stack>
        </Stack>
      </Stack>
    </Surface>
  );
}

interface FlowNodeSpec {
  id: string;
  title: string;
  sub: string;
  x: number;
  y: number;
  w: number;
  glyph: string;
}

const FLOW_NODES: readonly FlowNodeSpec[] = [
  { id: "brief", title: "Creative brief", sub: "Doc", x: 10, y: 124, w: 122, glyph: "D" },
  { id: "moodboard", title: "Moodboard", sub: "Board", x: 148, y: 40, w: 116, glyph: "B" },
  { id: "wireframes", title: "Wireframes", sub: "Frames", x: 148, y: 204, w: 116, glyph: "F" },
  { id: "handoff", title: "Hand-off", sub: "Package", x: 280, y: 124, w: 106, glyph: "P" },
];

function buildBlueprintShapes(activeId: string, zoom: number): Drawing[] {
  const w = 396;
  const h = 304;
  const out: Drawing[] = [
    { box: true, x: 0, y: 0, width: w, height: h, radius: 12, color: 0x0e345a, border: 0x1d4d7c },
  ];
  // Blueprint coordinate grid
  for (let gx = 24; gx < w; gx += 24) {
    out.push({ points: [gx, 2, gx, h - 2], stroke: 1, color: 0x184673, alpha: 0.7 });
  }
  for (let gy = 24; gy < h; gy += 24) {
    out.push({ points: [2, gy, w - 2, gy], stroke: 1, color: 0x184673, alpha: 0.7 });
  }
  // Smooth S-curve node connectors
  const wires: readonly number[][] = [
    [132, 150, 138, 148, 141, 118, 143, 84, 148, 66],
    [132, 150, 138, 152, 141, 184, 143, 214, 148, 230],
    [264, 66, 270, 72, 273, 104, 276, 136, 280, 150],
    [264, 230, 270, 226, 273, 194, 276, 164, 280, 150],
  ];
  for (const pts of wires) {
    out.push({ points: pts, stroke: 1.8, color: 0x93c5fd, alpha: 0.85 });
  }
  // Node cards
  for (const n of FLOW_NODES) {
    const selected = n.id === activeId;
    const nw = n.w;
    const nh = 52;
    out.push({
      box: true,
      x: n.x,
      y: n.y,
      width: nw,
      height: nh,
      radius: 10,
      color: selected ? 0x194b7d : 0x133e69,
      border: selected ? 0x7dd3fc : 0x3b6e9e,
      borderWidth: selected ? 1.5 : 1,
    });
    // Cyan icon badge
    out.push({ box: true, x: n.x + 8, y: n.y + 14, width: 22, height: 22, radius: 6, color: 0x67e8f9 });
    out.push({ x: n.x + 19, y: n.y + 17, text: n.glyph, size: "xs", bold: true, align: "center", color: 0x0c2d4d });
    // Labels
    out.push({ x: n.x + 36, y: n.y + 10, text: n.title, size: "xs", bold: true, color: 0xf8fafc });
    out.push({ x: n.x + 36, y: n.y + 27, text: n.sub, size: "xs", color: 0xbae6fd });
    // Connection ports
    out.push({ circle: true, x: n.x + nw, y: n.y + 26, radius: 4, color: 0x0e345a, border: 0x93c5fd, borderWidth: 1.5 });
    if (n.id !== "brief") {
      out.push({ circle: true, x: n.x, y: n.y + 26, radius: 4, color: 0x0e345a, border: 0x93c5fd, borderWidth: 1.5 });
    }
  }
  // Bottom blueprint caption & zoom pill
  out.push({ x: 14, y: h - 24, text: `Active: ${activeId} · ${zoom}% zoom`, size: "xs", mono: true, color: 0xbae6fd });
  return out;
}

export function WireFlowCard({ s, a }: { s: any; a: any }) {
  return (
    <Surface color="surface" radius="lg" padding="md" shadow="sm" label="Wire the Flow">
      <Stack gap="md">
        <Canvas
          plain
          label="Wire the Flow Blueprint"
          width={396}
          height={304}
          shapes={buildBlueprintShapes(s.activeNode, s.zoom)}
        />

        <Stack
          direction="row"
          gap="xs"
          align="center"
          start={
            <Stack direction="row" gap="xs" align="center">
              {FLOW_NODES.map((n) => (
                <Press
                  key={n.id}
                  id={`sink-node-${n.id}`}
                  label={n.title}
                  compact
                  variant={s.activeNode === n.id ? "solid" : "outline"}
                  color={s.activeNode === n.id ? "accent" : undefined}
                  onPress={() => a.pickNode({ id: n.id })}
                >
                  <Text size="xs">{n.sub}</Text>
                </Press>
              ))}
            </Stack>
          }
          end={
            <Stack direction="row" gap="xs" align="center">
              <Press id="sink-zoom-out" label="Zoom Out Flow" compact variant="outline" onPress={() => a.setZoom({ z: s.zoom - 20 })}>
                <Text size="xs" mono>−</Text>
              </Press>
              <Text size="xs" mono color="muted">{`${s.zoom}%`}</Text>
              <Press id="sink-zoom-in" label="Zoom In Flow" compact variant="outline" onPress={() => a.setZoom({ z: s.zoom + 20 })}>
                <Text size="xs" mono>+</Text>
              </Press>
            </Stack>
          }
        />

        <Stack gap="xs">
          <Stack direction="row" gap="xs" align="center">
            <Text size="sm" weight="bold">Wire the flow.</Text>
            <Text size="sm" color="muted">Inspect nodes, ports, and zoom scale.</Text>
          </Stack>
          <Stack direction="row" gap="xs" align="center">
            <Kbd>Canvas</Kbd>
            <Kbd>box</Kbd>
            <Kbd>circle</Kbd>
            <Kbd>points</Kbd>
          </Stack>
        </Stack>
      </Stack>
    </Surface>
  );
}
