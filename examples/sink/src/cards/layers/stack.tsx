// Three layers on each other. Escape closes only the top one.
import { AlertDialog, Avatar, feature, flag, Kbd, list, Menu, Popover, record, Stack as Row, Surface, Text, text } from "doomed";
import { Action, Ends, IconTile, TwoLines } from "../../components/parts";

const PEOPLE = [
  { name: "Amara Diallo", role: "Can edit" },
  { name: "Kenji Sato", role: "Can view" },
  { name: "Elif Kaya", role: "Can view" },
];
const first = (name: string) => name.split(" ")[0]!;

export const Stack = feature("overlays-stack", {
  state: { people: { ...list(record({ name: text(), role: text() })), first: PEOPLE }, sharing: flag(false), menu: text(""), asks: text("") },
  actions: {
    share: { input: { open: flag() }, run: (s, { open }) => { s.sharing = open; s.menu = ""; } },
    setMenu: { input: { name: text() }, run: (s, { name }) => { s.menu = name; } },
    setRole: { input: { name: text(), role: text() }, run: (s, { name, role }) => { s.people.find((person) => person.name === name)!.role = role; } },
    ask: { input: { name: text() }, run: (s, { name }) => { s.asks = name; } },
    remove: {
      run: (s, _, { ui }) => {
        const at = s.people.findIndex(({ name }) => name === s.asks);
        s.people.splice(at, 1);
        s.asks = "";
        const next = s.people[at] ?? s.people[at - 1];
        ui.focus(next ? next.role : "Invite everyone back");
      },
    },
    inviteAll: { run: (s) => { s.people = PEOPLE.map((person) => ({ ...person })); } },
  },
  view: (s, a) => {
    const layers = [s.sharing && "Share popover", s.menu && `Role menu · ${first(s.menu)}`, s.asks && `Confirm · Remove ${first(s.asks)}?`].filter((layer): layer is string => Boolean(layer));
    return (
      <Row direction="row" gap="lg" align="center">
        <Surface width="fill" padding="sm" border="none" shadow="md">
          <Ends
            start={<Row direction="row" gap="sm" align="center"><IconTile name="file-pdf-fill" size={40} fill={0xfbdcdc} color={0xb3261e} /><TwoLines title="Q3 report.pdf" weight="bold" detail={`Shared with ${s.people.length} ${s.people.length === 1 ? "person" : "people"}`} /></Row>}
            end={<Action id="report-share" label="Share" onPress={() => a.share({ open: !s.sharing })} />}
          />
        </Surface>
        <Row width="fill" gap="xs">
          <Text size="xs" color="muted">Open layers</Text>
          {layers.length === 0 && <Surface color="surfaceLow" padding="xs" radius="sm"><Text size="sm" color="muted" role="status">Nothing open</Text></Surface>}
          {layers.map((layer, i) => <Ends key={layer} start={<Text size="sm" weight={i === layers.length - 1 ? "bold" : "regular"}>{layer}</Text>} end={i === layers.length - 1 ? <Kbd>Esc</Kbd> : undefined} />)}
        </Row>
        <Popover id="report" label="Share report" open={s.sharing} anchor="report-share" placement="bottom-end" onDismiss={() => a.share({ open: false })}>
          <Row gap="none"><Text size="sm" weight="bold">Share report</Text><Text size="xs" color="muted">⌘⌫ removes the focused person.</Text></Row>
          {s.people.map(({ name, role }) => (
            <Row key={name} onKey={(e) => { if (e.key !== "Backspace" || !e.mod) return; a.ask({ name }); return true; }}>
              <Ends
                start={<Row direction="row" gap="xs" align="center"><Avatar color="control" name={name} size={26} /><Text size="sm">{name}</Text></Row>}
                end={
                  <Menu
                    id={`role-${first(name).toLowerCase()}`}
                    label={`Role of ${name}`}
                    triggerLabel={role}
                    placement="bottom-end"
                    onOpenChange={(open) => a.setMenu({ name: open ? name : "" })}
                    items={[
                      { id: "edit", label: "Can edit", checked: role === "Can edit", onSelect: () => a.setRole({ name, role: "Can edit" }) },
                      { id: "view", label: "Can view", checked: role === "Can view", onSelect: () => a.setRole({ name, role: "Can view" }) },
                      { divider: true },
                      { id: "remove", label: "Remove access", icon: "trash", color: "danger", onSelect: () => a.ask({ name }) },
                    ]}
                  />
                }
              />
            </Row>
          ))}
          {s.people.length === 0 && <Action variant="outline" label="Invite everyone back" onPress={() => a.inviteAll()} />}
        </Popover>
        <AlertDialog id="report-remove" open={s.asks !== ""} title={`Remove ${s.asks}?`} description="They lose access to Q3 report.pdf right away." confirmLabel="Remove" onConfirm={() => a.remove()} onCancel={() => a.ask({ name: "" })} />
      </Row>
    );
  },
});
