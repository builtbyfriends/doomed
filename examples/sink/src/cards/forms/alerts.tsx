// Groups of checkboxes with one for the whole group, a switch, and a save.
import { Checkbox, choice, Divider, feature, flag, list, Press, Stack, Surface, Switch, Text, text } from "doomed";
import { Action, Column, Ends, Mark, TwoLines } from "../../components/parts";

const GROUPS = [
  { title: "Trip updates", items: [["gate", "Gate changes"], ["delay", "Delays over 30 min"], ["boarding", "Boarding calls"], ["belt", "Baggage belt"]] },
  { title: "Price drops", items: [["routes", "Watched routes"], ["stays", "Hotels on your list"]] },
];

export const Alerts = feature("forms-alerts", {
  state: { on: { ...list(text()), first: ["gate", "delay", "boarding"] }, quiet: flag(true), phase: choice(["idle", "busy", "saved"]) },
  actions: {
    toggle: { input: { id: text() }, run: (s, { id }) => { s.on = s.on.includes(id) ? s.on.filter((other) => other !== id) : [...s.on, id]; } },
    /** All of the group, or none if all were on. */
    toggleGroup: {
      input: { title: text() },
      run: (s, { title }) => {
        const ids = GROUPS.find((group) => group.title === title)!.items.map(([id]) => id!);
        const all = ids.every((id) => s.on.includes(id));
        s.on = [...s.on.filter((id) => !ids.includes(id)), ...(all ? [] : ids)];
      },
    },
    setQuiet: { input: { on: flag() }, run: (s, { on }) => { s.quiet = on; s.phase = "idle"; } },
    save: { run: (s) => { s.phase = "busy"; } },
  },
  timers: { save: { every: (s) => (s.phase === "busy" ? 900 : null), run: (s) => { s.phase = "saved"; } } },
  view: (s, a) => (
    <Column maxWidth={270}>
      <Stack gap="none"><Text size="lg" serif>Notifications</Text><Text size="sm" color="muted">Sent to your phone and inbox</Text></Stack>
      <Divider />
      {GROUPS.map(({ title, items }) => {
        const count = items.filter(([id]) => s.on.includes(id!)).length;
        return (
          <Stack key={title} gap="xs">
            <Ends
              start={
                <Press id={`alerts-${title}`} label={title} variant="ghost" flush a11y={{ role: "checkbox", checked: count === items.length ? true : count ? "mixed" : false }} onPress={() => a.toggleGroup({ title })}>
                  <Stack direction="row" gap="sm" align="center">
                    <Mark on={count === items.length ? true : count ? "mixed" : false} />
                    <Text size="sm" weight="bold">{title}</Text>
                  </Stack>
                </Press>
              }
              end={<Text size="xs" color="muted">{`${count} of ${items.length}`}</Text>}
            />
            <Stack indent="sm" guide gap="xs">
              {items.map(([id, label]) => <Checkbox key={id} size="sm" id={`alert-${id}`} label={label!} checked={s.on.includes(id!)} onChange={() => a.toggle({ id: id! })} />)}
            </Stack>
          </Stack>
        );
      })}
      <Surface border="none" color="control" padding="sm">
        <Ends start={<TwoLines title="Quiet hours" detail="Hold alerts 10 pm – 7 am" />} end={<Switch bare size="lg" color="contrast" icon="moon-fill" label="Quiet hours" checked={s.quiet} onChange={(on) => a.setQuiet({ on })} />} />
      </Surface>
      <Action wide id="alerts-save" label="Save preferences" says={s.phase === "busy" ? "Saving" : s.phase === "saved" ? "Preferences saved" : "Save preferences"} icon={s.phase === "busy" ? "circle-notch" : s.phase === "saved" ? "check" : undefined} onPress={() => a.save()} />
    </Column>
  ),
});
