// Middle Bento cards: Choose your cabin (Radio cards), Helix team (Avatars + Dialog), 10,000 tracks (VirtualList), Rank the layers (ReorderList).
import {
  Avatar,
  Canvas,
  Dialog,
  Input,
  Kbd,
  Press,
  RadioGroup,
  ReorderList,
  Stack,
  Surface,
  Text,
  VirtualList,
  type Drawing,
} from "doomed";

const ADJECTIVES = ["Amber", "Distant", "Bright", "Hollow", "Gentle", "Midnight", "Silver", "Lucid", "Northern", "Velvet"];
const NOUNS = ["Avenue", "Canyon", "Garden", "Ballroom", "Echo", "Atlas", "Meadow", "Rooftops", "Postcard", "Harbour"];
const ARTISTS = ["Noa Fenwick", "Idris Adeboye", "Aurelie Varela", "Olu Sorensen", "Yara Duarte", "Kenji Moreau", "Freya Okada", "Bruno Quill"];
const SWATCH_COLORS: readonly [number, number][] = [
  [0xb4536a, 0xe89088],
  [0xb86f34, 0xdfb27c],
  [0x76853a, 0xb5bd72],
  [0x4c8a62, 0x8bc99d],
  [0x1f8e94, 0x62cad0],
  [0x4b74b8, 0x8fb2eb],
  [0x765ec2, 0xb09ef0],
  [0xa84d91, 0xde8bc8],
];

function trackSwatch(idx: number): Drawing[] {
  const [base, top] = SWATCH_COLORS[idx % SWATCH_COLORS.length]!;
  return [
    { box: true, x: 0, y: 0, width: 32, height: 32, radius: 7, color: base },
    { box: true, x: 0, y: 0, width: 32, height: 15, radius: 7, color: top, alpha: 0.65 },
  ];
}

export function CabinAndTeamRow({ s, a }: { s: any; a: any }) {
  return (
    <Stack gap="md">
      <Surface color="surface" radius="lg" padding="md" shadow="sm" label="Choose Your Cabin">
        <Stack gap="md">
          <RadioGroup
            id="sink-cabin"
            label="Cabin Class"
            variant="cards"
            orientation="horizontal"
            value={s.cabin}
            options={[
              { value: "economy", label: "Economy", meta: "$412", icon: "columns" },
              { value: "premium", label: "Premium", meta: "$689", icon: "board" },
              { value: "business", label: "Business", meta: "$1,940", icon: "inbox" },
            ]}
            onChange={(v) => a.setCabin({ v })}
          />
          <Stack gap="xs">
            <Stack direction="row" gap="xs" align="center">
              <Text size="sm" weight="bold">Choose your cabin.</Text>
              <Text size="sm" color="muted">Whole cards select, arrows included.</Text>
            </Stack>
            <Stack direction="row" gap="xs" align="center">
              <Kbd>RadioGroup</Kbd>
              <Kbd>variant=&quot;cards&quot;</Kbd>
            </Stack>
          </Stack>
        </Stack>
      </Surface>

      <Surface color="surface" radius="lg" padding="md" shadow="sm" label="Helix Team">
        <Stack gap="md" align="center">
          <Stack direction="row" gap="xs" align="center">
            <Avatar name="Jane Brooks" size={34} color="control" />
            <Avatar name="Amara Osei" size={34} color="control" />
            <Avatar name="Soren Reed" size={34} color="control" />
            <Avatar name="+4" size={34} color="surfaceLow" />
          </Stack>
          <Stack gap="xs" align="center">
            <Text size="xl" serif>Helix team</Text>
            <Text size="xs" color="muted">{`${s.memberCount} members · 2 admins`}</Text>
          </Stack>
          <Press
            id="sink-invite-btn"
            label="Invite people"
            color="accent"
            onPress={() => a.setInviteOpen({ v: true })}
          />
          <Dialog
            id="sink-invite-dialog"
            title="Invite to Helix team"
            open={s.inviteOpen}
            onDismiss={() => a.setInviteOpen({ v: false })}
            footer={
              <Stack direction="row" gap="sm" end={
                <Stack direction="row" gap="sm">
                  <Press label="Cancel Invite" variant="outline" onPress={() => a.setInviteOpen({ v: false })} />
                  <Press label="Send Invite" color="accent" onPress={() => a.sendInvite()} />
                </Stack>
              } />
            }
          >
            <Stack gap="sm">
              <Text size="sm" color="muted">Send a workspace invite link with instant member permissions.</Text>
              <Input
                label="Teammate Email"
                placeholder="teammate@helix.dev"
                value={s.inviteEmail}
                onChange={(v) => a.setInviteEmail({ v })}
              />
            </Stack>
          </Dialog>
          <Stack gap="xs" align="center">
            <Stack direction="row" gap="xs" align="center">
              <Text size="sm" weight="bold">Bring people in.</Text>
              <Text size="sm" color="muted">Circular avatars + focus-trapped dialog.</Text>
            </Stack>
            <Stack direction="row" gap="xs" align="center">
              <Kbd>Avatar</Kbd>
              <Kbd>Dialog</Kbd>
            </Stack>
          </Stack>
        </Stack>
      </Surface>
    </Stack>
  );
}

