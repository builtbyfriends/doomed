// Theme and accent for one part of the screen.
import { Canvas, choice, feature, Press, SegmentedControl, Stack, Surface, Text } from "doomed";
import { Ends, Initials, Labeled } from "../../components/parts";
import type { SinkIcon } from "../../icons";

const ACCENTS = [
  { id: "iris", label: "Iris", color: 0x5b5bd6 },
  { id: "moss", label: "Moss", color: 0x3f7a3f },
  { id: "ember", label: "Ember", color: 0xc2410c },
] as const;
const BARS = [38, 52, 44, 61, 57, 72, 66, 84];
const STATS = [["Orders", "1,284"], ["Refunds", "12"], ["Avg. order", "$37.50"]];
const PEOPLE = [["Mira Okafor", "$1,240"], ["Tomás Lindqvist", "$860"], ["Aiko Sato", "$615"]];
const PLACES: { icon: SinkIcon; label: string }[] = [{ icon: "house", label: "Home" }, { icon: "chart-bar", label: "Reports" }, { icon: "users", label: "Customers" }];

export const Theme = feature("overlays-theme", {
  state: { scheme: choice(["system", "light", "dark"]), accent: choice(["iris", "moss", "ember"]) },
  actions: {
    setScheme: { input: { to: choice(["system", "light", "dark"]) }, run: (s, { to }) => { s.scheme = to; } },
    setAccent: { input: { to: choice(["iris", "moss", "ember"]) }, run: (s, { to }) => { s.accent = to; } },
  },
  view: (s, a) => (
    <Stack align="center">
      <Stack maxWidth={560} width="fill" gap="sm">
        <Ends
          start={<SegmentedControl id="theme-scheme" label="Theme" value={s.scheme} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "system", label: "System" }]} onChange={(to) => a.setScheme({ to })} />}
          end={
            <Stack direction="row" gap="xs" label="Accent" a11y={{ role: "radiogroup" }}>
              {ACCENTS.map(({ id, label, color }) => (
                <Press key={id} id={`accent-${id}`} label={label} compact radius="full" variant="ghost" a11y={{ role: "radio", checked: s.accent === id }} onPress={() => a.setAccent({ to: id })}>
                  <Canvas plain label={label} width={22} height={22} shapes={[{ circle: true, x: 11, y: 11, radius: 11, color }, ...(s.accent === id ? [{ points: [7, 11.5, 10, 14.5, 15.5, 8], stroke: 2, color: 0xffffff }] : [])]} />
                </Press>
              ))}
            </Stack>
          }
        />
        <Text size="xs" color="muted" role="status">{s.scheme === "system" ? "Your system is light right now" : "Only the preview changes"}</Text>
        <Surface palette={`${s.accent}-${s.scheme === "dark" ? "dark" : "light"}`} color="surfaceLow" radius="lg" padding="md" label="Preview">
          <Stack direction="row" gap="md">
            <Stack gap="md" maxWidth={120}>
              {PLACES.map(({ icon, label }, i) => <Labeled key={label} icon={icon} color={i === 0 ? "accent" : "muted"} weight={i === 0 ? "bold" : "regular"}>{label}</Labeled>)}
              <Stack direction="row" gap="xs" align="center"><Initials of="Jo Berg" size={22} /><Text size="xs" color="muted">Jo Berg</Text></Stack>
            </Stack>
            <Stack gap="md" width="fill">
              <Ends start={<Stack gap="none"><Text size="xs" color="muted">This quarter</Text><Text size="lg" weight="bold">$48,210</Text></Stack>} end={<Text size="sm" color="success">+12.4%</Text>} />
              <Stack direction="row" gap="xs">
                {STATS.map(([label, value]) => <Surface key={label} width="fill" radius="md" padding="xs"><Text size="xs" color="muted">{label!}</Text><Text size="sm" weight="bold">{value!}</Text></Surface>)}
              </Stack>
              <Canvas plain label="Revenue by week" width={360} height={90} shapes={BARS.map((height, i) => ({ box: true, x: i * 46, y: 90 - height, width: 36, height, radius: 4, color: i === BARS.length - 1 ? "accent" : "control" }))} />
              <Stack divided gap="xs">
                {PEOPLE.map(([name, sum]) => <Ends key={name} start={<Stack direction="row" gap="xs" align="center"><Initials of={name!} size={22} /><Text size="xs">{name!}</Text></Stack>} end={<Text size="xs" mono>{sum!}</Text>} />)}
              </Stack>
            </Stack>
          </Stack>
        </Surface>
      </Stack>
    </Stack>
  ),
});
