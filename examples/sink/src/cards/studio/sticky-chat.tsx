// A chat that stays at the newest message, until you scroll up.
import { feature, flag, Input, list, number, optional, Press, record, Scroll, Stack, Surface, Text, text } from "doomed";
import { Initials, Labeled, Tool, TwoLines } from "../../components/parts";

const said = (id: number, mine: boolean, words: string, time: string) => ({ id, mine, text: words, time });
const CHAT = [
  said(1, false, "Kiln’s loaded. Firing starts at 6 tomorrow.", "17:42"),
  said(2, true, "Did the celadon test tiles go in?", "17:44"),
  said(3, false, "Top shelf, left side. Fingers crossed.", "17:45"),
  said(4, true, "I’ll bring boards for the open day.", "17:51"),
  said(5, false, "Can you grab 20 kg of buff stoneware?", "17:52"),
  said(6, false, "The speckled clay bloated last time.", "17:52"),
  said(7, true, "On it. See you at 9?", "17:58"),
  said(8, false, "9 works. Doors open to visitors at 11.", "18:01"),
];
const REPLIES = [
  "Cone 6 reached. Holding for 15 minutes.",
  "Cooling now. Don’t open it before noon!",
  "Peeked anyway. The celadon came out glassy.",
  "One tile cracked, the rest are perfect.",
  "Bring the wide shelf for the display.",
];
const timeOf = (now: number) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(now);

export const StickyChat = feature("studio-chat", {
  state: {
    messages: { ...list(record({ id: number(), mine: flag(), text: text(), time: text() })), first: CHAT },
    draft: text(""),
    replies: number(0),
    unseen: number(0),
    following: flag(true),
    /** The lowest place that the list was scrolled to. */
    bottom: number(0),
    jumpTo: optional(number()),
  },
  actions: {
    type: { input: { to: text() }, run: (s, { to }) => { s.draft = to; } },
    send: {
      run: (s, _, { now }) => {
        if (!s.draft.trim()) return;
        s.messages.push(said(s.messages.length + 1, true, s.draft.trim(), timeOf(now)));
        s.draft = "";
        s.jumpTo = 100_000 + s.messages.length;
      },
    },
    reply: {
      run: (s, _, { now }) => {
        s.messages.push(said(s.messages.length + 1, false, REPLIES[s.replies++ % REPLIES.length]!, timeOf(now)));
        if (!s.following) s.unseen++;
      },
    },
    scrolled: {
      input: { top: number() },
      run: (s, { top }) => {
        s.bottom = Math.max(s.bottom, top);
        s.following = top >= s.bottom - 48;
        if (s.following) s.unseen = 0;
      },
    },
    jump: { run: (s) => { s.jumpTo = 100_000 + s.messages.length; s.unseen = 0; } },
  },
  view: (s, a) => (
    <Surface radius="lg" padding="sm" shadow="sm">
      <Stack gap="sm">
        <Stack direction="row" gap="sm" align="center">
          <Initials of="Inês Duarte" />
          <TwoLines title="Inês Duarte" detail="Clay studio" />
        </Stack>
        <Scroll id="chat-log" label="Messages with Inês" maxHeight={320} stickToBottom scrollTop={s.jumpTo ?? undefined} onScroll={(top) => a.scrolled({ top })} gap="xs">
          {s.messages.map((message, i) => {
            const last = s.messages[i + 1]?.mine !== message.mine;
            return (
              <Stack key={message.id} align={message.mine ? "end" : "start"} gap="none" motion="spatial">
                <Surface color={message.mine ? "accent" : "surfaceHigh"} border="none" radius="lg" padding="xs"><Text size="sm">{message.text}</Text></Surface>
                {last && <Text size="xs" color="muted">{message.time}</Text>}
              </Stack>
            );
          })}
        </Scroll>
        {s.unseen > 0 && (
          <Stack align="center">
            <Press label={`${s.unseen} new ${s.unseen === 1 ? "message" : "messages"}`} compact radius="full" variant="solid" onPress={() => a.jump()}>
              <Labeled icon="arrow-down">{`${s.unseen} new ${s.unseen === 1 ? "message" : "messages"}`}</Labeled>
            </Press>
          </Stack>
        )}
        <Stack direction="row" gap="xs" align="center">
          <Input label="Message Inês" width="fill" value={s.draft} onChange={(to) => a.type({ to })} onSubmit={() => a.send()} />
          <Tool id="chat-send" icon="paper-plane-right" label="Send to Inês" outline disabled={!s.draft.trim()} onPress={() => a.send()} />
        </Stack>
        <Stack
          direction="row"
          align="center"
          start={<Text size="xs" color={s.following ? "success" : "muted"} role="status">{s.following ? "● Following" : "○ Paused"}</Text>}
          end={<Press label="Simulate reply" compact variant="ghost" onPress={() => a.reply()} />}
        />
      </Stack>
    </Surface>
  ),
});
