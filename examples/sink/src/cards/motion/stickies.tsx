// Notes to move around, with the pointer or with Tab and the arrows.
import { type Drawing, feature, list, number, Pad, record, text } from "doomed";

const NOTES: Record<string, { lines: string[]; color: number }> = { kickoff: { lines: ["Kickoff", "notes"], color: 0xf8e88e }, lena: { lines: ["Ask Lena", "about fonts"], color: 0xbfe6c4 }, friday: { lines: ["Ship on", "Friday"], color: 0xf6c4bb } };
const NOTE = { width: 108, height: 62 };
const VIEW = { width: 300, height: 184 };
const DOTS = Array.from({ length: 20 * 12 }, (_, i): Drawing => ({ circle: true, x: 8 + (i % 20) * 15, y: 8 + Math.floor(i / 20) * 15, radius: 0.8, color: "borderStrong", alpha: 0.6 }));

export const Stickies = feature("motion-stickies", {
  state: {
    notes: { ...list(record({ id: text(), x: number(), y: number() })), first: [{ id: "kickoff", x: 14, y: 12 }, { id: "lena", x: 146, y: 40 }, { id: "friday", x: 44, y: 94 }] },
    held: text(""),
    grabX: number(0),
    grabY: number(0),
  },
  actions: {
    grab: {
      input: { x: number(), y: number() },
      run: (s, { x, y }) => {
        const note = s.notes.findLast((each) => x >= each.x && x <= each.x + NOTE.width && y >= each.y && y <= each.y + NOTE.height);
        if (!note) return;
        raise(s, note.id);
        Object.assign(s, { held: note.id, grabX: x - note.x, grabY: y - note.y });
      },
    },
    move: { input: { x: number(), y: number() }, run: (s, { x, y }) => { if (s.held) put(s.notes.at(-1)!, x - s.grabX, y - s.grabY); } },
    drop: { run: (s) => { s.held = ""; } },
    nudge: { input: { dx: number(), dy: number() }, run: (s, { dx, dy }) => { const note = s.notes.at(-1)!; put(note, note.x + dx, note.y + dy); } },
    raise: { input: { id: text() }, run: (s, { id }) => raise(s, id) },
  },
  checks: { "all notes are on the board": (s) => s.notes.every(({ x, y }) => x >= 0 && y >= 0 && x <= VIEW.width - NOTE.width && y <= VIEW.height - NOTE.height) },
  view: (s, a) => (
    <Pad
      id="stickies"
      label="Sticky notes"
      {...VIEW}
      framed
      shapes={[
        { box: true, x: 0, y: 0, ...VIEW, color: "surface", alpha: 0.6 },
        ...DOTS,
        { x: VIEW.width - 10, y: VIEW.height - 20, text: "Tab + arrows to nudge", size: "xs", mono: true, align: "end", color: "muted" },
        ...s.notes.flatMap(({ id, x, y }) => [
          { box: true as const, x, y: id === s.held ? y - 2 : y, ...NOTE, radius: 3, color: NOTES[id]!.color, shadow: id === s.held ? ("lg" as const) : ("sm" as const) },
          ...NOTES[id]!.lines.map((line, i) => ({ x: x + 10, y: (id === s.held ? y - 2 : y) + 8 + i * 18, text: line, size: "sm" as const, bold: "medium" as const, color: 0x362512 })),
        ]),
      ]}
      parts={Object.entries(NOTES).map(([id, { lines }]) => {
        const layer = s.notes.findIndex((note) => note.id === id);
        return { id, label: lines.join(" "), x: s.notes[layer]!.x, y: s.notes[layer]!.y, ...NOTE, layer, radius: "md" };
      })}
      partKeys="tab"
      onPartFocus={(id, from) => { if (from === "key") a.raise({ id }); }}
      onStart={({ x, y }) => a.grab({ x, y })}
      onMove={({ x, y }) => a.move({ x, y })}
      onEnd={() => a.drop()}
      onKey={(e) => {
        const by = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key];
        if (!by) return;
        a.nudge({ dx: by[0]!, dy: by[1]! });
        return true;
      }}
    />
  ),
});

function raise(s: { notes: { id: string; x: number; y: number }[] }, id: string): void {
  s.notes = [...s.notes.filter((note) => note.id !== id), s.notes.find((note) => note.id === id)!];
}
function put(note: { x: number; y: number }, x: number, y: number): void {
  note.x = Math.max(0, Math.min(VIEW.width - NOTE.width, x));
  note.y = Math.max(0, Math.min(VIEW.height - NOTE.height, y));
}
