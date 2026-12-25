// "Wire the flow": a node canvas to drag, pan, zoom and connect.
import { BentoCard, Canvas, feature, list, number, Press, record, Stack, text, Text, type Drawing, type KeyEvent } from "doomed";

const VIEW = { width: 396, height: 304 };
const NODE = { width: 118, height: 52 };
const PORT_REACH = 14;

const NODES = [
  { id: "brief", title: "Brief", sub: "Doc", glyph: "D" },
  { id: "moodboard", title: "Moodboard", sub: "Board", glyph: "B" },
  { id: "wireframes", title: "Wireframes", sub: "Frames", glyph: "F" },
  { id: "handoff", title: "Hand-off", sub: "Package", glyph: "P" },
] as const;

const Place = record({ id: text(), x: number(), y: number() });
const Wire = record({ from: text(), to: text() });

type FlowState = {
  places: { id: string; x: number; y: number }[];
  panX: number;
  panY: number;
  zoom: number;
};

const toFlow = (s: FlowState, point: { x: number; y: number }) => ({
  x: (point.x - s.panX) / (s.zoom / 100),
  y: (point.y - s.panY) / (s.zoom / 100),
});

/** The top node at a point of the flow. */
const nodeAt = (s: FlowState, at: { x: number; y: number }) =>
  s.places.findLast((p) => at.x >= p.x - 8 && at.x <= p.x + NODE.width + 8 && at.y >= p.y && at.y <= p.y + NODE.height);

const clampZoom = (zoom: number) => Math.max(60, Math.min(160, zoom));

export const SinkFlow = feature("sink-flow", {
  state: {
    places: {
      ...list(Place),
      first: [
        { id: "brief", x: 10, y: 124 },
        { id: "moodboard", x: 142, y: 40 },
        { id: "wireframes", x: 142, y: 204 },
        { id: "handoff", x: 268, y: 124 },
      ],
    },
    wires: {
      ...list(Wire),
      first: [
        { from: "brief", to: "moodboard" },
        { from: "brief", to: "wireframes" },
        { from: "moodboard", to: "handoff" },
      ],
    },
    active: text("brief"),
    panX: number(0),
    panY: number(0),
    zoom: number(100),
    /** What the pointer holds: "node", "wire", "view" or nothing. */
    held: text(""),
    atX: number(0),
    atY: number(0),
  },
  actions: {
    grab: {
      input: { x: number(), y: number() },
      run: (s, point) => {
        const at = toFlow(s, point);
        const reach = PORT_REACH / (s.zoom / 100);
        const port = s.places.findLast((p) => Math.hypot(at.x - (p.x + NODE.width), at.y - (p.y + NODE.height / 2)) <= reach);
        const node = port ?? nodeAt(s, at);
        s.held = port ? "wire" : node ? "node" : "view";
        if (node) s.active = node.id;
        s.atX = point.x;
        s.atY = point.y;
      },
    },
    move: {
      input: { x: number(), y: number() },
      run: (s, { x, y }) => {
        const dx = x - s.atX;
        const dy = y - s.atY;
        if (s.held === "view") {
          s.panX += dx;
          s.panY += dy;
        } else if (s.held === "node") {
          const node = s.places.find((p) => p.id === s.active)!;
          node.x += dx / (s.zoom / 100);
          node.y += dy / (s.zoom / 100);
        }
        s.atX = x;
        s.atY = y;
      },
    },
    drop: {
      run: (s) => {
        if (s.held === "wire") {
          const target = nodeAt(s, toFlow(s, { x: s.atX, y: s.atY }));
          if (target && target.id !== s.active) {
            const known = s.wires.findIndex((w) => w.from === s.active && w.to === target.id);
            if (known >= 0) s.wires.splice(known, 1);
            else s.wires.push({ from: s.active, to: target.id });
          }
        }
        s.held = "";
      },
    },
    nudge: {
      input: { id: text(), dx: number(), dy: number() },
      run: (s, { id, dx, dy }) => {
        const node = s.places.find((p) => p.id === id);
        if (!node) return;
        node.x += dx;
        node.y += dy;
      },
    },
    pick: { input: { id: text() }, run: (s, { id }) => { s.active = id; } },
    zoomBy: {
      input: { by: number() },
      run: (s, { by }) => {
        const next = clampZoom(s.zoom + by);
        // The middle of the picture stays where it is.
        s.panX = VIEW.width / 2 - ((VIEW.width / 2 - s.panX) * next) / s.zoom;
        s.panY = VIEW.height / 2 - ((VIEW.height / 2 - s.panY) * next) / s.zoom;
        s.zoom = next;
      },
    },
    resetView: { run: (s) => { s.zoom = 100; s.panX = 0; s.panY = 0; } },
  },
  checks: {
    "zoom stays bounded": (s) => s.zoom >= 60 && s.zoom <= 160,
    "wires join two nodes": (s) => s.wires.every((w) => w.from !== w.to),
  },
  view: (s, a) => (
    <BentoCard
      size="large"
      label="Wire the Flow"
      title="Wire the flow."
      detail="Drag a node or the background. Drag from a right-hand port to another node to connect them."
      tags={["Canvas", "Press"]}
    >
      <Stack align="center">
        <Canvas
          id="sink-flow-canvas"
          plain
          label="Flow"
          {...VIEW}
          shapes={drawFlow(s)}
          onStart={({ x, y }) => a.grab({ x, y })}
          onMove={({ x, y }) => a.move({ x, y })}
          onEnd={() => a.drop()}
        />
      </Stack>
      <Stack
        direction="row"
        align="center"
        start={
          <Stack direction="row" gap="xs" align="center" roving="horizontal" active={`sink-node-${s.active}`} label="Nodes">
            {NODES.map((n) => (
              <Press
                key={n.id}
                id={`sink-node-${n.id}`}
                label={n.title}
                compact
                variant={s.active === n.id ? "solid" : "outline"}
                onPress={() => a.pick({ id: n.id })}
                onKey={(e: KeyEvent) => {
                  const step = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key];
                  if (!step || !e.alt) return;
                  a.nudge({ id: n.id, dx: step[0]!, dy: step[1]! });
                  return true;
                }}
              >
                <Text size="xs">{n.sub}</Text>
              </Press>
            ))}
          </Stack>
        }
        end={
          <Stack direction="row" gap="xs" align="center">
            <Press id="sink-zoom-out" label="Zoom out" compact variant="outline" disabled={s.zoom <= 60} onPress={() => a.zoomBy({ by: -20 })}>
              <Text size="xs" mono>−</Text>
            </Press>
            <Press id="sink-zoom-reset" label="Reset view" compact variant="ghost" onPress={() => a.resetView()}>
              <Text size="xs" mono color="muted">{`${s.zoom}%`}</Text>
            </Press>
            <Press id="sink-zoom-in" label="Zoom in" compact variant="outline" disabled={s.zoom >= 160} onPress={() => a.zoomBy({ by: 20 })}>
              <Text size="xs" mono>+</Text>
            </Press>
          </Stack>
        }
      />
    </BentoCard>
  ),
});

