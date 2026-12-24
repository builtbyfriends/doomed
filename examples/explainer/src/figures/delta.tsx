import { type Drawing, ease, lerp, rects } from "doomed";
import { WIDTH, words } from "../components/drawings";
import { fade, popIn } from "../components/motion";
import { Scene } from "../components/scene";

// From `bun packages/doomed/test/measure.ts` on Linux x64, 2026-12-24: the executable and an update with another color.
const EXECUTABLE = 61_409.4;
const UPDATE = 7.8;
const COUNT = Math.round(EXECUTABLE / UPDATE);
const COLUMNS = 128;
const SIZE = WIDTH / COLUMNS;
const CHANGED = 74 + COLUMNS * 33;
const TOP = 32;
/** The squares that are compared at the same time. */
const BAND = COLUMNS * 4;

function delta(move: number, t: number): Drawing[] {
  const sent = move === 1 ? fade(t, 0, 600) : 0;
  const found = move === 1 ? 1 : move === 0 ? popIn(t, 900) : 0;
  const all = rects(COUNT);
  const size = (SIZE - 1) * (1 - sent);
  // The comparison goes over the file from its start to its end.
  const compared = move === 0 ? Math.floor((COUNT + BAND) * fade(t, 0, 900)) : -1;
  for (let i = 0; i < COUNT; i++) all.add((i % COLUMNS) * SIZE, TOP + Math.floor(i / COLUMNS) * SIZE, size, size, compared > i && compared - i < BAND ? "text" : "muted");
  const out = move === 1 ? ease(fade(t, 400, 700), "inOut") : 0;
  const [x, y] = [lerp((CHANGED % COLUMNS) * SIZE, WIDTH / 2, out), lerp(TOP + Math.floor(CHANGED / COLUMNS) * SIZE, TOP + 112, out)];
  const width = found * lerp(14, 56, out);
  return [
    words(0, 4, out > 0.5 ? "Download" : "Executable", { color: "muted" }),
    words(WIDTH, 4, out > 0.5 ? "7.8 KB" : "61.4 MB", { color: out > 0.5 ? "accent" : "text", bold: true, align: "end" }),
    all,
    ...(width > 0 ? [{ box: true as const, x: x - width / 2, y: y - width / 2, width, height: width, radius: 3, color: "accent" as const, border: "background" as const, borderWidth: 2 }] : []),
  ];
}

export const Delta = () => (
  <Scene
    id="delta"
    label="What changed in the executable"
    height={258}
    moves={[
      { button: "Compare the versions", time: 1300 },
      { button: "Send the difference", time: 1300 },
    ]}
    draw={delta}
  />
);
