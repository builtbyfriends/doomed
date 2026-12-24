// Credits that fold away.
import { feature, flag, Icon, Press, Stack, Text } from "doomed";
import { Ends, Initials, Panel, TwoLines } from "../../components/parts";

const CREDITS = [["Mira Okafor", "Vocals, piano"], ["Dev Anand", "Producer"], ["June Halloran", "Mixing engineer"]] as const;

export const Credits = feature("collections-credits", {
  state: { open: flag(true) },
  actions: { toggle: { run: (s) => { s.open = !s.open; } } },
  view: (s, a) => (
    <Panel maxWidth={276} padding="md">
      <Stack gap="md">
        <Ends
          start={<TwoLines title="Paper Lanterns" detail="Mira Okafor · 11 songs" />}
          end={
            <Press id="credits-toggle" label="Credits" compact radius="full" variant="outline" a11y={{ expanded: s.open, controls: "credits" }} onPress={() => a.toggle()}>
              <Stack direction="row" gap="xs" align="center"><Text size="sm">Credits</Text><Icon name={s.open ? "caret-up" : "caret-down"} size={12} /></Stack>
            </Press>
          }
        />
        {s.open && (
          <Stack id="credits" gap="sm" motion="spatial">
            {CREDITS.map(([name, role], i) => (
              <Ends key={name} start={<Stack direction="row" gap="sm" align="center"><Initials of={name} fill={i ? "control" : 0xb5523b} color={i ? "text" : 0xffffff} /><Text size="sm">{name}</Text></Stack>} end={<Text size="xs" color="muted">{role}</Text>} />
            ))}
          </Stack>
        )}
      </Stack>
    </Panel>
  ),
});