const LAYER_COLORS: Record<string, { bg: number; glyph: string }> = {
  "Sale headline": { bg: 0xef4444, glyph: "T" },
  "Product shot": { bg: 0xf97316, glyph: "P" },
  "Price badge": { bg: 0xd946ef, glyph: "%" },
  "Gradient fill": { bg: 0xea580c, glyph: "G" },
};

export function VirtualTracksAndLayers({ s, a }: { s: any; a: any }) {
  const layerItems = (s.layers as string[]).map((name) => ({ id: name, label: name }));

  return (
    <Stack gap="md">
      <Surface color="surface" radius="lg" padding="md" shadow="sm" label="Ten Thousand Tracks">
        <Stack gap="sm">
          <Stack
            direction="row"
            align="center"
            start={
              <Stack gap="none">
                <Stack direction="row" gap="xs" align="end">
                  <Text size="xl" serif>10,000</Text>
                  <Text size="sm" color="muted">tracks</Text>
                </Stack>
                <Text size="xs" mono color="muted">Only visible rows mounted</Text>
              </Stack>
            }
            end={
              <Press id="sink-jump-tracks" label="Jump" variant="outline" compact onPress={() => a.jumpTracks()} />
            }
          />

          <VirtualList
            id="sink-10k-tracks"
            label="10,000 Tracks"
            count={10_000}
            itemHeight={44}
            height={224}
            scrollTop={s.trackScroll}
            onScroll={(top) => a.setTrackScroll({ top })}
            renderItem={(idx) => {
              const title = `${ADJECTIVES[idx % ADJECTIVES.length]} ${NOUNS[(idx * 3) % NOUNS.length]}`;
              const artist = ARTISTS[(idx * 5) % ARTISTS.length]!;
              const mins = 2 + (idx % 4);
              const secs = String((idx * 17 + 12) % 60).padStart(2, "0");
              return (
                <Stack
                  direction="row"
                  gap="sm"
                  align="center"
                  start={
                    <Stack direction="row" gap="sm" align="center">
                      <Canvas plain label={`Art ${idx}`} width={32} height={32} shapes={trackSwatch(idx)} />
                      <Stack gap="none">
                        <Text size="sm" weight="medium">{title}</Text>
                        <Text size="xs" color="muted">{artist}</Text>
                      </Stack>
                    </Stack>
                  }
                  end={
                    <Stack gap="none" align="end">
                      <Text size="xs" mono color="muted">{`${mins}:${secs}`}</Text>
                      <Text size="xs" mono color="muted">{`#${idx + 1}`}</Text>
                    </Stack>
                  }
                />
              );
            }}
          />

          <Stack gap="xs">
            <Stack direction="row" gap="xs" align="center">
              <Text size="sm" weight="bold">Ten thousand tracks.</Text>
              <Text size="sm" color="muted">Windowed 120 FPS VirtualList.</Text>
            </Stack>
            <Stack direction="row" gap="xs" align="center">
              <Kbd>VirtualList</Kbd>
              <Kbd>Scroll</Kbd>
            </Stack>
          </Stack>
        </Stack>
      </Surface>

      <Surface color="surface" radius="lg" padding="md" shadow="sm" label="Rank the Layers">
        <Stack gap="md">
          <ReorderList
            id="sink-layers"
            label="Canvas Layers"
            items={layerItems}
            onReorder={(next) => a.setLayers({ items: next.map((n) => n.label) })}
            renderItem={(item) => {
              const meta = LAYER_COLORS[item.label] ?? { bg: 0x3b82f6, glyph: "L" };
              return (
                <Stack direction="row" gap="sm" align="center">
                  <Text size="xs" color="muted">⋮⋮</Text>
                  <Canvas
                    plain
                    label={`${item.label} badge`}
                    width={22}
                    height={22}
                    shapes={[
                      { box: true, x: 0, y: 0, width: 22, height: 22, radius: 6, color: meta.bg },
                      { x: 11, y: 3, text: meta.glyph, size: "xs", bold: true, align: "center", color: 0xffffff },
                    ]}
                  />
                  <Text size="sm" weight="medium">{item.label}</Text>
                </Stack>
              );
            }}
          />
          <Stack gap="xs">
            <Stack direction="row" gap="xs" align="center">
              <Text size="sm" weight="bold">Rank the layers.</Text>
              <Text size="sm" color="muted">Drag a row, or press Alt+Arrow.</Text>
            </Stack>
            <Stack direction="row" gap="xs" align="center">
              <Kbd>ReorderList</Kbd>
              <Kbd>Alt+↑/↓</Kbd>
            </Stack>
          </Stack>
        </Stack>
      </Surface>
    </Stack>
  );
}
