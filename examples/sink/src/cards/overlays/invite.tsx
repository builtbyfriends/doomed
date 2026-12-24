// A dialog that stays open until the invite is sent.
import { Avatar, choice, Dialog, feature, Input, list, Stack, Text, text } from "doomed";
import { Action } from "../../components/parts";

export const Invite = feature("overlays-invite", {
  state: { phase: choice(["closed", "open", "sending"]), email: text(""), error: text(""), sent: list(text()) },
  actions: {
    open: { run: (s) => { s.phase = "open"; s.email = ""; s.error = ""; } },
    close: { run: (s) => { if (s.phase !== "sending") s.phase = "closed"; } },
    type: { input: { to: text() }, run: (s, { to }) => { s.email = to; s.error = ""; } },
    send: { run: (s) => { if (/^\S+@\S+\.\S+$/.test(s.email)) s.phase = "sending"; else s.error = "Enter a work email address."; } },
  },
  timers: { send: { every: (s) => (s.phase === "sending" ? 900 : null), run: (s) => { s.phase = "closed"; s.sent.push(s.email); } } },
  view: (s, a) => (
    <Stack align="center" gap="sm">
      <Stack direction="row" gap="xs">
        {["Jo Brandt", "Ana Okoro", "Sam Reyes"].map((name) => <Avatar key={name} name={name} size={40} color="surface" />)}
        <Avatar key="more" color="control" name={`+ ${4 + s.sent.length}`} size={40} />
      </Stack>
      <Stack gap="xs" align="center">
        <Text size="lg" serif>Helix team</Text>
        <Text size="sm" color="muted" role="status">{s.sent.length ? `Invite sent to ${s.sent.at(-1)}` : "7 members · 2 admins"}</Text>
      </Stack>
      <Action id="invite-open" icon="user-plus" label="Invite people" onPress={() => a.open()} />
      <Dialog
        id="invite"
        title="Invite to Helix"
        open={s.phase !== "closed"}
        onDismiss={() => a.close()}
        footer={
          <Stack direction="row" gap="xs" end={<Stack direction="row" gap="xs"><Action variant="outline" label="Not now" onPress={() => a.close()} /><Action id="invite-send" label="Send invite" says={s.phase === "sending" ? "Sending…" : "Send invite"} disabled={s.phase === "sending"} onPress={() => a.send()} /></Stack>} />
        }
      >
        <Text size="sm" color="muted">They can deploy every Helix project.</Text>
        <Stack gap="xs">
          <Text size="sm" weight="medium">Work email</Text>
          <Input label="Work email" placeholder="name@helix.dev" value={s.email} onChange={(to) => a.type({ to })} onSubmit={() => a.send()} />
          {s.error && <Text size="xs" color="danger" role="alert">{s.error}</Text>}
        </Stack>
      </Dialog>
    </Stack>
  ),
});
