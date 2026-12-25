// A light or a dark ticket, whatever the rest of the page is.
import { choice, feature, Press, Stack, Surface, Text } from "doomed";
import { Column, Labeled } from "../../components/parts";

const SCHEMES = [{ id: "light", label: "Light", icon: "sun" }, { id: "dark", label: "Dark", icon: "moon" }, { id: "auto", label: "Auto", icon: "desktop" }] as const;

export const SchemeScope = feature("language-scheme", {
  state: { scheme: choice(["dark", "light", "auto"]) },
  actions: { choose: { input: { scheme: choice(["dark", "light", "auto"]) }, run: (s, { scheme }) => { s.scheme = scheme; } } },
  view: (s, a) => (
    <Column maxWidth={270}>
      <Surface palette="ticket" theme={s.scheme === "auto" ? "system" : s.scheme} color="surface" radius="md" padding="sm" border="none" shadow="md" label="Ticket">
        <Stack gap="md">
          <Surface color="surfaceHigh" radius="sm" padding="sm">
            <Stack gap="none">
              <Text size="xs" weight="bold" color="muted">Nightjet 466</Text>
              <Text size="md" weight="bold">Wien Hbf → Venezia</Text>
              <Text size="xs" mono color="muted">Couchette 4 · 21:27</Text>
            </Stack>
          </Surface>
          <Stack direction="row" gap="xs" roving="horizontal" active={`scheme-${s.scheme}`} label="Color scheme" a11y={{ role: "radiogroup" }}>
            {SCHEMES.map(({ id, label, icon }, i) => (
              <Press key={id} id={`scheme-${id}`} label={label} compact variant={id === s.scheme ? "default" : "ghost"} a11y={{ role: "radio", checked: id === s.scheme }} onPress={() => a.choose({ scheme: id })} onKey={(e) => { const by = { ArrowRight: 1, ArrowLeft: 2 }[e.key]; if (!by) return; a.choose({ scheme: SCHEMES[(i + by) % 3]!.id }); return true; }}>
                <Labeled icon={icon} size="xs">{label}</Labeled>
              </Press>
            ))}
          </Stack>
        </Stack>
      </Surface>
    </Column>
  ),
});
