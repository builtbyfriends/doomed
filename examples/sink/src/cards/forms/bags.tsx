// A small stepper and a checkbox that change the price.
import { Checkbox, feature, flag, number, Stack, Text } from "doomed";
import { Column, Ends, IconTile, Tool, TwoLines } from "../../components/parts";

export const Bags = feature("forms-bags", {
  state: { bags: number(1), priority: flag(false) },
  actions: {
    step: { input: { by: number() }, run: (s, { by }) => { s.bags = Math.max(0, Math.min(3, s.bags + by)); } },
    setPriority: { input: { on: flag() }, run: (s, { on }) => { s.priority = on; } },
  },
  checks: { "it's 0 to 3 bags": (s) => s.bags >= 0 && s.bags <= 3 },
  view: (s, a) => (
    <Column maxWidth={300} gap="md">
      <Ends
        start={<Stack direction="row" gap="sm" align="center"><IconTile name="suitcase-rolling" /><TwoLines title="Checked bags" detail="23 kg each · $35" /></Stack>}
        end={
          <Stack direction="row" gap="xs" align="center">
            <Tool id="bags-less" icon="minus" label="Remove a bag" outline disabled={s.bags === 0} onPress={() => a.step({ by: -1 })} />
            <Text size="sm" mono role="status">{String(s.bags)}</Text>
            <Tool id="bags-more" icon="plus" label="Add a bag" outline disabled={s.bags === 3} onPress={() => a.step({ by: 1 })} />
          </Stack>
        }
      />
      <Ends start={<Checkbox label="Priority boarding" checked={s.priority} onChange={(on) => a.setPriority({ on })} />} end={<Text size="sm" color="muted">+$18</Text>} />
      <Ends start={<Text size="sm" color="muted">Extras</Text>} end={<Text size="md" weight="bold">{`$${s.bags * 35 + (s.priority ? 18 : 0)}`}</Text>} />
    </Column>
  ),
});
