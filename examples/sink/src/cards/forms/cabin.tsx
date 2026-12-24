// Three classes as cards, which are one radio group.
import { choice, feature, Grid, Icon, Press, Stack, Text } from "doomed";
import { Mark } from "../../components/parts";

const CABINS = [
  { id: "economy", label: "Economy", price: "$412", icon: "seat-fill" },
  { id: "premium", label: "Premium", price: "$689", icon: "armchair-fill" },
  { id: "business", label: "Business", price: "$1,940", icon: "bed-fill" },
] as const;

export const Cabin = feature("forms-cabin", {
  state: { cabin: choice(["premium", "economy", "business"]) },
  actions: { choose: { input: { to: choice(["premium", "economy", "business"]) }, run: (s, { to }) => { s.cabin = to; } } },
  view: (s, a) => (
    <Grid columns={3} gap="xs" roving="horizontal" label="Cabin" a11y={{ role: "radiogroup" }}>
      {CABINS.map(({ id, label, price, icon }) => (
        <Press key={id} id={`cabin-${id}`} label={`${label}, ${price}`} compact width="fill" radius="md" variant="outline" color={s.cabin === id ? "accent" : undefined} selected={s.cabin === id} a11y={{ role: "radio", checked: s.cabin === id }} onPress={() => a.choose({ to: id })}>
          <Stack gap="md">
            <Stack direction="row" start={<Icon name={icon} size={20} />} end={<Mark round on={s.cabin === id} />} />
            <Stack gap="none"><Text size="sm" weight="medium">{label}</Text><Text size="lg" serif>{price}</Text></Stack>
          </Stack>
        </Press>
      ))}
    </Grid>
  ),
});
