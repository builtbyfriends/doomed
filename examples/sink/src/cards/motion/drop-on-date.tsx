// An event to drop on a day. Near an edge, the list scrolls by itself.
import { feature, number, optional, Press, Scroll, Stack, Surface, Text, text } from "doomed";
import { Ends } from "../../components/parts";

const DAYS = Array.from({ length: 14 }, (_, i) => ({ id: `nov-${9 + i}`, label: `${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i % 7]} ${9 + i}` }));
const HEIGHT = 170;
const END = DAYS.length * 36 - HEIGHT;

export const DropOnDate = feature("motion-dates", {
  state: { day: optional(text()), over: text(""), top: number(0), speed: number(0) },
  actions: {
    hover: { input: { day: text(), speed: number() }, run: (s, { day, speed }) => { s.over = day; s.speed = speed; } },
    put: { input: { day: text() }, run: (s, { day }) => { s.day = day; s.over = ""; s.speed = 0; } },
    scrolled: { input: { top: number() }, run: (s, { top }) => { s.top = top; } },
  },
  timers: { scroll: { every: (s) => (s.speed ? "frame" : null), run: (s) => { s.top = Math.max(0, Math.min(END, s.top + s.speed)); } } },
  view: (s, a) => (
    <Stack direction="row" gap="md" align="center">
      <Stack width="fill" gap="xs">
        <Text size="xs" color="muted">Unscheduled</Text>
        <Press
          id="walkthrough"
          label="Studio walkthrough, drag onto a date"
          variant="outline"
          drag="both"
          onPress={() => { }}
          onDragMove={(e) => {
            const day = e.over.find(({ id }) => id.startsWith("nov-"))?.id ?? "";
            const at = e.over.find(({ id }) => id === "november")?.ratioY ?? 0.5;
            const speed = at < 0.15 ? -5 : at > 0.85 ? 5 : 0;
            if (day !== s.over || speed !== s.speed) a.hover({ day, speed });
          }}
          onDragEnd={(e) => { if (!e.cancelled && s.over) a.put({ day: s.over }); else a.hover({ day: "", speed: 0 }); }}
        >
          <Stack gap="none"><Text size="sm" weight="medium">Studio walkthrough</Text><Text size="xs" mono color="muted">1 h · Room 2</Text></Stack>
        </Press>
      </Stack>
      <Stack width="fill">
        <Surface padding="xs" radius="md" border="none" shadow="sm">
          <Scroll id="november" label="November" maxHeight={HEIGHT} gap="none" roving="vertical" scrollTop={s.top} onScroll={(top) => a.scrolled({ top })}>
            {DAYS.map(({ id, label }) => (
              <Press key={id} id={id} label={`Schedule on ${label}`} variant="ghost" compact width="fill" selected={s.over === id} onPress={() => a.put({ day: id })}>
                <Ends start={<Text size="xs" mono>{label}</Text>} end={s.day === id ? <Text size="xs" color="accent">● Walk</Text> : undefined} />
              </Press>
            ))}
          </Scroll>
        </Surface>
      </Stack>
    </Stack>
  ),
});
