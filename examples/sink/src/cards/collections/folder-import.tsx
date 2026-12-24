// Progress of three files. One doesn't know how much there is to do yet.
import { Canvas, feature, flag, number, record, Stack, Text } from "doomed";
import { Action, Column, Ends, Panel, TwoLines } from "../../components/parts";

const FILES = [
  { id: "dawn", name: "Dawn chorus, Øresund.wav", rate: 3 },
  { id: "rain", name: "Rain on a tin roof.wav", rate: 5 },
  { id: "photos", name: "Sleeve photos", rate: 6 },
] as const;
/** -1 is unknown. */
const START = { dawn: 62, rain: 18, photos: -1 };
const WIDTH = 290;

export const FolderImport = feature("collections-folder-import", {
  state: { values: { ...record({ dawn: number(), rain: number(), photos: number() }), first: START }, running: flag(false), tick: number(0) },
  actions: {
    press: {
      run: (s) => {
        if (FILES.every(({ id }) => s.values[id] === 100)) s.values = { ...START };
        s.running = !s.running;
      },
    },
  },
  timers: {
    copy: {
      every: (s) => (s.running ? 140 : null),
      run: (s) => {
        s.tick++;
        const audioDone = s.values.dawn === 100 && s.values.rain === 100;
        for (const { id, rate } of FILES) s.values[id] = s.values[id] < 0 ? (audioDone ? 0 : -1) : Math.min(100, s.values[id] + rate);
        if (FILES.every(({ id }) => s.values[id] === 100)) s.running = false;
      },
    },
  },
  view: (s, a) => {
    const done = FILES.every(({ id }) => s.values[id] === 100);
    return (
      <Column maxWidth={WIDTH + 30} gap="md">
        <Ends start={<TwoLines title="Field Recordings 2025" detail={done ? "Imported to Library" : s.running ? "Importing…" : "Paused"} />} end={<Action compact id="import-toggle" label={done ? "Import again" : s.running ? "Pause the import" : "Resume the import"} says={done ? "Again" : s.running ? "Pause" : "Resume"} onPress={() => a.press()} />} />
        <Panel maxWidth={WIDTH + 30} padding="md">
          <Stack gap="md">
            {FILES.map(({ id, name }) => {
              const value = s.values[id];
              const sweep = ((s.tick * 12) % (WIDTH + 80)) - 80;
              const bar = value < 0 ? { x: Math.max(0, sweep), width: Math.max(1, Math.min(WIDTH, sweep + 80) - Math.max(0, sweep)) } : { x: 0, width: (value / 100) * WIDTH };
              return (
                <Stack key={id} gap="xs">
                  <Ends start={<Text size="xs">{name}</Text>} end={<Text size="xs" mono color="muted">{value < 0 ? "Counting files" : value === 100 ? "Done" : `${value}%`}</Text>} />
                  <Canvas plain label={`Progress of ${name}`} width={WIDTH} height={5} shapes={[{ box: true, x: 0, y: 0, width: WIDTH, height: 5, radius: 2.5, color: "control" }, { box: true, ...bar, y: 0, height: 5, radius: 2.5, color: value === 100 ? "success" : "accent" }]} />
                </Stack>
              );
            })}
          </Stack>
        </Panel>
      </Column>
    );
  },
});
