import { Canvas, clamp, defineInteraction, type Drawing, ease, number, Press, Stack, Surface, Text } from "doomed";

export interface Step {
  name: string;
  text: string;
  /** Milliseconds. */
  time?: number;
}

/** How far each step is, from 0 to 1. */
export type Progress = (step: number) => number;

interface FigureProps {
  id: string;
  label: string;
  /** What the button says before the first step. */
  start: string;
  steps: readonly Step[];
  height: number;
  draw: (progress: Progress) => readonly Drawing[];
}

export const FIGURE_WIDTH = 440;
const timeOf = (step: Step) => step.time ?? 1800;
/** When a step ends. */
const endOf = (steps: readonly Step[], index: number) => steps.slice(0, index + 1).reduce((sum, step) => sum + timeOf(step), 0);

/** A drawing that explains something in steps. It plays all of them, or the one that someone presses. */
export const Figure = defineInteraction("figure", {
  description: "Drawing that plays in steps.",
  state: { at: number(0), until: number(0), last: number(0) },
  transitions: {
    play: (s, { from, until }: { from: number; until: number }, { now }) => {
      s.at = from;
      s.until = until;
      s.last = now;
    },
    tick: (s, _: {}, { now }) => {
      s.at = Math.min(s.until, s.at + Math.min(100, now - s.last));
      s.last = now;
    },
  },
  timers: { tick: { every: (s) => (s.at < s.until ? "frame" : null), send: "tick" } },
  view: (s, send, { label, start, steps, height, draw }: FigureProps) => {
    const total = endOf(steps, steps.length - 1);
    const progress: Progress = (step) => ease(clamp((s.at - endOf(steps, step - 1)) / timeOf(steps[step]!), 0, 1), "inOut");
    const current = s.at === 0 ? -1 : steps.findIndex((_, index) => s.at <= endOf(steps, index));
    return (
      <Surface label={label} color="surfaceLow">
        <Stack direction="row" gap="lg" align="start">
          <Canvas label={`Drawing: ${label}`} plain width={FIGURE_WIDTH} height={height} shapes={draw(progress)} />
          <Stack gap="xs" maxWidth={230}>
            {steps.map((step, index) => (
              <Press
                key={step.name}
                label={`${index + 1}. ${step.name}`}
                variant="ghost"
                compact
                selected={index === current}
                onPress={() => send.play({ from: endOf(steps, index - 1), until: endOf(steps, index) })}
              />
            ))}
          </Stack>
        </Stack>
        <Text size="sm" color="muted" role="status">
          {current < 0 ? "Press the button, or choose a step." : steps[current]!.text}
        </Text>
        <Press label={s.at === total ? `${start} again` : start} color="accent" onPress={() => send.play({ from: 0, until: total })} />
      </Surface>
    );
  },
});
