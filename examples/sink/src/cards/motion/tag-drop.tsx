// Labels to drop on a task. A press adds them too.
import { feature, flag, list, Press, Stack, Surface, Text, text } from "doomed";
import { Column, Labeled } from "../../components/parts";

const LABELS = ["Urgent", "Research", "Copy"];

export const TagDrop = feature("motion-tags", {
  state: { tags: { ...list(text()), first: ["Web"] }, over: flag(false) },
  actions: {
    hover: { input: { on: flag() }, run: (s, { on }) => { s.over = on; } },
    add: { input: { tag: text() }, run: (s, { tag }) => { if (!s.tags.includes(tag)) s.tags.push(tag); s.over = false; } },
    remove: { input: { tag: text() }, run: (s, { tag }) => { s.tags = s.tags.filter((other) => other !== tag); } },
  },
  view: (s, a) => (
    <Column maxWidth={290} gap="md">
      <Stack direction="row" gap="xs" label="Labels">
        {LABELS.map((tag) => (
          <Press
            key={tag}
            id={`label-${tag}`}
            label={tag}
            compact
            variant="outline"
            radius="full"
            drag="both"
            disabled={s.tags.includes(tag)}
            onPress={() => a.add({ tag })}
            onDragMove={(e) => { const on = e.over.some(({ id }) => id === "tag-task"); if (on !== s.over) a.hover({ on }); }}
            onDragEnd={(e) => { if (!e.cancelled && e.over.some(({ id }) => id === "tag-task")) a.add({ tag }); else a.hover({ on: false }); }}
          >
            <Labeled icon="dots-six-vertical" size="xs">{tag}</Labeled>
          </Press>
        ))}
      </Stack>
      <Surface id="tag-task" radius="md" padding="md" shadow="md" color={s.over ? "surfaceHigh" : "surface"} border={s.over ? "strong" : "default"} label="Redesign pricing page">
        <Stack gap="sm">
          <Text size="sm" weight="bold">Redesign pricing page</Text>
          <Stack direction="row" gap="xs">
            {s.tags.map((tag) => <Press key={tag} label={`Remove ${tag}`} compact radius="sm" color="accent" selected motion="spatial" onPress={() => a.remove({ tag })}><Text size="xs">{`${tag} ×`}</Text></Press>)}
            {s.tags.length === 0 && <Text size="xs" color="muted">No labels</Text>}
          </Stack>
        </Stack>
      </Surface>
    </Column>
  ),
});
