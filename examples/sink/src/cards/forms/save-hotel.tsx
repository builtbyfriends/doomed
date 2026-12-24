// A heart that is on or off.
import { feature, flag, IconButton, Stack, Text } from "doomed";
import { Ends, Labeled, Panel } from "../../components/parts";

export const SaveHotel = feature("forms-save-hotel", {
  state: { saved: flag(false) },
  actions: { toggle: { run: (s) => { s.saved = !s.saved; } } },
  view: (s, a) => (
    <Panel maxWidth={290} padding="md">
      <Stack gap="lg">
        <Stack
          direction="row"
          start={<Stack gap="xs"><Text size="lg" serif>Casa Albergaria Dona Sofia</Text><Labeled icon="star-fill" size="xs" color="muted">Porto, Ribeira · 4.8</Labeled></Stack>}
          end={<IconButton id="hotel-save" icon={s.saved ? "heart-fill" : "heart"} label="Save hotel" color={s.saved ? "danger" : undefined} variant="outline" round onPress={() => a.toggle()} />}
        />
        <Ends start={<Text size="sm" color="muted"><Text color="text" weight="bold">€186</Text> / night</Text>} end={<Text size="xs" color="muted" role="status">{s.saved ? "Saved to Summer in Portugal" : ""}</Text>} />
      </Stack>
    </Panel>
  ),
});
