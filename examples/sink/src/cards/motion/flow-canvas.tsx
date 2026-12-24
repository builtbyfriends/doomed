// Boxes and the lines between them, on a canvas that moves and zooms.
import { type Drawing, feature, list, number, Pad, record, Stack, text, Text } from "doomed";
import { Ends, Tool } from "../../components/parts";
import { glyph, type SinkIcon } from "../../icons";

const VIEW = { width: 640, height: 400 };
const NODE = { width: 156, height: 52 };
const NODES: Record<string, { title: string; kind: string; icon: SinkIcon; into: boolean; out: boolean }> = {
  brief: { title: "Creative brief", kind: "Doc", icon: "file-text", into: false, out: true },
  mood: { title: "Moodboard", kind: "Board", icon: "lightbulb", into: true, out: true },
  wire: { title: "Wireframes", kind: "Frames", icon: "pen-nib", into: true, out: true },
  handoff: { title: "Hand-off", kind: "Package", icon: "package", into: true, out: false },
};
interface Point { x: number; y: number }
interface Flow { places: { id: string; x: number; y: number }[]; panX: number; panY: number; zoom: number; active: string; edges: { from: string; to: string }[] }
const toFlow = (s: Flow, { x, y }: Point) => ({ x: (x - s.panX) / s.zoom, y: (y - s.panY) / s.zoom });
const nodeAt = (s: Flow, at: Point) => s.places.findLast((p) => at.x >= p.x - 10 && at.x <= p.x + NODE.width + 10 && at.y >= p.y && at.y <= p.y + NODE.height);
function connect(s: Flow, from: string, to: string): void {
  if (from === to || !NODES[from]!.out || !NODES[to]!.into) return;
  const known = s.edges.findIndex((edge) => edge.from === from && edge.to === to);
  if (known >= 0) s.edges.splice(known, 1);
  else s.edges.push({ from, to });
}
function zoomTo(s: Flow, zoom: number): void {
  const next = Math.max(0.4, Math.min(2, zoom));
  // The middle of the picture stays where it is.
  s.panX = VIEW.width / 2 - ((VIEW.width / 2 - s.panX) * next) / s.zoom;
  s.panY = VIEW.height / 2 - ((VIEW.height / 2 - s.panY) * next) / s.zoom;
  s.zoom = next;
}

export const FlowCanvas = feature("motion-canvas", {
  state: {
    places: { ...list(record({ id: text(), x: number(), y: number() })), first: [{ id: "brief", x: 0, y: 136 }, { id: "mood", x: 216, y: 16 }, { id: "wire", x: 216, y: 256 }, { id: "handoff", x: 432, y: 136 }] },
    edges: { ...list(record({ from: text(), to: text() })), first: [{ from: "brief", to: "mood" }, { from: "brief", to: "wire" }, { from: "mood", to: "handoff" }] },
    active: text("brief"),
    panX: number(26),
    panY: number(38),
    zoom: number(1),
    /** What the pointer holds: "node", "line", "view" or nothing. With keys, "keys" while it connects. */
    held: text(""),
    atX: number(0),
    atY: number(0),
    from: text(""),
  },
  actions: {
    grab: {
      input: { x: number(), y: number() },
      run: (s, point) => {
        const at = toFlow(s, point);
        const node = nodeAt(s, at);
        const port = node && NODES[node.id]!.out && Math.hypot(at.x - node.x - NODE.width, at.y - node.y - NODE.height / 2) < 16;
        s.held = port ? "line" : node ? "node" : "view";
        if (node) s.active = s.from = node.id;
        Object.assign(s, { atX: point.x, atY: point.y });
      },
    },
    move: {
      input: { x: number(), y: number() },
      run: (s, { x, y }) => {
        const [dx, dy] = [x - s.atX, y - s.atY];
        if (s.held === "view") { s.panX += dx; s.panY += dy; }
        if (s.held === "node") { const node = s.places.find(({ id }) => id === s.active)!; node.x += dx / s.zoom; node.y += dy / s.zoom; }
        Object.assign(s, { atX: x, atY: y });
      },
    },
    drop: { run: (s) => { const over = s.held === "line" && nodeAt(s, toFlow(s, { x: s.atX, y: s.atY })); if (over) connect(s, s.from, over.id); s.held = ""; } },
    next: { input: { by: number() }, run: (s, { by }) => { const ids = Object.keys(NODES); s.active = ids[(ids.indexOf(s.active) + by + ids.length) % ids.length]!; } },
    nudge: { input: { dx: number(), dy: number() }, run: (s, { dx, dy }) => { const node = s.places.find(({ id }) => id === s.active)!; node.x += dx; node.y += dy; } },
    /** C starts a line from the active box, and Enter ends it. */
    connect: { run: (s) => { if (s.held === "keys") { connect(s, s.from, s.active); s.held = ""; } else if (NODES[s.active]!.out) { s.from = s.active; s.held = "keys"; } } },
    cancel: { run: (s) => { s.held = ""; } },
    zoom: { input: { by: number() }, run: (s, { by }) => zoomTo(s, s.zoom * by) },
    fit: {
      run: (s) => {
        const [left, top] = [Math.min(...s.places.map(({ x }) => x)), Math.min(...s.places.map(({ y }) => y))];
        const [width, height] = [Math.max(...s.places.map(({ x }) => x)) + NODE.width - left, Math.max(...s.places.map(({ y }) => y)) + NODE.height - top];
        s.zoom = Math.max(0.4, Math.min(1, (VIEW.width - 52) / width, (VIEW.height - 52) / height));
        s.panX = (VIEW.width - width * s.zoom) / 2 - left * s.zoom;
        s.panY = (VIEW.height - height * s.zoom) / 2 - top * s.zoom;
      },
    },
  },
  checks: { "lines join two boxes": (s) => s.edges.every(({ from, to }) => from !== to), "the zoom has limits": (s) => s.zoom >= 0.4 && s.zoom <= 2 },
  view: (s, a) => (
    <Stack gap="xs">
      <Pad
        id="flow"
        label={`Design pipeline. ${NODES[s.active]!.title}`}
        framed
        {...VIEW}
        shapes={draw(s)}
        onStart={({ x, y }) => a.grab({ x, y })}
        onMove={({ x, y }) => a.move({ x, y })}
        onEnd={() => a.drop()}
        onKey={(e) => {
          const by = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key];
          if (by && e.alt) a.nudge({ dx: by[0]!, dy: by[1]! });
          else if (by) a.next({ by: by[0]! + by[1]! > 0 ? 1 : -1 });
          else if (e.key.toLowerCase() === "c" || (e.key === "Enter" && s.held === "keys")) a.connect();
          else if (e.key === "Escape" && s.held) a.cancel();
          else if (e.key === "+" || e.key === "=") a.zoom({ by: 1.25 });
          else if (e.key === "-") a.zoom({ by: 0.8 });
          else return;
          return true;
        }}
      />
      <Ends
        start={<Text size="xs" color="muted">Drag from a port to connect · C on a node</Text>}
        end={
          <Stack direction="row" gap="xs" align="center">
            <Tool id="flow-out" icon="magnifying-glass-minus" label="Zoom out" onPress={() => a.zoom({ by: 0.8 })} />
            <Text size="xs" mono role="status">{`${Math.round(s.zoom * 100)}%`}</Text>
            <Tool id="flow-in" icon="magnifying-glass-plus" label="Zoom in" onPress={() => a.zoom({ by: 1.25 })} />
            <Tool id="flow-fit" icon="corners-out" label="Fit to screen" onPress={() => a.fit()} />
          </Stack>
        }
      />
    </Stack>
  ),
});

