// Windows to move by their title, and to resize from any edge or corner.
import { boxPartAt, type Drawing, feature, list, number, Pad, record, type ResizableBox, resizeBox, Stack, text, Text } from "doomed";
import { Ends } from "../../components/parts";
import { glyph } from "../../icons";
import { colors } from "../../colors";

const VIEW = { width: 300, height: 170 };
const LIMITS = { ...VIEW, minWidth: 96, minHeight: 56 };
const TITLES: Record<string, string> = { reminders: "Reminders", console: "Console", timer: "Timer" };
const BAR = 20;
const box = (id: string, x: number, y: number, width: number, height: number) => ({ id, x, y, width, height });

export const WindowsDemo = feature("drag-windows", {
  state: {
    /** The one in front is the last. */
    windows: { ...list(record({ id: text(), x: number(), y: number(), width: number(), height: number() })), first: [box("timer", 186, 8, 104, 48), box("reminders", 8, 8, 136, 84), box("console", 116, 66, 160, 92)] },
    part: text(""),
    from: record({ x: number(), y: number(), width: number(), height: number() }),
  },
  actions: {
    grab: {
      input: { x: number(), y: number() },
      run: (s, { x, y }) => {
        const hit = s.windows.findLast((each) => boxPartAt(each, x, y, 4));
        if (!hit) return;
        raise(s, hit.id);
        const part = boxPartAt(hit, x, y, 4, 5);
        s.part = hit.id === "timer" || (part === "move" && y > hit.y + BAR) ? "" : part;
        s.from = { x: hit.x, y: hit.y, width: hit.width, height: hit.height };
      },
    },
    drag: { input: { dx: number(), dy: number() }, run: (s, { dx, dy }) => { Object.assign(s.windows.at(-1)!, resizeBox(s.from, s.part, dx, dy, LIMITS)); } },
    drop: { run: (s) => { s.part = ""; } },
    raise: { input: { id: text() }, run: (s, { id }) => raise(s, id) },
    nudge: { input: { part: text(), dx: number(), dy: number() }, run: (s, { part, dx, dy }) => { const front = s.windows.at(-1)!; if (front.id !== "timer") Object.assign(front, resizeBox(front, part, dx, dy, LIMITS)); } },
  },
  checks: { "all windows are on the desktop": (s) => s.windows.every(({ x, y, width, height }) => x >= 0 && y >= 0 && x + width <= VIEW.width && y + height <= VIEW.height) },
  view: (s, a) => {
    const front = s.windows.at(-1)!;
    const size = `${Math.round(front.width)} × ${Math.round(front.height)}`;
    return (
      <Stack gap="xs">
        <Ends start={<Text size="xs" weight="medium">{TITLES[front.id]!}</Text>} end={<Text size="xs" mono role="status">{size}</Text>} />
        <Pad
          id="desktop"
          label="Desktop"
          framed
          {...VIEW}
          shapes={[{ box: true, x: 0, y: 0, ...VIEW, radius: 12, color: 0x2f9d8f, gradient: { to: 0x0c5a58, angle: 150 } }, ...s.windows.flatMap((each) => draw(each, each === front))]}
          parts={Object.keys(TITLES).map((id) => {
            const { x, y, width, height } = s.windows.find((each) => each.id === id)!;
            return { id, label: id === "timer" ? "Timer, locked" : `${TITLES[id]!}. Arrows move it, with Shift they resize it`, x, y, width, height, layer: s.windows.findIndex((each) => each.id === id), radius: "md" };
          })}
          partKeys="tab"
          onPartFocus={(id, from) => { if (from === "key") a.raise({ id }); }}
          onStart={({ x, y }) => a.grab({ x, y })}
          onMove={({ dx, dy }) => { if (s.part) a.drag({ dx, dy }); }}
          onEnd={(_at, cancelled) => { if (cancelled && s.part) a.drag({ dx: 0, dy: 0 }); a.drop(); }}
          onKey={(e) => {
            const by = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[e.key];
            if (!by) return;
            a.nudge({ part: e.shift ? "se" : "move", dx: by[0]!, dy: by[1]! });
            return true;
          }}
        />
      </Stack>
    );
  },
});

function raise(s: { windows: { id: string }[] }, id: string): void {
  s.windows.push(...s.windows.splice(s.windows.findIndex((each) => each.id === id), 1));
}
function draw({ id, x, y, width, height }: ResizableBox & { id: string }, front: boolean): Drawing[] {
  const look = id === "console" ? { back: 0x15110f, line: 0x4a423c, text: colors.cream, muted: 0x7fd6a4 } : { back: 0xffffff, line: 0xdcd7cf, text: colors.ink, muted: 0x6b625a };
  const line = (text: string, at: number, color: "text" | "muted" = "text"): Drawing[] => (at + 16 < height ? [{ x: x + 10, y: y + at, text: text.slice(0, Math.floor((width - 16) / (id === "console" ? 8 : 6.4))), size: "xs", mono: id === "console", color: look[color] }] : []);
  return [
    { box: true, x, y, width, height, radius: 8, color: look.back, shadow: front ? "md" : "sm" },
    { points: [x + 1, y + BAR, x + width - 1, y + BAR], stroke: 1, color: look.line },
    ...[0xe5604d, 0xe0a93b, 0x55a860].map((color, i): Drawing => ({ circle: true, x: x + 10 + i * 9, y: y + 10, radius: 3, color: front ? color : look.line })),
    { x: x + 40, y: y + 2, text: TITLES[id]!, size: "xs", bold: true, color: front ? look.text : look.muted },
    ...(id === "timer" ? [...glyph("lock-simple-fill", x + width - 17, y + 4, 11, look.muted), { x: x + width / 2, y: y + 24, text: "24:59", size: "sm" as const, mono: true, align: "center" as const, color: look.text }] : []),
    ...(id === "reminders" ? [...line("✓ Renew passport", 27, "muted"), ...line("○ Call the vet", 46)] : []),
    ...(id === "console" ? [...line("$ npm run build", 27), ...line("built in 1.84s", 46, "muted")] : []),
    ...(id === "timer" ? [] : [{ points: [x + width - 9, y + height - 3, x + width - 3, y + height - 9], stroke: 1.5, color: look.muted }]),
  ];
}
