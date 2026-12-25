// Photos to select with a frame. The locked ones stay out.
import { type Drawing, feature, flag, list, number, Pad, Stack, Surface, text, Text } from "doomed";
import { Action, Ends } from "../../components/parts";
import { glyph } from "../../icons";

const PHOTOS = ["Dunes", "Fjord", "Lagoon", "Glacier", "Mesa", "Aurora"];
const LOCKED = ["Lagoon", "Mesa"];
/** The sky, the land, and what is in front. */
const LOOKS: Record<string, [number, number, number]> = { Dunes: [0xf3cf9a, 0xd9954e, 0xb4682f], Fjord: [0xb7d3e6, 0x4d7390, 0x25475f], Lagoon: [0xc7efe6, 0x4fb9b0, 0xf0ddb0], Glacier: [0xdcecf7, 0xa3c9e2, 0x6a9cc0], Mesa: [0xf6b98c, 0xb4502f, 0x7c3120], Aurora: [0x1c2a4a, 0x3fae86, 0x101a30] };
const VIEW = { width: 316, height: 164 };
/** Room around the photos, where a frame can start too. */
const EDGE = 12;
const PHOTO = { width: 92, height: 67 };
const boxes = PHOTOS.map((name, i) => ({ name, x: EDGE + (i % 3) * 100, y: EDGE + Math.floor(i / 3) * 75 }));
const nameOf = (part?: string) => PHOTOS.find((name) => name.toLowerCase() === part) ?? "";

export const LassoDemo = feature("drag-lasso", {
  state: { selected: { ...list(text()), first: ["Fjord"] }, before: list(text()), drawing: flag(false), x1: number(0), y1: number(0), x2: number(0), y2: number(0) },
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
    pick: { input: { name: text(), add: flag() }, run: (s, { name, add }) => { if (!name) { if (!add) s.selected = []; return; } if (LOCKED.includes(name)) return; s.selected = !add ? [name] : s.selected.includes(name) ? s.selected.filter((other) => other !== name) : [...s.selected, name]; } },
    clear: { run: (s) => { s.selected = []; } },
  },
  checks: { "locked photos stay out": (s) => !s.selected.some((name) => LOCKED.includes(name)) },
  view: (s, a) => {
    const count = s.selected.length;
    const shapes: Drawing[] = [
      ...boxes.flatMap(({ name, x, y }): Drawing[] => {
        const [sky, land, front] = LOOKS[name]!;
        const on = s.selected.includes(name);
        const locked = LOCKED.includes(name);
        return [
          ...(on ? [{ box: true as const, x: x - 3, y: y - 3, width: PHOTO.width + 6, height: PHOTO.height + 6, radius: 11, color: "accent" as const }] : []),
          { box: true, x, y, ...PHOTO, radius: 8, color: sky, gradient: { to: mix(sky, land) } },
          { circle: true, x: x + 22, y: y + 16, radius: 6, color: 0xfff4d2, alpha: 0.9 },
          { points: [x, y + 44, x + 28, y + 26, x + 52, y + 42, x + 74, y + 30, x + 92, y + 42, x + 92, y + 56, x, y + 56, x, y + 44], stroke: 1, color: land, fill: land },
          { box: true, x, y: y + 50, width: PHOTO.width, height: 17, radius: 6, color: front },
          { x: x + 7, y: y + 50, text: name, size: "xs", bold: true, color: name === "Lagoon" ? 0x2a2a1c : 0xffffff },
          ...(locked || on ? [{ circle: true as const, x: x + 78, y: y + 14, radius: 9, color: on ? ("accent" as const) : 0x1a1613 }, ...glyph(locked ? "lock-simple-fill" : "check", x + 72.5, y + 8.5, 11, on ? "onAccent" : 0xffffff)] : []),
        ];
      }),
      ...(s.drawing ? [{ box: true as const, x: Math.min(s.x1, s.x2), y: Math.min(s.y1, s.y2), width: Math.abs(s.x2 - s.x1), height: Math.abs(s.y2 - s.y1), radius: 3, color: "accent" as const, border: "accent" as const, borderWidth: 1.5, alpha: 0.25 }] : []),
    ];
    return (
      <Surface color="surfaceHigh" border="none" padding="sm">
        <Stack gap="xs">
          <Ends start={<Text size="sm" role="status">{count ? `${count} ${count === 1 ? "photo" : "photos"} selected` : "Drag across the photos"}</Text>} end={<Action compact variant="outline" label="Clear" disabled={!count} onPress={() => a.clear()} />} />
          <Pad
            id="photos"
            label="Photos"
            {...VIEW}
            shapes={shapes}
            parts={boxes.map((box) => ({ id: box.name.toLowerCase(), label: LOCKED.includes(box.name) ? `${box.name}, locked` : box.name, x: box.x, y: box.y, ...PHOTO, radius: "md", a11y: { role: "option", selected: s.selected.includes(box.name) } }))}
            partsRole="listbox"
            onStart={({ x, y, shift, mod }) => a.start({ x, y, add: shift || mod })}
            onMove={({ x, y, dx, dy }) => { if (s.drawing || Math.hypot(dx, dy) > 4) a.draw({ x, y }); }}
            onEnd={({ part, shift, mod }) => { if (s.drawing) a.stop(); else a.pick({ name: nameOf(part), add: shift || mod }); }}
            onPartPress={(part) => a.pick({ name: nameOf(part), add: true })}
            onKey={(e) => { if (e.key !== "Escape" || !count) return; a.clear(); return true; }}
          />
        </Stack>
      </Surface>
    );
  },
});

/** The color between two others. */
function mix(one: number, other: number): number {
  return [16, 8, 0].reduce((sum, bits) => sum + (Math.round((((one >> bits) & 255) + ((other >> bits) & 255)) / 2) << bits), 0);
}
