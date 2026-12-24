import type { Drawing } from "doomed";
import { appWindow, line, title, words } from "../components/drawings";
import { fade, flash, shape, shown, travel } from "../components/motion";
import { Scene } from "../components/scene";
import { process } from "./update";

const APP: [x: number, y: number] = [230, 82];
const [OLD, NEW, ROW] = [120, 340, 252];
const BREAKS = 3400;

/** What both updates start with: the state goes to the new process, and it draws. */
function takeOver(t: number, version: number): Drawing[] {
  const state = travel(t, 700, 1000, [OLD + 36, ROW, NEW + 36, ROW]);
  return [...process(NEW, version, { scale: shown(t, 0) }), ...(state ? shape("star", ...state, 18) : [])];
}

function trial(move: number, t: number): Drawing[] {
  const isOn = t >= 1950 && move >= 0;
  const isBack = move === 0 && t >= 5150;
  const isOver = move === 0 && t >= BREAKS;
  const version = move === 1 && isOn ? 3 : move === 0 && isOn && !isBack ? 2 : 1;
  const passed = move === 0 ? 0.62 * fade(Math.min(t, BREAKS), 1950, BREAKS - 1950) : fade(t, 1950, 2000);
  const drawnBy = version === 1 ? OLD : NEW;
  return [
    title(230, 4, "Window process"),
    line([230, 138, 230, 172], "border"),
    line([OLD, 212, OLD, 172, NEW, 172, NEW, 212], "border"),
    ...(isOver && !isBack ? [] : [line([230, 138, 230, 172, drawnBy, 172, drawnBy, 212], "success")]),
    ...appWindow(...APP, version, "star", { ran: move < 0 ? 0 : flash(t, 1700) + (move === 0 ? flash(t, 4900) : 0), alpha: isOver && !isBack ? 0.45 : 1 }),
    // The old version stopped, but Doomed keeps its executable and its state.
    ...(move === 1 && t >= 4000 ? process(OLD, 1, { scale: shown(t, undefined, 4000) }) : process(OLD, 1, { alpha: isOn && !(move === 0 && t >= 4500) ? 0.35 : 1, ran: move === 0 ? flash(t, 4300) : 0 })),
    ...(move < 0 || t < 700 || (move === 0 && t >= 4500) ? shape("star", OLD + 36, ROW, 18) : []),
    ...(move < 0 ? [] : takeOver(t, move + 2)),
    ...(move >= 0 && t >= 1700 && !isOver ? shape("star", NEW + 36, ROW, 18) : []),
    ...(isOver ? [{ box: true as const, x: NEW - 75, y: ROW - 40, width: 150, height: 80, radius: 4, color: "danger" as const }, words(NEW, ROW - 9, "crashed", { align: "center", bold: true, color: "background" })] : []),
    { box: true, x: 45, y: 316, width: 370, height: 4, radius: 2, color: "control" },
    { box: true, x: 45, y: 316, width: move < 0 ? 0 : 370 * passed, height: 4, radius: 2, color: isOver ? "danger" : "success" },
    words(45, 328, "0 s", { color: "muted", size: "xs" }),
    words(230, 328, move === 1 && t >= 3950 ? "passed" : "on trial", { color: "muted", size: "xs", align: "center" }),
    words(415, 328, "5 s", { color: "muted", size: "xs", align: "end" }),
  ];
}

export const Trial = () => (
  <Scene
    id="trial"
    label="Five seconds on trial"
    height={348}
    moves={[
      { button: "Ship a broken version 2", time: 5500 },
      { button: "Ship version 3", time: 4400 },
    ]}
    draw={trial}
  />
);
