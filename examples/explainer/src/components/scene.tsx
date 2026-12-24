import { Canvas, defineInteraction, type Drawing, number, Press, Slider, Stack, Surface } from "doomed";
import { WIDTH } from "./drawings";

export interface Move {
  /** What the button says that starts it. */
  button: string;
  /** Milliseconds. */
  time: number;
}

/** What the drawing shows `t` milliseconds into a move. Before the first one, the move is -1. */
export type Draw = (move: number, t: number) => readonly Drawing[];

const Stage = ({ label, height, shapes }: { label: string; height: number; shapes: readonly Drawing[] }) => (
  <Canvas label={`Drawing: ${label}`} plain width={WIDTH} height={height} shapes={shapes} />
);

/** Plays from `at` until `until`. */
const playing = { at: number(0), until: number(0), last: number(0) };
type Playing = { at: number; until: number; last: number };
const tick = (s: Playing, _: {}, { now }: { now: number }) => {
  // After a pause of the page, it goes on from where it was.
  s.at = Math.min(s.until, s.at + Math.min(100, now - s.last));
  s.last = now;
};

interface SceneProps {
  id: string;
  label: string;
  height: number;
  moves: readonly Move[];
  draw: Draw;
}

/** A drawing with one button. Each press plays the next move, and the last press resets it. */
export const Scene = defineInteraction("scene", {
  description: "Drawing that plays one move for each press.",
  state: { move: number(-1), ...playing },
  transitions: {
    play: (s, { move, time }: { move: number; time: number }, { now }) => {
      Object.assign(s, { move, at: 0, until: time, last: now });
    },
    tick,
  },
  timers: { tick: { every: (s) => (s.at < s.until ? "frame" : null), send: "tick" } },
  view: (s, send, { label, height, moves, draw }: SceneProps) => {
    const isMoving = s.at < s.until;
    const next = moves[s.move + 1];
    // It says what it did until that is over.
    const button = isMoving ? moves[s.move]!.button : (next?.button ?? "Reset");
    return (
      <Stack label={label} align="center" gap="md">
        <Stage label={label} height={height} shapes={draw(s.move, s.at)} />
        <Press
          label={button}
          variant={button === "Reset" ? "outline" : "solid"}
          disabled={isMoving}
          onPress={() => send.play(next ? { move: s.move + 1, time: next.time } : { move: -1, time: 0 })}
        />
      </Stack>
    );
  },
});

interface TimelineProps {
  id: string;
  label: string;
  height: number;
  time: number;
  draw: (t: number) => readonly Drawing[];
}

/** A drawing with a play button and a slider, for something that people want to stop in the middle. */
export const Timeline = defineInteraction("timeline", {
  description: "Drawing with a play button and a slider.",
  state: { ...playing },
  transitions: {
    play: (s, { time }: { time: number }, { now }) => {
      Object.assign(s, { at: s.at >= time ? 0 : s.at, until: time, last: now });
    },
    go: (s, { at }: { at: number }) => {
      Object.assign(s, { at, until: at });
    },
    tick,
  },
  timers: { tick: { every: (s) => (s.at < s.until ? "frame" : null), send: "tick" } },
  view: (s, send, { id, label, height, time, draw }: TimelineProps) => {
    const isPlaying = s.at < s.until;
    return (
      <Stack label={label} align="center" gap="md">
        <Stage label={label} height={height} shapes={draw(s.at)} />
        <Surface color="surfaceLow" padding="sm">
          <Stack direction="row" gap="md" align="center">
            <Press label={`${isPlaying ? "Pause" : "Play"}: ${label}`} variant="solid" onPress={() => (isPlaying ? send.go({ at: s.at }) : send.play({ time }))}>
              {isPlaying ? "Pause" : "Play"}
            </Press>
            <Slider id={`${id}-time`} label={`Time in: ${label}`} value={Math.round(s.at)} min={0} max={time} step={20} width={220} bare onChange={(at: number) => send.go({ at })} />
          </Stack>
        </Surface>
      </Stack>
    );
  },
});
