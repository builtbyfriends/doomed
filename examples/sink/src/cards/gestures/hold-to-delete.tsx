// A button that only works after it was held for a while.
import { feature, flag, HoldPress, Stack, Surface, Text } from "doomed";
import { Action, Column, IconTile, TwoLines } from "../../components/parts";

export const HoldToDelete = feature("motion-hold", {
  state: { early: flag(false), deleted: flag(false) },
  actions: {
    remove: { run: (s, _input, { ui }) => { s.deleted = true; s.early = false; ui.focus("hold-undo"); } },
    letGo: { run: (s) => { s.early = true; } },
    undo: { run: (s, _input, { ui }) => { s.deleted = false; s.early = false; ui.focus("hold-delete"); } },
  },
  view: (s, a) => (
    <Column maxWidth={260} gap="md">
      <Surface padding="sm" border="none" shadow="sm">
        <Stack direction="row" gap="sm" align="center">
          <IconTile name="trash" color="danger" soft />
          <TwoLines title="acme-storefront" detail="Production · 128 deploys" weight="bold" />
        </Stack>
      </Surface>
      {s.deleted ? (
        <Stack direction="row" gap="sm" align="center" start={<Text size="sm" role="status">Project deleted.</Text>} end={<Action id="hold-undo" compact variant="ghost" icon="arrow-counter-clockwise" label="Undo" onPress={() => a.undo()} />} />
      ) : (
        <Stack gap="xs">
          <HoldPress id="hold-delete" label="Delete project" onHold={() => a.remove()} onEarly={() => a.letGo()} />
          <Text size="xs" align="center" color={s.early ? "danger" : "muted"}>{s.early ? "Keep holding to delete." : "Press and hold. Esc cancels."}</Text>
        </Stack>
      )}
    </Column>
  ),
});
