// Saturation and brightness at the same time.
import { Canvas, colorArea, feature, hsvToRgb, number, Pad, Stack, Text, toHex } from "doomed";
import { Column, Ends } from "../../components/parts";

const HUE = 24;
const VIEW = { width: 290, height: 140 };
const clamp = (value: number) => Math.round(Math.max(0, Math.min(100, value)));

export const ColorPad = feature("motion-color", {
  state: { s: number(72), v: number(86) },
  actions: { set: { input: { s: number(), v: number() }, run: (state, { s, v }) => { state.s = clamp(s); state.v = clamp(v); } } },
  checks: { "both are in percent": ({ s, v }) => s >= 0 && s <= 100 && v >= 0 && v <= 100 },
  view: ({ s, v }, a) => {
    const color = hsvToRgb({ h: HUE, s: s / 100, v: v / 100 });
    const pick = ({ x, y }: { x: number; y: number }) => a.set({ s: (x / VIEW.width) * 100, v: 100 - (y / VIEW.height) * 100 });
    return (
      <Column maxWidth={VIEW.width}>
        <Pad
          id="accent-color"
          label={`Accent color, ${s}% saturation, ${v}% brightness`}
          framed
          {...VIEW}
          shapes={[...colorArea(HUE, VIEW.width, VIEW.height), { circle: true, x: (s / 100) * VIEW.width, y: (1 - v / 100) * VIEW.height, radius: 9, color, border: 0xffffff, borderWidth: 3, shadow: "sm" }]}
          onStart={pick}
          onMove={pick}
          onKey={(e) => {
            const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
            if (!by) return;
            const size = e.shift ? 10 : 1;
            a.set({ s: s + by[0]! * size, v: v + by[1]! * size });
            return true;
          }}
        />
        <Ends
          start={<Stack direction="row" gap="xs" align="center"><Canvas plain label="" width={18} height={18} shapes={[{ box: true, x: 0, y: 0, width: 18, height: 18, radius: 5, color }]} /><Text size="sm">Accent</Text><Text size="sm" mono role="status">{toHex(color).toUpperCase()}</Text></Stack>}
          end={<Text size="xs" mono color="muted">{`S ${s} · B ${v}`}</Text>}
        />
      </Column>
    );
  },
});
