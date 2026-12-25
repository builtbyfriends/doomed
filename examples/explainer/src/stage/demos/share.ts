import { type CanvasColor, type Drawing, lerp } from "doomed";
import type { DrawStage } from "../../lessons/types";
import { card, line, title, WIDTH, words } from "../drawings";
import { burst, dots, glow, hand, ring, waves } from "../marks";
import { fade, flash, popIn, spring, travel } from "../motion";
import { colors } from "../../colors";

const SERVER: [x: number, y: number] = [230, 70];
const ANN: [x: number, y: number] = [100, 260];
const BO: [x: number, y: number] = [360, 260];
const WAY = 1000;
const wayOf = ([x]: readonly [number, number]) => [x, 222, x, 156, 230, 156, 230, 108];
const back = ([x]: readonly [number, number]) => [230, 108, 230, 156, x, 156, x, 222];

/** Each number is there from a time until the next one. */
type Counts = [at: number, count: number][];

function counter([x, y]: readonly [number, number], name: string, counts: Counts, t: number, alpha = 1): Drawing[] {
  const [at, count] = counts.findLast(([start]) => t >= start) ?? counts[0]!;
  return [
    ...card(x, y, 144, 76, { color: "background", ran: at > 0 ? flash(t, at) : 0, alpha }),
    words(x, y - 30, "mugs left", { align: "center", color: "muted", size: "xs", mono: true, alpha }),
    words(x, y - 10, String(count), { align: "center", size: "lg", bold: true, alpha }),
    title(x, y + 48, name),
  ];
}

/** A change on its way. */
const chip = (place: readonly [number, number] | undefined, text: string, color: CanvasColor, scale = 1): Drawing[] =>
  place && scale > 0
    ? [
        { box: true, x: place[0] - 21 * scale, y: place[1] - 13 * scale, width: 42 * scale, height: 26 * scale, radius: 4, color },
        ...(scale > 0.7 ? [words(place[0], place[1] - 9, text, { align: "center", bold: true, color: "background" })] : []),
      ]
    : [];

const press = (t: number, at: number, [x, y]: readonly [number, number]): Drawing[] =>
  t < at - 600 || t > at + 700 ? [] : hand(lerp(x + 70, x + 26, spring(t - at + 600, 500)), lerp(y + 80, y + 14, spring(t - at + 600, 500)), 1 - fade(t, at + 450, 250));

const ways = (alphaAnn = 1): Drawing[] => [line(wayOf(ANN), "borderStrong", alphaAnn), line(wayOf(BO))];

export const share: DrawStage = {
  width: WIDTH,
  height: 350,
  draw: (t, cue) => {
    const [sells, up, tells] = [cue("sells"), cue("up"), cue("tells")];
    const same = cue("find");
    return [
      ...ways(),
      ...chip(travel(t, up, WAY, wayOf(ANN)), "−1", "accent"),
      ...chip(travel(t, tells, WAY, back(BO)), "−1", "accent"),
      ...counter(SERVER, "", [[0, 20], [up + WAY, 19]], t),
      title(230, 8, "Server"),
      ...counter(ANN, "Ann", [[0, 20], [sells + 100, 19]], t),
      ...counter(BO, "Bo", [[0, 20], [tells + WAY, 19]], t),
      ...press(t, sells, ANN),
      ...burst(ANN[0], ANN[1] - 40, "−1", t - sells - 100),
      ...(t >= same ? burst(230, 156, "✓", t - same) : []),
    ];
  },
};

