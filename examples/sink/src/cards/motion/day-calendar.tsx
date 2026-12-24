// A day. Drag on a free place to make an event.
import { choice, dragSpan, type Drawing, feature, grabSpan, Icon, nudgeSpan, number, Pad, removeActiveSpan, type Span, spanFields, spanLanes, type SpanRules, Stack, text, Text } from "doomed";
import { Display, Ends } from "../../components/parts";
import { clock } from "../../clock";

const [START, END] = [8 * 60, 19 * 60];
const RULES: SpanRules = { min: START, max: END, step: 15, minSize: 30, overlap: true, tracks: ["thu"], newTitle: "New event" };
const VIEW = { width: 300, height: 500 };
const LEFT = 44;
const HOUR = VIEW.height / 11;
const y = (minutes: number) => ((minutes - START) / 60) * HOUR;
const timeAt = (py: number) => START + (py / HOUR) * 60;
const plan = (id: string, start: number, end: number, title: string): Span => ({ id, track: "thu", start: start * 60, end: end * 60, title });
/** Where each event is drawn. */
const places = (spans: Span[]) => {
  const columns = spanLanes(spans);
  return spans.map((span) => {
    const { lane, of } = columns.get(span.id)!;
    const width = (VIEW.width - LEFT - 4) / of;
    return { span, x: LEFT + 2 + lane * width, y: y(span.start), width: width - 2, height: y(span.end) - y(span.start) - 2 };
  });
};

export const DayCalendar = feature("motion-day", {
  state: spanFields([plan("standup", 9, 9.5, "Standup"), plan("kickoff", 10, 11.5, "Atlas kickoff"), plan("lunch", 12.5, 13.5, "Lunch with Priya"), plan("crit", 14, 15.5, "Design crit"), plan("pins", 14.75, 16, "Pin review")]),
  actions: {
    grab: { input: { id: text(), part: choice(["move", "start", "end"]), at: number() }, run: (s, input) => grabSpan(s, { ...input, track: "thu" }, RULES) },
    drag: { input: { at: number() }, run: (s, { at }) => dragSpan(s, { track: "thu", at }, RULES) },
    drop: { run: (s, _input, { ui }) => { if (s.held) ui.focus(`thursday-${s.held}`); s.held = ""; } },
    nudge: { input: { along: number(), size: number() }, run: (s, input) => nudgeSpan(s, input, RULES) },
    focus: { input: { id: text() }, run: (s, { id }) => { s.active = id; } },
    remove: { run: (s, _input, { ui }) => { removeActiveSpan(s); if (s.active) ui.focus(`thursday-${s.active}`); } },
  },
  view: (s, a) => {
    const drawn = places(s.spans);
    const shapes: Drawing[] = [
      { box: true, x: LEFT, y: 0, width: VIEW.width - LEFT, height: VIEW.height, radius: 10, color: "surface" },
      ...Array.from({ length: 11 }, (_, i): Drawing[] => [{ x: LEFT - 8, y: i * HOUR + 2, text: `${8 + i}:00`, size: "xs", mono: true, align: "end", color: "muted" }, ...(i ? [{ points: [LEFT, i * HOUR, VIEW.width, i * HOUR], stroke: 1, color: "border" as const }] : [])]).flat(),
      ...drawn.flatMap(({ span, x, y: top, width, height }): Drawing[] => {
        const fresh = span.title === "New event";
        return [
          { box: true, x, y: top + 1, width, height, radius: 6, color: "surfaceHigh", border: span.id === s.active ? "accent" : "border", borderWidth: span.id === s.active ? 1.5 : 1, shadow: span.id === s.held ? "md" : undefined },
          { box: true, x: x + 1, y: top + 2, width: 3, height: height - 2, radius: 1.5, color: fresh ? "borderStrong" : "accent" },
          { x: x + 10, y: top + 3, text: span.title, size: "xs", bold: true, color: "text" },
          ...(height > 34 ? [{ x: x + 10, y: top + 18, text: `${clock(span.start)}–${clock(span.end)}`, size: "xs" as const, color: "muted" as const }] : []),
          { box: true, x: x + width / 2 - 10, y: top + height - 4, width: 20, height: 2, radius: 1, color: "borderStrong", alpha: 0.6 },
        ];
      }),
    ];
    return (
      <Stack gap="sm">
        <Ends start={<Stack direction="row" gap="sm" align="center"><Icon name="calendar-blank-fill" color="accent" /><Display>Thursday</Display><Text size="xs" mono color="muted">Nov 5</Text></Stack>} />
        <Pad
          id="thursday"
          label="Thursday"
          {...VIEW}
          shapes={shapes}
          parts={drawn.map(({ span, ...place }) => ({ id: span.id, label: `${span.title}, ${clock(span.start)} to ${clock(span.end)}`, ...place, radius: "md" as const })).sort((one, other) => one.y - other.y)}
          partKeys="tab"
          onPartFocus={(id) => { if (id !== s.active) a.focus({ id }); }}
          onStart={(at) => {
            if (at.x < LEFT) return;
            const hit = drawn.find(({ span }) => span.id === at.part);
            a.grab({ id: hit?.span.id ?? "", part: hit && hit.y + hit.height - at.y < 9 ? "end" : "move", at: timeAt(at.y) });
          }}
          onMove={(at) => { if (s.held) a.drag({ at: timeAt(at.y) }); }}
          onEnd={() => a.drop()}
          onKey={(e) => {
            const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
            if (by) a.nudge(e.shift ? { along: 0, size: by } : { along: by, size: 0 });
            else if (e.key === "Backspace" || e.key === "Delete") a.remove();
            else return;
            return true;
          }}
        />
      </Stack>
    );
  },
});
