// A list to put in order: drag a row, or press Alt and an arrow.
import { feature, Icon, list, ReorderList, Stack, text } from "doomed";
import { Column, Labeled } from "../../components/parts";
import type { SinkIcon } from "../../icons";

const LAYERS: { id: string; label: string; icon: SinkIcon }[] = [
  { id: "headline", label: "Sale headline", icon: "text-t" },
  { id: "shot", label: "Product shot", icon: "image" },
  { id: "badge", label: "Price badge", icon: "seal-percent" },
  { id: "fill", label: "Gradient fill", icon: "gradient" },
];

export const SortableLayers = feature("motion-layers", {
  state: { order: { ...list(text()), first: LAYERS.map(({ id }) => id) } },
  actions: { reorder: { input: { order: list(text()) }, run: (s, { order }) => { s.order = order; } } },
  view: (s, a) => (
    <Column maxWidth={250}>
      <ReorderList
        id="poster"
        label="Poster layers"
        items={s.order.map((id) => LAYERS.find((layer) => layer.id === id)!)}
        onReorder={(items) => a.reorder({ order: items.map(({ id }) => id) })}
        renderItem={({ label, icon }) => (
          <Stack direction="row" gap="sm" align="center">
            <Icon name="dots-six-vertical" color="muted" />
            <Labeled icon={icon}>{label}</Labeled>
          </Stack>
        )}
      />
    </Column>
  ),
});