export const offline: DrawStage = {
  width: WIDTH,
  height: 350,
  draw: (t, cue) => {
    const [train, sells, too, out, all] = [cue("train"), cue("sells"), cue("too"), cue("out"), cue("everybody")];
    const online = t < out ? 1 - fade(t, train) : fade(t, out);
    // The tunnel is as long as it takes.
    const inside = t < out ? spring(t - train, 700) : 1 - spring(t - out, 700);
    return [
      ...(inside > 0 ? [{ box: true as const, x: 8, y: 206, width: 184, height: 136 * 1, color: 0xffffff, border: "borderStrong" as const, alpha: 0.05 * inside }, words(100, 180, "offline", { mono: true, align: "center", color: "warning", alpha: inside })] : []),
      ...ways(online),
      ...(t >= sells + 100 && t < out ? chip([166, 222], "−1", "accent", popIn(t, sells + 100)) : chip(travel(t, out, WAY, wayOf(ANN)), "−1", "accent")),
      ...chip(travel(t, too, WAY, wayOf(BO)), "−1", "info"),
      ...chip(travel(t, all, WAY, back(ANN)), "17", 0xffffff),
      ...chip(travel(t, all, WAY, back(BO)), "17", 0xffffff),
      ...counter(SERVER, "", [[0, 19], [too + WAY, 18], [out + WAY, 17]], t),
      title(230, 8, "Server"),
      ...counter(ANN, "Ann", [[0, 19], [sells + 100, 18], [all + WAY, 17]], t),
      ...counter(BO, "Bo", [[0, 19], [too, 18], [all + WAY, 17]], t),
      ...(t >= sells + 100 && t < out ? chip([166, 222], "−1", "accent", popIn(t, sells + 100)) : []),
      ...press(t, sells, ANN),
      ...press(t, too, BO),
    ];
  },
};

export const rejected: DrawStage = {
  width: WIDTH,
  height: 390,
  draw: (t, cue) => {
    const [both, first, arrives, takesBack, tell] = [cue("both"), cue("first"), cue("arrives"), cue("back"), cue("nicely")];
    const isRefused = arrives + 300;
    const isBack = Math.max(takesBack, isRefused + WAY);
    const waiting: [number, number] = [230, 156];
    return [
      ...ways(),
      ...chip(travel(t, first - 300, 700, wayOf(BO)), "−1", "info"),
      ...chip(travel(t, arrives - 700, 1000, wayOf(ANN)), "−1", "accent"),
      ...(t >= isRefused ? [...glow(158, 32, 144, 76, colors.wrong, 1 - fade(t, isRefused, 1500)), ...burst(waiting[0], 40, "✕", t - isRefused)] : []),
      ...chip(travel(t, isBack - WAY, WAY, back(ANN)), "✕", "danger"),
      ...counter(SERVER, "", [[0, 1], [first + 400, 0]], t),
      title(230, 8, "Server"),
      ...counter(ANN, "Ann", [[0, 1], [both + 100, 0], [isBack, 1], [isBack + 500, 0]], t),
      ...counter(BO, "Bo", [[0, 1], [both + 100, 0]], t),
      ...(t >= both + 200 && t < arrives - 700 ? chip([166, 222], "−1", "accent", popIn(t, both + 200)) : []),
      ...(t >= tell - 400 ? [...card(130, 354, 236, 40, { scale: popIn(t, tell - 400, 1.08), color: "surfaceHigh", border: "warning" }), words(130, 345, "Sorry, Bo got the last one.", { align: "center", alpha: fade(t, tell - 250), size: "sm" })] : []),
    ];
  },
};

export const end: DrawStage = {
  width: WIDTH,
  height: 420,
  draw: (t, cue) => {
    const page = cue("page");
    const rows: [at: number, name: string, value: string][] = [
      [cue("state"), "state", "chapter 4, section 5"],
      [cue("space"), "action", "lessons.goOn()"],
      [cue("view"), "view", `at = ${(t / 1000).toFixed(1)} s`],
    ];
    const lift = spring(t - page, 900);
    const y = lerp(210, 130, lift);
    return [
      ...dots(WIDTH, 420, 0.09, t >= cue("lighting") ? { x: 230, y: 130, t: t - cue("lighting") } : undefined, { x: 230, y, radius: 120 }),
      ...waves(230, y, 78, t),
      ...ring(230, y, 104, "DOOMED > DOOMED > ", t),
      ...rows.flatMap(([at, name, value], i): Drawing[] => {
        const alpha = lerp(0.25 * lift, 1, fade(t, at));
        return [
          { box: true, x: 70, y: 280 + i * 42, width: 320, height: 34, color: "background", border: "borderStrong", alpha },
          words(86, 288 + i * 42, name, { mono: true, color: "muted", alpha }),
          words(374, 288 + i * 42, value, { mono: true, align: "end", alpha }),
        ];
      }),
    ];
  },
};
