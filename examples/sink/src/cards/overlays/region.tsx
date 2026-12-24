// A dialog that gives back a value.
import { Dialog, feature, flag, Press, Stack, Text, text } from "doomed";
import { Action, Column, Ends, Labeled } from "../../components/parts";

const REGIONS = [
  { id: "iad1", city: "Washington, D.C.", ms: "18 ms" },
  { id: "sfo1", city: "San Francisco", ms: "64 ms" },
  { id: "fra1", city: "Frankfurt", ms: "97 ms" },
  { id: "hnd1", city: "Tokyo", ms: "152 ms" },
];

export const Region = feature("overlays-region", {
  state: { region: text("fra1"), moving: text(""), open: flag(false) },
  actions: {
    setOpen: { input: { open: flag() }, run: (s, { open }) => { s.open = open; } },
    move: { input: { to: text() }, run: (s, { to }) => { s.open = false; if (to !== s.region) s.moving = to; } },
  },
  timers: { copy: { every: (s) => (s.moving ? 1400 : null), run: (s) => { s.region = s.moving; s.moving = ""; } } },
  checks: { "the region exists": (s) => REGIONS.some(({ id }) => id === s.region) },
  view: (s, a) => (
    <Column maxWidth={240}>
      <Stack gap="xs">
        <Labeled icon="database-fill" mono>pg-main</Labeled>
        <Text size="xl" serif role="status">{s.moving ? "Migrating…" : REGIONS.find(({ id }) => id === s.region)!.city}</Text>
        <Text size="sm" color="muted">{s.moving ? `Copying to ${s.moving}, writes paused` : `${s.region} · primary · 2.4 GB`}</Text>
      </Stack>
      <Stack direction="row"><Action variant="outline" id="region-open" label="Move region…" disabled={s.moving !== ""} onPress={() => a.setOpen({ open: true })} /></Stack>
      <Dialog id="region" title="Move pg-main" open={s.open} onDismiss={() => a.setOpen({ open: false })}>
        <Text size="sm" color="muted">Pick the region nearest your traffic.</Text>
        <Stack gap="xs" roving="vertical" label="Regions">
          {REGIONS.map(({ id, city, ms }) => (
            <Press key={id} id={`region-${id}`} label={city} width="fill" variant="ghost" selected={id === s.region} onPress={() => a.move({ to: id })}>
              <Ends start={<Stack direction="row" gap="sm" align="center"><Text size="xs" mono color="muted">{id}</Text><Text size="sm">{city}</Text></Stack>} end={<Text size="xs" color="muted">{id === s.region ? `✓ ${ms}` : ms}</Text>} />
            </Press>
          ))}
        </Stack>
      </Dialog>
    </Column>
  ),
});
