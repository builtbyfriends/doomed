// A comment that is pinned to a line of a diff.
import { feature, Icon, map, number, Overlay, Press, Stack, Surface, Text, text, TextArea } from "doomed";
import { Action, Column } from "../../components/parts";

const LINES = [
  { n: 12, mark: " ", code: "export function nextDelay(n: number) {" },
  { n: 13, mark: "-", code: "  return BASE * 2 ** n" },
  { n: 14, mark: "+", code: "  const raw = BASE * 2 ** n" },
  { n: 15, mark: "+", code: "  return Math.min(raw, MAX) + jitter()" },
  { n: 16, mark: " ", code: "}" },
];

export const LineComments = feature("overlays-line-comments", {
  state: { open: number(0), draft: text(""), notes: { ...map(text()), first: { "15": "Jitter fixes the thundering herd." } as Record<string, string> } },
  actions: {
    toggle: { input: { line: number() }, run: (s, { line }) => { s.open = s.open === line ? 0 : line; s.draft = s.notes[line] ?? ""; } },
    type: { input: { to: text() }, run: (s, { to }) => { s.draft = to; } },
    close: { run: (s) => { s.open = 0; } },
    post: { run: (s) => { if (s.draft.trim()) s.notes[s.open] = s.draft.trim(); s.open = 0; } },
  },
  view: (s, a) => (
    <Column maxWidth={280}>
      <Text size="xs" mono color="muted">src/queue/backoff.ts</Text>
      <Surface padding={{ x: "none", y: "sm" }} radius="sm" border="none" shadow="md">
        <Stack gap="none" roving="vertical" label="Lines">
          {LINES.map(({ n, mark, code }) => (
            <Press key={n} id={`line-${n}`} label={`Line ${n}: ${code.trim()}. Comment`} variant="ghost" radius="none" flush width="fill" selected={s.open === n} a11y={{ expanded: s.open === n }} onPress={() => a.toggle({ line: n })}>
              <Surface border="none" radius="none" padding={{ x: "sm", y: "xs" }} color={mark === "+" ? "success" : mark === "-" ? "danger" : "surface"}>
                <Stack direction="row" gap="sm" align="center">
                  <Text size="xs" mono color="muted">{String(n)}</Text>
                  <Stack width="fill"><Text size="xs" mono truncate >{code.replaceAll(" ", "\u00a0")}</Text></Stack>
                  {s.notes[n] && <Icon name="chat-circle-fill" size={12} color="accent" label="Has a comment" />}
                </Stack>
              </Surface>
            </Press>
          ))}
        </Stack>
      </Surface>
      <Overlay label={`Comment on line ${s.open}`} open={s.open > 0} kind="popover" anchor={`line-${s.open || 12}`} placement="bottom-end" onDismiss={() => a.close()}>
        <Surface radius="lg" padding="sm" border="none" shadow="lg">
          <Stack gap="xs" onKey={(e) => { if (e.key !== "Enter" || !e.mod) return; a.post(); return true; }}>
            <TextArea label="Comment" placeholder="Leave a comment" rows={2} value={s.draft} onChange={(to) => a.type({ to })} />
            <Stack direction="row" end={<Stack direction="row" gap="xs"><Action compact variant="ghost" label="Discard" onPress={() => a.close()} /><Action compact label="Post comment" says="Comment" onPress={() => a.post()} /></Stack>} />
          </Stack>
        </Surface>
      </Overlay>
    </Column>
  ),
});
