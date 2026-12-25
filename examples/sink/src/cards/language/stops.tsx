// Stops to remove. The focus goes to the next one.
import { feature, IconButton, Kbd, list, Press, Stack, Surface, Text, text } from "doomed";
import { Action, Column, Ends } from "../../components/parts";

const DAYS: Record<string, string> = { Bruges: "Mon", Ghent: "Tue", Antwerp: "Thu", Delft: "Fri", Utrecht: "Sun" };

export const Stops = feature("language-stops", {
  state: { stops: { ...list(text()), first: Object.keys(DAYS) }, at: text("Bruges") },
  actions: {
    remove: {
      input: { stop: text() },
      run: (s, { stop }, { ui }) => {
        const at = s.stops.indexOf(stop);
        s.stops = s.stops.filter((other) => other !== stop);
        const next = s.stops[at] ?? s.stops.at(-1);
        s.at = next ?? "Bruges";
        ui.focus(next ?? "Restore the route");
      },
    },
    restore: { run: (s, _input, { ui }) => { s.stops = Object.keys(DAYS); s.at = "Bruges"; ui.focus("Bruges"); } },
  },
  view: (s, a) => (
    <Column maxWidth={260} gap="xs">
      <Surface color="surfaceHigh" border="none" padding="xs">
        <Stack gap="none" roving="vertical" active={`stop-${s.at}`} label="Itinerary" a11y={{ role: "listbox" }}>
          {s.stops.map((stop) => (
            <Press key={stop} id={`stop-${stop}`} label={stop} variant="ghost" compact padding={{ x: "xs", y: "none" }} width="fill" motion="spatial" a11y={{ role: "option" }} onPress={() => { }} onKey={(e) => { if (e.key !== "Delete" && e.key !== "Backspace") return; a.remove({ stop }); return true; }}>
              <Ends start={<Stack direction="row" gap="sm" align="center"><Text size="xs" mono color="muted">{DAYS[stop]!}</Text><Text size="sm" weight="medium">{stop}</Text></Stack>} end={<IconButton icon="x" label={`Remove ${stop}`} onPress={() => a.remove({ stop })} />} />
            </Press>
          ))}
        </Stack>
      </Surface>
      {s.stops.length ? (
        <Ends start={<Stack direction="row" gap="xs" align="center"><Text size="xs" color="muted">Focus a stop, press</Text><Kbd>Delete</Kbd></Stack>} end={s.stops.length < 5 ? <Action compact variant="ghost" label="Restore" onPress={() => a.restore()} /> : undefined} />
      ) : (
        <Stack align="center"><Action variant="outline" icon="arrow-counter-clockwise" label="Restore the route" onPress={() => a.restore()} /></Stack>
      )}
    </Column>
  ),
});
