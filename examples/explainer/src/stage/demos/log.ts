import { type CanvasColor, type Drawing, lerp } from "doomed";
import type { DrawStage } from "../../lessons/types";
import { card, line, title, WIDTH, words } from "../drawings";
import { burst, dots, glow, hand } from "../marks";
import { fade, popIn, spring } from "../motion";
import { colors } from "../../colors";

const LOG = [
  { kind: "add", name: "Mug" },
  { kind: "add", name: "Lamp" },
  { kind: "remove", name: "Mug" },
  { kind: "add", name: "Chair" },
] as const;

/** The cart after some steps. The same steps always give the same cart. */
function cartAfter(steps: number): string[] {
  const cart: string[] = [];
  for (const { kind, name } of LOG.slice(0, steps)) {
    if (kind === "add") cart.push(name);
    else cart.splice(cart.lastIndexOf(name), 1);
  }
  return cart;
}
const PRICES: Record<string, number> = { Mug: 12, Lamp: 40, Chair: 85 };
const COLORS: Record<string, CanvasColor> = { Mug: "warning", Lamp: "success", Chair: "info" };

function cart(items: readonly string[], since: number): Drawing[] {
  const sum = items.reduce((total, name) => total + PRICES[name]!, 0);
  return [
    { box: true, x: 20, y: 40, width: 190, height: 250, color: "background", border: "borderStrong" },
    title(115, 14, "Cart"),
    ...items.flatMap((name, i): Drawing[] => {
      const scale = i === items.length - 1 ? popIn(since, 0, 1.08) : 1;
      return [...card(115, 78 + i * 50, 158, 40, { scale, color: "control", border: COLORS[name]! }), ...(scale > 0.8 ? [words(50, 69 + i * 50, name, { bold: true }), words(180, 69 + i * 50, `$${PRICES[name]}`, { align: "end", color: "muted", mono: true })] : [])];
    }),
    line([20, 246, 210, 246], "border"),
    words(40, 260, "Total", { color: "muted" }),
    words(190, 260, `$${sum}`, { align: "end", bold: true, mono: true }),
  ];
}

const rowAt = (i: number) => 66 + i * 44;

function log(count: number, lit: number, alphaOf: (i: number) => number): Drawing[] {
  return [
    { box: true, x: 240, y: 40, width: 200, height: 250, color: "background", border: "borderStrong" },
    title(340, 14, "Log"),
    ...LOG.slice(0, count).flatMap(({ kind, name }, i): Drawing[] => {
      const alpha = alphaOf(i);
      return [
        ...(i === lit ? [{ box: true as const, x: 241, y: rowAt(i) - 12, width: 198, height: 40, color: 0xffffff, alpha: 0.09 }] : []),
        words(256, rowAt(i), `${i + 1}`, { mono: true, color: "muted", alpha }),
        words(280, rowAt(i), kind, { mono: true, color: kind === "add" ? "success" : "danger", alpha }),
        words(346, rowAt(i), `"${name}"`, { mono: true, alpha }),
      ];
    }),
  ];
}

export const writeDown: DrawStage = {
  width: WIDTH,
  height: 340,
  draw: (t, cue) => {
    const times = [cue("mug", 1), cue("lamp"), cue("remove"), cue("chair")];
    const asked = cue("asked");
    const count = times.filter((at) => t >= at).length;
    const last = times[count - 1] ?? 0;
    return [
      ...cart(cartAfter(count), count === 3 ? 1000 : t - last),
      ...(t >= asked ? glow(240, 40, 200, 250, colors.marker, fade(t, asked) * 0.7) : []),
      ...log(count, count - 1, (i) => (i === count - 1 ? fade(t, last + 250) : 1)),
      ...(count > 0 ? [words(340, 306, `${count} ${count === 1 ? "line" : "lines"}`, { mono: true, size: "xs", align: "center", color: "muted" })] : []),
    ];
  },
};

