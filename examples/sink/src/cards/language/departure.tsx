// A date to type as people in Switzerland do, or to pick from a calendar.
import { Calendar, feature, flag, IconButton, Input, Popover, Stack, Text, text } from "doomed";
import { Column, Framed } from "../../components/parts";
import { formatDate, parseDate } from "../../dates";

const show = (iso: string) => formatDate(iso, "de-CH", { day: "2-digit", month: "2-digit", year: "numeric" });

export const Departure = feature("language-departure", {
  state: { day: text("2026-12-18"), typed: text("18.12.2026"), open: flag(false) },
  actions: {
    type: { input: { typed: text() }, run: (s, { typed }) => { s.typed = typed; s.day = parseDate(typed, "de-CH") ?? s.day; } },
    finish: { run: (s) => { s.typed = show(s.day); } },
    pick: { input: { day: text() }, run: (s, { day }) => { Object.assign(s, { day, typed: show(day), open: false }); } },
    open: { input: { open: flag() }, run: (s, { open }) => { s.open = open; } },
  },
  view: (s, a) => (
    <Column maxWidth={256}>
      <Text size="xs" weight="medium">Train from Zürich</Text>
      <Stack id="departure">
        <Framed end={<IconButton icon="calendar-blank-fill" label="Open calendar" onPress={() => a.open({ open: !s.open })} />}>
          <Input label="Train from Zürich" variant="plain" width="fill" value={s.typed} onChange={(typed) => a.type({ typed })} onSubmit={() => a.finish()} />
        </Framed>
      </Stack>
      <Text size="xs" color={parseDate(s.typed, "de-CH") ? "muted" : "danger"}>Type it like 18.12.2026</Text>
      <Popover id="departure-days" label="Calendar" open={s.open} anchor="departure" onDismiss={() => a.open({ open: false })}>
        <Calendar id="departure-calendar" label="Departure" value={s.day} onChange={(day) => a.pick({ day })} />
      </Popover>
    </Column>
  ),
});
