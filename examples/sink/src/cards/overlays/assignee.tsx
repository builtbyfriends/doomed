// A popover with a search in it.
import { Avatar, feature, flag, Icon, Input, number, Overlay, Press, Stack, Surface, Text, text, type KeyEvent } from "doomed";
import { Ends, Panel } from "../../components/parts";

const PEOPLE = [
  { id: "none", name: "No assignee" },
  { id: "amara", name: "Amara Diallo" },
  { id: "kenji", name: "Kenji Sato" },
  { id: "elif", name: "Elif Kaya" },
  { id: "owen", name: "Owen Price" },
  { id: "yusuf", name: "Yusuf Demir" },
];
const find = (query: string) => PEOPLE.filter(({ name }) => name.toLowerCase().includes(query.trim().toLowerCase()));

export const Assignee = feature("overlays-assignee", {
  state: { who: text("kenji"), open: flag(false), query: text(""), at: number(0) },
  actions: {
    setOpen: { input: { open: flag() }, run: (s, { open }, { ui }) => { s.open = open; s.query = ""; s.at = Math.max(0, PEOPLE.findIndex(({ id }) => id === s.who)); if (open) ui.focus("Assign to"); } },
    search: { input: { to: text() }, run: (s, { to }) => { s.query = to; s.at = 0; } },
    move: { input: { by: number() }, run: (s, { by }) => { const count = find(s.query).length; if (count) s.at = (s.at + by + count) % count; } },
    assign: { input: { to: text() }, run: (s, { to }) => { s.who = to; s.open = false; } },
  },
  view: (s, a) => {
    const person = PEOPLE.find(({ id }) => id === s.who)!;
    const found = find(s.query);
    const onKey = (e: KeyEvent) => {
      const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (by) a.move({ by });
      return Boolean(by);
    };
    return (
      <Panel maxWidth={270} padding="md">
        <Stack gap="sm">
          <Text size="xs" mono color="muted"><Text color="danger">●</Text>{"  ENG-482 · Urgent"}</Text>
          <Text size="md" weight="medium">Webhook retries drop payloads</Text>
          <Stack direction="row"><Press id="assignee-open" label={`Assignee: ${person.name}`} variant="default" compact radius="full" a11y={{ expanded: s.open }} onPress={() => a.setOpen({ open: !s.open })}>
            <Stack direction="row" gap="xs" align="center"><Avatar color="control" name={person.name} size={22} /><Text size="sm">{s.who === "none" ? "Unassigned" : person.name}</Text><Icon name="caret-down" size={12} color="muted" /></Stack>
          </Press></Stack>
          <Overlay label="Assign" open={s.open} kind="popover" anchor="assignee-open" onDismiss={() => a.setOpen({ open: false })}>
            <Surface radius="lg" padding="xs" border="none" shadow="lg" onKey={onKey}>
              <Stack gap="xs">
                <Input label="Assign to" placeholder="Assign to…" value={s.query} onChange={(to) => a.search({ to })} onSubmit={() => { if (found[s.at]) a.assign({ to: found[s.at]!.id }); }} />
                {found.length === 0 && <Text size="sm" color="muted">No teammate by that name</Text>}
                <Stack gap="none" label="Teammates">
                  {found.map(({ id, name }, i) => (
                    <Press key={id} id={`assign-${id}`} label={name} variant="ghost" compact width="fill" selected={i === s.at} onPress={() => a.assign({ to: id })}>
                      <Ends start={<Stack direction="row" gap="xs" align="center"><Avatar color="control" name={name} size={22} /><Text size="sm">{name}</Text></Stack>} end={id === s.who ? <Text size="xs">✓</Text> : undefined} />
                    </Press>
                  ))}
                </Stack>
              </Stack>
            </Surface>
          </Overlay>
        </Stack>
      </Panel>
    );
  },
});
