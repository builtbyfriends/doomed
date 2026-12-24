import type { Drawing } from "doomed";
import { appWindow, block, card, line, stateIn, title, words } from "../components/drawings";
import { fade, flash, type ShapeName, shape, shown, swap, travel } from "../components/motion";
import { Scene, Timeline } from "../components/scene";

const ALONE: [x: number, y: number] = [230, 84];
const WORK: ShapeName[] = ["square", "star", "triangle"];

/** Someone does something, and it goes down to the app process and back up. */
function press(move: number, t: number): Drawing[] {
  const [before, after] = [WORK[Math.max(0, move)]!, WORK[move + 1]!];
  const state = (x: number, y: number, size: number, at: number) => (move < 0 ? shape("square", x, y, size) : swap(t, at, before, after, x, y, size));
  const down = move < 0 ? undefined : travel(t, 100, 600, [200, 142, 200, 214]);
  const up = move < 0 ? undefined : travel(t, 1300, 600, [260, 214, 260, 142]);
  return [
    title(230, 4, "Window process"),
    line([200, 138, 200, 216], "border"),
    line([260, 138, 260, 216], "border"),
    words(190, 168, "click", { color: "muted", align: "end" }),
    words(270, 168, "drawing", { color: "muted" }),
    ...appWindow(...ALONE, 1, state(...stateIn(...ALONE), 1900)),
    ...card(230, 260, 180, 88),
    ...block(190, 260, 1, 48),
    ...(move < 0 ? [] : [{ box: true as const, x: 166, y: 236, width: 48, height: 48, radius: 4, color: 0x7c5cff, alpha: flash(t, 900) }]),
    ...state(272, 260, 20, 700),
    title(230, 312, "App process"),
    ...(down ? [{ circle: true as const, x: down[0], y: down[1], radius: 6, color: "text" as const }] : []),
    ...(up ? [{ box: true as const, x: up[0] - 9, y: up[1] - 7, width: 18, height: 14, radius: 2, color: "warning" as const }] : []),
  ];
}

export const TwoProcesses = () => (
  <Scene
    id="two-processes"
    label="A click goes down and a drawing comes up"
    height={330}
    moves={[
      { button: "Click in the window", time: 2300 },
      { button: "Click again", time: 2300 },
    ]}
    draw={press}
  />
);

const APP: [x: number, y: number] = [120, 82];
const [OLD, NEW, ROW] = [120, 340, 252];
const SAYS: [until: number, text: string][] = [
  [600, "Version 1 is running."],
  [2000, "The server sends what changed."],
  [3000, "Version 1 builds the new executable."],
  [4000, "Version 2 starts. Nobody sees it yet."],
  [5600, "Version 1 hands over the state, and stops."],
  [7000, "Version 2 draws in the same window."],
  [Number.POSITIVE_INFINITY, "The code is new. The work is still there."],
];

/** A process: its code, and its state if it has it. */
export const process = (x: number, version: number, { scale = 1, ran = 0, alpha = 1 } = {}): Drawing[] => [...card(x, ROW, 150, 80, { scale, ran, alpha }), ...block(x - 36, ROW, version, 42, scale, alpha)];

function update(t: number): Drawing[] {
  const isNew = t >= 7000;
  const sent = travel(t, 700, 1300, [NEW, 66, NEW, ROW]);
  const moved = travel(t, 4200, 1200, [OLD + 36, ROW, NEW + 36, ROW]);
  const drawn = travel(t, 5900, 1000, [NEW, 210, NEW, 172, OLD, 172, OLD, 138]);
  return [
    title(APP[0], 4, "Window process"),
    title(NEW, 4, "Server"),
    ...block(NEW, 46, 2, 38, shown(t, 200)),
    line([OLD, 138, OLD, 172], "border"),
    line([OLD, 172, OLD, 212], "border", 1 - fade(t, 5500)),
    line([OLD, 172, NEW, 172, NEW, 212], "border", fade(t, 3000)),
    ...(t < 5400 ? [line([OLD, 138, OLD, 212], "success")] : isNew ? [line([OLD, 138, OLD, 172, NEW, 172, NEW, 212], "success")] : []),
    ...appWindow(...APP, isNew ? 2 : 1, "star", { ran: flash(t, 6750) }),
    ...process(OLD, 1, { scale: shown(t, undefined, 5500) }),
    ...(t < 4200 ? shape("star", OLD + 36, ROW, 18) : []),
    // Not a process yet, only a file that grows.
    ...(t >= 2000 && t < 3000 ? [...card(NEW, ROW, 150, 80, { color: "background", border: "border" }), { box: true as const, x: NEW - 75, y: ROW + 36, width: 150 * fade(t, 2000, 1000), height: 4, radius: 2, color: "warning" as const }] : []),
    ...process(NEW, 2, { scale: shown(t, 3000), ran: flash(t, 3300) }),
    ...(t >= 5400 ? shape("star", NEW + 36, ROW, 18) : []),
    ...(sent ? block(...sent, 2, 14) : []),
    ...(moved ? shape("star", ...moved, 18) : []),
    ...(drawn ? [{ box: true as const, x: drawn[0] - 9, y: drawn[1] - 7, width: 18, height: 14, radius: 2, color: "success" as const }] : []),
    title(230, 306, "App processes"),
    words(230, 336, SAYS.find(([until]) => t < until)![1], { align: "center", bold: true }),
  ];
}

export const UpdateTimeline = () => <Timeline id="update" label="A live update" height={362} time={8000} draw={update} />;
