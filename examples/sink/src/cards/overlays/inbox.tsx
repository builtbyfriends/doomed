// Archived messages can come back for six seconds.
import { feature, IconButton, list, number, record, Stack, Surface, Text, text, Toaster } from "doomed";
import { Action, Column, Ends, Labeled, Row, Rows } from "../../components/parts";

const MESSAGES = [
  { id: "approve", icon: "git-pull-request-fill", title: "Noor Haddad approved pr-312" },
  { id: "invoice", icon: "receipt-fill", title: "Invoice INV-2041 is due Friday" },
  { id: "staging", icon: "rocket-launch-fill", title: "Staging deploy finished in 52s" },
] as const;
const STAYS = 6000;

export const Inbox = feature("overlays-inbox", {
  state: { gone: list(text()), toasts: list(record({ id: text(), until: number() })) },
  actions: {
    archive: {
      input: { id: text() },
      run: (s, { id }, { now }) => {
        s.gone.push(id);
        s.toasts = [...s.toasts.filter((toast) => toast.id !== id), { id, until: now + STAYS }].slice(-3);
      },
    },
    undo: { input: { id: text() }, run: (s, { id }) => { s.gone = s.gone.filter((other) => other !== id); s.toasts = s.toasts.filter((toast) => toast.id !== id); } },
    dismiss: { input: { id: text() }, run: (s, { id }) => { s.toasts = s.toasts.filter((toast) => toast.id !== id); } },
    bringBack: { run: (s) => { s.gone = []; s.toasts = []; } },
  },
  timers: { tidy: { every: (s) => (s.toasts.length ? 250 : null), run: (s, { now }) => { if (s.toasts.some(({ until }) => until <= now)) s.toasts = s.toasts.filter(({ until }) => until > now); } } },
  view: (s, a) => {
    const left = MESSAGES.filter(({ id }) => !s.gone.includes(id));
    return (
      <Column maxWidth={280}>
        <Stack direction="row" gap="xs" align="center"><Labeled icon="bell-fill">Inbox</Labeled><Surface color="contrast" radius="full" padding="xs"><Text size="xs">{String(left.length)}</Text></Surface></Stack>
        {left.length ? (
          <Rows>
            {left.map(({ id, icon, title }) => <Row key={id} padding="xs"><Ends start={<Labeled icon={icon} size="xs">{title}</Labeled>} end={<IconButton id={`archive-${id}`} icon="archive" label={`Archive: ${title}`} onPress={() => a.archive({ id })} />} /></Row>)}
          </Rows>
        ) : (
          <Stack align="center" gap="xs">
            <Text size="md" serif>All caught up</Text>
            <Text size="xs" color="muted">Zero inbox, zero config ▲</Text>
            <Action compact variant="outline" label="Bring them back" onPress={() => a.bringBack()} />
          </Stack>
        )}
        <Toaster id="inbox-toasts" toasts={s.toasts.map(({ id }) => ({ id, message: `Archived: ${MESSAGES.find((m) => m.id === id)!.title}`, action: { label: "Undo", onPress: () => a.undo({ id }) } }))} onDismiss={(id) => a.dismiss({ id })} />
      </Column>
    );
  },
});
