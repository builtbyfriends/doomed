// Small gestures: throw a card, reorder tabs, press twice, pick a format, one Tab stop, browse folders.
import {
  BentoCard, ConfirmPress, feature, list, number, Press, projectDistance, RadioGroup, Stack, Surface, Tabs, text, Text,
  ToggleGroup, Toolbar, TreeView,
} from "doomed";

const CARDS = [
  { id: "reef", title: "Reef walk", detail: "Saturday, 06:42", color: "info" },
  { id: "bakery", title: "Bakery run", detail: "Before it rains", color: "warning" },
  { id: "garden", title: "Repot the fern", detail: "It has waited long enough", color: "success" },
  { id: "letters", title: "Post the letters", detail: "Three of them", color: "danger" },
] as const;

/** How far a card has to go, with its speed, to leave the pile. */
const THROW = 140;

const TAB_TEXT: Record<string, string> = {
  Overview: "The week at a glance.",
  Activity: "Four things changed today.",
  Files: "Twelve files, two of them new.",
  Settings: "Only you can see this.",
};

const FORMATS = [
  { value: "flac", label: "FLAC", meta: "412 MB" },
  { value: "alac", label: "ALAC", meta: "438 MB" },
  { value: "mp3", label: "MP3", meta: "76 MB" },
] as const;

const FOLDERS = [
  {
    id: "orchard",
    label: "The Low Orchard",
    children: [
      { id: "hymns", label: "Saltwater Hymns" },
      { id: "windfall", label: "Windfall" },
    ],
  },
  { id: "live", label: "Live", children: [{ id: "pier", label: "At the Pier" }] },
  { id: "demos", label: "Demos" },
];

export const SinkPlay = feature("sink-play", {
  state: {
    top: number(0),
    thrown: number(0),
    tabs: { ...list(text()), first: Object.keys(TAB_TEXT) },
    trash: number(38),
    format: text("flac"),
    downloaded: text(""),
    styles: list(text()),
    align: text("start"),
    folder: text("hymns"),
  },
  actions: {
    throwCard: { run: (s) => { s.top = (s.top + 1) % CARDS.length; s.thrown++; } },
    setTabs: { input: { ids: list(text()) }, run: (s, { ids }) => { s.tabs = ids; } },
    emptyTrash: { run: (s) => { s.trash = 0; } },
    putBack: { run: (s) => { s.trash = 38; } },
    setFormat: { input: { v: text() }, run: (s, { v }) => { s.format = v; } },
    download: { run: (s) => { s.downloaded = s.format; } },
    setStyles: { input: { ids: list(text()) }, run: (s, { ids }) => { s.styles = ids; } },
    setAlign: { input: { v: text() }, run: (s, { v }) => { s.align = v; } },
    setFolder: { input: { id: text() }, run: (s, { id }) => { s.folder = id; } },
  },
  view: (s, a) => {
    const card = CARDS[s.top]!;
    const next = CARDS[(s.top + 1) % CARDS.length]!;
    return (
      <>
        <BentoCard color="accent" label="Throw It" title="Throw it." detail="Flick the card away. A small push springs back." tags={["Surface drag", "projectDistance"]}>
          <Stack gap="sm">
            <Surface
              key={`card-${s.thrown}`}
              id="sink-throw"
              label={card.title}
              color={card.color}
              radius="lg"
              shadow="md"
              drag="both"
              cursor="grab"
              onDragEnd={({ dx, dy, vx, vy, cancelled }) => {
                if (!cancelled && Math.hypot(dx + projectDistance(vx), dy + projectDistance(vy)) > THROW) a.throwCard();
              }}
            >
              <Stack gap="xs">
                <Text size="xl" serif>{card.title}</Text>
                <Text size="sm">{card.detail}</Text>
              </Stack>
            </Surface>
            <Stack
              direction="row"
              align="center"
              start={<Text size="xs">{`Next: ${next.title}`}</Text>}
              end={<Press id="sink-throw-next" label="Skip" compact variant="outline" onPress={() => a.throwCard()} />}
            />
            <Text size="xs" mono>{`${s.thrown} thrown`}</Text>
          </Stack>
        </BentoCard>

        <BentoCard size="wide" label="Reorder the Tabs" title="Reorder the tabs." detail="Drag a tab along the row, or press Alt and an arrow." tags={["Tabs", "Alt+←/→"]}>
          <Tabs
            id="sink-tabs"
            label="Project"
            defaultValue="Overview"
            items={s.tabs.map((id) => ({ id, label: id, content: <Text size="sm" color="muted">{TAB_TEXT[id] ?? id}</Text> }))}
            onReorder={(items) => a.setTabs({ ids: items.map((item) => item.id) })}
          />
        </BentoCard>

        <BentoCard color="surfaceLow" label="Press Twice" title="Press twice." detail="The first press arms the button. It disarms after 3 seconds, or with Escape." tags={["ConfirmPress"]}>
          <Stack align="center">
            <Stack direction="row" gap="sm" align="center">
              {s.trash > 0 ? (
                <ConfirmPress id="sink-trash" label="Empty trash" confirmLabel="Press again to delete" onConfirm={() => a.emptyTrash()} />
              ) : (
                <Press id="sink-put-back" label="Put back 38 items" variant="outline" onPress={() => a.putBack()} />
              )}
              <Text size="sm" color="muted" role="status">{s.trash > 0 ? `${s.trash} items` : "Trash is empty"}</Text>
            </Stack>
          </Stack>
        </BentoCard>

        <BentoCard label="Pick a Format" title="Pick a format." detail="Arrows move the choice and the focus together." tags={["RadioGroup"]}>
          <RadioGroup id="sink-format" label="Format" value={s.format} options={[...FORMATS]} onChange={(v) => a.setFormat({ v })} />
          <Press
            id="sink-download"
            label={`Download ${FORMATS.find((f) => f.value === s.format)!.label}, ${FORMATS.find((f) => f.value === s.format)!.meta}`}
            variant="outline"
            onPress={() => a.download()}
          />
          {s.downloaded !== "" && <Text size="xs" role="status">{`${FORMATS.find((f) => f.value === s.downloaded)!.label} downloaded`}</Text>}
        </BentoCard>

        <BentoCard size="wide" color="surfaceLow" label="One Tab Stop" title="One Tab stop." detail="Tab enters the bar once. Arrows, Home and End move inside it." tags={["Toolbar", "ToggleGroup"]}>
          <Toolbar id="sink-toolbar" label="Text format">
            <ToggleGroup
              id="sink-style"
              label="Style"
              mode="multiple"
              values={s.styles}
              items={[{ id: "bold", label: "Bold" }, { id: "serif", label: "Serif" }]}
              onChange={(ids) => a.setStyles({ ids })}
            />
            <ToggleGroup
              id="sink-align"
              label="Align"
              value={s.align}
              items={[{ id: "start", label: "Left" }, { id: "center", label: "Mid" }, { id: "end", label: "Right" }]}
              onChange={([v]) => v && a.setAlign({ v })}
            />
          </Toolbar>
          <Text weight={s.styles.includes("bold") ? "bold" : "regular"} serif={s.styles.includes("serif")} align={s.align as "start"}>
            The tide leaves the rock pools full.
          </Text>
        </BentoCard>

        <BentoCard label="Music Folder" title="Browse the folder." detail="Right opens a folder, left closes it, and up and down move." tags={["TreeView"]}>
          <TreeView id="sink-folders" label="Music" nodes={FOLDERS} defaultExpanded={["orchard"]} selectedId={s.folder} onSelect={(id) => a.setFolder({ id })} />
        </BentoCard>
      </>
    );
  },
});
