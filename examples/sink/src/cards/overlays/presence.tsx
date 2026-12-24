// A popup built from the foundations.
import { Avatar, feature, flag, Icon, Overlay, Press, Stack, Surface, Text, text, type Signal } from "doomed";
import { Column, Ends } from "../../components/parts";

const STATUS: { id: string; label: string; until: string; color: Signal | "muted" }[] = [
  { id: "available", label: "Available", until: "", color: "success" },
  { id: "focus", label: "Focusing", until: "until 15:00", color: "warning" },
  { id: "meeting", label: "In a meeting", until: "for 45 min", color: "danger" },
  { id: "away", label: "Away", until: "back Monday", color: "muted" },
];

export const Presence = feature("overlays-presence", {
  state: { status: text("focus"), open: flag(false) },
  actions: {
    setOpen: { input: { open: flag() }, run: (s, { open }) => { s.open = open; } },
    set: { input: { to: text() }, run: (s, { to }) => { s.status = to; s.open = false; } },
  },
  view: (s, a) => {
    const now = STATUS.find(({ id }) => id === s.status)!;
    return (
      <Column maxWidth={270} gap="md">
        <Stack direction="row" gap="sm" align="center"><Avatar color="control" name="Hana Novak" size={48} dot={now.color} /><Stack gap="none"><Text size="lg" serif>Hana Novak</Text><Text size="xs" color="muted">Infra · Prague</Text></Stack></Stack>
        <Press id="status-open" label={`Status: ${now.label}`} width="fill" variant="outline" a11y={{ expanded: s.open, controls: "status-list" }} onPress={() => a.setOpen({ open: !s.open })}>
          <Ends start={<Stack direction="row" gap="xs"><Text size="sm" color={now.color}>●</Text><Text size="sm" weight="medium">{now.label}</Text><Text size="sm" color="muted">{now.until}</Text></Stack>} end={<Icon name="caret-down" size={12} color="muted" />} />
        </Press>
        <Overlay label="Set status" open={s.open} kind="popover" anchor="status-open" onDismiss={() => a.setOpen({ open: false })}>
          <Surface id="status-list" radius="lg" padding="xs" border="none" shadow="lg" roving="vertical" active={`status-${s.status}`}>
            <Stack gap="none">
              {STATUS.map(({ id, label, until, color }) => (
                <Press key={id} id={`status-${id}`} label={label} variant="ghost" width="fill" compact selected={id === s.status} onPress={() => a.set({ to: id })}>
                  <Ends start={<Stack direction="row" gap="xs"><Text size="sm" color={color}>●</Text><Text size="sm">{label}</Text></Stack>} end={<Text size="xs" color="muted">{until}</Text>} />
                </Press>
              ))}
            </Stack>
          </Surface>
        </Overlay>
      </Column>
    );
  },
});