export const rewind: DrawStage = {
  width: WIDTH,
  height: 380,
  draw: (t, cue) => {
    const stops: [at: number, step: number][] = [[0, 4], [cue("second", 1), 4], [cue("empty"), 0], [cue("mug"), 1], [cue("lamp"), 2], [cue("end"), 4], [cue("start", 2), 0], [cue("moment", 1), 3], [cue("moment", 1) + 700, 1], [cue("same"), 3], [cue("beginning"), 0], [cue("happened"), 4]];
    const index = stops.findLastIndex(([at]) => t >= at);
    const [at, step] = stops[Math.max(0, index)]!;
    const from = stops[Math.max(0, index - 1)]![1];
    const slide = lerp(from, step, spring(t - at, 400));
    const x = 60 + (slide / 4) * 340;
    const asks = index === 1;
    return [
      ...cart(asks ? [] : cartAfter(step), step > from ? t - at : 1000),
      ...(asks ? [words(115, 120, "?", { size: "lg", bold: true, align: "center" })] : []),
      ...log(4, asks ? 1 : step - 1, (i) => (asks || i < step ? 1 : 0.3)),
      line([60, 332, 400, 332]),
      ...[0, 1, 2, 3, 4].map((i): Drawing => ({ circle: true, x: 60 + i * 85, y: 332, radius: 3, color: "borderStrong" })),
      { circle: true, x, y: 332, radius: 9, color: 0xffffff },
      ...hand(x, 336),
      words(60, 304, "start", { mono: true, size: "xs", color: "muted", align: "center" }),
      words(400, 304, "now", { mono: true, size: "xs", color: "muted", align: "center" }),
    ];
  },
};

const STEPS = ["open", "add “Mug”", "sort by price", "remove “Mug”", "open the cart"];
const FAILS = 4;

export const replay: DrawStage = {
  width: WIDTH,
  height: 380,
  draw: (t, cue) => {
    const runs: [at: number, isFixed: boolean][] = [[cue("broke") - 700, false], [cue("run", 1), false], [cue("every"), false], [cue("run", 2), true]];
    const index = runs.findLastIndex(([at]) => t >= at);
    const [at, isFixed] = runs[index] ?? [Number.POSITIVE_INFINITY, false];
    const [nothing, saved] = [cue("nothing"), cue("test")];
    const step = index < 0 ? -1 : Math.min(FAILS, Math.floor((t - at) / 200));
    const isOver = step === FAILS;
    const shake = isOver && !isFixed ? Math.sin((t - at) / 18) * 5 * Math.max(0, 1 - (t - at - 800) / 350) : 0;
    return [
      ...dots(WIDTH, 380, 0.06),
      title(230 + shake, 14, index < 0 ? "The app" : `Run ${index + 1}`),
      { box: true, x: 90 + shake, y: 40, width: 280, height: 230, color: "background", border: isOver ? (isFixed ? "success" : "danger") : "borderStrong", borderWidth: 1.5 },
      ...STEPS.flatMap((text, i): Drawing[] => {
        const isBad = i === FAILS && isOver && !isFixed;
        return [
          ...(i === step ? [{ box: true as const, x: 91 + shake, y: 51 + i * 42, width: 278, height: 38, color: isBad ? ("danger" as const) : 0xffffff, alpha: isBad ? 0.25 : 0.09 }] : []),
          words(110 + shake, 61 + i * 42, `${i + 1}`, { mono: true, color: "muted" }),
          words(140 + shake, 61 + i * 42, text, { mono: true, alpha: i <= step ? 1 : 0.35 }),
          ...(i <= step ? [words(352 + shake, 61 + i * 42, isBad ? "✕" : "✓", { align: "end", color: isBad ? "danger" : "success", bold: true })] : []),
        ];
      }),
      ...(t >= nothing && t < runs[1]![0] ? [...card(230, 306, 210, 40, { scale: popIn(t, nothing), color: "surfaceHigh" }), words(230, 297, "“I did nothing.”", { align: "center", alpha: fade(t, nothing + 150) })] : []),
      ...(isOver && !isFixed ? burst(330, 226, "✕", t - at - FAILS * 200) : []),
      ...(isOver && isFixed ? burst(330, 226, "✓", t - at - FAILS * 200) : []),
      ...(t >= saved ? [...card(230, 326, 280, 44, { scale: popIn(t, saved, 1.08), color: 0x0d1f14, border: "success" }), words(230, 317, "✓ cart.test.ts", { mono: true, align: "center", alpha: fade(t, saved + 150) })] : []),
    ];
  },
};

