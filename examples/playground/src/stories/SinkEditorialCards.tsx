// Bottom editorial Bento cards: Cove survey (SplitPane + serif article), Lock screen 8:15 + Before Saturday undo card.
import {
  Canvas,
  Checkbox,
  Divider,
  Kbd,
  Listbox,
  Press,
  Rating,
  Slider,
  SplitPane,
  Stack,
  Surface,
  Switch,
  Text,
  TextArea,
  type Drawing,
} from "doomed";

const SURVEY_FOLDERS = [
  { id: "all", label: "All notes", count: "24", title: "Kelp transect log", date: "Nov 1 · High tide 11:18", body: "Water clarity stayed above six meters across the outer shelf. Juvenile rockfish held close to the holdfasts." },
  { id: "field-logs", label: "Field logs", count: "9", title: "Ochre sea stars return", date: "Nov 3 · Low tide 06:42", body: "Fourteen adults on the north ledge of transect B, up from three in March. Most sit just under the kelp line, out of the swell." },
  { id: "specimens", label: "Specimens", count: "31", title: "Intertidal mussels", date: "Nov 2 · Mid tide 08:15", body: "Shell density measured across twelve quadrats shows healthy recruitment along the shaded basalt overhang." },
] as const;

const CURRENCIES = [
  { id: "ARS", label: "Argentine peso · ARS" },
  { id: "BGN", label: "Bulgarian lev · BGN" },
  { id: "DKK", label: "Danish krone · DKK" },
  { id: "HUF", label: "Hungarian forint · HUF" },
  { id: "INR", label: "Indian rupee · INR" },
] as const;

const LOCK_SCREEN_SHAPES: readonly Drawing[] = [
  { box: true, x: 0, y: 0, width: 396, height: 158, radius: 14, color: 0xcbe4fb },
  { x: 198, y: 18, text: "8:15", size: "xl", serif: true, align: "center", color: 0x102a43 },
  { x: 198, y: 62, text: "Tuesday, November 3", size: "xs", align: "center", color: 0x334e68 },
  // Notification card
  { box: true, x: 24, y: 92, width: 348, height: 52, radius: 12, color: 0xffffff, border: 0xdbeafe, shadow: "md" },
  { circle: true, x: 48, y: 118, radius: 12, color: 0x16a34a },
  { points: [43, 118, 46.5, 121.5, 53, 114.5], stroke: 2, color: 0xffffff },
  { x: 70, y: 102, text: "Build passed · now", size: "xs", bold: true, color: 0x181816 },
  { x: 70, y: 120, text: "web-app · main · 2m 14s", size: "xs", color: 0x64635c },
];

export function CoveSurveyCard({ s, a }: { s: any; a: any }) {
  const active = SURVEY_FOLDERS.find((f) => f.id === s.surveyFolder) ?? SURVEY_FOLDERS[1]!;

  return (
    <Surface color="surface" radius="lg" padding="md" shadow="sm" label="Cove Survey">
      <Stack gap="sm">
        <Stack
          direction="row"
          align="center"
          start={
            <Stack direction="row" gap="xs" align="center">
              <Canvas
                plain
                label="Cove emblem"
                width={20}
                height={20}
                shapes={[
                  { box: true, x: 0, y: 0, width: 20, height: 20, radius: 5, color: 0x0ea5e9 },
                  { points: [4, 9, 7, 7, 10, 9, 13, 7, 16, 9], stroke: 1.4, color: 0xffffff },
                  { points: [4, 13, 7, 11, 10, 13, 13, 11, 16, 13], stroke: 1.4, color: 0xffffff },
                ]}
              />
              <Text size="sm" weight="bold">Cove survey</Text>
            </Stack>
          }
          end={<Kbd>{`${s.surveySplit} px`}</Kbd>}
        />

        <Divider />

        <SplitPane
          id="sink-cove-split"
          label="Resize Cove Notes"
          size={s.surveySplit}
          min={120}
          max={200}
          onResize={(w) => a.setSurveySplit({ w })}
          first={
            <Stack gap="xs" label="Cove Folders">
              {SURVEY_FOLDERS.map((f) => {
                const sel = f.id === active.id;
                return (
                  <Press
                    key={f.id}
                    id={`sink-folder-${f.id}`}
                    label={f.label}
                    compact
                    width="fill"
                    variant="ghost"
                    selected={sel}
                    onPress={() => a.setSurveyFolder({ id: f.id })}
                  >
                    <Stack
                      direction="row"
                      align="center"
                      start={<Text size="xs" weight={sel ? "bold" : "regular"}>{f.label}</Text>}
                      end={<Text size="xs" mono color="muted">{f.count}</Text>}
                    />
                  </Press>
                );
              })}
            </Stack>
          }
          second={
            <Stack gap="xs">
              <Text size="xs" color="muted">{active.date}</Text>
              <Text size="lg" serif>{active.title}</Text>
              <Text size="sm" color="muted">{active.body}</Text>
            </Stack>
          }
        />

        <Stack gap="xs">
          <Stack direction="row" gap="xs" align="center">
            <Text size="sm" weight="bold">Cove survey.</Text>
            <Text size="sm" color="muted">Draggable split pane with serif typography.</Text>
          </Stack>
          <Stack direction="row" gap="xs" align="center">
            <Kbd>SplitPane</Kbd>
            <Kbd>Text serif</Kbd>
          </Stack>
        </Stack>
      </Stack>
    </Surface>
  );
}

