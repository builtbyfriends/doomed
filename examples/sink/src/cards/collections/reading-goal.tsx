// A goal for the year, as a ring.
import { Canvas, feature, IconButton, number, Stack, Text } from "doomed";
import { Action } from "../../components/parts";

const GOAL = 52;
const SIZE = 118;
const arc = (part: number) =>
  Array.from({ length: Math.max(2, Math.ceil(part * 72)) }, (_, i, all = Math.max(2, Math.ceil(part * 72)) - 1) => {
    const turn = (i / all) * part * 2 * Math.PI - Math.PI / 2;
    return [SIZE / 2 + Math.cos(turn) * 52, SIZE / 2 + Math.sin(turn) * 52];
  }).flat();

export const ReadingGoal = feature("collections-reading-goal", {
  state: { read: number(34) },
  actions: { log: { input: { by: number() }, run: (s, { by }) => { s.read = Math.max(0, Math.min(GOAL, s.read + by)); } } },
  checks: { "not more than the goal": (s) => s.read >= 0 && s.read <= GOAL },
  view: (s, a) => (
    <Stack align="center">
      <Stack direction="row" gap="md" align="center">
        <Canvas
          plain
          label={`${s.read} of ${GOAL} books`}
          width={SIZE}
          height={SIZE}
          shapes={[
            { points: arc(1), stroke: 10, color: "control" },
            ...(s.read ? [{ points: arc(s.read / GOAL), stroke: 10, color: "accent" as const }] : []),
            { x: SIZE / 2, y: 25, text: String(s.read), size: "xl", serif: true, align: "center", color: "text" },
            { x: SIZE / 2, y: 72, text: `of ${GOAL} books`, size: "xs", align: "center", color: "muted" },
          ]}
        />
        <Stack gap="xs">
          <Text size="xs" color="muted">2026 reading goal</Text>
          <Text size="lg" serif role="status">{s.read >= GOAL ? "Goal met" : `${GOAL - s.read} to go`}</Text>
          <Text size="xs" color="muted">{s.read >= GOAL ? "Every book is a bonus." : "Ahead of pace."}</Text>
          <Stack direction="row" gap="xs"><IconButton id="book-remove" icon="minus" label="Remove a book" variant="outline" round disabled={s.read === 0} onPress={() => a.log({ by: -1 })} /><Action compact id="book-log" icon="plus" label="Log a book" disabled={s.read === GOAL} onPress={() => a.log({ by: 1 })} /></Stack>
        </Stack>
      </Stack>
    </Stack>
  ),
});