function curve(a: Point, b: Point): number[] {
  const bend = Math.max(40, Math.abs(b.x - a.x) / 2);
  return Array.from({ length: 21 }, (_, i) => {
    const t = i / 20;
    const u = 1 - t;
    const [p, q, r, w] = [u ** 3, 3 * u * u * t, 3 * u * t * t, t ** 3];
    return [p * a.x + q * (a.x + bend) + r * (b.x - bend) + w * b.x, (p + q) * a.y + (r + w) * b.y];
  }).flat();
}
function draw(s: Flow & { held: string; from: string; atX: number; atY: number }): Drawing[] {
  const z = s.zoom;
  const at = (id: string, side: number): Point => { const p = s.places.find((other) => other.id === id)!; return { x: s.panX + (p.x + side * NODE.width) * z, y: s.panY + (p.y + NODE.height / 2) * z }; };
  const cell = 24 * z;
  const dots: number[] = [];
  for (let x = ((s.panX % cell) + cell) % cell; x < VIEW.width; x += cell) for (let y = ((s.panY % cell) + cell) % cell; y < VIEW.height; y += cell) dots.push(x, y);
  const line = s.held === "line" ? { x: s.atX, y: s.atY } : s.held === "keys" && s.active !== s.from ? at(s.active, 0) : undefined;
  return [
    ...Array.from({ length: dots.length / 2 }, (_, i): Drawing => ({ box: true, x: dots[i * 2]!, y: dots[i * 2 + 1]!, width: 1.5, height: 1.5, color: "borderStrong", alpha: 0.6 })),
    ...s.edges.map(({ from, to }): Drawing => ({ points: curve(at(from, 1), at(to, 0)), stroke: 2, color: "borderStrong" })),
    ...(line ? [{ points: curve(at(s.from, 1), line), stroke: 2, color: "accent" as const }] : []),
    ...s.places.flatMap(({ id, x, y }): Drawing[] => {
      const { title, kind, icon, into, out } = NODES[id]!;
      const [left, top] = [s.panX + x * z, s.panY + y * z];
      return [
        { box: true, x: left, y: top, width: NODE.width * z, height: NODE.height * z, radius: 10 * z, color: "surface", border: id === s.active ? "accent" : "border", borderWidth: id === s.active ? 2 : 1, shadow: "sm" },
        ...glyph(icon, left + 12 * z, top + 17 * z, 18 * z, "accent"),
        ...(z > 0.65 ? [{ x: left + 40 * z, y: top + NODE.height * z / 2 - 17, text: title, size: "xs" as const, bold: true, color: "text" as const }, { x: left + 40 * z, y: top + NODE.height * z / 2, text: kind, size: "xs" as const, color: "muted" as const }] : []),
        ...[into && 0, out && 1].flatMap((side): Drawing[] => (side === false ? [] : [{ circle: true, ...at(id, side), radius: 5 * z, color: "surfaceLow", border: "accent", borderWidth: 1.5 }])),
      ];
    }),
  ];
}
