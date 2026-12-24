// Theme and accent for one part of the screen.
import { Avatar, Canvas, choice, feature, Press, SegmentedControl, Stack, Surface, Text } from "doomed";
import { Ends, Labeled } from "../../components/parts";
import type { SinkIcon } from "../../icons";

const ACCENTS = [
  { id: "iris", label: "Iris", color: 0x5b5bd6 },
  { id: "moss", label: "Moss", color: 0x3f7a3f },
  { id: "ember", label: "Ember", color: 0xc2410c },
] as const;
const BARS = [38, 52, 44, 61, 57, 72, 66, 84];
const STATS = [["Orders", "1,284"], ["Refunds", "12"], ["Avg. order", "$37.50"]];
const PEOPLE = [["Mira Okafor", "$1,240"], ["Tomás Lindqvist", "$860"], ["Aiko Sato", "$615"]];
const PLACES: { icon: SinkIcon; label: string }[] = [{ icon: "house-fill", label: "Home" }, { icon: "chart-bar", label: "Reports" }, { icon: "users", label: "Customers" }];

export const Theme = feature("overlays-theme", {
  state: { scheme: choice(["system", "light", "dark"]), accent: choice(["iris", "moss", "ember"]) },
  actions: {
    setScheme: { input: { to: choice(["system", "light", "dark"]) }, run: (s, { to }) => { s.scheme = to; } },
    setAccent: { input: { to: choice(["iris", "moss", "ember"]) }, run: (s, { to }) => { s.accent = to; } },
  },
  view: (s, a) => (
    <Stack align="center">
      <Stack maxWidth={661} width="fill" gap="xs">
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
        <Text size="xs" color="muted" role="status">{s.scheme === "system" ? "The preview follows your computer" : "Only the preview changes"}</Text>
        <Surface palette={s.accent} theme={s.scheme} color="surface" radius="md" padding="none" border="none" shadow="md" label="Preview">
          <Stack direction="row" gap="none">
            <Surface color="surfaceHigh" border="none" radius="md" padding="sm" maxWidth={150} height="fill">
              <Stack gap="xs">
                <Canvas plain label="Logo" width={24} height={34} shapes={[{ box: true, x: 2, y: 2, width: 22, height: 22, radius: 7, color: "accent" }]} />
                {PLACES.map(({ icon, label }, i) => (
                  <Surface key={label} color={i === 0 ? "accent" : "surfaceHigh"} border="none" radius="sm" padding="xs"><Labeled icon={icon} weight={i === 0 ? "bold" : "regular"}>{label}</Labeled></Surface>
                ))}
                <Canvas plain label="" width={110} height={196} shapes={[]} />
                <Stack direction="row" gap="xs" align="center"><Avatar color="control" name="Jo Berg" size={24} /><Text size="xs" color="muted">Jo Berg</Text></Stack>
              </Stack>
            </Surface>
            <Surface width="fill" border="none" radius="md" padding="md">
              <Stack gap="sm">
                <Ends start={<Stack gap="none"><Text size="xs" color="muted">This quarter</Text><Text size="lg" weight="bold">$48,210</Text></Stack>} end={<Surface color="accent" radius="full" padding="xs"><Text size="xs">+12.4%</Text></Surface>} />
                <Stack direction="row" gap="xs">
                  {STATS.map(([label, value]) => <Surface key={label} width="fill" radius="sm" padding="sm"><Stack gap="none"><Text size="xs" color="muted">{label!}</Text><Text size="sm" weight="bold">{value!}</Text></Stack></Surface>)}
                </Stack>
                <Canvas plain label="Revenue by week" width={450} height={150} shapes={BARS.map((height, i) => ({ box: true, x: i * 57, y: 150 - height * 1.75, width: 50, height: height * 1.75, radius: 5, color: "accent", alpha: i === BARS.length - 1 ? 1 : 0.16 }))} />
                <Stack gap="xs">
                  {PEOPLE.map(([name, sum]) => <Surface key={name} radius="sm" padding="xs"><Ends start={<Stack direction="row" gap="xs" align="center"><Avatar color="control" name={name!} size={22} /><Text size="xs" weight="medium">{name!}</Text></Stack>} end={<Text size="xs">{sum!}</Text>} /></Surface>)}
                </Stack>
              </Stack>
            </Surface>
          </Stack>
        </Surface>
      </Stack>
    </Stack>
  ),
});
