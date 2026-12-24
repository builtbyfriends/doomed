// Text style and alignment in one toolbar, which is one Tab stop.
import { choice, feature, flag, Stack, Surface, Text, Toolbar } from "doomed";
import { Tool } from "../../components/parts";

const STYLES = [
  { id: "bold", label: "Bold", icon: "text-b" },
  { id: "strike", label: "Strikethrough", icon: "text-strikethrough" },
  { id: "underline", label: "Underline", icon: "text-underline" },
] as const;
const SIDES = [
  { id: "start", label: "Align left", icon: "text-align-left" },
  { id: "center", label: "Align center", icon: "text-align-center" },
  { id: "end", label: "Align right", icon: "text-align-right" },
] as const;

export const Formatting = feature("reference-format", {
  state: { bold: flag(true), strike: flag(false), underline: flag(false), align: choice(["start", "center", "end"]) },
  actions: {
    toggle: { input: { style: choice(["bold", "strike", "underline"]) }, run: (s, { style }) => { s[style] = !s[style]; } },
    setAlign: { input: { to: choice(["start", "center", "end"]) }, run: (s, { to }) => { s.align = to; } },
  },
  view: (s, a) => (
    <Stack gap="md" align="center">
      <Surface radius="lg" padding="xs" shadow="sm">
        <Toolbar label="Formatting">
          {STYLES.map(({ id, label, icon }) => <Tool key={id} id={`format-${id}`} label={label} icon={icon} on={s[id]} onPress={() => a.toggle({ style: id })} />)}
          {SIDES.map(({ id, label, icon }) => <Tool key={id} id={`format-${id}`} label={label} icon={icon} on={s.align === id} onPress={() => a.setAlign({ to: id })} />)}
        </Toolbar>
      </Surface>
      <Text size="lg" serif weight={s.bold ? "bold" : "regular"} line={s.underline ? "under" : s.strike ? "through" : undefined} align={s.align}>The quick brown fox</Text>
    </Stack>
  ),
});
