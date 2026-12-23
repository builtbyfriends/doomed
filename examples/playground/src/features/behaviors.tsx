// Layer 2 interactive feature: pure behaviors (spatialMove, selection, transfer, createChange) + TagCombo.
import {
  Badge,
  Card,
  clearSelection,
  createChange,
  feature,
  Grid,
  isSelected,
  list,
  optional,
  Press,
  selectAll,
  selectItem,
  selectRange,
  spatialMove,
  Stack,
  Surface,
  Text,
  text,
  toggleItem,
  transferItem,
  type PressEvent,
  type SpatialDirection,
  type SpatialItem,
} from "doomed";
import { TagCombo } from "../components/TagCombo";

const SPATIAL_TILES: SpatialItem[] = [
  { id: "A", x: 0, y: 0, width: 100, height: 40 },
  { id: "B", x: 120, y: 0, width: 100, height: 40 },
  { id: "C", x: 0, y: 60, width: 100, height: 40 },
  { id: "D", x: 120, y: 60, width: 100, height: 40 },
];

const SEL_IDS = ["Alpha", "Beta", "Gamma", "Delta"];

export const Behaviors = feature("behaviors", {
  state: {
    spatialId: text("A"),
    selected: { ...list(text()), first: ["Alpha"] },
    anchorId: { ...optional(text()), first: "Alpha" },
    backlog: { ...list(text()), first: ["Spec gesture arena", "Write ARIA audits"] },
    active: { ...list(text()), first: ["Ship playground"] },
    lastChange: text("No change envelopes recorded yet"),
  },
  actions: {
    moveSpatial: {
      input: { dir: text() },
      run: (s, { dir }) => {
        const next = spatialMove(s.spatialId, dir as SpatialDirection, SPATIAL_TILES);
        if (next) {
          const env = createChange(next, `spatial:${dir}`, s.spatialId);
          s.spatialId = next;
          s.lastChange = JSON.stringify(env);
        }
      },
    },
    clickSel: {
      input: { id: text(), mode: text() },
      run: (s, { id, mode }) => {
        const cur = { selected: s.selected, anchorId: s.anchorId };
        const next =
          mode === "range"
            ? selectRange(cur, id, SEL_IDS, { mode: "multiple" })
            : mode === "toggle"
              ? toggleItem(cur, id, { mode: "multiple" })
              : selectItem(cur, id, { mode: "multiple" });
        s.lastChange = JSON.stringify(createChange(next.selected, `selection:${mode}`, s.selected));
        s.selected = next.selected;
        s.anchorId = next.anchorId;
      },
    },
    selAll: {
      run: (s) => {
        const next = selectAll(SEL_IDS, { mode: "multiple" });
        s.selected = next.selected;
        s.anchorId = next.anchorId;
        s.lastChange = JSON.stringify(createChange(next.selected, "selection:all"));
      },
    },
    selClear: {
      run: (s) => {
        const next = clearSelection({ selected: s.selected, anchorId: s.anchorId });
        s.selected = next.selected;
        s.anchorId = next.anchorId;
        s.lastChange = JSON.stringify(createChange(next.selected, "selection:clear"));
      },
    },
    transferForward: {
      run: (s) => {
        if (s.backlog.length === 0) return;
        const moved = transferItem({ backlog: s.backlog, active: s.active }, "backlog", 0, "active", s.active.length);
        s.backlog = moved.backlog!;
        s.active = moved.active!;
        s.lastChange = JSON.stringify(createChange(s.active.length, "transfer:backlog->active"));
      },
    },
    transferBack: {
      run: (s) => {
        if (s.active.length === 0) return;
        const moved = transferItem({ backlog: s.backlog, active: s.active }, "active", 0, "backlog", s.backlog.length);
        s.backlog = moved.backlog!;
        s.active = moved.active!;
        s.lastChange = JSON.stringify(createChange(s.backlog.length, "transfer:active->backlog"));
      },
    },
  },
  view: (s, a) => (
    <Stack gap="md" label="Layer 2 Behaviors">
      <Card
        title="Custom defineInteraction Primitive (TagCombo)"
        subtitle="Composed from popup + roving + typeahead + selection with zero parent feature state"
      >
        <TagCombo id="playground-tags" label="Feature Tags" />
      </Card>

      <Card title="2D spatialMove Behavior" subtitle="Pure geometric nearest-neighbor directional navigation">
        <Stack gap="sm">
          <Grid columns={2} gap="xs">
            {SPATIAL_TILES.map((tile) => (
              <Surface
                key={tile.id}
                color={s.spatialId === tile.id ? "accent" : "surfaceLow"}
                padding="sm"
              >
                <Text weight={s.spatialId === tile.id ? "bold" : "regular"}>{`Tile ${tile.id}`}</Text>
              </Surface>
            ))}
          </Grid>
          <Stack direction="row" gap="xs" align="center">
            <Press label="Spatial Up" variant="outline" compact onPress={() => a.moveSpatial({ dir: "up" })} />
            <Press label="Spatial Down" variant="outline" compact onPress={() => a.moveSpatial({ dir: "down" })} />
            <Press label="Spatial Left" variant="outline" compact onPress={() => a.moveSpatial({ dir: "left" })} />
            <Press label="Spatial Right" variant="outline" compact onPress={() => a.moveSpatial({ dir: "right" })} />
            <Text size="sm" mono>{`Active spatial tile: ${s.spatialId}`}</Text>
          </Stack>
        </Stack>
      </Card>

      <Card title="Selection Behavior (Single / Shift-Range / Cmd-Toggle)" subtitle="Hold Shift or Cmd while clicking pills, or use Select All / Clear">
        <Stack direction="row" gap="xs" align="center">
          {SEL_IDS.map((id) => (
            <Press
              key={id}
              label={`Select ${id}`}
              variant={isSelected(s, id) ? "solid" : "outline"}
              color={isSelected(s, id) ? "accent" : undefined}
              selected={isSelected(s, id)}
              onPress={(ev?: PressEvent) =>
                a.clickSel({ id, mode: ev?.shift ? "range" : ev?.mod ? "toggle" : "single" })
              }
            />
          ))}
          <Press label="Select All" variant="ghost" compact onPress={() => a.selAll()} />
          <Press label="Clear" variant="ghost" compact onPress={() => a.selClear()} />
        </Stack>
      </Card>

      <Card title="Transfer Behavior & createChange Envelope" subtitle="Cross-list pure item transfer + normalized change log">
        <Stack direction="row" gap="md">
          <Surface color="surfaceLow" padding="sm" width="fill" label="Backlog Column">
            <Text weight="bold">{`Backlog (${s.backlog.length})`}</Text>
            {s.backlog.map((item) => (
              <Text key={item} size="sm">{`• ${item}`}</Text>
            ))}
            <Press label="Transfer First" variant="outline" compact disabled={s.backlog.length === 0} onPress={() => a.transferForward()} />
          </Surface>
          <Surface color="surfaceLow" padding="sm" width="fill" label="Active Column">
            <Text weight="bold">{`Active (${s.active.length})`}</Text>
            {s.active.map((item) => (
              <Text key={item} size="sm">{`• ${item}`}</Text>
            ))}
            <Press label="Return First" variant="outline" compact disabled={s.active.length === 0} onPress={() => a.transferBack()} />
          </Surface>
        </Stack>
        <Stack direction="row" gap="xs" align="center">
          <Badge label="createChange" color="info" />
          <Text size="xs" mono color="muted">{s.lastChange}</Text>
        </Stack>
      </Card>
    </Stack>
  ),
});
