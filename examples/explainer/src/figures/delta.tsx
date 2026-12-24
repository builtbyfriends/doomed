import { type Drawing, lerp, rects } from "doomed";
import { FIGURE_WIDTH, Figure, type Progress, type Step } from "../components/figure";
import { words } from "../components/shapes";

// From `bun packages/doomed/test/measure.ts` on Linux x64, 2026-12-24: the executable and an update with another color.
const EXECUTABLE = 61_409.4;
const UPDATE = 7.8;
const COLUMNS = 128;
const COUNT = Math.round(EXECUTABLE / UPDATE);
const SIZE = FIGURE_WIDTH / COLUMNS;
const CHANGED = 74 + COLUMNS * 33;
const TOP = 28;

const STEPS: Step[] = [
  { name: "The whole app", text: "Each square is 7.8 KB of the executable. There are 7,873 of them, and most are Bun itself." },
  { name: "What changed", text: "Someone changed one color. All of the difference fits in one square." },
  { name: "What is sent", text: "This is the whole download: 7.8 KB." },
];

function draw(progress: Progress): Drawing[] {
  const [shown, found, sent] = [progress(0), progress(1), progress(2)];
  const count = Math.round(COUNT * (shown || 1));
  const all = rects(COUNT);
  // What stays the same goes away.
  const size = (SIZE - 1) * (1 - Math.min(1, sent * 2));
  for (let i = 0; i < count; i++) all.add((i % COLUMNS) * SIZE, TOP + Math.floor(i / COLUMNS) * SIZE, size, size, "muted");
  const [x, y] = [(CHANGED % COLUMNS) * SIZE, TOP + Math.floor(CHANGED / COLUMNS) * SIZE];
  const grown = lerp(SIZE - 1, 12, found) * lerp(1, 4, sent);
  const [cx, cy] = [lerp(x, FIGURE_WIDTH / 2, sent), lerp(y, TOP + 105, sent)];
  return [
    words(0, 2, sent > 0.5 ? "Download" : "Executable", "muted"),
    words(FIGURE_WIDTH, 2, sent > 0.5 ? "7.8 KB" : "61.4 MB", sent > 0.5 ? "accent" : "text", { bold: true, align: "end" }),
    all,
    ...(found > 0 ? [{ box: true as const, x: cx - grown / 2, y: cy - grown / 2, width: grown, height: grown, radius: 3, color: "accent" as const, border: "background" as const, borderWidth: 2 }] : []),
  ];
}

export const DeltaFigure = () => <Figure id="delta" label="The size of an update" start="Find the difference" steps={STEPS} height={246} draw={draw} />;
