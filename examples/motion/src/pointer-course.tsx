import { Badge, Canvas, feature, flag, list, number, Press, Stack, Surface, Text, text } from "doomed";

export const PointerCourse = feature("pointerCourse", {
  state: {
    lastHit: text("None"),
    hits: number(0),
    distractorHits: number(0),
    targetShifted: flag(false),
    stroke: list(number()),
  },
  actions: {
    hit: {
      input: { name: text() },
      run: (s, { name }) => {
        s.lastHit = name;
        s.hits++;
        if (name === "Hazard Distractor") s.distractorHits++;
      },
    },
    shiftTarget: {
      run: (s) => {
        s.targetShifted = !s.targetShifted;
      },
    },
    startDrag: {
      input: { x: number(), y: number() },
      run: (s, { x, y }) => {
        s.stroke = [x, y];
      },
    },
    moveDrag: {
      input: { x: number(), y: number() },
      run: (s, { x, y }) => {
        if (s.stroke.length < 400) s.stroke.push(x, y);
      },
    },
    clearDrag: {
      run: (s) => {
        s.stroke = [];
      },
    },
  },
  checks: {
    "Stroke coordinates stay paired": (s) => s.stroke.length % 2 === 0,
    "Hit counter stays non-negative": (s) => s.hits >= 0 && s.distractorHits <= s.hits,
  },
  view(s, a) {
    const pointCount = s.stroke.length / 2;
    return (
      <Stack gap="md">
        <Surface color="surfaceLow" padding="sm">
          <Stack direction="row" spread align="center">
            <Text color="muted">Test legible arcs around obstacles, Fitts acquisition, moving-target tracking, and bell-paced drags.</Text>
            <Badge label={`Last: ${s.lastHit} (${s.hits})`} color="accent" />
          </Stack>
        </Surface>

        {/* Obstacle corridor: Start Pad -> Goal Pad must curve cleanly around Hazard Distractor */}
        <Surface label="Obstacle Corridor" padding="md">
          <Stack direction="row" spread align="center">
            <Press label="Start Pad" color="info" onPress={() => a.hit({ name: "Start Pad" })} />
            <Press label="Hazard Distractor" color="danger" onPress={() => a.hit({ name: "Hazard Distractor" })} />
            <Press label="Goal Pad" color="success" onPress={() => a.hit({ name: "Goal Pad" })} />
          </Stack>
        </Surface>

        {/* Fitts's Law width contrast + moving target */}
        <Stack direction="row" spread align="center">
          <Press label="Wide Action Target" onPress={() => a.hit({ name: "Wide Action Target" })} />
          <Press label="Shift Target" onPress={() => a.shiftTarget()} />
          <Press label="Pin" compact onPress={() => a.hit({ name: "Pin" })} />
        </Stack>

        {s.targetShifted && (
          <Surface key="shift-spacer" motion="spatial" color="surfaceHigh" padding="md">
            <Text color="muted">Dynamic layout shift pushed the target downward while a cursor may be en route.</Text>
          </Surface>
        )}

        <Surface key="moving-target-card" motion="spatial" padding="sm">
          <Stack direction="row" spread align="center">
            <Text>Closed-loop target interception</Text>
            <Press label="Moving Target" color="accent" onPress={() => a.hit({ name: "Moving Target" })} />
          </Stack>
        </Surface>

        {/* Continuous bell-paced drag pad */}
        <Surface label="Drag Surface" padding="sm">
          <Stack gap="xs">
            <Stack direction="row" spread align="center">
              <Text weight="bold">{`Drag Pad (${pointCount} sampled points)`}</Text>
              <Press label="Clear Stroke" onPress={() => a.clearDrag()} />
            </Stack>
            <Canvas
              label="Drag Pad"
              width={460}
              height={130}
              shapes={[
                { points: s.stroke, stroke: 3, color: "accent" },
                { x: 14, y: 14, text: "Drag across this pad with mouse or `doomed drive drag`", size: "xs", color: "muted" },
              ]}
              onStart={a.startDrag}
              onMove={a.moveDrag}
            />
          </Stack>
        </Surface>
      </Stack>
    );
  },
});
