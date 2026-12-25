import { type Drawing, lerp } from "doomed";
import type { DrawStage } from "../../lessons/types";
import { appWindow, card, line, process, stateIn, title, VERSION, WIDTH, words } from "../drawings";
import { burst, dots, hand } from "../marks";
import { clock, fade, flash, popIn, shape, shown, spring, travel } from "../motion";

/** A window that's large enough to have a dialog in it. */
function largeWindow(color: Drawing extends never ? never : (typeof VERSION)[number], { scale = 1, alpha = 1 } = {}): Drawing[] {
  if (scale <= 0) return [];
  const [w, h] = [340 * scale, 240 * scale];
  const [x, y] = [230 - w / 2, 190 - h / 2];
  return [
    { box: true, x, y, width: w, height: h, radius: 6, color: "surface", border: color, borderWidth: 1.5, alpha },
    { box: true, x, y, width: w, height: 28 * scale, radius: 6, color, alpha },
    ...[0, 1, 2].map((i): Drawing => ({ circle: true, x: x + (16 + i * 14) * scale, y: y + 14 * scale, radius: 4 * scale, color: "background", alpha })),
    ...[150, 110, 134, 90].map((width, i): Drawing => ({ box: true, x: x + 160 * scale, y: y + (74 + i * 28) * scale, width: width * scale, height: 9 * scale, radius: 2, color, alpha: alpha * 0.8 })),
  ];
}
const STAR: [x: number, y: number, size: number] = [138, 200, 34];

export const dialog: DrawStage = {
  width: WIDTH,
  height: 380,
  draw: (t, cue) => {
    const [opens, later, restart] = [cue("update"), cue("later", 2), cue("restart", 2)];
    const box = t < later ? popIn(t, opens) : t < restart - 900 ? 1 - spring(t - later - 300, 200) : popIn(t, restart - 900);
    const closes = restart + 500;
    const left = shown(t, undefined, closes);
    const isClosed = t >= closes;
    const star = cue("star");
    const press = (at: number) => spring(t - at, 150) * (1 - spring(t - at - 200, 200));
    const button = (x: number, label: string, at: number): Drawing[] => [
      { box: true, x: x - 52, y: 216, width: 104, height: 30, radius: 5, color: press(at) > 0.4 ? 0x4a4a4a : 0x262626, border: "borderStrong" },
      words(x, 222, label, { align: "center" }),
    ];
    return [
      ...dots(WIDTH, 380, 0.07),
      ...largeWindow("warning", { scale: left }),
      ...(isClosed ? shape("star", STAR[0], STAR[1] + 260 * Math.max(0, (t - star) / 900) ** 2, STAR[2], { alpha: 1 - fade(t, star, 800), turn: Math.max(0, t - star) / 6 }) : shape("star", ...STAR)),
      ...(box > 0.02 && !isClosed
        ? [
            { box: true as const, x: 60, y: 98, width: 340, height: 212, color: "background" as const, alpha: 0.6 * Math.min(1, box) },
            ...card(230, 195, 270, 126, { scale: box, color: "surfaceHigh" }),
            ...(box > 0.9 ? [words(230, 148, "An update is ready", { align: "center", bold: true, size: "md" }), words(230, 178, "The app will close and open again.", { align: "center", color: "muted", size: "xs" }), ...button(170, "Restart", restart), ...button(290, "Later", later)] : []),
          ]
        : []),
      ...(t >= later - 700 && t < later + 600 ? hand(lerp(400, 300, spring(t - later + 700, 500)), lerp(330, 232, spring(t - later + 700, 500))) : []),
      ...(t >= later ? burst(290, 216, "zzz", t - later) : []),
      ...(t >= restart - 700 && t < closes ? hand(lerp(320, 180, spring(t - restart + 700, 500)), lerp(330, 232, spring(t - restart + 700, 500))) : []),
    ];
  },
};

