// Layer 2 custom interactive primitive composed in src/components/ using defineInteraction.
import {
  Badge,
  defineInteraction,
  isSelected,
  Overlay,
  popupFields,
  Press,
  rovingFields,
  rovingKey,
  selectionFields,
  Stack,
  Surface,
  Text,
  toggleItem,
  typeaheadFields,
  typeaheadKey,
  type KeyEvent,
} from "doomed";

const TAG_OPTIONS = [
  { id: "Deterministic", label: "Deterministic" },
  { id: "Zero-Hooks", label: "Zero-Hooks" },
  { id: "Accessible", label: "Accessible" },
  { id: "Replayable", label: "Replayable" },
  { id: "Tree-Shakeable", label: "Tree-Shakeable" },
];

export const TagCombo = defineInteraction("tag-combo", {
  description: "Multi-select tag picker composed from popup + roving + typeahead + selection behaviors.",
  state: {
    ...popupFields(),
    ...rovingFields("Deterministic"),
    ...typeaheadFields(),
    ...selectionFields([]),
  },
  transitions: {
    toggle: (s) => {
      s.open = !s.open;
    },
    close: (s) => {
      s.open = false;
    },
    toggleTag: (s, input: { id: string }) => {
      const next = toggleItem({ selected: s.selected, anchorId: s.anchorId }, input.id, { mode: "multiple" });
      s.selected = next.selected;
      s.anchorId = next.anchorId;
      s.activeId = input.id;
    },
    key: (s, input: { key: string; text: string }, ctx) => {
      const moved = rovingKey(s, input.key, TAG_OPTIONS, { orientation: "vertical", loop: true });
      if (moved) {
        s.activeId = moved.activeId;
        return;
      }
      if (input.text.length === 1) {
        const hit = typeaheadKey(s, input.text, TAG_OPTIONS, ctx.now, { activeId: s.activeId });
        if (hit) {
          s.buffer = hit.buffer;
          s.lastAt = hit.lastAt;
          if (hit.matchedId) s.activeId = hit.matchedId;
        }
      }
    },
  },
  view: (s, send, props: { id: string; label: string }) => (
    <Stack id={props.id} gap="sm" label={props.label}>
      <Stack direction="row" gap="sm" align="center">
        <Press
          id={`${props.id}-trigger`}
          label={props.label}
          variant="outline"
          a11y={{ role: "combobox", expanded: s.open, ...(s.open && { controls: `${props.id}-listbox` }) }}
          onPress={() => send.toggle({})}
        >
          <Stack direction="row" gap="sm" align="center">
            <Text size="sm">{`${props.label} (${s.selected.length})`}</Text>
            <Text size="xs" color="muted">{s.open ? "▴" : "▾"}</Text>
          </Stack>
        </Press>
        <Text size="sm" color="muted">
          {s.selected.length > 0 ? `Selected tags: ${s.selected.join(", ")}` : "Selected tags: none"}
        </Text>
      </Stack>
      {s.selected.length > 0 && (
        <Stack direction="row" gap="xs">
          {s.selected.map((tag) => (
            <Badge key={tag} label={tag} color="accent" />
          ))}
        </Stack>
      )}
      <Overlay
        id={`${props.id}-overlay`}
        label={`${props.label} Popover`}
        kind="popover"
        open={s.open}
        anchor={`${props.id}-trigger`}
        placement="bottom-start"
        onDismiss={() => send.close({})}
      >
        <Surface
          id={`${props.id}-listbox`}
          color="surfaceHigh"
          border="strong"
          radius="md"
          padding="xs"
          roving="vertical"
          a11y={{ role: "listbox" }}
          onKey={(e: KeyEvent) => {
            if ((e.key === "Enter" || e.key === " ") && s.activeId) {
              send.toggleTag({ id: s.activeId });
              return true;
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End" || e.text.length === 1) {
              send.key({ key: e.key, text: e.text });
              return true;
            }
          }}
        >
          {TAG_OPTIONS.map((opt) => {
            const picked = isSelected(s, opt.id);
            return (
              <Press
                key={opt.id}
                id={`${props.id}-opt-${opt.id}`}
                label={opt.label}
                variant="ghost"
                selected={picked || s.activeId === opt.id}
                a11y={{ role: "option" }}
                onPress={() => send.toggleTag({ id: opt.id })}
              >
                <Text size="sm">{`${picked ? "✓ " : "  "}${opt.label}`}</Text>
              </Press>
            );
          })}
        </Surface>
      </Overlay>
    </Stack>
  ),
});
