// Cities on a map. Each one is a part of the drawing, so an arrow goes to the nearest one in its direction.
import { type Drawing, feature, Kbd, number, Pad, Stack, text, Text } from "doomed";
import { Ends } from "../../components/parts";
import { clockIn } from "../../dates";

const VIEW = { width: 312, height: 156 };
const PINS = ([["Anchorage", -149.9, 61.2, "America/Anchorage"], ["Mexico City", -99.1, 19.4, "America/Mexico_City"], ["Lima", -77, -12, "America/Lima"], ["Dakar", -17.4, 14.7, "Africa/Dakar"], ["Oslo", 10.7, 59.9, "Europe/Oslo"], ["Nairobi", 36.8, -1.3, "Africa/Nairobi"], ["Mumbai", 72.9, 19.1, "Asia/Kolkata"], ["Seoul", 127, 37.6, "Asia/Seoul"], ["Perth", 115.9, -32, "Australia/Perth"]] as const).map(([id, lon, lat, zone]) => ({ id: id as string, zone, x: ((lon + 165) / 315) * VIEW.width, y: ((70 - lat) / 110) * VIEW.height }));
const LINES = [30, 0, -30].map((lat) => ((70 - lat) / 110) * VIEW.height);
const keyOf = (city: string) => city.toLowerCase().replace(" ", "-");

export const CityMap = feature("language-map", {
  state: { city: text("Dakar"), now: number(0) },
  actions: {
    choose: { input: { city: text() }, run: (s, { city }) => { s.city = city; } },
  },
  timers: { clock: { every: (s) => (s.now ? 5000 : 1), run: (s, { now }) => { s.now = now; } } },
  view: (s, a) => {
    const city = PINS.find(({ id }) => id === s.city)!;
    const clock = clockIn(city.zone, s.now);
    const shapes: Drawing[] = [
      { box: true, x: 0, y: 0, ...VIEW, color: "surfaceHigh" },
      ...LINES.map((y): Drawing => ({ points: [0, y, VIEW.width, y], stroke: 1, color: "border" })),
      ...[1, 2, 3, 4, 5].map((i): Drawing => ({ points: [(i * VIEW.width) / 6, 0, (i * VIEW.width) / 6, VIEW.height], stroke: 1, color: "border" })),
      ...PINS.flatMap(({ id, x, y }): Drawing[] => {
        const on = id === s.city;
        const start = x > VIEW.width * 0.8;
        return [...(on ? [{ circle: true as const, x, y, radius: 9, color: "accent" as const, alpha: 0.25 }] : []), { circle: true, x, y, radius: on ? 5 : 3.5, color: on ? "accent" : "muted" }, { x: start ? x - 10 : x + 10, y: y - 9, text: id, size: "xs", bold: on, align: start ? "end" : "start", color: on ? "text" : "muted" }];
      }),
    ];
    return (
      <Stack gap="xs">
        <Pad
          id="world"
          label={`World cities, ${s.city}, ${clock.time}`}
          framed
          {...VIEW}
          shapes={shapes}
          parts={PINS.map(({ id, x, y }) => ({ id: keyOf(id), label: id, x: x - 10, y: y - 10, width: 20, height: 20, radius: "full", a11y: { role: "option", selected: id === s.city } }))}
          partsRole="listbox"
          activePart={keyOf(s.city)}
          onPartFocus={(part) => a.choose({ city: PINS.find(({ id }) => keyOf(id) === part)!.id })}
          onEnd={(at) => { const [near] = PINS.map((pin) => ({ id: pin.id, far: Math.hypot(pin.x - at.x, pin.y - at.y) })).sort((one, other) => one.far - other.far); if (near!.far < 28) a.choose({ city: near!.id }); }}
        />
        <Ends start={<Text size="sm" role="status">{`${s.city} ${clock.time}`}</Text>} end={<Stack direction="row" gap="xs"><Kbd>←</Kbd><Kbd>↑</Kbd><Kbd>↓</Kbd><Kbd>→</Kbd></Stack>} />
      </Stack>
    );
  },
});
