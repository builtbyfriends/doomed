// A slider with two ends below a chart of all fares.
import { Canvas, feature, number, RangeSlider, Text } from "doomed";
import { Column, Ends } from "../../components/parts";

const FLIGHTS = [3, 6, 11, 18, 26, 31, 28, 34, 30, 24, 21, 17, 19, 14, 11, 9, 8, 6, 7, 5, 4, 3, 4, 2, 2, 1, 1, 1];
const [LOWEST, STEP] = [100, 50];
const HIGHEST = LOWEST + FLIGHTS.length * STEP;
const PEAK = Math.max(...FLIGHTS);
const WIDTH = 280;
const dollars = (n: number) => `$${n.toLocaleString("en-US")}`;

export const FareRange = feature("forms-fare-range", {
  state: { from: number(300), to: number(850) },
  actions: {
    set: {
      input: { from: number(), to: number() },
      run: (s, { from, to }) => {
        // The two ends stay two steps apart.
        if (to - from < 2 * STEP) return;
        s.from = from;
        s.to = to;
      },
    },
  },
  checks: { "the ends are apart": (s) => s.to - s.from >= 2 * STEP },
  view: (s, a) => {
    const inRange = (i: number) => LOWEST + i * STEP >= s.from && LOWEST + i * STEP < s.to;
    const bar = WIDTH / FLIGHTS.length;
    return (
      <Column maxWidth={WIDTH}>
        <Ends start={<Text size="sm" weight="medium">Fare per person</Text>} end={<Text size="sm" mono>{`${dollars(s.from)} – ${dollars(s.to)}`}</Text>} />
        <Canvas plain label="Flights at each fare" width={WIDTH} height={60} shapes={FLIGHTS.map((count, i) => ({ box: true, x: i * bar + 1, y: 60 - (count / PEAK) * 60, width: bar - 2, height: (count / PEAK) * 60, radius: 2, color: inRange(i) ? "accent" : "borderStrong" }))} />
        <RangeSlider bare id="fare" label="Fare" width={WIDTH} min={LOWEST} max={HIGHEST} step={STEP} value={[s.from, s.to]} onChange={([from, to]) => a.set({ from, to })} />
        <Text size="xs" color="muted" role="status">{`${FLIGHTS.reduce((sum, n, i) => sum + (inRange(i) ? n : 0), 0)} of ${FLIGHTS.reduce((sum, n) => sum + n, 0)} flights in range`}</Text>
      </Column>
    );
  },
});
