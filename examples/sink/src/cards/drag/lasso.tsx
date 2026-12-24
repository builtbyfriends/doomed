// Photos to select with a frame. The locked ones stay out.
import { type Drawing, feature, flag, list, number, Pad, Stack, text, Text } from "doomed";
import { Action, Ends } from "../../components/parts";
import { glyph } from "../../icons";

const PHOTOS = ["Dunes", "Fjord", "Lagoon", "Glacier", "Mesa", "Aurora"];
const LOCKED = ["Lagoon", "Mesa"];
/** The sky, the land, and what is in front. */
const LOOKS: Record<string, [number, number, number]> = { Dunes: [0xf3cf9a, 0xd9954e, 0xb4682f], Fjord: [0xb7d3e6, 0x4d7390, 0x25475f], Lagoon: [0xc7efe6, 0x4fb9b0, 0xf0ddb0], Glacier: [0xdcecf7, 0xa3c9e2, 0x6a9cc0], Mesa: [0xf6b98c, 0xb4502f, 0x7c3120], Aurora: [0x1c2a4a, 0x3fae86, 0x101a30] };
const VIEW = { width: 300, height: 150 };
const PHOTO = { width: 92, height: 67 };
const boxes = PHOTOS.map((name, i) => ({ name, x: 4 + (i % 3) * 100, y: 4 + Math.floor(i / 3) * 75 }));

export const LassoDemo = feature("drag-lasso", {
  state: { selected: { ...list(text()), first: ["Fjord"] }, before: list(text()), drawing: flag(false), x1: number(0), y1: number(0), x2: number(0), y2: number(0), at: number(1) },
  actions: {
    start: { input: { x: number(), y: number(), add: flag() }, run: (s, { x, y, add }) => { Object.assign(s, { x1: x, y1: y, x2: x, y2: y, before: add ? s.selected : [] }); } },
    draw: {
      input: { x: number(), y: number() },
      run: (s, { x, y }) => {
        Object.assign(s, { drawing: true, x2: x, y2: y });
        const inside = boxes.filter((box) => box.x < Math.max(s.x1, x) && box.x + PHOTO.width > Math.min(s.x1, x) && box.y < Math.max(s.y1, y) && box.y + PHOTO.height > Math.min(s.y1, y));
        s.selected = [...new Set([...s.before, ...inside.map(({ name }) => name).filter((name) => !LOCKED.includes(name))])];
      },
    },
    stop: { run: (s) => { s.drawing = false; } },
    pick: { input: { name: text(), add: flag() }, run: (s, { name, add }) => { if (!name) { if (!add) s.selected = []; return; } s.at = PHOTOS.indexOf(name); if (LOCKED.includes(name)) return; s.selected = !add ? [name] : s.selected.includes(name) ? s.selected.filter((other) => other !== name) : [...s.selected, name]; } },
    step: { input: { by: number() }, run: (s, { by }) => { s.at = Math.max(0, Math.min(5, s.at + by)); } },
    clear: { run: (s) => { s.selected = []; } },
  },
  checks: { "locked photos stay out": (s) => !s.selected.some((name) => LOCKED.includes(name)) },
  view: (s, a) => {
    const count = s.selected.length;
    const shapes: Drawing[] = [
      ...boxes.flatMap(({ name, x, y }, i): Drawing[] => {
        const [sky, land, front] = LOOKS[name]!;
        const on = s.selected.includes(name);
        const locked = LOCKED.includes(name);
        return [
          ...(on || i === s.at ? [{ box: true as const, x: x - 3, y: y - 3, width: PHOTO.width + 6, height: PHOTO.height + 6, radius: 11, color: on ? ("accent" as const) : ("borderStrong" as const) }] : []),
          { box: true, x, y, ...PHOTO, radius: 8, color: sky },
          { circle: true, x: x + 70, y: y + 17, radius: 6, color: 0xfff4d2, alpha: 0.9 },
          { points: [x, y + 44, x + 28, y + 26, x + 52, y + 42, x + 74, y + 30, x + 92, y + 42, x + 92, y + 56, x, y + 56, x, y + 44], stroke: 1, color: land, fill: land },
          { box: true, x, y: y + 50, width: PHOTO.width, height: 17, radius: 6, color: front },
          { x: x + 7, y: y + 50, text: name, size: "xs", bold: true, color: name === "Lagoon" ? 0x2a2a1c : 0xffffff },
          ...(locked || on ? [{ circle: true as const, x: x + 13, y: y + 13, radius: 9, color: on ? ("accent" as const) : 0x1a1613 }, ...glyph(locked ? "lock-simple" : "check", x + 7.5, y + 7.5, 11, on ? "onAccent" : 0xffffff)] : []),
        ];
      }),
      ...(s.drawing ? [{ box: true as const, x: Math.min(s.x1, s.x2), y: Math.min(s.y1, s.y2), width: Math.abs(s.x2 - s.x1), height: Math.abs(s.y2 - s.y1), radius: 3, color: "accent" as const, border: "accent" as const, borderWidth: 1.5, alpha: 0.25 }] : []),
    ];
    return (
      <Stack gap="xs">
        <Ends start={<Text size="sm" role="status">{count ? `${count} ${count === 1 ? "photo" : "photos"} selected` : "Drag across the photos"}</Text>} end={<Action compact variant="ghost" label="Clear" disabled={!count} onPress={() => a.clear()} />} />
        <Pad
          id="photos"
          label={`Photos. ${PHOTOS[s.at]!}${LOCKED.includes(PHOTOS[s.at]!) ? ", locked" : s.selected.includes(PHOTOS[s.at]!) ? ", selected" : ""}`}
          {...VIEW}
          shapes={shapes}
          onStart={({ x, y, shift, mod }) => a.start({ x, y, add: shift || mod })}
          onMove={({ x, y, dx, dy }) => { if (s.drawing || Math.hypot(dx, dy) > 4) a.draw({ x, y }); }}
          onEnd={({ x, y, shift, mod }) => { if (s.drawing) a.stop(); else a.pick({ name: boxes.find((box) => x >= box.x && x <= box.x + PHOTO.width && y >= box.y && y <= box.y + PHOTO.height)?.name ?? "", add: shift || mod }); }}
          onKey={(e) => {
            const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }[e.key];
            if (by) a.step({ by });
            else if (e.key === " " || e.key === "Enter") a.pick({ name: PHOTOS[s.at]!, add: true });
            else if (e.key === "Escape" && count) a.clear();
            else return;
            return true;
          }}
        />
      </Stack>
    );
  },
});