export function TypeaheadAndNotesCard({ s, a, st, sta }: { s: any; a: any; st: any; sta: any }) {
  return (
    <Stack gap="md">
      <Surface color="surface" radius="lg" padding="md" shadow="sm" label="Before Saturday & Clock">
        <Stack gap="md">
          <Canvas plain label="Lock Screen Clock" width={396} height={158} shapes={LOCK_SCREEN_SHAPES} />

          <Surface color="surface" radius="md" padding="sm" shadow="sm" label="Before Saturday">
            <Stack gap="xs">
              <Stack
                direction="row"
                align="center"
                start={<Text size="sm" weight="bold">Before Saturday</Text>}
                end={
                  <Stack direction="row" gap="xs" align="center">
                    <Kbd>⌘</Kbd>
                    <Kbd>Z</Kbd>
                  </Stack>
                }
              />
              <TextArea
                id="sink-saturday-note"
                label="Saturday Checklist"
                variant="plain"
                rows={2}
                value={s.note}
                onChange={(v) => a.setNote({ v })}
              />
              <Divider />
              <Stack
                direction="row"
                align="center"
                start={
                  <Stack direction="row" gap="xs" align="center">
                    <Press id="sink-undo" label={`Undo (${s.undoCount})`} compact variant="outline" disabled={s.undoCount === 0} onPress={() => a.undoNote()}>
                      <Text size="xs" mono>{`↺ ${s.undoCount}`}</Text>
                    </Press>
                    <Press id="sink-redo" label={`Redo (${s.redoCount})`} compact variant="outline" disabled={s.redoCount === 0} onPress={() => a.redoNote()}>
                      <Text size="xs" mono>{`↻ ${s.redoCount}`}</Text>
                    </Press>
                  </Stack>
                }
                end={
                  <Stack direction="row" gap="xs" align="center">
                    <Kbd>TextArea</Kbd>
                    <Kbd>Undo</Kbd>
                  </Stack>
                }
              />
            </Stack>
          </Surface>
        </Stack>
      </Surface>

      <Surface color="surface" radius="lg" padding="md" shadow="sm" label="Type to Jump & Vector Controls">
        <Stack gap="sm">
          <Listbox
            id="sink-currency"
            label="Currency List"
            mode="single"
            selected={[s.currency]}
            options={[...CURRENCIES]}
            onSelectionChange={(ids) => ids[0] && a.setCurrency({ id: ids[0] })}
          />
          <Stack direction="row" gap="xs" align="center">
            <Text size="xs" color="muted">Focus list, type:</Text>
            <Kbd>A</Kbd>
            <Kbd>D</Kbd>
            <Kbd>I</Kbd>
          </Stack>
          <Divider />
          <Stack direction="row" gap="md" align="center">
            <Switch id="sink-sw" label="Live sync" checked={st.focusMode} onChange={(v) => sta.setFocusMode({ v })} />
            <Checkbox id="sink-chk" label="Auto-archive" checked={st.permRead} onChange={(v) => sta.setPermRead({ v })} />
          </Stack>
          <Stack direction="row" gap="md" align="center">
            <Slider id="sink-vol" label="Gain" value={st.volume} width={140} onChange={(v) => sta.setVolume({ v })} />
            <Rating id="sink-rate" label="Craft" value={st.rating} onChange={(v) => sta.setRating({ v })} />
          </Stack>
        </Stack>
      </Surface>
    </Stack>
  );
}
