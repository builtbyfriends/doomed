// A dial that stops at each quarter of an hour.
import { type Drawing, feature, number, Pad, Stack, Text } from "doomed";
import { Column, Ends } from "../../components/parts";

const [MAX, STEP, SWEEP] = [8, 0.25, 270];
const SIZE = 144;
const MIDDLE = SIZE / 2;
const angleOf = (value: number) => ((value / MAX) * SWEEP - SWEEP / 2) * (Math.PI / 180);
const at = (value: number, radius: number) => [MIDDLE + Math.sin(angleOf(value)) * radius, MIDDLE - Math.cos(angleOf(value)) * radius];
/** Nothing in the gap at the bottom. */
function valueAt(x: number, y: number): number | undefined {
  const angle = (Math.atan2(x - MIDDLE, MIDDLE - y) * 180) / Math.PI;
  return Math.abs(angle) > SWEEP / 2 ? undefined : Math.round(((angle / SWEEP + 0.5) * MAX) / STEP) * STEP;
}

export const Hours = feature("language-hours", {
  state: { value: number(6.75) },
  actions: { set: { input: { to: number() }, run: (s, { to }) => { s.value = Math.max(0, Math.min(MAX, to)); } } },
  checks: { "it's a quarter of an hour": (s) => Number.isInteger(s.value / STEP) },
  view: ({ value }, a) => {
    const hours = Math.floor(value);
    const minutes = String((value - hours) * 60).padStart(2, "0");
    const turn = ({ x, y }: { x: number; y: number }) => { const to = valueAt(x, y); if (to !== undefined && to !== value) a.set({ to }); };
    const [knobX, knobY] = at(value, 42) as [number, number];
    const shapes: Drawing[] = [
      ...Array.from({ length: MAX / STEP + 1 }, (_, i): Drawing => ({ points: [...at(i * STEP, i % 4 ? 63 : 59), ...at(i * STEP, 70)], stroke: i % 4 ? 1.5 : 2.5, color: i * STEP <= value ? "accent" : "borderStrong" })),
      { circle: true, x: MIDDLE, y: MIDDLE, radius: 52, color: "surfaceHigh", border: "border" },
      { circle: true, x: knobX, y: knobY, radius: 5, color: "accent" },
      { x: MIDDLE, y: MIDDLE - 13, text: `${hours}h ${minutes}m`, size: "md", bold: true, align: "center", color: "text" },
    ];
    return (
      <Column maxWidth={240} gap="xs">
        <Ends start={<Text size="sm" weight="medium">Lantern redesign</Text>} end={<Text size="xs" color="muted">Tue</Text>} />
        <Pad
          id="hours"
          label={`Hours on Lantern redesign, ${hours} hours ${Number(minutes)} minutes`}
          width={SIZE}
          height={SIZE}
          value={{ min: 0, max: MAX, now: value }}
          shapes={shapes}
          onStart={turn}
          onMove={turn}
          onKey={(e) => {
            const step = e.shift ? 1 : STEP;
            const to = { ArrowRight: value + step, ArrowUp: value + step, ArrowLeft: value - step, ArrowDown: value - step, PageUp: value + 1, PageDown: value - 1, Home: 0, End: MAX }[e.key];
            if (to === undefined) return;
            a.set({ to });
            return true;
          }}
        />
        <Stack><Text size="xs" mono color="muted" align="center">{`${value.toFixed(2)} of 8.00 h`}</Text></Stack>
      </Column>
    );
  },
});
