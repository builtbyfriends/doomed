// A menu for the priority, made with `defineInteraction`.
import {
  defineInteraction,
  Icon,
  Overlay,
  popupFields,
  Press,
  rovingFields,
  rovingKey,
  Stack,
  Surface,
  Text,
  typeaheadFields,
  typeaheadKey,
  type KeyEvent,
} from "doomed";

const PRIORITIES = [
  { id: "urgent", label: "Urgent" },
  { id: "high", label: "High" },
  { id: "medium", label: "Medium" },
  { id: "low", label: "Low" },
];

export const PriorityPicker = defineInteraction("priority-picker", {
  description: "Anchored priority selector with roving keyboard navigation and typeahead.",
  state: {
    ...popupFields(),
    ...rovingFields(),
    ...typeaheadFields(),
  },
  transitions: {
    toggle: (s, input: { current?: string }) => {
      s.open = !s.open;
      if (s.open && input.current) s.activeId = input.current;
    },
    close: (s) => {
      s.open = false;
    },
    key: (s, input: { key: string; text: string }, ctx) => {
      const moved = rovingKey(s, input.key, PRIORITIES, { orientation: "vertical", loop: true });
      if (moved) {
        s.activeId = moved.activeId;
        return;
      }
      if (input.text.length === 1) {
        const hit = typeaheadKey(s, input.text, PRIORITIES, ctx.now, { activeId: s.activeId });
        if (hit) {
          s.buffer = hit.buffer;
          s.lastAt = hit.lastAt;
          if (hit.matchedId) s.activeId = hit.matchedId;
        }
      }
    },
  },
  view: (s, send, props: { id: string; label: string; value: string; onChange: (priority: string) => void }) => {
    const current = PRIORITIES.find((p) => p.id === props.value)?.label ?? "Medium";
    return (
      <Stack id={props.id} gap="xs">
        <Press
          id={`${props.id}-trigger`}
          label={`${props.label}: ${current}`}
          variant="outline"
          a11y={{ role: "combobox", expanded: s.open, ...(s.open && { controls: `${props.id}-list` }) }}
          onPress={() => send.toggle({ current: props.value })}
        >
          <Stack direction="row" gap="sm" align="center">
            <Text size="sm">{current}</Text>
            <Icon name={s.open ? "chevronUp" : "chevronDown"} size={12} color="muted" />
          </Stack>
        </Press>
        <Overlay
          id={`${props.id}-overlay`}
          label={`${props.label} Options`}
          kind="popover"
          open={s.open}
          anchor={`${props.id}-trigger`}
          placement="bottom-start"
          onDismiss={() => send.close({})}
        >
          <Surface
            id={`${props.id}-list`}
            color="surfaceHigh"
            border="strong"
            radius="md"
            padding="xs"
            roving="vertical"
            a11y={{ role: "listbox" }}
            onKey={(e: KeyEvent) => {
              if (e.key === "Enter" && s.activeId) {
                props.onChange(s.activeId);
                send.close({});
                return true;
              }
              if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End" || e.text.length === 1) {
                send.key({ key: e.key, text: e.text });
                return true;
              }
            }}
          >
            {PRIORITIES.map((p) => (
              <Press
                key={p.id}
                id={`${props.id}-opt-${p.id}`}
                label={p.label}
                variant="ghost"
                compact
                width="fill"
                selected={p.id === (s.activeId ?? props.value)}
                a11y={{ role: "option" }}
                onPress={() => {
                  props.onChange(p.id);
                  send.close({});
                }}
              >
                <Text size="sm">{p.label}</Text>
              </Press>
            ))}
          </Surface>
        </Overlay>
      </Stack>
    );
  },
});
