// Notifications to swipe away, to either side.
import { type Drawing, feature, hsvToRgb, list, number, Pad, springFields, springPlace, springStep, springTo, Stack, text, Text } from "doomed";
import { Action } from "../../components/parts";
import { glyph, type SinkIcon } from "../../icons";

const TOASTS: Record<string, { icon: SinkIcon; hue: number; title: string; lines: string[]; time: string }> = {
  build: { icon: "check-circle-fill", hue: 150, title: "Build passed", lines: ["web-app · main · 2m 14s"], time: "now" },
  comment: { icon: "chat-circle-fill", hue: 215, title: "Mara Ilunga", lines: ["Can we move the legend under", "the map?"], time: "4m" },
  payout: { icon: "credit-card-fill", hue: 38, title: "Payout sent", lines: ["$2,316.40 to account", "ending 0932"], time: "1h" },
};
const VIEW = { width: 300, height: 76 };
const FAR = VIEW.width * 0.3;

export const ToastsDemo = feature("drag-toasts", {
  state: { toasts: { ...list(text()), first: Object.keys(TOASTS) }, active: text(""), ...springFields() },
  actions: {
    drag: { input: { id: text(), by: number() }, run: (s, { id, by }) => { s.active = id; springPlace(s, by, 0); } },
    drop: { input: { v: number() }, run: (s, { v }) => springTo(s, Math.abs(s.x) > FAR ? Math.sign(s.x) * (VIEW.width + 16) : 0, 0, v) },
    back: { run: (s) => springTo(s, 0, 0) },
    dismiss: { input: { id: text() }, run: (s, { id }) => { if (s.active !== id) { remove(s); springPlace(s, 0, 0); } s.active = id; springTo(s, VIEW.width + 16, 0); } },
    again: { run: (s) => { s.toasts = Object.keys(TOASTS); } },
  },
  timers: { spring: { every: (s) => (s.moving ? "frame" : null), run: (s, { now }) => { if (springStep(s, now, 200, 28) || Math.abs(s.x) > VIEW.width) remove(s); } } },
  view: (s, a) => (
    <Stack gap="md" align="center">
      <Stack gap="none" align="center"><Text size="xl" serif>8:15</Text><Text size="sm">Tuesday, November 3</Text></Stack>
      <Stack gap="sm" label="Notifications">
        {s.toasts.map((id) => {
          const x = id === s.active ? s.x : 0;
          return (
            <Pad
              key={id}
              id={`toast-${id}`}
              label={`${TOASTS[id]!.title}. Delete dismisses it`}
              framed
              {...VIEW}
              shapes={draw(id, x)}
              onMove={({ dx }) => { if (dx || x) a.drag({ id, by: dx }); }}
              onEnd={({ x: at, dx, vx }, cancelled) => { if (cancelled) a.back(); else if (Math.abs(dx) < 3 && at > VIEW.width - 36) a.dismiss({ id }); else if (x) a.drop({ v: vx }); }}
              onKey={(e) => {
                if (e.key !== "Delete" && e.key !== "Backspace") return;
                a.dismiss({ id });
                return true;
              }}
            />
          );
        })}
        {!s.toasts.length && <Text size="sm" align="center">Nothing new since 8:00</Text>}
      </Stack>
      {s.toasts.length < 3 && <Action compact variant="ghost" icon="arrow-counter-clockwise" label="Show again" onPress={() => a.again()} />}
    </Stack>
  ),
});

function remove(s: { toasts: string[]; active: string; x: number; moving: boolean }): void {
  if (Math.abs(s.x) > FAR) { s.toasts = s.toasts.filter((id) => id !== s.active); s.x = 0; s.moving = false; }
}
function draw(id: string, x: number): Drawing[] {
  const { icon, hue, title, lines, time } = TOASTS[id]!;
  const away = Math.abs(x) > FAR;
  return [
    { box: true, x: 0, y: 0, ...VIEW, color: away ? "danger" : "control" },
    ...(x ? [{ x: x > 0 ? 14 : VIEW.width - 14, y: 29, text: away ? "Release to dismiss" : "Dismiss", size: "xs" as const, bold: true, align: x > 0 ? ("start" as const) : ("end" as const), color: away ? ("onAccent" as const) : ("muted" as const) }] : []),
    { box: true, x, y: 0, ...VIEW, radius: 10, color: "surface" },
    { box: true, x: x + 12, y: 14, width: 30, height: 30, radius: 9, color: hsvToRgb({ h: hue, s: 0.8, v: hue === 215 ? 0.86 : 0.66 }) },
    ...glyph(icon, x + 19, 21, 16, 0xffffff),
    { x: x + 52, y: 11, text: title, size: "sm", bold: true, color: "text" },
    { x: x + VIEW.width - 38, y: 13, text: time, size: "xs", mono: true, align: "end", color: "muted" },
    ...lines.map((line, i): Drawing => ({ x: x + 52, y: 31 + i * 16, text: line, size: "xs", color: "muted" })),
    ...glyph("x", x + VIEW.width - 27, 14, 13, "muted"),
  ];
}
