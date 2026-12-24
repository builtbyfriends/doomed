// A small stepper and a checkbox that change the price.
import { Checkbox, Divider, feature, flag, number, Stack, Text } from "doomed";
import { Column, Ends, IconTile, Stepper, TwoLines } from "../../components/parts";

export const Bags = feature("forms-bags", {
  state: { bags: number(1), priority: flag(false) },
  actions: {
    step: { input: { by: number() }, run: (s, { by }) => { s.bags = Math.max(0, Math.min(3, s.bags + by)); } },
    setPriority: { input: { on: flag() }, run: (s, { on }) => { s.priority = on; } },
  },
  checks: { "it's 0 to 3 bags": (s) => s.bags >= 0 && s.bags <= 3 },
  view: (s, a) => (
    <Column maxWidth={270}>
      <Ends
        start={<Stack direction="row" gap="sm" align="center"><IconTile name="suitcase-rolling-fill" fill={0xfde4da} color="accent" /><TwoLines title="Checked bags" detail="23 kg each · $35" /></Stack>}
        end={<Stepper id="bags" less="Remove a bag" more="Add a bag" value={s.bags} min={0} max={3} onStep={(by) => a.step({ by })} />}
      />
      <Ends start={<Checkbox size="sm" label="Priority boarding" checked={s.priority} onChange={(on) => a.setPriority({ on })} />} end={<Text size="sm" color="muted">+$18</Text>} />
      <Divider />
      <Ends start={<Text size="sm" color="muted">Extras</Text>} end={<Text size="lg" serif>{`$${s.bags * 35 + (s.priority ? 18 : 0)}`}</Text>} />
    </Column>
  ),
});
