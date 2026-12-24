// A frame to move, and to resize from its edges and corners.
import { boxPartAt, type Drawing, feature, number, Pad, resizeBox, text } from "doomed";
import { glyph } from "../../icons";

const VIEW = { width: 290, height: 190 };
const LIMITS = { ...VIEW, minWidth: 72, minHeight: 48 };
export const Artboard = feature("motion-frame", {
  state: { x: number(52), y: number(40), width: number(176), height: number(108), part: text(""), start: text(""), grabX: number(0), grabY: number(0) },
  actions: {
    grab: { input: { x: number(), y: number() }, run: (s, { x, y }) => { s.part = boxPartAt(s, x, y); s.grabX = x; s.grabY = y; s.start = [s.x, s.y, s.width, s.height].join(" "); } },
    drag: {
      input: { x: number(), y: number() },
      run: (s, { x, y }) => {
        // From where it started, so that it stays under the pointer after it reached a limit.
        const [left, top, width, height] = s.start.split(" ").map(Number) as [number, number, number, number];
        Object.assign(s, resizeBox({ x: left, y: top, width, height }, s.part, x - s.grabX, y - s.grabY, LIMITS));
      },
    },
    drop: { run: (s) => { s.part = ""; } },
    nudge: { input: { part: text(), dx: number(), dy: number() }, run: (s, { part, dx, dy }) => { Object.assign(s, resizeBox(s, part, dx, dy, LIMITS)); } },
  },
  checks: { "it's on the canvas": (s) => s.x >= 0 && s.y >= 0 && s.x + s.width <= VIEW.width && s.y + s.height <= VIEW.height },
  view: (s, a) => {
    const { x, y, width, height } = s;
    const size = `${Math.round(width)} × ${Math.round(height)}`;
    const handles = [0, 0.5, 1].flatMap((fy) => [0, 0.5, 1].filter((fx) => fx !== 0.5 || fy !== 0.5).map((fx): Drawing => ({ box: true, x: x + width * fx - 4, y: y + height * fy - 4, width: 8, height: 8, radius: 2, color: "surfaceLow", border: "accent", borderWidth: 1.5 })));
    return (
      <Pad
        id="artboard"
        label={`Hero banner, ${size}. Arrows move it, with Shift they resize it`}
        {...VIEW}
        shapes={[
          ...Array.from({ length: 15 * 9 }, (_, i): Drawing => ({ circle: true, x: 12 + (i % 15) * 19, y: 14 + Math.floor(i / 15) * 20, radius: 1, color: "border" })),
          { box: true, x, y, width, height, radius: 2, color: "surface", border: "accent", borderWidth: 1.5 },
          ...glyph("frame-corners-fill", x + 10, y + 10, 14, "muted"),
          { x: x + 28, y: y + 9, text: width > 110 ? "Hero banner" : "Hero", size: "xs", bold: true, color: "text" },
          { box: true, x: x + width / 2 - 39, y: y + height - 24, width: 78, height: 18, radius: 5, color: "accent" },
          { x: x + width / 2, y: y + height - 23, text: size, size: "xs", mono: true, align: "center", color: "onAccent" },
          ...handles,
        ]}
        onStart={(at) => a.grab({ x: at.x, y: at.y })}
        onMove={(at) => { if (s.part) a.drag({ x: at.x, y: at.y }); }}
        onEnd={() => a.drop()}
        onKey={(e) => {
          const by = { ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, -4], ArrowDown: [0, 4] }[e.key];
          if (!by) return;
          a.nudge({ part: e.shift ? "se" : "move", dx: by[0]!, dy: by[1]! });
          return true;
        }}
      />
    );
  },
});
