// Drag a frame around the pins to select them.
import { type Drawing, feature, flag, list, number, Pad, text } from "doomed";
import { mapPin } from "../../components/parts";
import { colors } from "../../colors";

const VIEW = { width: 310, height: 200 };
const PINS = [["lumen", "Café Lumen", 18, 28], ["copper", "Copper Kettle", 40, 18], ["dock", "Dockside Roasters", 66, 34], ["fig", "Fig & Bean", 30, 62], ["north", "North Pour", 56, 70], ["owl", "Night Owl Espresso", 82, 60]].map(([id, name, x, y]) => ({ id: String(id), name: String(name), x: (Number(x) / 100) * VIEW.width, y: (Number(y) / 100) * VIEW.height }));

export const PinLasso = feature("motion-lasso", {
  state: { selected: { ...list(text()), first: ["dock"] }, before: list(text()), drawing: flag(false), x1: number(0), y1: number(0), x2: number(0), y2: number(0) },
  actions: {
    start: { input: { x: number(), y: number(), add: flag() }, run: (s, { x, y, add }) => { Object.assign(s, { drawing: true, x1: x, y1: y, x2: x, y2: y, before: add ? s.selected : [] }); } },
    draw: {
      input: { x: number(), y: number() },
      run: (s, { x, y }) => {
        Object.assign(s, { x2: x, y2: y });
        const inside = PINS.filter((pin) => pin.x > Math.min(s.x1, x) - 12 && pin.x < Math.max(s.x1, x) + 12 && pin.y > Math.min(s.y1, y) - 12 && pin.y < Math.max(s.y1, y) + 12).map(({ id }) => id);
        s.selected = [...new Set([...s.before, ...inside])];
      },
    },
    stop: { run: (s) => { s.drawing = false; } },
    pick: { input: { id: text(), add: flag() }, run: (s, { id, add }) => { s.drawing = false; s.selected = !id ? [] : !add ? [id] : s.selected.includes(id) ? s.selected.filter((other) => other !== id) : [...s.selected, id]; } },
  },
  view: (s, a) => {
    const count = s.selected.length;
    const shapes: Drawing[] = [
      { box: true, x: 0, y: 0, ...VIEW, color: 0xe9eee2 },
      { points: [175, 210, 190, 184, 225, 166, 270, 158, 330, 156, 330, 210], stroke: 0, fill: 0xb0d7ec },
      { points: [-10, 96, 330, 84], stroke: 9, color: 0xffffff },
      { points: [150, -10, 168, 220], stroke: 9, color: 0xffffff },
      ...PINS.flatMap(({ id, x, y }): Drawing[] => {
        const on = s.selected.includes(id);
        return mapPin(x, y + 12, "coffee-fill", on ? "accent" : 0x3f4452);
      }),
      ...(s.drawing ? [{ box: true as const, x: Math.min(s.x1, s.x2), y: Math.min(s.y1, s.y2), width: Math.abs(s.x2 - s.x1), height: Math.abs(s.y2 - s.y1), radius: 3, color: "accent" as const, border: "accent" as const, borderWidth: 1.5, alpha: 0.25 }] : []),
      { box: true, x: 8, y: VIEW.height - 28, width: 128, height: 20, radius: 6, color: 0xffffff },
      { x: 72, y: VIEW.height - 26, text: count ? `${count} ${count === 1 ? "pin" : "pins"} selected` : "Drag across the map", size: "xs", align: "center", color: colors.ink },
    ];
    return (
      <Pad
        id="coffee-map"
        label={`Coffee map, ${count} selected`}
        framed
        {...VIEW}
        shapes={shapes}
        parts={PINS.map(({ id, name, x, y }) => ({ id, label: name, x: x - 14, y: y - 14, width: 28, height: 28, radius: "full", a11y: { role: "option", selected: s.selected.includes(id) } }))}
        partsRole="listbox"
        onStart={({ x, y, shift }) => a.start({ x, y, add: shift })}
        onMove={({ x, y }) => { if (Math.hypot(x - s.x1, y - s.y1) > 4) a.draw({ x, y }); }}
        onEnd={({ x, y, part, shift }) => { if (Math.hypot(x - s.x1, y - s.y1) > 4) a.stop(); else a.pick({ id: part ?? "", add: shift }); }}
        onPartPress={(id) => a.pick({ id, add: true })}
      />
    );
  },
});