export const sameWindow: DrawStage = {
  width: WIDTH,
  height: 380,
  draw: (t, cue) => {
    const [isNew, star, floor] = [cue("new"), cue("star"), cue("floor")];
    const p = spring(t - isNew, 700);
    const fall = Math.max(0, t - floor - 200) / 1000;
    return [
      ...dots(WIDTH, 380, 0.07),
      ...(t < isNew ? largeWindow("warning") : [...largeWindow("warning", { alpha: 1 - p }), ...largeWindow("success", { alpha: p })]),
      ...shape("star", STAR[0], STAR[1], STAR[2], { scale: 1 + 0.25 * spring(t - star, 200) * (1 - spring(t - star - 250, 400)) }),
      ...(t >= isNew ? burst(300, 90, "v2", t - isNew) : []),
      words(230, 30, t >= isNew ? "version 2" : "version 1", { mono: true, align: "center", color: "muted" }),
      ...[-2, -1, 0, 1, 2].map((i): Drawing => ({ box: true, x: 230 + i * 68 - 33, y: 330 + (Math.abs(i) < 1 ? 500 * fall * fall : 0), width: 66, height: 8, color: "borderStrong", alpha: fade(t, floor - 600) * Math.max(0, 1 - (i === 0 ? fall : 0)) })),
    ];
  },
};

const APP: [x: number, y: number] = [230, 82];
const [OLD, NEW, ROW] = [120, 340, 252];
const BREAKS = 3400;

export const broken: DrawStage = {
  width: WIDTH,
  height: 370,
  draw: (time, cue) => {
    const t = clock(time, [[cue("broken"), 1, true], [cue("trial"), 1950, true], [cue("crashes"), BREAKS], [cue("started"), 4300]]);
    const isOn = t >= 1950;
    const isBack = t >= 5150;
    const isOver = t >= BREAKS;
    const version = isOn && !isBack ? 2 : 1;
    const passed = 0.62 * fade(Math.min(t, BREAKS), 1950, BREAKS - 1950);
    const state = travel(t, 700, 1000, [OLD + 36, ROW, NEW + 36, ROW]);
    const drawnBy = version === 1 ? OLD : NEW;
    const stateOut = stateIn(...APP);
    return [
      title(230, 4, "Window"),
      line([230, 138, 230, 172], "border"),
      line([OLD, 212, OLD, 172, NEW, 172, NEW, 212], "border"),
      ...(isOver && !isBack ? [] : [line([230, 138, 230, 172, drawnBy, 172, drawnBy, 212], "success")]),
      ...appWindow(...APP, version, shape("star", ...stateOut), { ran: t > 0 ? flash(t, 1700) + flash(t, 4900) : 0, alpha: isOver && !isBack ? 0.45 : 1 }),
      ...process(OLD, 1, { alpha: isOn && t < 4500 ? 0.35 : 1, ran: flash(t, 4300) }),
      ...(t < 700 || t >= 4500 ? shape("star", OLD + 36, ROW, 18) : []),
      ...(t > 0 ? process(NEW, 2, { scale: shown(t, 1) }) : []),
      ...(state ? shape("star", ...state, 18) : []),
      ...(t >= 1700 && !isOver ? shape("star", NEW + 36, ROW, 18) : []),
      ...(isOver ? [{ box: true as const, x: NEW - 75, y: ROW - 40, width: 150, height: 80, radius: 4, color: "danger" as const }, words(NEW, ROW - 9, "crashed", { align: "center", bold: true, color: "background" }), ...burst(NEW, ROW - 40, "✕", t - BREAKS)] : []),
      { box: true, x: 45, y: 326, width: 370, height: 4, radius: 2, color: "control" },
      { box: true, x: 45, y: 326, width: 370 * passed, height: 4, radius: 2, color: isOver ? "danger" : "success" },
      words(45, 340, "0 s", { color: "muted", size: "xs", mono: true }),
      words(230, 340, isOver ? "failed" : "on trial", { color: "muted", size: "xs", mono: true, align: "center", alpha: fade(t, 1950) }),
      words(415, 340, "5 s", { color: "muted", size: "xs", mono: true, align: "end" }),
    ];
  },
};
