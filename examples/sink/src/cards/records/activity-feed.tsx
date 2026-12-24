// Settings, and a list of what changed in them.
import { choice, feature, flag, list, number, record, SegmentedControl, Slider, Stack, Surface, Switch, text, Text } from "doomed";
import { Ends } from "../../components/parts";

const clock = (hour: number) => `${Math.floor(hour) % 24}:${hour % 1 ? "30" : "00"}`;
interface Change { id: number; label: string; from: string; to: string }
const note = (s: { changes: Change[] }, label: string, from: string, to: string) => {
  const last = s.changes[0];
  // Dragging the slider is one change.
  if (last?.label === label && label === "Quiet after") last.to = to;
  else s.changes = [{ id: (last?.id ?? 0) + 1, label, from, to }, ...s.changes].slice(0, 5);
};

export const ActivityFeed = feature("collections-activity-feed", {
  state: { digest: flag(true), send: choice(["Daily", "Weekly"]), quiet: number(21), changes: list(record({ id: number(), label: text(), from: text(), to: text() })) },
  actions: {
    setDigest: { input: { on: flag() }, run: (s, { on }) => { note(s, "Email digest", s.digest ? "on" : "off", on ? "on" : "off"); s.digest = on; } },
    setSend: { input: { to: choice(["Daily", "Weekly"]) }, run: (s, { to }) => { if (to !== s.send) note(s, "Send", s.send, to); s.send = to; } },
    setQuiet: { input: { hour: number() }, run: (s, { hour }) => { if (hour !== s.quiet) note(s, "Quiet after", clock(s.quiet), clock(hour)); s.quiet = hour; } },
  },
  view: (s, a) => (
    <Stack gap="md" height="fill">
      <Surface border="none" shadow="md" padding="md">
        <Stack gap="md">
          <Ends start={<Text size="sm">Email digest</Text>} end={<Switch bare id="digest" label="Email digest" checked={s.digest} onChange={(on) => a.setDigest({ on })} />} />
          <Ends start={<Text size="sm">Send</Text>} end={<SegmentedControl id="digest-send" label="Send" value={s.send} options={[{ value: "Daily", label: "Daily" }, { value: "Weekly", label: "Weekly" }]} onChange={(to) => a.setSend({ to })} />} />
          <Stack gap="xs">
            <Ends start={<Text size="sm">Quiet after</Text>} end={<Text size="sm" mono>{clock(s.quiet)}</Text>} />
            <Slider bare id="quiet" label="Quiet after" value={s.quiet} min={18} max={24} step={0.5} width={260} format={clock} onChange={(hour) => a.setQuiet({ hour })} />
          </Stack>
        </Stack>
      </Surface>
      <Text size="xs"><Text color="accent">●</Text>{"  Changes"}</Text>
      {s.changes.length === 0 && <Surface color="surfaceLow" padding="md"><Text size="sm" color="muted" align="center">Change a setting.</Text></Surface>}
      <Stack divided gap="sm">
        {s.changes.map(({ id, label, from, to }) => (
          <Stack key={id} gap="none" motion="spatial">
            <Ends start={<Text size="sm" weight="medium">{label}</Text>} end={<Stack direction="row" gap="xs"><Text size="sm" color="muted" line="through">{from}</Text><Text size="sm">→</Text><Text size="sm" weight="bold">{to}</Text></Stack>} />
            <Text size="xs" color="muted">{label === "Quiet after" ? "you · drag" : "you · press"}</Text>
          </Stack>
        ))}
      </Stack>
    </Stack>
  ),
});