/** A smooth line from one port to another. */
function curve(x1: number, y1: number, x2: number, y2: number): number[] {
  const bend = Math.max(24, Math.abs(x2 - x1) / 2);
  return Array.from({ length: 17 }, (_, i) => {
    const t = i / 16;
    const u = 1 - t;
    const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
    return [a * x1 + b * (x1 + bend) + c * (x2 - bend) + d * x2, a * y1 + b * y1 + c * y2 + d * y2];
  }).flat();
}

const RADIUS = 12;

function drawFlow(s: FlowState & { wires: { from: string; to: string }[]; active: string; held: string; atX: number; atY: number }): Drawing[] {
  const { width, height } = VIEW;
  const z = s.zoom / 100;
  const X = (x: number) => s.panX + x * z;
  const Y = (y: number) => s.panY + y * z;
  const out: Drawing[] = [{ box: true, x: 0, y: 0, width, height, radius: RADIUS, color: 0x0e345a, border: 0x1d4d7c }];

  const cell = 24 * z;
  const from = (pan: number) => ((pan % cell) + cell) % cell;
  /** How far a line at that place starts from the edge, so that it stays in the round corners. */
  const inset = (at: number, size: number) => {
    const near = Math.max(0, RADIUS - Math.min(at, size - at));
    return RADIUS - Math.sqrt(RADIUS ** 2 - near ** 2) + 1;
  };
  for (let x = from(s.panX); x < width; x += cell) out.push({ points: [x, inset(x, width), x, height - inset(x, width)], stroke: 1, color: 0x184673, alpha: 0.7 });
  for (let y = from(s.panY); y < height; y += cell) out.push({ points: [inset(y, height), y, width - inset(y, height), y], stroke: 1, color: 0x184673, alpha: 0.7 });

  const place = new Map(s.places.map((p) => [p.id, p]));
  const portY = (p: { y: number }) => Y(p.y + NODE.height / 2);
  for (const wire of s.wires) {
    const a = place.get(wire.from)!;
    const b = place.get(wire.to)!;
    out.push({ points: curve(X(a.x + NODE.width), portY(a), X(b.x), portY(b)), stroke: 1.8, color: 0x93c5fd, alpha: 0.85 });
  }
  if (s.held === "wire") {
    const a = place.get(s.active)!;
    out.push({ points: curve(X(a.x + NODE.width), portY(a), s.atX, s.atY), stroke: 1.8, color: 0x67e8f9 });
  }

  for (const p of s.places) {
    const node = NODES.find((n) => n.id === p.id)!;
    const selected = p.id === s.active;
    const [x, y, w, h] = [X(p.x), Y(p.y), NODE.width * z, NODE.height * z];
    out.push({ box: true, x, y, width: w, height: h, radius: 10, color: selected ? 0x194b7d : 0x133e69, border: selected ? 0x7dd3fc : 0x3b6e9e, borderWidth: selected ? 1.5 : 1 });
    const badge = 22 * z;
    out.push({ box: true, x: x + 8 * z, y: y + (h - badge) / 2, width: badge, height: badge, radius: 6, color: 0x67e8f9 });
    if (z >= 0.8) out.push({ x: x + 8 * z + badge / 2, y: y + h / 2 - 8, text: node.glyph, size: "xs", bold: true, align: "center", color: 0x0c2d4d });
    out.push({ x: x + 36 * z, y: y + h / 2 - (z >= 0.8 ? 16 : 8), text: node.title, size: "xs", bold: true, color: 0xf8fafc });
    if (z >= 0.8) out.push({ x: x + 36 * z, y: y + h / 2 + 1, text: node.sub, size: "xs", color: 0xbae6fd });
    for (const portX of [x, x + w]) out.push({ circle: true, x: portX, y: y + h / 2, radius: 4, color: 0x0e345a, border: 0x93c5fd, borderWidth: 1.5 });
  }
  return out;
}
