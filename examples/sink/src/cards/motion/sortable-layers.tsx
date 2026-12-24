// A list to put in order: drag a row, or press Alt and an arrow.
import { feature, Icon, list, ReorderList, Stack, Text, text } from "doomed";
import { Column, IconTile } from "../../components/parts";
import type { SinkIcon } from "../../icons";

const LAYERS: { id: string; label: string; icon: SinkIcon }[] = [
  { id: "headline", label: "Sale headline", icon: "text-t-fill" },
  { id: "shot", label: "Product shot", icon: "image-fill" },
  { id: "badge", label: "Price badge", icon: "seal-percent-fill" },
  { id: "fill", label: "Gradient fill", icon: "gradient-fill" },
];

export const SortableLayers = feature("motion-layers", {
  state: { order: { ...list(text()), first: LAYERS.map(({ id }) => id) } },
  actions: { reorder: { input: { order: list(text()) }, run: (s, { order }) => { s.order = order; } } },
  view: (s, a) => (
    <Column maxWidth={270}>
      <ReorderList
        id="poster"
        label="Poster layers"
        items={s.order.map((id) => LAYERS.find((layer) => layer.id === id)!)}
        onReorder={(items) => a.reorder({ order: items.map(({ id }) => id) })}
        renderItem={({ label, icon }) => (
          <Stack direction="row" gap="sm" align="center">
            <Icon name="dots-six-vertical" color="muted" />
            <IconTile name={icon} size={24} soft color="accent" />
            <Text size="sm" weight="medium">{label}</Text>
          </Stack>
        )}
      />
    </Column>
  ),
});
