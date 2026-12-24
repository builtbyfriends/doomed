// A big number to step, and the dates that follow from it.
import { feature, number, Stack, Surface, Text } from "doomed";
import { Tool } from "../../components/parts";

const DAY = 86_400_000;
const CHECK_IN = Date.UTC(2026, 7, 14);
const dates = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

export const Nights = feature("forms-nights", {
  state: { nights: number(3) },
  actions: { step: { input: { by: number() }, run: (s, { by }) => { s.nights = Math.max(1, Math.min(21, s.nights + by)); } } },
  checks: { "it's 1 to 21 nights": (s) => s.nights >= 1 && s.nights <= 21 },
  view: (s, a) => (
    <Stack align="center" gap="md">
      <Stack
        direction="row"
        gap="lg"
        align="center"
        onKey={(e) => {
          const by = { ArrowUp: 1, ArrowDown: -1 }[e.key];
          if (by) a.step({ by });
          return Boolean(by);
        }}
      >
        <Tool id="nights-less" icon="minus" label="One night fewer" outline round disabled={s.nights <= 1} onPress={() => a.step({ by: -1 })} />
        <Stack align="center" gap="none">
          <Text size="xl" serif role="status">{String(s.nights)}</Text>
          <Text size="sm" color="muted">{s.nights === 1 ? "night" : "nights"}</Text>
        </Stack>
        <Tool id="nights-more" icon="plus" label="One more night" outline round disabled={s.nights >= 21} onPress={() => a.step({ by: 1 })} />
      </Stack>
      <Surface border="none" color="control" radius="full" padding="xs"><Text size="sm" color="muted">{`  ${dates.format(CHECK_IN)} → ${dates.format(CHECK_IN + s.nights * DAY)}  `}</Text></Surface>
    </Stack>
  ),
});
