import type { CanvasColor, Drawing } from "doomed";
import { appWindow, block, stateIn, words } from "../components/drawings";
import { flash, shape, shown, swap } from "../components/motion";
import { Scene, Timeline } from "../components/scene";

/** A letter of the formula, in parts of the size of the text. */
const LETTER = 0.602 * 32;
const FORMULA: { text: string; at?: number; color?: CanvasColor }[] = [
  { text: "window", at: 600, color: "info" },
  { text: " = " },
  { text: "view", at: 2200, color: "warning" },
  { text: "(" },
  { text: "state", at: 3800, color: "accent" },
  { text: ")" },
];

function formula(t: number): Drawing[] {
  let x = (460 - FORMULA.reduce((sum, { text }) => sum + text.length, 0) * LETTER) / 2;
  return FORMULA.flatMap(({ text, at, color }) => {
    const left = x;
    x += text.length * LETTER;
    const middle = (left + x) / 2;
    const isNamed = at !== undefined && t >= at;
    const scale = at === undefined ? 0 : shown(t, at, undefined, 1.1);
    return [
      words(left, 14, text, { size: "lg", mono: true, bold: true, color: isNamed ? color : "muted" }),
      ...(text === "window" ? appWindow(middle + 10, 140, 1, shape("diamond", middle - 21, 150, 19 * scale), { scale }) : []),
      ...(text === "view" ? block(middle, 140, 1, 64, scale) : []),
      ...(text === "state" ? shape("diamond", middle, 140, 28, { scale }) : []),
    ];
  });
}

export const Formula = () => <Timeline id="formula" label="A window is a view of the state" height={206} time={4600} draw={formula} />;

const APP: [x: number, y: number] = [96, 74];

/** The same formula, in which one part changes at a time. */
function parts(move: number, t: number): Drawing[] {
  const later = move > 0;
  const isNew = move === 1 && t >= 1250;
  const state = (x: number, y: number, size: number, at: number) => (move < 0 ? shape("diamond", x, y, size) : swap(later ? 9e3 : t, at, "diamond", "star", x, y, size));
  return [
    ...appWindow(...APP, isNew ? 2 : 1, state(...stateIn(...APP), 1000), { ran: move === 1 ? flash(t, 1000) : 0 }),
    words(208, 54, "=", { size: "lg", mono: true, bold: true, align: "center", color: "muted" }),
    ...block(276, 74, 1, 60, move === 1 ? shown(t, undefined, 50) : 1),
    ...block(276, 74, 2, 60, move === 1 ? shown(t, 350) : 0),
    ...(move === 0 ? [{ box: true as const, x: 246, y: 44, width: 60, height: 60, radius: 4, color: 0x7c5cff, alpha: flash(t, 500) }] : []),
    words(326, 54, "(", { size: "lg", mono: true, bold: true, align: "center", color: "muted" }),
    ...state(374, 74, 26, 50),
    words(422, 54, ")", { size: "lg", mono: true, bold: true, align: "center", color: "muted" }),
  ];
}

export const TwoChanges = () => (
  <Scene
    id="two-changes"
    label="Two things can change"
    height={148}
    moves={[
      { button: "Change the state", time: 1500 },
      { button: "Change the view", time: 1700 },
    ]}
    draw={parts}
  />
);
