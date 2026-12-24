// A small form in a popover.
import { feature, flag, Popover, Press, Stack, Text, text } from "doomed";
import { Action, Column, Ends, Labeled } from "../../components/parts";

const SLOTS = [
  { id: "tonight", day: "Tonight", time: "22:00" },
  { id: "tomorrow", day: "Tomorrow", time: "07:30" },
  { id: "monday", day: "Monday", time: "10:00" },
];

export const Schedule = feature("overlays-schedule", {
  state: { open: flag(false), pick: text("tomorrow"), scheduled: text("") },
  actions: {
    setOpen: { input: { open: flag() }, run: (s, { open }) => { s.open = open; } },
    choose: { input: { to: text() }, run: (s, { to }) => { s.pick = to; } },
    schedule: { run: (s) => { s.scheduled = s.pick; s.open = false; } },
  },
  view: (s, a) => {
    const slot = SLOTS.find(({ id }) => id === s.scheduled);
    return (
      <Column maxWidth={250}>
        <Stack gap="xs">
          <Labeled icon="git-pull-request-fill" color="muted" tint="accent">Release</Labeled>
          <Text size="xl" serif>v2.14.0</Text>
          <Text size="sm" color="muted" role="status">{slot ? `Ships ${slot.day.toLowerCase()} at ${slot.time}` : "12 commits since v2.13.2"}</Text>
        </Stack>
        <Stack direction="row"><Action variant="outline" id="schedule-open" icon="calendar-blank" label={slot ? "Reschedule" : "Schedule"} onPress={() => a.setOpen({ open: !s.open })} /></Stack>
        <Popover id="schedule" label="Ship v2.14.0" open={s.open} anchor="schedule-open" placement="bottom-start" onDismiss={() => a.setOpen({ open: false })}>
          <Stack gap="none"><Text size="sm" weight="bold">Ship v2.14.0</Text><Text size="xs" color="muted">Rolls out to all regions.</Text></Stack>
          <Stack gap="xs" roving="vertical" label="Release time" a11y={{ role: "radiogroup" }}>
            {SLOTS.map(({ id, day, time }) => (
              <Press key={id} id={`slot-${id}`} label={`${day} ${time}`} width="fill" compact selected={s.pick === id} a11y={{ role: "radio", checked: s.pick === id }} onPress={() => a.choose({ to: id })}>
                <Ends start={<Text size="sm">{day}</Text>} end={<Text size="xs" mono color="muted">{time}</Text>} />
              </Press>
            ))}
          </Stack>
          <Action wide label="Schedule release" onPress={() => a.schedule()} />
        </Popover>
      </Column>
    );
  },
});
