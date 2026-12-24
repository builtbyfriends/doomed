// Cables to plug from a source into a channel.
import { type Drawing, feature, list, number, Pad, record, text } from "doomed";

const SOURCES = ["mic", "gtr", "bass"];
const CHANNELS = ["ch1", "ch2", "ch3"];
const PORTS: Record<string, { label: string; name: string; color: number }> = {
  mic: { label: "MIC", name: "Mic", color: 0xd8502c },
  gtr: { label: "GTR", name: "Guitar", color: 0x2d7f86 },
  bass: { label: "BASS", name: "Bass", color: 0xc99018 },
  ch1: { label: "CH 1", name: "Channel 1", color: 0 },
  ch2: { label: "CH 2", name: "Channel 2", color: 0 },
  ch3: { label: "CH 3", name: "Channel 3", color: 0 },
};
const VIEW = { width: 280, height: 176 };
interface Point { x: number; y: number }
const jack = (port: string): Point => (SOURCES.includes(port) ? { x: 98, y: 56 + SOURCES.indexOf(port) * 40 } : { x: 182, y: 56 + CHANNELS.indexOf(port) * 40 });
const near = (ports: string[], x: number, y: number) => ports.find((port) => Math.hypot(jack(port).x - x, jack(port).y - y) < 30 || (Math.abs(jack(port).y - y) < 16 && (SOURCES.includes(port) ? x < 98 : x > 182)));

export const PatchDemo = feature("drag-patch", {
  state: { cables: { ...list(record({ from: text(), to: text() })), first: [{ from: "mic", to: "ch2" }] }, from: text(""), x: number(0), y: number(0), active: text("mic"), said: text("") },
  actions: {
    grab: { input: { x: number(), y: number() }, run: (s, { x, y }) => { const port = near(SOURCES, x, y); if (port) Object.assign(s, { from: port, active: port, x, y }); } },
    drag: { input: { x: number(), y: number() }, run: (s, { x, y }) => { Object.assign(s, { x, y }); } },
    drop: { run: (s) => { const to = near(CHANNELS, s.x, s.y); if (s.from && to) plug(s, s.from, to); s.from = ""; } },
    cancel: { run: (s) => { s.from = ""; if (CHANNELS.includes(s.active)) s.active = "mic"; } },
    step: { input: { by: number() }, run: (s, { by }) => { const ports = s.from ? CHANNELS : SOURCES; s.active = ports[(ports.indexOf(s.active) + by + 3) % 3]!; aim(s); } },
    /** The first press takes a cable from the source, and the second plugs it in. */
    choose: { run: (s) => { if (s.from) { plug(s, s.from, s.active); s.active = s.from; s.from = ""; } else { s.from = s.active; s.active = "ch1"; aim(s); } } },
  },
  checks: { "a channel has one cable": (s) => new Set(s.cables.map(({ to }) => to)).size === s.cables.length },
  view: (s, a) => {
    const over = s.from ? near(CHANNELS, s.x, s.y) : undefined;
    const end = over ? jack(over) : { x: s.x, y: s.y };
    const plugAt = ({ x, y }: Point, color: number): Drawing[] => [{ circle: true, x, y, radius: 7, color }, { circle: true, x, y, radius: 3, color: 0xfff6e8 }];
    const shapes: Drawing[] = [
      { box: true, x: 0, y: 0, ...VIEW, color: 0x2b2723 },
      ...[[10, 10], [270, 10], [10, 166], [270, 166]].map(([x, y]): Drawing => ({ circle: true, x: x!, y: y!, radius: 3, color: 0x6b6259 })),
      { x: 24, y: 14, text: "SOURCE", size: "xs", mono: true, color: 0xb3a798 },
      { x: VIEW.width - 24, y: 14, text: "CHANNEL", size: "xs", mono: true, align: "end", color: 0xb3a798 },
      ...[...SOURCES, ...CHANNELS].flatMap((port): Drawing[] => {
        const { x, y } = jack(port);
        const source = SOURCES.includes(port);
        const lit = s.cables.find(({ to }) => to === port);
        return [
          ...(port === s.active ? [{ box: true as const, x: source ? 18 : 170, y: y - 16, width: 92, height: 32, radius: 8, color: 0x453e37 }] : []),
          { circle: true, x: source ? 28 : VIEW.width - 28, y, radius: 4, color: source ? PORTS[port]!.color : lit ? PORTS[lit.from]!.color : 0x5b534a },
          { x: source ? 40 : VIEW.width - 40, y: y - 8, text: PORTS[port]!.label, size: "xs", mono: true, align: source ? "start" : "end", color: 0xf4eadc },
          { circle: true, x, y, radius: 10, color: 0x14110f, border: port === over ? 0xf4eadc : 0x7c7267, borderWidth: 2 },
        ];
      }),
      ...s.cables.flatMap(({ from, to }): Drawing[] => [{ points: hang(jack(from), jack(to)), stroke: 5, color: PORTS[from]!.color }, ...plugAt(jack(from), PORTS[from]!.color), ...plugAt(jack(to), PORTS[from]!.color)]),
      ...(s.from ? [{ points: hang(jack(s.from), end), stroke: 5, color: PORTS[s.from]!.color, alpha: 0.85 }, ...plugAt(jack(s.from), PORTS[s.from]!.color), ...plugAt(end, PORTS[s.from]!.color)] : []),
    ];
    return (
      <Pad
        id="patch-bay"
        label={`Patch bay, ${PORTS[s.active]!.name}. ${s.said || "Enter takes a cable"}`}
        framed
        {...VIEW}
        shapes={shapes}
        onStart={({ x, y }) => a.grab({ x, y })}
        onMove={({ x, y }) => { if (s.from) a.drag({ x, y }); }}
        onEnd={(_at, cancelled) => { if (cancelled) a.cancel(); else a.drop(); }}
        onKey={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") a.step({ by: e.key === "ArrowUp" ? -1 : 1 });
          else if (e.key === "Enter" || e.key === " ") a.choose();
          else if (e.key === "Escape" && s.from) a.cancel();
          else return;
          return true;
        }}
      />
    );
  },
});

function aim(s: { from: string; active: string; x: number; y: number }): void {
  if (s.from) Object.assign(s, jack(s.active));
}
/** The same pair again unplugs it. A channel takes one cable. */
function plug(s: { cables: { from: string; to: string }[]; said: string }, from: string, to: string): void {
  const known = s.cables.some((cable) => cable.from === from && cable.to === to);
  s.cables = s.cables.filter((cable) => cable.to !== to);
  if (!known) s.cables.push({ from, to });
  s.said = `${PORTS[from]!.name} ${known ? "out of" : "into"} ${PORTS[to]!.name}.`;
}
/** A cable hangs lower when it's longer. */
function hang(a: Point, b: Point): number[] {
  const dx = b.x - a.x;
  const low = Math.max(a.y, b.y) + 12 + Math.abs(dx) * 0.12 + Math.abs(b.y - a.y) * 0.2;
  return Array.from({ length: 17 }, (_, i) => {
    const t = i / 16;
    const u = 1 - t;
    return [u ** 3 * a.x + 3 * u * u * t * (a.x + dx * 0.3) + 3 * u * t * t * (b.x - dx * 0.3) + t ** 3 * b.x, u ** 3 * a.y + (3 * u * u * t + 3 * u * t * t) * low + t ** 3 * b.y];
  }).flat();
}
