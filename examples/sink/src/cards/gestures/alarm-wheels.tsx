// Three wheels. Scroll or drag them, click a value, or use the arrows.
import { feature, list, number, Stack, Surface, WheelPicker } from "doomed";
import { Labeled } from "../../components/parts";

const WHEELS = [
  { label: "Hour", options: Array.from({ length: 12 }, (_, i) => String(i + 1)) },
  { label: "Minute", options: Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, "0")) },
  { label: "AM or PM", options: ["AM", "PM"] },
];

export const AlarmWheels = feature("motion-wheel", {
  state: { chosen: { ...list(number()), first: [6, 6, 0] } },
  actions: { choose: { input: { wheel: number(), to: number() }, run: (s, { wheel, to }) => { if (WHEELS[wheel]?.options[to]) s.chosen[wheel] = to; } } },
  view: (s, a) => {
    const [hour, minute, half] = WHEELS.map(({ options }, wheel) => options[s.chosen[wheel]!]!);
    return (
      <Stack gap="md" align="center">
        <Labeled icon="alarm" color="muted">{`Wake up at ${hour}:${minute} ${half}`}</Labeled>
        <Surface border="none" radius="md" padding="xs">
          <Stack direction="row" gap="none" align="center">
            {WHEELS.map(({ label, options }, wheel) => (
              <Stack key={label}>
                <WheelPicker id={`pick-${wheel}`} label={label} options={options} value={s.chosen[wheel]!} onChange={(to) => a.choose({ wheel, to })} />
              </Stack>
            ))}
          </Stack>
        </Surface>
      </Stack>
    );
  },
});
