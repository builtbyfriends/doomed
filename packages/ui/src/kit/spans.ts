// Blocks on tracks that people make, move and resize, for timelines and calendars. A feature keeps them in its state.
import { choice, list, number, record, text } from "@doomed/protocol/fields";

export interface Span { id: string; track: string; start: number; end: number; title: string }
export interface SpanState { spans: Span[]; held: string; part: "move" | "start" | "end"; grabAt: number; before: { track: string; start: number; end: number }; active: string; made: number }
/** `min`, `max`, `step` and `minSize` have the unit of `start` and `end`, such as minutes. */
export interface SpanRules { min: number; max: number; step: number; minSize: number; overlap: boolean; tracks: readonly string[]; newTitle: string }

/** The state for it. */
export const spanFields = (first: Span[]) => ({
  spans: { ...list(record({ id: text(), track: text(), start: number(), end: number(), title: text() })), first },
  /** The one that the pointer holds, and which part of it. */
  held: text(""),
  part: choice(["move", "start", "end"]),
  grabAt: number(0),
  before: record({ track: text(), start: number(), end: number() }),
  active: text(first[0]!.id),
  made: number(0),
});
export const isSpanFree = (spans: readonly Span[], span: Span) => !spans.some((other) => other.id !== span.id && other.track === span.track && other.start < span.end && other.end > span.start);

function change(s: SpanState, to: Span, rules: SpanRules): void {
  if (to.start < rules.min || to.end > rules.max || to.end - to.start < rules.minSize) return;
  if (rules.overlap || isSpanFree(s.spans, to)) s.spans = s.spans.map((span) => (span.id === to.id ? to : span));
}
/** The pointer went down on a span. `id` is empty on a free place: that makes a new one. */
export function grabSpan(s: SpanState, { id, part, track, at }: { id: string; part: SpanState["part"]; track: string; at: number }, rules: SpanRules): void {
  let span = s.spans.find((other) => other.id === id);
  if (!span) {
    const start = Math.min(rules.max - rules.minSize, Math.floor(at / rules.step) * rules.step);
    span = { id: `new-${++s.made}`, track, start, end: start + rules.minSize, title: rules.newTitle };
    if (!rules.overlap && !isSpanFree(s.spans, span)) return;
    s.spans.push(span);
    part = "end";
  }
  Object.assign(s, { held: span.id, part, grabAt: at, active: span.id, before: { track: span.track, start: span.start, end: span.end } });
}
/** The pointer moved. The span stops at the ends of its track, and at others if they can't overlap. */
export function dragSpan(s: SpanState, { track, at }: { track: string; at: number }, rules: SpanRules): void {
  const span = s.spans.find(({ id }) => id === s.held);
  if (!span) return;
  const by = Math.round((at - s.grabAt) / rules.step) * rules.step;
  const { start, end } = s.before;
  if (s.part === "start") change(s, { ...span, start: Math.max(rules.min, Math.min(end - rules.minSize, start + by)) }, rules);
  else if (s.part === "end") change(s, { ...span, end: Math.min(rules.max, Math.max(start + rules.minSize, end + by)) }, rules);
  else {
    const kept = Math.max(rules.min - start, Math.min(rules.max - end, by));
    change(s, { ...span, track, start: start + kept, end: end + kept }, rules);
  }
}
/** `along` moves it in time, `across` to another track, and `size` changes its end. */
export function nudgeSpan(s: SpanState, { along = 0, across = 0, size = 0 }: { along?: number; across?: number; size?: number }, rules: SpanRules): void {
  const span = s.spans.find(({ id }) => id === s.active);
  if (!span) return;
  const track = rules.tracks[rules.tracks.indexOf(span.track) + across] ?? span.track;
  change(s, { ...span, track, start: span.start + along * rules.step, end: span.end + (along + size) * rules.step }, rules);
}
/** The one after the active one, in the order of time. */
export function nextSpan(s: SpanState): void {
  const order = [...s.spans].sort((a, b) => a.start - b.start);
  s.active = order[(order.findIndex(({ id }) => id === s.active) + 1) % order.length]?.id ?? "";
}
export function removeActiveSpan(s: SpanState): void {
  s.spans = s.spans.filter(({ id }) => id !== s.active);
  s.active = s.spans[0]?.id ?? "";
}
/** Which column each one gets when some are at the same time, and how many columns there are. */
export function spanLanes(spans: readonly Span[]): Map<string, { lane: number; of: number }> {
  const out = new Map<string, { lane: number; of: number }>();
  let group: { id: string; lane: number }[] = [];
  let ends: number[] = [];
  const close = () => { for (const { id, lane } of group) out.set(id, { lane, of: ends.length }); group = []; ends = []; };
  for (const { id, start, end } of [...spans].sort((a, b) => a.start - b.start)) {
    if (ends.every((other) => other <= start)) close();
    let lane = ends.findIndex((other) => other <= start);
    if (lane < 0) lane = ends.length;
    ends[lane] = end;
    group.push({ id, lane });
  }
  close();
  return out;
}
