// A menu around a pin. Press, move toward an action, and let go.
import { type Drawing, feature, flag, number, Pad, Stack, text, Text } from "doomed";
import { glyph, type SinkIcon } from "../../icons";

/** From the top, clockwise. */
const ACTIONS: { label: string; done: string; icon: SinkIcon }[] = [
  { label: "Save", done: "Saved to Weekend list", icon: "bookmark-simple" },
  { label: "Share", done: "Link copied", icon: "share-network" },
  { label: "Street view", done: "Opening street view", icon: "person-simple-walk" },
  { label: "Directions", done: "Route from your location", icon: "navigation-arrow" },
];
const SIZE = 170;
const MIDDLE = SIZE / 2;
const RING = 58;
/** Which action the pointer is toward, or -1 near the middle. */
const sectorAt = (x: number, y: number) => {
  const [dx, dy] = [x - MIDDLE, y - MIDDLE];
  return Math.hypot(dx, dy) < 24 ? -1 : (Math.round(Math.atan2(dx, -dy) / (Math.PI / 2)) + 4) % 4;
};

export const RadialMenu = feature("motion-radial", {
  state: { open: flag(false), wasOpen: flag(false), active: number(-1), strayed: flag(false), result: text("Pastéis de Belém") },
  actions: {
    down: { input: { sector: number() }, run: (s, { sector }) => { Object.assign(s, { wasOpen: s.open, open: true, active: sector, strayed: false }); } },
    aim: { input: { sector: number() }, run: (s, { sector }) => { s.active = sector; if (sector >= 0) s.strayed = true; } },
    up: { run: (s) => { if (s.active >= 0 && (s.strayed || s.wasOpen)) choose(s, s.active); else if (s.strayed || s.wasOpen) s.open = false; } },
    choose: { run: (s) => { if (s.open && s.active >= 0) choose(s, s.active); else s.open = !s.open; } },
    close: { run: (s) => { s.open = false; s.active = -1; } },
  },
  view: (s, a) => {
    const shapes: Drawing[] = [
      ...(s.open ? [{ circle: true as const, x: MIDDLE, y: MIDDLE, radius: 84, color: "surface" as const, alpha: 0.6 }] : []),
      ...ACTIONS.flatMap(({ icon }, i): Drawing[] => {
        if (!s.open) return [];
        const [x, y] = [MIDDLE + Math.sin((i * Math.PI) / 2) * RING, MIDDLE - Math.cos((i * Math.PI) / 2) * RING];
        const on = i === s.active;
        return [{ circle: true, x, y, radius: on ? 23 : 20, color: on ? "accent" : "surface", border: "border", shadow: "sm" }, ...glyph(icon, x - 9, y - 9, 18, on ? "onAccent" : "text")];
      }),
      { circle: true, x: MIDDLE, y: MIDDLE, radius: 22, color: "contrast", shadow: "md" },
      ...glyph("map-pin", MIDDLE - 9, MIDDLE - 9, 18, "surface"),
    ];
    return (
      <Stack gap="xs">
        <Pad
          id="radial"
          label="Pastéis de Belém, actions"
          width={SIZE}
          height={SIZE}
          shapes={shapes}
          onStart={({ x, y }) => { if (s.open || Math.hypot(x - MIDDLE, y - MIDDLE) < 26) a.down({ sector: sectorAt(x, y) }); }}
          onMove={({ x, y }) => { const sector = sectorAt(x, y); if (s.open && sector !== s.active) a.aim({ sector }); }}
          onEnd={() => { if (s.open) a.up(); }}
          onKey={(e) => {
            const sector = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3 }[e.key];
            if (sector !== undefined) { if (!s.open) a.choose(); a.aim({ sector }); }
            else if (e.key === "Enter" || e.key === " ") a.choose();
            else if (e.key === "Escape") a.close();
            else return;
            return true;
          }}
        />
        <Text size="sm" align="center" color="muted" role="status">{s.open ? (ACTIONS[s.active]?.label ?? "Swipe toward an action") : s.result}</Text>
      </Stack>
    );
  },
});

function choose(s: { open: boolean; active: number; result: string }, index: number): void {
  Object.assign(s, { result: ACTIONS[index]!.done, open: false, active: -1 });
}
