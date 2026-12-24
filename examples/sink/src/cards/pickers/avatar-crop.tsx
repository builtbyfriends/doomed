// Moves, zooms and turns a photo behind a round frame.
import { Canvas, feature, type KeyEvent, number, optional, Pad, record, Slider, Stack } from "doomed";
import { Action, Initials, Tool, TwoLines } from "../../components/parts";
import { around, drawPortrait, type Frame, WORLD } from "./portrait";

const VIEW = { width: 330, height: 200 };
const RADIUS = 88;
const SHADE = around(VIEW.width, VIEW.height, RADIUS, 0x14100d, 0.62);
const CORNERS = around(48, 48, 24, "surfaceLow", 1);
const frame = () => record({ x: number(WORLD.width / 2), y: number(WORLD.height / 2), zoom: number(1), turns: number(0) });

/** The circle never leaves the picture. */
function fit(at: Frame): Frame {
  const reach = WORLD.height / 2 / at.zoom;
  return { ...at, x: Math.max(reach, Math.min(WORLD.width - reach, at.x)), y: Math.max(reach, Math.min(WORLD.height - reach, at.y)) };
}

export const AvatarCrop = feature("forms-avatar-crop", {
  state: { at: frame(), saved: optional(frame()), grabX: number(0), grabY: number(0) },
  actions: {
    grab: { input: { x: number(), y: number() }, run: (s, { x, y }) => { s.grabX = x; s.grabY = y; } },
    drag: {
      input: { x: number(), y: number() },
      run: (s, { x, y }) => {
        const scale = ((RADIUS * 2) / WORLD.height) * s.at.zoom;
        const [dx, dy] = [(x - s.grabX) / scale, (y - s.grabY) / scale];
        const [cos, sin] = [[1, 0], [0, 1], [-1, 0], [0, -1]][s.at.turns]!;
        s.at = fit({ ...s.at, x: s.at.x - (dx * cos! + dy * sin!), y: s.at.y - (dy * cos! - dx * sin!) });
        s.grabX = x;
        s.grabY = y;
      },
    },
    zoom: { input: { to: number() }, run: (s, { to }) => { s.at = fit({ ...s.at, zoom: Math.max(1, Math.min(4, to)) }); } },
    turn: { run: (s) => { s.at.turns = (s.at.turns + 1) % 4; } },
    save: { run: (s) => { s.saved = { ...s.at }; } },
  },
  checks: { "the zoom has limits": (s) => s.at.zoom >= 1 && s.at.zoom <= 4 },
  view: (s, a) => {
    const onKey = (e: KeyEvent) => {
      const step = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key];
      if (step) {
        a.grab({ x: 0, y: 0 });
        a.drag({ x: step[0]!, y: step[1]! });
      } else if (e.key === "+" || e.key === "=") a.zoom({ to: s.at.zoom + 0.2 });
      else if (e.key === "-") a.zoom({ to: s.at.zoom - 0.2 });
      else return;
      return true;
    };
    return (
      <Stack direction="row" gap="md" align="center">
        <Pad
          id="crop"
          label="Profile photo"
          framed
          {...VIEW}
          shapes={drawPortrait(s.at, VIEW.width, VIEW.height, RADIUS, [...SHADE, { points: ring(VIEW.width / 2, VIEW.height / 2, RADIUS), stroke: 1.5, color: 0xffffff }])}
          onStart={({ x, y }) => a.grab({ x, y })}
          onMove={({ x, y }) => a.drag({ x, y })}
          onKey={onKey}
        />
        <Stack gap="md" width="fill">
          <Stack direction="row" gap="sm" align="center">
            {s.saved ? <Canvas label="Your new avatar" width={48} height={48} shapes={drawPortrait(s.saved, 48, 48, 24, CORNERS)} /> : <Initials of="Maya Okafor" size={48} />}
            <TwoLines title="Maya Okafor" detail={s.saved ? "Photo updated" : "No photo yet"} />
          </Stack>
          <Slider id="crop-zoom" label="Zoom" min={1} max={4} step={0.1} width={150} value={s.at.zoom} format={(zoom) => `${zoom.toFixed(1)}×`} onChange={(to) => a.zoom({ to })} />
          <Stack direction="row" gap="xs">
            <Tool id="crop-turn" icon="arrow-clockwise" label="Rotate" outline onPress={() => a.turn()} />
            <Action id="crop-save" label="Save photo" onPress={() => a.save()} />
          </Stack>
        </Stack>
      </Stack>
    );
  },
});

const ring = (x: number, y: number, radius: number) => Array.from({ length: 65 }, (_, i) => [x + Math.cos((i / 64) * 2 * Math.PI) * radius, y + Math.sin((i / 64) * 2 * Math.PI) * radius]).flat();
