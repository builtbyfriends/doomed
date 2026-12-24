// Layers of a slide. The selected ones move together, with the pointer or the arrows.
import { type Drawing, feature, flag, type KeyEvent, list, map, number, Pad, record, Stack, text, Text } from "doomed";
import { Column } from "../../components/parts";
import { glyph } from "../../icons";

const SLIDE = { width: 246, height: 138 };
const LAYERS = [
  { id: "title", width: 116, height: 24, at: { x: 16, y: 14 } },
  { id: "chart", width: 96, height: 62, at: { x: 16, y: 54 } },
  { id: "callout", width: 78, height: 24, at: { x: 124, y: 70 } },
  { id: "stripe", width: 44, height: 16, at: { x: 186, y: 16 }, locked: true },
];
type Places = Record<string, { x: number; y: number }>;

/** The box around the selected layers. */
function around(places: Places, selected: readonly string[]) {
  const boxes = LAYERS.filter(({ id }) => selected.includes(id)).map(({ id, width, height }) => ({ ...places[id]!, right: places[id]!.x + width, bottom: places[id]!.y + height }));
  if (!boxes.length) return undefined;
  const [x, y] = [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))];
  return { x, y, width: Math.max(...boxes.map((b) => b.right)) - x, height: Math.max(...boxes.map((b) => b.bottom)) - y };
}

function move(places: Places, selected: readonly string[], dx: number, dy: number): { x: number; y: number } {
  const box = around(places, selected);
  if (!box) return { x: 0, y: 0 };
  const x = Math.max(-box.x, Math.min(SLIDE.width - box.x - box.width, dx));
  const y = Math.max(-box.y, Math.min(SLIDE.height - box.y - box.height, dy));
  for (const id of selected) places[id] = { x: places[id]!.x + x, y: places[id]!.y + y };
  return { x, y };
}

function draw(places: Places, selected: readonly string[]): Drawing[] {
  const { title, chart, callout, stripe } = places as Record<string, { x: number; y: number }>;
  const box = around(places, selected);
  const corners = box ? [[box.x, box.y], [box.x + box.width, box.y], [box.x, box.y + box.height], [box.x + box.width, box.y + box.height]] : [];
  return [
    { box: true, x: 0, y: 0, ...SLIDE, radius: 6, color: 0xffffff },
    { x: title!.x + 4, y: title!.y + 1, text: "Q4 revenue", size: "md", serif: true, color: 0x153358 },
    ...[38, 52, 46, 70, 88].map((tall, i): Drawing => ({ box: true, x: chart!.x + 4 + i * 18, y: chart!.y + 60 - tall * 0.56, width: 14, height: tall * 0.56, radius: 2, color: i === 4 ? 0x1f68bc : 0x9cc0e6 })),
    { box: true, x: callout!.x, y: callout!.y, width: 78, height: 24, radius: 12, color: 0xbff0cf },
    { x: callout!.x + 39, y: callout!.y + 4, text: "+18% vs Q3", size: "xs", bold: true, align: "center", color: 0x156f41 },
    { box: true, x: stripe!.x, y: stripe!.y, width: 44, height: 16, radius: 4, color: 0xf0703c },
    ...glyph("lock-simple-fill", stripe!.x + 16, stripe!.y + 2, 12, 0xffffff),
    ...(box ? [{ points: [box.x, box.y, box.x + box.width, box.y, box.x + box.width, box.y + box.height, box.x, box.y + box.height, box.x, box.y], stroke: 1.5, color: 0x1d9bb8 } as Drawing] : []),
    ...corners.map(([x, y]): Drawing => ({ box: true, x: x! - 3, y: y! - 3, width: 6, height: 6, radius: 1, color: 0xffffff, border: 0x1d9bb8, borderWidth: 1.5 })),
  ];
}

export const SlideGroup = feature("studio-slide", {
  state: {
    places: { ...map(record({ x: number(), y: number() })), first: Object.fromEntries(LAYERS.map(({ id, at }) => [id, at])) },
    selected: { ...list(text()), first: ["chart", "callout"] },
    holds: flag(false),
    lastX: number(0),
    lastY: number(0),
  },
  actions: {
    grab: {
      input: { x: number(), y: number(), shift: flag() },
      run: (s, { x, y, shift }) => {
        const hit = LAYERS.findLast(({ id, width, height }) => x >= s.places[id]!.x && y >= s.places[id]!.y && x <= s.places[id]!.x + width && y <= s.places[id]!.y + height);
        s.holds = Boolean(hit && !hit.locked);
        [s.lastX, s.lastY] = [x, y];
        if (!hit) s.selected = [];
        if (!hit || hit.locked) return;
        const known = s.selected.includes(hit.id);
        if (shift) s.selected = known ? s.selected.filter((id) => id !== hit.id) : [...s.selected, hit.id];
        else if (!known) s.selected = [hit.id];
      },
    },
    drag: {
      input: { x: number(), y: number() },
      run: (s, { x, y }) => {
        if (!s.holds) return;
        const moved = move(s.places, s.selected, x - s.lastX, y - s.lastY);
        s.lastX += moved.x;
        s.lastY += moved.y;
      },
    },
    nudge: { input: { id: text(), dx: number(), dy: number() }, run: (s, { id, dx, dy }) => { if (!s.selected.includes(id)) s.selected = [id]; move(s.places, s.selected, dx, dy); } },
    /** Enter adds a layer to the group, or takes it out. */
    toggle: { input: { id: text() }, run: (s, { id }) => { s.selected = s.selected.includes(id) ? s.selected.filter((other) => other !== id) : [...s.selected, id]; } },
    clear: { run: (s) => { s.selected = []; } },
  },
  checks: { "layers stay on the slide": (s) => LAYERS.every(({ id, width, height }) => s.places[id]!.x >= 0 && s.places[id]!.y >= 0 && s.places[id]!.x + width <= SLIDE.width && s.places[id]!.y + height <= SLIDE.height) },
  view: (s, a) => {
    const box = around(s.places, s.selected);
    const onKey = (e: KeyEvent, id?: string) => {
      const step = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -2], ArrowDown: [0, 2] }[e.key];
      if (step && id) a.nudge({ id, dx: step[0]!, dy: step[1]! });
      else if (e.key === "Escape" && s.selected.length) a.clear();
      else return;
      return true;
    };
    return (
      <Column maxWidth={SLIDE.width}>
        <Pad
          id="slide"
          label="Slide layers"
          {...SLIDE}
          shapes={draw(s.places, s.selected)}
          parts={LAYERS.map(({ id, width, height, locked }) => ({ id, label: `${id[0]!.toUpperCase()}${id.slice(1)}`, ...s.places[id]!, width, height, disabled: locked, a11y: { checked: s.selected.includes(id) } }))}
          partKeys="tab"
          onPartPress={(id) => a.toggle({ id })}
          onStart={({ x, y, shift }) => a.grab({ x, y, shift })}
          onMove={({ x, y }) => a.drag({ x, y })}
          onKey={onKey}
        />
        <Stack
          direction="row"
          align="center"
          start={<Text size="xs" mono color="muted" role="status">{s.selected.length ? `${s.selected.length} selected` : "Shift-click to group"}</Text>}
          end={<Text size="xs" mono color="muted">{box ? `x ${Math.round(box.x)}  y ${Math.round(box.y)}` : "x –  y –"}</Text>}
        />
      </Column>
    );
  },
});
