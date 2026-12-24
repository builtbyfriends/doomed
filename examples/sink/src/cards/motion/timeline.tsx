// Bookings of three rooms. They can't overlap.
import { choice, dragSpan, type Drawing, feature, grabSpan, isSpanFree, nudgeSpan, number, Pad, removeActiveSpan, type Span, spanFields, type SpanRules, Stack, text, Text } from "doomed";
import { Action, Ends } from "../../components/parts";
import { clock } from "../../clock";

const ROOMS = [["a", "Studio A"], ["b", "Studio B"], ["booth", "Booth"]] as const;
const [OPEN, CLOSE] = [9 * 60, 17 * 60];
const RULES: SpanRules = { min: OPEN, max: CLOSE, step: 30, minSize: 30, overlap: false, tracks: ROOMS.map(([id]) => id), newTitle: "Hold" };
const VIEW = { width: 640, height: 156 };
const LEFT = 72;
const ROW = 46;
const TOP = 20;
const x = (minutes: number) => LEFT + ((minutes - OPEN) / (CLOSE - OPEN)) * (VIEW.width - LEFT);
const timeAt = (px: number) => OPEN + ((px - LEFT) / (VIEW.width - LEFT)) * (CLOSE - OPEN);
const roomAt = (py: number) => ROOMS[Math.max(0, Math.min(2, Math.floor((py - TOP) / ROW)))]![0];
const booking = (id: string, track: string, start: number, end: number, title: string): Span => ({ id, track, start: start * 60, end: end * 60, title });

function freeHour(spans: Span[]): Span | undefined {
  for (let start = OPEN; start + 60 <= CLOSE; start += 30) for (const [track] of ROOMS) {
    const span = { id: "", track, start, end: start + 60, title: "Hold" };
    if (isSpanFree(spans, span)) return span;
  }
}

export const Timeline = feature("motion-timeline", {
  state: spanFields([booking("review", "a", 9, 11, "Client review"), booking("shoot", "b", 10, 13, "Photo shoot"), booking("demo", "a", 13.5, 15.5, "Sprint demo"), booking("vendor", "booth", 11, 12.5, "Vendor call")]),
  actions: {
    grab: { input: { id: text(), part: choice(["move", "start", "end"]), track: text(), at: number() }, run: (s, input) => grabSpan(s, input, RULES) },
    drag: { input: { track: text(), at: number() }, run: (s, input) => dragSpan(s, input, RULES) },
    drop: { run: (s, _input, { ui }) => { if (s.held) ui.focus(`bookings-${s.held}`); s.held = ""; } },
    nudge: { input: { along: number(), across: number(), size: number() }, run: (s, input) => nudgeSpan(s, input, RULES) },
    focus: { input: { id: text() }, run: (s, { id }) => { s.active = id; } },
    remove: { run: (s, _input, { ui }) => { removeActiveSpan(s); if (s.active) ui.focus(`bookings-${s.active}`); } },
    addHold: { run: (s) => { const free = freeHour(s.spans); if (free) { free.id = `new-${++s.made}`; s.spans.push(free); s.active = free.id; } } },
  },
  checks: { "no two at once": (s) => s.spans.every((span) => isSpanFree(s.spans, span)) },
  view: (s, a) => {
    const free = freeHour(s.spans);
    const shapes: Drawing[] = [
      ...Array.from({ length: 9 }, (_, i): Drawing => ({ x: x(OPEN + i * 60), y: 0, text: String(9 + i), size: "xs", mono: true, align: i === 8 ? "end" : i ? "center" : "start", color: "muted" })),
      ...ROOMS.flatMap(([, name], i): Drawing[] => [
        { x: 0, y: TOP + i * ROW + 12, text: name, size: "xs", bold: true, color: "text" },
        { box: true, x: LEFT, y: TOP + i * ROW, width: VIEW.width - LEFT, height: ROW - 6, radius: 8, color: "surfaceHigh" },
        ...Array.from({ length: 7 }, (_, j): Drawing => ({ points: [x(OPEN + (j + 1) * 60), TOP + i * ROW, x(OPEN + (j + 1) * 60), TOP + i * ROW + ROW - 6], stroke: 1, color: "border" })),
      ]),
      ...s.spans.flatMap(({ id, track, start, end, title }): Drawing[] => {
        const y = TOP + ROOMS.findIndex(([room]) => room === track) * ROW + 3;
        const width = x(end) - x(start) - 2;
        const hold = title === "Hold";
        return [
          { box: true, x: x(start) + 1, y, width, height: ROW - 12, radius: 6, color: hold ? "surface" : "text", border: id === s.active ? "accent" : hold ? "borderStrong" : "text", borderWidth: id === s.active ? 2 : 1, shadow: id === s.held ? "md" : undefined },
          { box: true, x: x(start) + 5, y: y + 10, width: 2, height: 14, radius: 1, color: hold ? "borderStrong" : "surface", alpha: 0.6 },
          { box: true, x: x(end) - 8, y: y + 10, width: 2, height: 14, radius: 1, color: hold ? "borderStrong" : "surface", alpha: 0.6 },
          ...(width > 60 ? [{ x: x(start) + 12, y: y + 9, text: title, size: "xs" as const, bold: true, color: hold ? ("text" as const) : ("surface" as const) }] : []),
        ];
      }),
    ];
    return (
      <Stack gap="sm">
        <Pad
          id="bookings"
          label="Bookings"
          {...VIEW}
          shapes={shapes}
          parts={[...s.spans].sort((one, other) => one.start - other.start).map(({ id, track, start, end, title }) => {
            const room = ROOMS.findIndex(([each]) => each === track);
            return { id, label: `${title}, ${ROOMS[room]![1]}, ${clock(start)} to ${clock(end)}`, x: x(start), y: TOP + room * ROW + 2, width: x(end) - x(start), height: ROW - 10, radius: "md" };
          })}
          partKeys="tab"
          onPartFocus={(id) => { if (id !== s.active) a.focus({ id }); }}
          onStart={(at) => {
            if (at.x < LEFT) return;
            const [track, time] = [roomAt(at.y), timeAt(at.x)];
            const hit = s.spans.find((span) => span.track === track && time >= span.start && time <= span.end);
            a.grab({ id: hit?.id ?? "", part: hit && at.x - x(hit.start) < 10 ? "start" : hit && x(hit.end) - at.x < 10 ? "end" : "move", track, at: time });
          }}
          onMove={(at) => { if (s.held) a.drag({ track: roomAt(at.y), at: timeAt(at.x) }); }}
          onEnd={() => a.drop()}
          onKey={(e) => {
            const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
            if (by) a.nudge(e.shift ? { along: 0, across: 0, size: by[0]! } : { along: by[0]!, across: by[1]!, size: 0 });
            else if (e.key === "Backspace" || e.key === "Delete") a.remove();
            else return;
            return true;
          }}
        />
        <Ends
          start={<Text size="xs" mono color="muted" role="status">{free ? `Next free hour: ${ROOMS.find(([id]) => id === free.track)![1]} at ${clock(free.start)}` : "Fully booked"}</Text>}
          end={<Action compact variant="outline" id="hold-add" icon="plus" label="Add hold" disabled={!free} onPress={() => a.addHold()} />}
        />
      </Stack>
    );
  },
});
