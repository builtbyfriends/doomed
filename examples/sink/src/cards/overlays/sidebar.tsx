// A sidebar whose sections open next to it.
import { Avatar, Divider, feature, Icon, Overlay, Press, Stack, Surface, Text, text } from "doomed";
import { Ends, Panel, TwoLines } from "../../components/parts";

const SECTIONS = [
  { id: "projects", label: "Projects", icon: "folder", items: [["storefront", "Production · 3 regions"], ["inventory-sync", "Cron · every 5 min"], ["partner-portal", "Preview · pr-77"], ["data-warehouse", "Paused"]] },
  { id: "deploys", label: "Deployments", icon: "rocket-launch", items: [["Production", "Live since 08:14"], ["Preview", "11 open branches"], ["Rollbacks", "Last one Tuesday"]] },
  { id: "team", label: "Team", icon: "users", items: [["Members", "14 people"], ["Roles and access", "4 roles"], ["Invitations", "3 pending"]] },
];
const LINKS = [
  { id: "overview", label: "Overview", icon: "house-fill" },
  { id: "usage", label: "Usage", icon: "chart-line" },
  { id: "settings", label: "Settings", icon: "gear" },
];

export const Sidebar = feature("overlays-sidebar", {
  state: { active: text("overview"), open: text("") },
  actions: {
    go: { input: { to: text() }, run: (s, { to }) => { s.active = to; s.open = ""; } },
    toggle: { input: { id: text() }, run: (s, { id }) => { s.open = s.open === id ? "" : id; } },
    close: { run: (s) => { s.open = ""; } },
  },
  view: (s, a) => {
    const row = (icon: string, label: string, more = false) => (
      <Ends start={<Stack direction="row" gap="sm" align="center"><Icon name={icon} color={icon === "house-fill" ? "accent" : "muted"} /><Text size="sm" weight="medium">{label}</Text></Stack>} end={more ? <Icon name="caret-right" size={12} color="muted" /> : undefined} />
    );
    const link = ({ id, label, icon }: (typeof LINKS)[number]) => (
      <Press key={id} id={`side-${id}`} label={label} variant="ghost" width="fill" selected={s.active === id} onPress={() => a.go({ to: id })}>{row(icon, label)}</Press>
    );
    return (
      <Panel maxWidth={246} padding="md">
        <Stack gap="md">
          <Stack gap="none"><Text size="lg" serif>Northwind</Text><Text size="xs" color="muted">Pro workspace</Text></Stack>
          <Stack gap="xs" roving="vertical" label="Workspace">
            {link(LINKS[0]!)}
            {SECTIONS.map(({ id, label, icon, items }) => (
              <Press key={id} id={`side-${id}`} label={label} variant="ghost" width="fill" selected={s.open === id || items.some(([name]) => name === s.active)} a11y={{ expanded: s.open === id }} onPress={() => a.toggle({ id })}>{row(icon, label, true)}</Press>
            ))}
            {link(LINKS[1]!)}
            {link(LINKS[2]!)}
          </Stack>
          {SECTIONS.map(({ id, label, items }) => (
            <Overlay key={id} label={label} open={s.open === id} kind="popover" anchor={`side-${id}`} placement="right-start" onDismiss={() => a.close()}>
              <Surface radius="lg" padding="sm" border="none" shadow="lg">
                <Stack gap="xs" roving="vertical" label={label}>
                  <Text size="xs" color="muted">{label}</Text>
                  {items.map(([name, detail]) => (
                    <Press key={name} label={name!} variant="ghost" width="fill" compact selected={s.active === name} onPress={() => a.go({ to: name! })}><TwoLines title={name!} detail={detail!} /></Press>
                  ))}
                </Stack>
              </Surface>
            </Overlay>
          ))}
          <Divider />
          <Stack direction="row" gap="sm" align="center"><Avatar size={32} color="control" name="Diego Alvarez" /><TwoLines title="Diego Alvarez" detail="Owner" /></Stack>
        </Stack>
      </Panel>
    );
  },
});
