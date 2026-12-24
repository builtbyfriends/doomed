// Drag a frame around the pins to select them.
import { type Drawing, feature, flag, list, number, Pad, text } from "doomed";
import { glyph } from "../../icons";

const VIEW = { width: 310, height: 200 };
const PINS = [["lumen", "Café Lumen", 18, 28], ["copper", "Copper Kettle", 40, 18], ["dock", "Dockside Roasters", 66, 34], ["fig", "Fig & Bean", 30, 62], ["north", "North Pour", 56, 70], ["owl", "Night Owl Espresso", 82, 60]].map(([id, name, x, y]) => ({ id: String(id), name: String(name), x: (Number(x) / 100) * VIEW.width, y: (Number(y) / 100) * VIEW.height }));

export const PinLasso = feature("motion-lasso", {
  state: { selected: { ...list(text()), first: ["dock"] }, before: list(text()), drawing: flag(false), x1: number(0), y1: number(0), x2: number(0), y2: number(0), at: number(2) },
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
    pick: { input: { id: text(), add: flag() }, run: (s, { id, add }) => { s.drawing = false; s.at = Math.max(0, PINS.findIndex((pin) => pin.id === id)); s.selected = !id ? [] : !add ? [id] : s.selected.includes(id) ? s.selected.filter((other) => other !== id) : [...s.selected, id]; } },
    step: { input: { by: number() }, run: (s, { by }) => { s.at = (s.at + by + PINS.length) % PINS.length; } },
  },
  view: (s, a) => {
    const count = s.selected.length;
    const shapes: Drawing[] = [
      { box: true, x: 0, y: 0, ...VIEW, color: 0xe9eee2 },
      { points: [-10, 160, 80, 172, 170, 150, 320, 182, 320, 210, -10, 210, -10, 160], stroke: 1, color: 0xb9d9ea, fill: 0xb9d9ea },
      { points: [-10, 96, 330, 84], stroke: 9, color: 0xffffff },
      { points: [150, -10, 168, 220], stroke: 9, color: 0xffffff },
      ...PINS.flatMap(({ id, x, y }, i): Drawing[] => {
        const on = s.selected.includes(id);
        return [...(i === s.at ? [{ circle: true as const, x, y, radius: 16, color: 0x201914, alpha: 0.15 }] : []), { circle: true, x, y, radius: 12, color: on ? "accent" : 0xffffff, shadow: "sm" }, ...glyph("coffee", x - 7, y - 7, 14, on ? "onAccent" : 0x201914)];
      }),
      ...(s.drawing ? [{ box: true as const, x: Math.min(s.x1, s.x2), y: Math.min(s.y1, s.y2), width: Math.abs(s.x2 - s.x1), height: Math.abs(s.y2 - s.y1), radius: 3, color: "accent" as const, border: "accent" as const, borderWidth: 1.5, alpha: 0.25 }] : []),
      { box: true, x: 8, y: VIEW.height - 28, width: 122, height: 20, radius: 10, color: 0xffffff },
      { x: 69, y: VIEW.height - 26, text: count ? `${count} ${count === 1 ? "pin" : "pins"} selected` : "Drag across the map", size: "xs", align: "center", color: 0x201914 },
    ];
    return (
      <Pad
        id="coffee-map"
        label={`Coffee map, ${count} selected. ${PINS[s.at]!.name}`}
        framed
        {...VIEW}
        shapes={shapes}
        onStart={({ x, y, shift }) => a.start({ x, y, add: shift })}
        onMove={({ x, y }) => { if (Math.hypot(x - s.x1, y - s.y1) > 4) a.draw({ x, y }); }}
        onEnd={({ x, y, shift }) => { if (Math.hypot(x - s.x1, y - s.y1) > 4) a.stop(); else a.pick({ id: PINS.find((pin) => Math.hypot(pin.x - x, pin.y - y) < 14)?.id ?? "", add: shift }); }}
        onKey={(e) => {
          const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
          if (by) a.step({ by });
          else if (e.key === " " || e.key === "Enter") a.pick({ id: PINS[s.at]!.id, add: true });
          else return;
          return true;
        }}
      />
    );
  },
});
