// Pointing at a color tries it. A press keeps it.
import { Canvas, feature, Press, Stack, Text, text } from "doomed";
import { Column } from "../../components/parts";
import { colors } from "../../colors";

const COLORS: Record<string, number> = { clay: 0xb75d3f, moss: 0x5f7d3a, harbor: 0x2f6a9f, saffron: 0xdfa02d, slate: 0x4d5561 };
const nameOf = (id: string) => id[0]!.toUpperCase() + id.slice(1);

export const ThemePreview = feature("motion-theme", {
  state: { value: text("harbor"), tried: text("") },
  actions: {
    attempt: { input: { id: text() }, run: (s, { id }) => { s.tried = id; } },
    leave: { input: { id: text() }, run: (s, { id }) => { if (s.tried === id) s.tried = ""; } },
    choose: { input: { id: text() }, run: (s, { id }) => { s.value = id; s.tried = ""; } },
  },
  view: (s, a) => {
    const shown = s.tried || s.value;
    const color = COLORS[shown]!;
    return (
      <Column maxWidth={260} gap="md">
        <Canvas plain label={`Sunday market run in ${shown}`} width={260} height={62} shapes={[{ box: true, x: 0, y: 0, width: 260, height: 62, radius: 12, color: 0xffffff, shadow: "md" }, { box: true, x: 0, y: 0, width: 260, height: 62, radius: 12, color, alpha: 0.16 }, { box: true, x: 10, y: 11, width: 4, height: 40, radius: 2, color }, { x: 24, y: 12, text: "Sunday market run", size: "sm", bold: true, color: colors.ink }, { x: 24, y: 32, text: "Sat 9:30 · Mercado", size: "xs", color: 0x5c534d }]} />
        <Stack align="center">
          <Stack direction="row" gap="xs" roving="horizontal" active={`theme-${s.value}`} label="Event color" a11y={{ role: "radiogroup" }}>
            {Object.entries(COLORS).map(([id, swatch]) => (
              <Press key={id} id={`theme-${id}`} label={nameOf(id)} variant="ghost" flush radius="full" a11y={{ role: "radio", checked: s.value === id }} onHoverChange={(on) => { if (on) a.attempt({ id }); else a.leave({ id }); }} onPress={() => a.choose({ id })}>
                <Canvas plain label={nameOf(id)} width={36} height={36} shapes={[...(shown === id ? [{ circle: true as const, x: 18, y: 18, radius: 18, color: swatch }, { circle: true as const, x: 18, y: 18, radius: 16, color: "surfaceLow" as const }] : []), { circle: true, x: 18, y: 18, radius: 14, color: swatch }]} />
              </Press>
            ))}
          </Stack>
        </Stack>
        <Text size="xs" mono color="muted" align="center" role="status">{s.tried && s.tried !== s.value ? `Trying ${nameOf(shown)}` : `${nameOf(shown)}, saved`}</Text>
      </Column>
    );
  },
});
