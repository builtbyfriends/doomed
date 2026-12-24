import type { Drawing } from "doomed";
import { card, line, title, words } from "../components/drawings";
import { fade, flash, popIn, travel } from "../components/motion";
import { type Move, Scene } from "../components/scene";

const SERVER: [x: number, y: number] = [230, 56];
const ANN: [x: number, y: number] = [100, 226];
const BO: [x: number, y: number] = [360, 226];
const WAY = 1000;
const wayOf = ([x]: readonly [number, number]) => [x, 190, x, 130, 230, 130, 230, 88];
const back = (way: number[]) => [230, 88, 230, 130, way[2]!, 130, way[0]!, 190];

const MOVES: Move[] = [
  { button: "Sell a mug as Ann", time: 3200 },
  { button: "Take Ann offline", time: 500 },
  { button: "Sell one mug each", time: 2000 },
  { button: "Put Ann online", time: 3200 },
];

/** Each number is there from a time in a move until the next one. */
type Count = [move: number, at: number, count: number][];
const COUNTS: Record<"server" | "ann" | "bo", Count> = {
  server: [[-1, 0, 20], [0, 1500, 19], [2, 1500, 18], [3, 1500, 17]],
  ann: [[-1, 0, 20], [0, 100, 19], [2, 100, 18], [3, 2700, 17]],
  bo: [[-1, 0, 20], [0, 2700, 19], [2, 100, 18], [3, 2700, 17]],
};

function counter([x, y]: readonly [number, number], name: string, counts: Count, move: number, t: number): Drawing[] {
  const [since, at, count] = counts.findLast(([m, start]) => m < move || (m === move && t >= start)) ?? counts[0]!;
  return [
    ...card(x, y, 140, 72, { ran: since === move && move >= 0 ? flash(t, at) : 0 }),
    words(x, y - 31, name, { align: "center", color: "muted", size: "xs" }),
    words(x, y - 14, String(count), { align: "center", size: "lg", bold: true }),
  ];
}

/** What someone did, or the new number, on its way. */
const chip = (place: readonly [number, number] | undefined, text: string, color: "accent" | "info", scale = 1): Drawing[] =>
  place && scale > 0
    ? [
        { box: true, x: place[0] - 20 * scale, y: place[1] - 12 * scale, width: 40 * scale, height: 24 * scale, radius: 4, color },
        words(place[0], place[1] - 9, text, { align: "center", bold: true, color: "background" }),
      ]
    : [];

function sync(move: number, t: number): Drawing[] {
  const isOff = move === 1 || move === 2;
  const [toAnn, toBo] = [wayOf(ANN), wayOf(BO)];
  const online = move === 1 ? 1 - fade(t, 0) : move === 2 ? 0 : move === 3 ? fade(t, 0) : 1;
  return [
    title(230, 2, "Server"),
    line(toAnn, "borderStrong", online),
    line(toBo),
    ...(isOff ? [words(100, 138, "offline", { align: "center", color: "warning", alpha: 1 - online })] : []),
    ...(move === 0 ? [...chip(travel(t, 500, WAY, toAnn), "-1", "accent"), ...chip(travel(t, 1700, WAY, back(toBo)), "19", "info")] : []),
    ...(move === 2 ? [...chip([100, 176], "-1", "accent", popIn(t, 200)), ...chip(travel(t, 500, WAY, toBo), "-1", "accent")] : []),
    ...(move === 3
      ? [
          ...(t < 500 ? chip([100, 176], "-1", "accent") : chip(travel(t, 500, WAY, toAnn), "-1", "accent")),
          ...chip(travel(t, 1700, WAY, back(toAnn)), "17", "info"),
          ...chip(travel(t, 1700, WAY, back(toBo)), "17", "info"),
        ]
      : []),
    ...counter(SERVER, "mugs", COUNTS.server, move, t),
    ...counter(ANN, "mugs", COUNTS.ann, move, t),
    ...counter(BO, "mugs", COUNTS.bo, move, t),
    title(ANN[0], 270, "Ann"),
    title(BO[0], 270, "Bo"),
  ];
}

export const Sharing = () => <Scene id="sharing" label="Two people and a server" height={290} moves={MOVES} draw={sync} />;
