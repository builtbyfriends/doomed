// A date and a time to type or step, and what they mean.
import { DateInput, Divider, feature, Stack, Text, text, TimeInput } from "doomed";
import { Column, Labeled } from "../../components/parts";

const OPENS = "06:00";
const CLOSES = "23:00";
const days = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const times = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });

function summary(date: string, time: string): string {
  if (!date || !time) return "Pick a day and time.";
  if (time < OPENS || time > CLOSES) return "The desk is open 6 AM to 11 PM.";
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const at = Date.UTC(year!, month! - 1, day, hour, minute);
  return `${days.format(at)} at ${times.format(at)}`;
}

export const PickupTime = feature("forms-pickup-time", {
  state: { date: text("2026-11-20"), time: text("14:30") },
  actions: {
    setDate: { input: { to: text() }, run: (s, { to }) => { s.date = to; } },
    setTime: { input: { to: text() }, run: (s, { to }) => { s.time = to; } },
  },
  view: (s, a) => (
    <Column maxWidth={302} gap="md">
      <Labeled icon="van-fill" weight="medium">Lisbon Airport, Terminal 1</Labeled>
      <Stack direction="row" gap="sm">
        <Stack gap="xs">
          <Text size="xs" color="muted">Date</Text>
          <DateInput id="pickup-date" label="Date" order="mdy" value={s.date} onChange={(to) => a.setDate({ to })} />
        </Stack>
        <Stack gap="xs">
          <Text size="xs" color="muted">Time</Text>
          <TimeInput id="pickup-time" label="Time" hour12 value={s.time} onChange={(to) => a.setTime({ to })} />
        </Stack>
      </Stack>
      <Divider />
      <Text size="sm" color="muted" role="status">{summary(s.date, s.time)}</Text>
    </Column>
  ),
});