const PRESSES = ["+", "+", "−", "+", "−", "−", "−"];

export const explore: DrawStage = {
  width: WIDTH,
  height: 380,
  draw: (t, cue) => {
    const [starts, first, second, small, left, fixed] = [cue("presses"), cue("plus", 1), cue("plus", 3), cue("leaves"), cue("press"), cue("fixes")];
    const names = [first, cue("plus", 2), cue("minus", 1), second, cue("minus", 2), cue("minus", 3), cue("minus", 3) + 260];
    const runs = t < starts ? 0 : Math.min(300, Math.floor((t - starts) / 9));
    const count = names.filter((at) => t >= at).length;
    const value = PRESSES.slice(0, count).reduce((sum, press) => sum + (press === "+" ? 1 : -1), 0);
    const isFixed = t >= fixed;
    // It leaves out one after another, until only the last one is left.
    const dropped = PRESSES.map((_, i) => (i === PRESSES.length - 1 ? 0 : fade(t, small + ((left - small) / PRESSES.length) * i)));
    const isSmall = t >= left - 300;
    const shownValue = isFixed ? 0 : t >= small ? -1 : value;
    const isBad = shownValue < 0;
    return [
      // Each square is one run of the app.
      ...Array.from({ length: 300 }, (_, i): Drawing => ({ box: true, x: 32 + (i % 50) * 8, y: 316 + Math.floor(i / 50) * 8, width: 5, height: 5, color: isFixed ? "success" : i === 211 && count === 7 ? "danger" : 0xffffff, alpha: i < runs ? 0.7 : 0.12 })),
      words(230, 292, `${runs} runs`, { mono: true, size: "xs", align: "center", color: "muted", alpha: fade(t, starts) }),
      ...card(230, 86, 200, 100, { color: "background", border: isFixed ? "success" : isBad ? "danger" : "borderStrong", scale: 1 + (isBad ? 0.06 * Math.max(0, 1 - (t - names[6]!) / 400) : 0) }),
      ...(isBad ? glow(130, 36, 200, 100, colors.wrong, 0.8) : []),
      words(230, 48, "count", { mono: true, size: "xs", align: "center", color: "muted" }),
      words(230, 74, String(shownValue).replace("-", "−"), { size: "xl", bold: true, align: "center", color: isBad ? "danger" : "text" }),
      ...PRESSES.slice(0, count).flatMap((press, i): Drawing[] => {
        const x = lerp(62 + i * 56, 230, isSmall && i === 6 ? spring(t - left + 300, 500) : 0);
        const alpha = 1 - dropped[i]!;
        return alpha <= 0 ? [] : [...card(x, 210, 44, 44, { scale: popIn(t, names[i]!), alpha, color: "control", border: press === "+" ? "success" : "danger" }), words(x, 196, press, { size: "lg", bold: true, align: "center", alpha: alpha * fade(t, names[i]! + 100) })];
      }),
      words(230, 246, isFixed ? "Fixed. 300 of 300 runs pass." : "The shortest way: 1 press", { mono: true, align: "center", color: isFixed ? "success" : "danger", alpha: fade(t, left) }),
      ...(isFixed ? burst(230, 40, "✓", t - fixed) : []),
    ];
  },
};
