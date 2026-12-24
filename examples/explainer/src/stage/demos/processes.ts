import { type Drawing, lerp } from "doomed";
import type { DrawStage } from "../../lessons/types";
import { appWindow, block, card, line, process, stateIn, title, WIDTH, words } from "../drawings";
import { dots, glow, hand } from "../marks";
import { clock, fade, flash, RAN, shape, shown, spring, travel, swap as turn } from "../motion";

const ALONE: [x: number, y: number] = [230, 94];
const LOW = 290;

export const twoProcesses: DrawStage = {
  width: WIDTH,
  height: 390,
  draw: (t, cue) => {
    const [win, code, click, shows, new_, way] = [cue("window"), cue("code"), cue("click"), cue("drawing"), cue("changes") - 100, cue("doesn't")];
    const down = travel(t, click + 100, 900, [200, 152, 200, 244]);
    const up = travel(t, shows, 900, [260, 244, 260, 152]);
    const isDrawn = shows + 900;
    return [
      title(230, 8, "Window", "center"),
      ...(t >= win && t < code ? glow(155, 40, 150, 108, 0xffffff, fade(t, win) * 0.8) : []),
      ...(t >= code && t < click ? glow(140, LOW - 44, 180, 88, 0xffffff, fade(t, code) * 0.8) : []),
      line([200, 148, 200, 246], "border"),
      line([260, 148, 260, 246], "border"),
      words(190, 188, "click", { color: "muted", align: "end", mono: true, alpha: fade(t, click) }),
      words(270, 188, "drawing", { color: "muted", mono: true, alpha: fade(t, shows) }),
      ...appWindow(...ALONE, 1, turn(t, isDrawn, "square", "star", ...stateIn(...ALONE)), { alpha: lerp(0.35, 1, fade(t, win - 200)), ran: flash(t, isDrawn) }),
      ...card(230, LOW, 180, 88, { alpha: lerp(0.35, 1, fade(t, code - 200)) }),
      ...block(190, LOW, 1, 48, 1, lerp(0.35, 1, fade(t, code - 200))),
      { box: true, x: 166, y: LOW - 24, width: 48, height: 48, radius: 4, color: RAN, alpha: flash(t, new_ - 400) },
      ...(t < code - 200 ? [] : turn(t, new_, "square", "star", 272, LOW, 20)),
      title(230, 344, "Your code"),
      ...(t >= click - 700 && t < click + 700 ? hand(lerp(330, 206, spring(t - click + 700, 600)), lerp(170, 108, spring(t - click + 700, 600))) : []),
      ...(down ? [{ circle: true as const, x: down[0], y: down[1], radius: 7, color: "text" as const }] : []),
      ...(up ? [{ box: true as const, x: up[0] - 10, y: up[1] - 8, width: 20, height: 16, radius: 2, color: "warning" as const }] : []),
      ...(t >= way ? [line([90, 199, lerp(90, 370, fade(t, way, 700)), 199], "danger")] : []),
    ];
  },
};

const APP: [x: number, y: number] = [120, 82];
const [OLD, NEW, ROW] = [120, 340, 252];

export const swap: DrawStage = {
  width: WIDTH,
  height: 340,
  draw: (time, cue) => {
    const t = clock(time, [[cue("two"), 200], [cue("difference"), 700], [cue("builds"), 2000], [cue("starts"), 3000], [cue("hands"), 4200], [cue("draws"), 5900]]);
    const isNew = t >= 7000;
    const sent = travel(t, 700, 1300, [NEW, 66, NEW, 150, OLD + 60, 200]);
    const moved = travel(t, 4200, 1200, [OLD + 36, ROW, NEW + 36, ROW]);
    const drawn = travel(t, 5900, 1000, [NEW, 210, NEW, 172, OLD, 172, OLD, 138]);
    return [
      title(APP[0], 4, "Window"),
      title(NEW, 4, "Server"),
      ...block(NEW, 46, 2, 38, t > 0 ? shown(t, 200) : 0),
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
      title(230, 312, "Your code"),
    ];
  },
};

const SIDE = 280;
/** 8 KB of 61.4 MB, as a part of the area of the square. */
const DOT = SIDE * Math.sqrt(8 / 61_400);
const SPOT: [x: number, y: number] = [230, 190];

export const size: DrawStage = {
  width: WIDTH,
  height: 400,
  draw: (t, cue): Drawing[] => {
    const [whole, eight, closer, there, gap] = [cue("sixty-one"), cue("eight"), cue("closer"), cue("there"), cue("millisecond")];
    const zoom = spring(t - closer, 900);
    const grow = spring(t - whole, 900);
    return [
      ...dots(WIDTH, 400, 0.06),
      { box: true, x: SPOT[0] - (SIDE / 2) * grow, y: SPOT[1] - (SIDE / 2) * grow, width: SIDE * grow, height: SIDE * grow, color: 0x1f1f1f, border: "borderStrong", alpha: grow },
      words(230, 24, "the program: 61 MB", { mono: true, align: "center", alpha: fade(t, whole) }),
      { box: true, x: SPOT[0] - DOT / 2, y: SPOT[1] - DOT / 2, width: DOT, height: DOT, color: "accent", alpha: fade(t, eight) },
      ...(zoom > 0
        ? [
            { circle: true as const, x: SPOT[0], y: SPOT[1], radius: 92 * zoom, color: 0x0a0a0a, border: 0xffffff, borderWidth: 2 },
            { box: true as const, x: SPOT[0] - (DOT * zoom * 9) / 2, y: SPOT[1] - (DOT * zoom * 9) / 2, width: DOT * zoom * 9, height: DOT * zoom * 9, color: "accent" as const },
            line([SPOT[0] + 66 * zoom, SPOT[1] + 66 * zoom, SPOT[0] + 112 * zoom, SPOT[1] + 112 * zoom], 0xffffff),
          ]
        : []),
      words(230, 236, "< 8 KB", { mono: true, align: "center", alpha: fade(t, there) }),
      words(230, 352, "from version 1 to version 2: ≤ 1 ms", { mono: true, align: "center", color: "success", alpha: fade(t, gap) }),
    ];
  },
};
