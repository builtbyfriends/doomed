// Rows with buttons under them. A long swipe archives at once.
import { type Drawing, feature, list, number, Pad, rubberBand, springFields, springStep, springTo, Stack, Surface, text, Text } from "doomed";
import { Action } from "../../components/parts";
import { glyph } from "../../icons";

const MAIL: Record<string, { title: string; detail: string }> = { flight: { title: "Flight to Lisbon", detail: "Fri 7:40 · Gate 14" }, invoice: { title: "Invoice from Atlas Print", detail: "Due Monday" }, clusters: { title: "Review pin clusters", detail: "Map team · 3 comments" } };
const WIDTH = 276;
const ROW = 56;
const OPEN = -136;

export const SwipeRows = feature("motion-swipe", {
  state: { rows: { ...list(text()), first: Object.keys(MAIL) }, active: text("flight"), grab: number(0), from: number(0), ...springFields() },
  actions: {
    /** The spring belongs to one row: the active one. The others are closed. */
    grab: { input: { id: text(), at: number() }, run: (s, { id, at }) => { if (id !== s.active) { s.active = id; s.x = 0; } s.moving = false; s.toX = s.x; s.grab = at; s.from = s.x; } },
    drag: { input: { at: number() }, run: (s, { at }) => { const x = s.from + at - s.grab; s.x = s.toX = x > 0 ? rubberBand(x, WIDTH) : x; } },
    drop: { input: { v: number() }, run: (s, { v }) => { if (s.x < -WIDTH * 0.6) springTo(s, -WIDTH, 0, v); else springTo(s, s.x + v * 120 < OPEN / 2 ? OPEN : 0, 0, v); } },
    open: { input: { open: number() }, run: (s, { open }) => springTo(s, open ? OPEN : 0, 0) },
    focus: { input: { id: text() }, run: (s, { id }) => { if (id === s.active) return; s.active = id; s.x = s.toX = 0; } },
    remove: { run: (s) => remove(s) },
    restore: { run: (s) => { s.rows = Object.keys(MAIL); s.active = "flight"; s.x = s.toX = 0; } },
  },
  timers: { spring: { every: (s) => (s.moving ? "frame" : null), run: (s, { now }) => { if (springStep(s, now, 260, 30) && s.toX === -WIDTH) remove(s); } } },
  view: (s, a) => {
    if (!s.rows.length) return <Stack align="center"><Text size="md" serif>All caught up</Text><Action compact variant="outline" id="mail-restore" label="Restore" onPress={() => a.restore()} /></Stack>;
    const shapes = s.rows.flatMap((id, i): Drawing[] => {
      const x = id === s.active ? s.x : 0;
      const y = i * ROW;
      return [
        ...(x < 0
          ? ([
            { box: true, x: WIDTH + OPEN, y, width: 68, height: ROW, color: 0x3879b5 },
            { box: true, x: WIDTH - 68, y, width: 68, height: ROW, color: 0xc93b34 },
            ...glyph("archive", WIDTH + OPEN + 26, y + 10, 16, 0xffffff),
            ...glyph("trash", WIDTH - 42, y + 10, 16, 0xffffff),
            { x: WIDTH + OPEN + 34, y: y + 32, text: "Archive", size: "xs", align: "center", color: 0xffffff },
            { x: WIDTH - 34, y: y + 32, text: "Delete", size: "xs", align: "center", color: 0xffffff },
          ] as Drawing[])
          : []),
        { box: true, x, y, width: WIDTH, height: ROW, color: id === s.active && x ? "surfaceHigh" : "surface" },
        { x: x + 14, y: y + 11, text: MAIL[id]!.title, size: "sm", bold: true, color: "text" },
        { x: x + 14, y: y + 31, text: MAIL[id]!.detail, size: "xs", color: "muted" },
        ...glyph("caret-left", x + WIDTH - 26, y + 23, 14, "muted"),
        { points: [0, y + ROW, WIDTH, y + ROW], stroke: 1, color: "border" },
      ];
    });
    const rowAt = (y: number) => s.rows[Math.max(0, Math.min(s.rows.length - 1, Math.floor(y / ROW)))]!;
    return (
      <Stack align="center"><Surface padding="none" radius="md" border="none" shadow="md"><Pad
        id="mail"
        label="Mail"
        framed
        width={WIDTH}
        height={s.rows.length * ROW}
        shapes={shapes}
        parts={s.rows.map((id, i) => ({ id, label: `${MAIL[id]!.title}. Left shows Archive and Delete`, x: 0, y: i * ROW, width: WIDTH, height: ROW, radius: "md" }))}
        activePart={s.active}
        onPartFocus={(id, from) => { if (from === "key") a.focus({ id }); }}
        onPartPress={() => { if (s.toX === OPEN) a.remove(); }}
        onStart={({ x, y }) => a.grab({ id: rowAt(y), at: x })}
        onMove={({ x }) => { if (Math.abs(x - s.grab) > 3 || s.x !== s.from) a.drag({ at: x }); }}
        onEnd={({ x, vx }) => {
          const still = Math.abs(x - s.grab) <= 3 && s.x === s.from;
          if (still && s.x < -100 && x > WIDTH + OPEN) a.remove();
          else if (still) a.open({ open: 0 });
          else a.drop({ v: vx });
        }}
        onKey={(e) => {
          if (e.key === "ArrowLeft") a.open({ open: 1 });
          else if (e.key === "ArrowRight" || e.key === "Escape") a.open({ open: 0 });
          else if (e.key === "Backspace" || e.key === "Delete") a.remove();
          else return;
          return true;
        }}
      /></Surface></Stack>
    );
  },
});

function remove(s: { rows: string[]; active: string; x: number; toX: number; moving: boolean }): void {
  const at = s.rows.indexOf(s.active);
  s.rows = s.rows.filter((id) => id !== s.active);
  s.active = s.rows[at] ?? s.rows[at - 1] ?? "";
  s.x = s.toX = 0;
  s.moving = false;
}
