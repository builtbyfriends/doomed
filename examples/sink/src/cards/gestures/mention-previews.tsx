// Names in a message. Pointing at one shows who it is, and a press keeps it open.
import { Avatar, feature, flag, Overlay, Press, Stack, Surface, Text, text } from "doomed";
import { Column, Ends, TwoLines } from "../../components/parts";

const PEOPLE: Record<string, { name: string; role: string; time: string }> = {
  Maya: { name: "Maya Chen", role: "Design lead", time: "4:12 PM in Lisbon" },
  Jonas: { name: "Jonas Weber", role: "Infrastructure", time: "5:12 PM in Berlin" },
  Priya: { name: "Priya Raman", role: "Product", time: "8:42 PM in Pune" },
};
const WORDS = "@Maya can you check the new onboarding with @Jonas before Friday? @Priya has the launch checklist.".split(" ");

export const MentionPreviews = feature("motion-mentions", {
  state: { open: text(""), person: text("Maya"), next: text(""), pinned: flag(false), how: text("") },
  actions: {
    point: { input: { id: text() }, run: (s, { id }) => { if (s.pinned) return; if (s.open && id) show(s, id, "Opened by hover"); else s.next = id || "-"; } },
    keep: { run: (s) => { if (s.next === "-") s.next = ""; } },
    toggle: { input: { id: text(), how: text() }, run: (s, { id, how }) => { if (s.open === id && s.pinned) close(s); else { show(s, id, how); s.pinned = true; } } },
    close: { run: (s) => close(s) },
  },
  timers: { wait: { every: (s) => (!s.next ? null : s.next === "-" ? 220 : 320), run: (s) => { if (s.next === "-") close(s); else show(s, s.next, "Opened by hover"); } } },
  view: (s, a) => {
    const person = PEOPLE[s.person]!;
    return (
      <Stack gap="md" onKey={(e) => { if (e.key !== "Escape" || !s.open) return; a.close(); return true; }}>
        <Column maxWidth={500}><Ends start={<Text size="xs" color="muted">Hover a name to preview it. Click to pin.</Text>} end={<Text size="xs" color="muted" role="status">{s.how}</Text>} />
          <Surface padding="md" border="none" shadow="md">
            <Stack direction="row" gap="sm" align="start">
              <Avatar size={32} name="Alex Lindqvist" color="accent" />
              <Stack width="fill" gap="xs">
                <Stack direction="row" gap="xs" align="center"><Text size="sm" weight="bold">Alex Lindqvist</Text><Text size="xs" color="muted">10:24</Text></Stack>
                <Stack direction="row" gap="xs" align="center">
                  {WORDS.map((word, i) => {
                    const id = word.startsWith("@") ? word.slice(1) : "";
                    if (!id) return <Text key={i} size="sm">{word}</Text>;
                    return (
                      <Press key={i} id={`mention-${id}`} label={word} variant="ghost" flush color="accent" selected a11y={{ expanded: s.open === id }} onHoverChange={(on) => a.point({ id: on ? id : "" })} onKey={(e) => { if (e.key !== "Enter" && e.key !== " ") return; a.toggle({ id, how: "Opened from the keyboard" }); return true; }} onPress={() => a.toggle({ id, how: "Opened by click" })}>
                        <Text size="sm" weight="medium">{word}</Text>
                      </Press>
                    );
                  })}
                </Stack>
              </Stack>
            </Stack>
          </Surface></Column>
        <Overlay kind="toast" open={!!s.open} label={person.name} anchor={`mention-${s.open || "Maya"}`} placement="bottom-start" onDismiss={() => a.close()}>
          <Stack onHoverChange={(on) => { if (on) a.keep(); else a.point({ id: "" }); }}>
            <Surface color="surface" border="default" radius="lg" padding="sm" shadow="lg">
              <Stack direction="row" gap="sm" align="center">
                <Avatar color="control" name={person.name} size={36} />
                <Stack gap="none"><TwoLines title={person.name} detail={person.role} /><Text size="xs" color="muted">{person.time}</Text></Stack>
              </Stack>
            </Surface>
          </Stack>
        </Overlay>
      </Stack>
    );
  },
});

interface State { open: string; person: string; next: string; pinned: boolean; how: string }
function show(s: State, id: string, how: string): void {
  Object.assign(s, { open: id, person: id, how, next: "", pinned: false });
}
function close(s: State): void {
  Object.assign(s, { open: "", next: "", pinned: false });
}
